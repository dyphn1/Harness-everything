'use strict';
// Codex reads what a hook prints by strict rules (https://learn.chatgpt.com/docs/hooks): a wrong field makes the run
// fail, and plain text before or after a tool is thrown away. Every registered command is run here as it is registered.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const PACKAGE = path.resolve(__dirname, '..', 'plugins', 'harness-everything');
const { hooks } = JSON.parse(fs.readFileSync(path.join(PACKAGE, 'hooks', 'hooks.json'), 'utf8'));
const registered = Object.entries(hooks).flatMap(([event, groups]) => groups.flatMap(group => group.hooks.map(hook => {
  const [, script, options] = /^node "\$\{PLUGIN_ROOT\}\/([^"]+)"(.*)$/.exec(hook.command);
  return { event, matcher: group.matcher || '', script, options: options.trim() };
})));

test('the hooks of Codex are the ones we mean to register', () => {
  const list = registered.map(({ event, matcher, script, options }) => [event, matcher, path.basename(script, '.js'), options].filter(Boolean).join(' '));
  assert.deepEqual(list, [
    'SessionStart startup|resume|clear|compact session-start',
    'SessionStart startup|resume|clear|compact codex-experience-deliver',
    'UserPromptSubmit codex-prompt-route',
    'UserPromptSubmit observation-record',
    'UserPromptSubmit codex-experience-deliver',
    'PreToolUse Bash|apply_patch workflow-remind --codex',
    'PreToolUse Bash|apply_patch codex-action-gate',
    'PreToolUse Bash|apply_patch change-size-remind',
    'PreToolUse Agent subagent-scope-check',
    'PreToolUse mcp__.* codex-action-gate',
    'PreToolUse Skill skill-telemetry-record',
    'PreToolUse Bash|PowerShell|apply_patch codex-experience-deliver',
    'PermissionRequest codex-permission-audit',
    'PostToolUse secret-mask --codex',
    'PostToolUse Bash|apply_patch codex-action-audit',
    'PostToolUse Bash|apply_patch session-state-save --codex',
    'PostToolUse Bash stage-contract-check --codex',
    'PostToolUse Agent subagent-scope-check --codex',
    'PostToolUse mcp__.* codex-action-audit',
    'PostToolUse Skill skill-telemetry-record',
    'PostToolUse observation-record',
    'PostToolUse Bash codex-experience-deliver',
    'SubagentStart codex-subagent-start',
    'SubagentStop codex-subagent-stop',
    'Stop action-gate',
    'Stop workflow-stop-gate --codex',
    'Stop verification-remind --codex',
    'Stop skill-telemetry-record',
    'Stop observation-record',
  ]);
});

const COMMON = ['continue', 'stopReason', 'systemMessage', 'suppressOutput', 'decision', 'reason'];
function problem(event, stdout) {
  if (!stdout.trim()) return null;
  if (['SessionStart', 'UserPromptSubmit', 'SubagentStart'].includes(event) && !stdout.trim().startsWith('{')) return null; // plain text is context there
  let output;
  try { output = JSON.parse(stdout); } catch { return 'not one JSON text'; }
  const specific = output.hookSpecificOutput;
  const extra = Object.keys(output).filter(key => ![...COMMON, 'hookSpecificOutput'].includes(key));
  if (extra.length) return `unknown fields ${extra}`;
  if (specific && ['Stop', 'SubagentStop'].includes(event)) return 'hookSpecificOutput does not exist at a stop';
  if (specific && specific.hookEventName !== event) return `hookEventName ${specific.hookEventName}`;
  if (event === 'PreToolUse' && (specific?.permissionDecision === 'ask' || output.decision === 'approve' || 'continue' in output || 'suppressOutput' in output)) return 'a field that Codex does not support before a tool';
  if (output.decision === 'block' && !output.reason) return 'a block without a reason';
  return null;
}

test('every registered hook answers in a form that Codex accepts', t => {
  assert.equal(problem('PostToolUse', 'plain text'), 'not one JSON text', 'control');
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'codex-output-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const repo = path.join(base, 'repo');
  fs.mkdirSync(repo);
  const git = (...args) => assert.equal(spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: repo }).status, 0);
  git('init', '-q');
  git('commit', '-q', '--allow-empty', '-m', 'init');
  const env = { ...process.env, HOME: base, USERPROFILE: base, CODEX_HOME: path.join(base, 'codex'), HARNESS_HOME: path.join(base, '.harness'), HARNESS_STATE_HOME: path.join(base, 'state'), PLUGIN_ROOT: PACKAGE };
  const patch = '*** Begin Patch\n*** Add File: a.js\n+1\n*** End Patch';
  const tools = {
    Bash: [{ command: 'npm test' }, { command: 'git push --force origin main' }, { command: 'cat .env' }],
    apply_patch: [{ command: patch }], Agent: [{}, {}], Skill: [{ skill: 'tdd' }], mcp__repo__delete: [{ id: 1 }],
  };
  let spoke = 0;
  for (const { event, matcher, script, options } of registered) {
    const calls = !/ToolUse|Permission/.test(event) ? [{ prompt: 'refactor the whole repository and delete the old branch', source: 'startup', stop_hook_active: false }]
      : Object.entries(tools).filter(([name]) => new RegExp(`^(?:${matcher || '.*'})$`).test(name))
        .flatMap(([tool_name, inputs]) => inputs.map(tool_input => ({ tool_name, tool_input, tool_use_id: 'u1', tool_response: 'API_KEY=sk-proj-abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGH' })));
    assert.ok(calls.length, `${script}: no tool matches ${matcher}`);
    // Enough open files that the reminders about size and scope have something to say.
    for (let i = 0; i < 8; i++) fs.writeFileSync(path.join(repo, `${event}${i}.js`), `${i}\n`);
    for (const call of calls) {
      const r = spawnSync(process.execPath, [path.join(PACKAGE, script), ...options.split(' ').filter(Boolean)],
        { cwd: repo, env, encoding: 'utf8', input: JSON.stringify({ hook_event_name: event, session_id: 's', turn_id: 't', cwd: repo, ...call }) });
      const what = `${event} ${path.basename(script)} ${JSON.stringify(call.tool_input || '')}`;
      assert.ok([0, 2].includes(r.status), `${what}: exit ${r.status} ${r.stderr}`);
      if (r.status === 2) assert.ok(r.stderr.trim(), `${what}: a block says why`);
      else assert.equal(problem(event, r.stdout), null, `${what}: ${r.stdout.slice(0, 300)}`);
      if (r.stdout.trim()) spoke++;
    }
  }
  assert.ok(spoke >= 7, `only ${spoke} answers were looked at`);
});

test('codex stops unclear deletes with exit 2 and message for coordinator, worker, and always-ask', () => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'codex-unclear-')));
  try {
    const envBase = { ...process.env, HOME: base, USERPROFILE: base, CODEX_HOME: path.join(base, 'codex'), HARNESS_HOME: path.join(base, '.harness'), HARNESS_STATE_HOME: path.join(base, 'state'), PLUGIN_ROOT: PACKAGE };
    for (const [cmd, expectedMsg] of [
      ['rm -rf "$X"', '[Harness actionGate:recursive-delete] The gate cannot tell what this deletes: $X. Nothing was run. Run the delete as a command of its own, with the full path and without variables or wildcards.'],
      ['git -C "$X" clean -fd', '[Harness actionGate:git-clean-force-delete] The gate cannot tell what this deletes: $X. Nothing was run. Run git clean as a command of its own, in the form git -C <full path> clean …'],
    ]) {
      for (const extraEnv of [{}, { HARNESS_ROLE: 'worker' }, { HARNESS_ACTION_GATE_POLICY: 'always-ask' }]) {
        const r = spawnSync(process.execPath, [path.resolve(__dirname, '..', 'hooks', 'scripts', 'codex-action-gate.js')], {
          cwd: base,
          env: { ...envBase, ...extraEnv },
          encoding: 'utf8',
          input: JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 's', turn_id: 't', cwd: base, tool_name: 'Bash', tool_use_id: 'u-unclear', tool_input: { command: cmd } }),
        });
        assert.equal(r.status, 2);
        assert.equal(r.stdout.trim(), '');
        assert.ok(r.stderr.includes(expectedMsg), r.stderr);
      }
    }
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

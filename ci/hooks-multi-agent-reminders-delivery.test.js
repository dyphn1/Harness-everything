'use strict';
// #760: three multi-agent warnings reach the model on Claude Code, and in the package of Codex. Runs the commands
// as each hooks.json registers them, on a run made by the real planner. The last test starts this file for Codex.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { skillPath } = require('./lib/skill-paths');

const CODEX = process.env.REMINDERS_HOST === 'codex';
const ROOT = path.join(__dirname, '..', CODEX ? 'plugins/harness-everything' : '.');
const hooks = require('./lib/claude-hooks').expand(JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks', 'hooks.json'), 'utf8')).hooks);
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'multi-agent-reminders-')));
const repo = path.join(base, 'repo');
fs.mkdirSync(repo);
Object.assign(process.env, { HOME: base, USERPROFILE: base, HARNESS_STATE_HOME: path.join(base, 'state'), HARNESS_WORKSPACE_ROOT: repo });
test.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
const git = (...args) => assert.equal(spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: repo }).status, 0);
git('init', '-q');
git('commit', '-q', '--allow-empty', '-m', 'init');

const { prepareRun } = require(skillPath('team-run', 'scripts/workflow-plan-consumer.js'));
const { getSessionDir } = require('../hooks/scripts/lib/harness-state');
const session = 'reminders';
const workflowId = 'workflow-reminders';
const workflowPlan = { strategySelection: 'selected', strategy: 'team-staged', tier: 'tier3', verification: { independent: false } };
const stage = (stageId, dependsOn, writeSet, requiredBindings) => ({
  stageId, goal: stageId, agent: 'worker-standard', task: stageId, dependsOn, writeSet, inputs: [], expectedOutputs: ['x'],
  requiredBindings, checkCommand: `node ${stageId}-check.js`, passCondition: 'exit 0',
});
const run = prepareRun({ routerContract: { workflowPlan }, workspaceRoot: repo, runId: 'run-1', sessionId: session, workflowId,
  stages: [stage('build', [], ['src/change.js'], [{ id: 'tdd', path: 'tdd/SKILL.md' }]), stage('check', ['build'], [], [])] });
fs.writeFileSync(path.join(getSessionDir(repo, session), 'workflow-run.json'), JSON.stringify({
  schemaVersion: 2, sessionId: session, workflowId, state: 'running', strategy: 'team-staged', tier: 'tier3', revision: 1, workflowPlan, runId: run.runId, escapes: [],
}));

function fire(id, payload, flags = true) {
  const [, phase, name] = id.split(':');
  const event = phase === 'pre' ? 'PreToolUse' : 'PostToolUse';
  const { command } = hooks[event].flatMap(group => group.hooks).find(hook => hook.command.split(/["/]/).includes(`${name}.js`));
  const [, script, rest] = /\}\/([^"]+)"(.*)$/.exec(command);
  const r = spawnSync(process.execPath, [path.join(ROOT, script), ...(flags ? rest.trim().split(/\s+/).filter(Boolean) : [])],
    { cwd: repo, encoding: 'utf8', input: JSON.stringify({ session_id: session, cwd: repo, hook_event_name: event, ...payload }) });
  assert.equal(r.status, 0, r.stderr);
  fire.log = r.stderr;
  const line = r.stdout.split('\n').find(text => text.startsWith('{"hookSpecificOutput"'));
  if (flags && r.stdout.trim()) assert.ok(line === r.stdout.trim(), `the host reads the whole output as one JSON text: ${r.stdout}`);
  if (!line) return '';
  const { hookSpecificOutput } = JSON.parse(line);
  assert.equal(hookSpecificOutput.hookEventName, event);
  return hookSpecificOutput.additionalContext;
}

test('a write outside a linked worktree is named once for a workflow', () => {
  const write = CODEX ? { tool_name: 'apply_patch', tool_input: { command: '*** Begin Patch\n*** Add File: src/change.js\n+x\n*** End Patch' } }
    : { tool_name: 'Write', tool_input: { file_path: path.join(repo, 'src', 'change.js'), content: 'x' } };
  assert.equal(fire('harness:pre:workflow-remind', write, false), '', 'without the flag of the host nothing goes to stdout');
  assert.match(fire('harness:pre:workflow-remind', write), /linked Git worktree/);
  assert.equal(fire('harness:pre:workflow-remind', write), '');
});

test('evidence that is not accepted is explained once for a stage and reason', () => {
  const check = (name, extra) => fire('harness:post:stage-contract-check', { tool_name: 'Bash', worker_id: 'w1',
    tool_input: { command: `node ${name}-check.js` }, tool_response: { stdout: 'ok', exitCode: 0 }, ...extra });
  assert.match(check('build', { worker_id: undefined }), /worker identity/);
  assert.match(check('check'), /Dependency has not passed: build/);
  assert.match(check('build'), /bindings before this stage can pass: tdd/);
  assert.match(fire.log, /Active stage bindings/, 'the skill of the team is found in this layout');
  assert.equal(check('build'), '');
});

test('files outside the declared write set are listed for each subagent', () => {
  const pre = () => fire('harness:pre:subagent-scope-check', { tool_name: 'Agent', tool_input: {} });
  const post = () => fire('harness:post:subagent-scope-check', { tool_name: 'Agent', tool_input: {}, tool_response: {} });
  pre();
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'src', 'change.js'), '1');
  fs.writeFileSync(path.join(repo, 'stray.js'), '1');
  git('add', '-A');
  const said = post();
  assert.match(said, /outside: .*stray\.js/);
  assert.ok(!said.includes('change.js'), 'a file of the write set is not named');
  assert.equal(post(), '', 'nothing new, nothing said');
});

test('text at the end of a subagent never goes to stdout on Claude Code, where it sends the subagent back to work', () => {
  const atStop = (hooks.SubagentStop || []).flatMap(group => group.hooks).map(hook => hook.command);
  assert.equal(atStop.length, 1);
  assert.ok(atStop[0].includes(CODEX ? 'codex-subagent-stop.js' : 'subagent-scope-check.js'), 'Codex only shows the user a message there');
});

// Order and fields from a live trace (2026-12-30, macOS, Claude Code 2.1.358): the Agent tool returns at once.
if (!CODEX) test('a subagent is compared when it ends, and the main session hears each file once', () => {
  const agent = { tool_name: 'Agent', tool_input: {} };
  const bash = { tool_name: 'Bash', tool_input: { command: 'ls' } };
  const notification = { prompt: '<task-notification>\n</task-notification>' };
  const hear = (event, extra) => {
    const { stdout } = spawnSync(process.execPath, [path.join(ROOT, 'hooks/scripts/experience-deliver.js')],
      { cwd: repo, encoding: 'utf8', input: JSON.stringify({ session_id: session, cwd: repo, hook_event_name: event, ...extra }) });
    if (!stdout) return '';
    const said = JSON.parse(stdout).hookSpecificOutput;
    assert.equal(said.hookEventName, event);
    return said.additionalContext;
  };
  const [, script, rest] = /\}\/([^"]+)"(.*)$/.exec(hooks.SubagentStop[0].hooks[0].command);
  const stop = agent_id => assert.equal(spawnSync(process.execPath, [path.join(ROOT, script), ...rest.trim().split(/\s+/)],
    { cwd: repo, encoding: 'utf8', input: JSON.stringify({ session_id: session, cwd: repo, hook_event_name: 'SubagentStop', agent_id }) }).stdout, '', 'nothing for the subagent');
  const state = path.join(getSessionDir(repo, session), 'subagent-scope-state.json');
  const write = name => fs.writeFileSync(path.join(repo, name), '1');

  fire('harness:pre:subagent-scope-check', agent);
  assert.equal(fire('harness:post:subagent-scope-check', { ...agent, tool_response: { isAsync: true, status: 'async_launched' } }), '');
  const before = fs.readFileSync(state);
  write('late.js');
  stop('a1');
  assert.ok(!hear('PreToolUse', { ...bash, agent_id: 'a2' }).includes('late.js'), 'another subagent does not take it');
  assert.match(hear('UserPromptSubmit', notification), /outside: .*late\.js/);
  // The next one had read the snapshot before the first one moved it on.
  fs.writeFileSync(state, before);
  write('later.js');
  stop('a3');
  const second = hear('PreToolUse', bash);
  assert.match(second, /outside: .*later\.js/);
  assert.ok(!second.includes('late.js'), 'told already');
  assert.ok(!hear('PreToolUse', bash).includes('later.js'), 'once');
  // A snapshot that was written again in between, with another time, changes nothing.
  fs.writeFileSync(state, JSON.stringify({ ...JSON.parse(before), startedAt: '2020-01-01T00:00:00.000Z' }));
  stop('a5');
  assert.ok(!hear('PreToolUse', bash).includes('late'), 'told already');

  // A subagent that started another one does not take the text from the main session.
  write('nested.js');
  stop('child');
  assert.equal(fire('harness:post:subagent-scope-check', { ...agent, agent_id: 'parent', tool_response: { status: 'completed' } }), '');
  assert.match(hear('UserPromptSubmit', notification), /outside: .*nested\.js/);

  // In the foreground the subagent ends before its tool call returns, and the answer of that call carries the text.
  write('front.js');
  stop('a4');
  assert.match(fire('harness:post:subagent-scope-check', { ...agent, tool_response: { status: 'completed' } }), /outside: .*front\.js/);
  assert.ok(!hear('PreToolUse', bash).includes('front.js'), 'once');
});

if (!CODEX) test('the same holds for the package of Codex', () => {
  const r = spawnSync(process.execPath, [__filename], { env: { ...process.env, REMINDERS_HOST: 'codex', NODE_TEST_CONTEXT: '' }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /pass 4/);
});

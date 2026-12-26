#!/usr/bin/env node
// Refs #647
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const { getWorkspaceKey } = require('../scripts/lib/workspace');

const ROOT = path.resolve(__dirname, '..');
const HOOKS = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks/hooks.json'), 'utf8')).hooks;
const ID = 'harness:pre:dispatch-remind';
const ADAPTER = path.join(ROOT, 'hooks/scripts/dispatch-remind.js');
const SKILL_DIR = path.join(ROOT, 'skills/workflow/harness-everything');
const DISPATCH = path.join(SKILL_DIR, 'scripts/worker-dispatch.js');
const REFERENCE = path.join(SKILL_DIR, 'references/agent-dispatch.md');
const SECRET_PROMPT = 'SECRET-PROMPT-647';
const WORKFLOW_ID = 'harness:pre:workflow-remind';
const LEDGER_ID = 'harness:pre:experience-deliver';
const FIXTURE_TMP = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), '647-dispatch-parity-')));
const FIXTURE_STATE_HOME = path.join(FIXTURE_TMP, 'state-home');
const E3_FILE = fs.readdirSync(path.join(ROOT, '.agents/harness-everything/errors'))
  .find(file => /^E-0003-[a-z0-9-]+\.md$/.test(file));

test.after(() => fs.rmSync(FIXTURE_TMP, { recursive: true, force: true }));

function registration() {
  const entries = HOOKS.PreToolUse.filter(entry => entry.id === ID);
  assert.equal(entries.length, 1, `PreToolUse registers exactly one ${ID} hook`);
  return entries[0];
}

function runEntry(entry, input) {
  const command = entry.hooks[0].command.replace(/\$\{CLAUDE_PLUGIN_ROOT\}/g, ROOT);
  const target = command.match(/^node\s+"([^"]+)"$/);
  assert.ok(target, `${ID} resolves to a direct Node hook command: ${entry.hooks[0].command}`);
  assert.equal(path.resolve(target[1]), path.resolve(ADAPTER), `${ID} resolves its registered adapter path`);
  return spawnSync(process.execPath, [target[1]], {
    cwd: ROOT,
    input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8'
  });
}

function run(input) {
  return runEntry(registration(), input);
}

function fixtureWorkspace(name) {
  const workspace = path.join(FIXTURE_TMP, name);
  const sessionId = `dispatch-parity-${name}`;
  fs.mkdirSync(path.join(workspace, '.git'), { recursive: true });
  const ledger = path.join(workspace, '.agents/harness-everything/errors');
  fs.mkdirSync(ledger, { recursive: true });
  fs.copyFileSync(path.join(ROOT, '.agents/harness-everything/errors', E3_FILE), path.join(ledger, E3_FILE));
  const synced = spawnSync(process.execPath, [path.join(ROOT, 'scripts/experience-index-sync.js'), '--root', workspace], {
    cwd: ROOT, encoding: 'utf8', env: { ...process.env, HARNESS_STATE_HOME: FIXTURE_STATE_HOME, HARNESS_HOME: path.join(FIXTURE_STATE_HOME, 'harness-home') }
  });
  assert.equal(synced.status, 0, synced.stderr || synced.stdout);

  const sessionDir = path.join(FIXTURE_STATE_HOME, 'workspaces', getWorkspaceKey(workspace),
    'state', 'sessions', sessionId);
  fs.mkdirSync(sessionDir, { recursive: true });
  fs.writeFileSync(path.join(sessionDir, 'workflow-run.json'), JSON.stringify({
    schemaVersion: 1,
    sessionId,
    workflowId: 'workflow-dispatch-parity-647',
    state: 'blocked',
    strategy: 'solo-iterate',
    tier: 'tier2',
    revision: 0,
    workflowPlan: { strategy: 'solo-iterate', tier: 'tier2' }
  }), 'utf8');
  return { workspace, sessionId, stateHome: FIXTURE_STATE_HOME };
}

function fixtureManifest(entries) {
  return JSON.parse(JSON.stringify({ hooks: { PreToolUse: entries } }));
}

function runManifest(manifest, fixture, command) {
  const input = bash(command, { cwd: fixture.workspace, session_id: fixture.sessionId });
  const entries = manifest.hooks.PreToolUse.filter(entry =>
    entry.matcher.split('|').includes('Bash') && [WORKFLOW_ID, LEDGER_ID, ID].includes(entry.id));
  return entries.map(entry => {
    const definition = entry.hooks[0];
    const resolved = definition.command.replaceAll('${CLAUDE_PLUGIN_ROOT}', ROOT);
    const match = /^node "([^"]+)"((?: --\w+)*)$/.exec(resolved);
    assert.ok(match, `${entry.id} is a direct Node hook: ${resolved}`);
    const result = spawnSync(process.execPath, [match[1], ...match[2].split(' ').filter(Boolean)], {
      cwd: fixture.workspace,
      input: JSON.stringify(input),
      encoding: 'utf8',
      timeout: 10000,
      env: { ...process.env, CLAUDE_PLUGIN_ROOT: ROOT, HARNESS_STATE_HOME: fixture.stateHome, HARNESS_HOME: path.join(fixture.stateHome, 'harness-home') }
    });
    assert.ifError(result.error);
    return { id: entry.id, status: result.status, stdout: result.stdout, stderr: result.stderr };
  });
}

function hookResult(results, id, leg) {
  const result = results.find(item => item.id === id);
  assert.ok(result, `H4 requires ${id} to be invoked in the ${leg} manifest leg`);
  return result;
}

function assertExistingHookParity(withReminder, withoutReminder) {
  for (const id of [WORKFLOW_ID, LEDGER_ID]) {
    assert.deepEqual(
      hookResult(withReminder, id, 'reminder-enabled'),
      hookResult(withoutReminder, id, 'reminder-absent'),
      `${id} has identical exit status, stdout, and stderr in both manifest legs`
    );
  }
}

function assertWorkflowWarning(result) {
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /\[Workflow Reminder\] Workflow is marked BLOCKED/);
}

function assertLedgerLesson(result) {
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  const output = JSON.parse(result.stdout);
  assert.equal(output.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.match(output.hookSpecificOutput.additionalContext, /A commit is rejected locally by commitlint/);
  assert.match(output.hookSpecificOutput.additionalContext, /Consider a fresh look/);
  assert.doesNotMatch(JSON.stringify(output), /permissionDecision|updatedInput|"decision"|"continue"/);
}

function bash(command, overrides = {}) {
  return {
    hook_event_name: 'PreToolUse',
    tool_name: 'Bash',
    tool_input: { command },
    cwd: ROOT,
    session_id: 'dispatch-reminder-647',
    ...overrides
  };
}

function contextOf(result) {
  assert.equal(result.status, 0, result.stderr || 'advisory hook exits successfully');
  assert.equal(result.stderr, '', 'advisory hook stays silent on stderr');
  assert.ok(result.stdout.trim(), 'advisory context is emitted');
  const output = JSON.parse(result.stdout);
  assert.deepEqual(Object.keys(output), ['hookSpecificOutput']);
  assert.deepEqual(Object.keys(output.hookSpecificOutput), ['hookEventName', 'additionalContext']);
  assert.equal(output.hookSpecificOutput.hookEventName, 'PreToolUse');
  return output.hookSpecificOutput.additionalContext;
}

function assertSilent(result) {
  assert.equal(result.status, 0, result.stderr || 'fail-open advisory hook exits successfully');
  assert.equal(result.stdout, '', 'no advisory context is emitted');
  assert.equal(result.stderr, '', 'fail-open handling stays silent');
}

function assertAdvisesRunner(command, runner) {
  const text = contextOf(run(bash(command)));
  assert.ok(text.includes(`explain ${runner}`), `advice names explain ${runner}: ${text}`);
  assert.ok(text.includes(DISPATCH), 'advice names the installed worker-dispatch.js path');
  assert.ok(text.includes(REFERENCE), 'advice names the installed reference');
  assert.ok(fs.existsSync(DISPATCH), 'the named worker-dispatch.js exists on disk');
  assert.ok(fs.existsSync(REFERENCE), 'the named reference exists on disk');
  assert.ok(!text.includes(SECRET_PROMPT), 'advice never echoes the launched prompt');
  assert.ok(text.length < 1024, 'advice stays bounded');
  return text;
}

function assertAdvisesClaude(command) {
  const text = contextOf(run(bash(command)));
  assert.ok(text.includes('no Claude dispatcher profile'), `claude advice states the missing profile: ${text}`);
  assert.ok(text.includes(REFERENCE), 'claude advice names the installed reference');
  assert.ok(!text.includes(SECRET_PROMPT), 'claude advice never echoes the prompt');
  return text;
}

test('registers one Bash-only PreToolUse advisory hook and keeps the existing Bash carriers', () => {
  const entry = registration();
  assert.equal(entry.matcher, 'Bash', 'the advisory hook matches Bash only');
  assert.deepEqual(entry.hooks, [{
    type: 'command',
    command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/scripts/dispatch-remind.js"'
  }]);
  assert.ok(HOOKS.PreToolUse.some(item => item.id === 'harness:pre:workflow-remind'),
    'the existing workflow gate registration is unchanged');
  assert.ok(HOOKS.PreToolUse.some(item => item.id === 'harness:pre:experience-deliver' && item.matcher === 'Bash|PowerShell|Edit|Write'),
    'the existing experience-deliver Bash and PowerShell carrier is registered');
});

test('an absent Bash manifest entry contributes no advice and preserves both existing hooks on fixture dispatch', () => {
  const withoutReminder = HOOKS.PreToolUse.filter(item => item.id !== ID);
  const baselineIds = withoutReminder.map(item => item.id);
  const withReminder = [...withoutReminder, registration()];
  const noReminderManifest = fixtureManifest(withoutReminder);
  const reminderManifest = fixtureManifest(withReminder);
  const launch = `codex exec "${SECRET_PROMPT}"`;
  const launchAbsent = runManifest(noReminderManifest, fixtureWorkspace('launch-absent'), launch);
  const launchEnabled = runManifest(reminderManifest, fixtureWorkspace('launch-enabled'), launch);
  assert.equal(launchAbsent.some(item => item.id === ID), false, 'missing entry schedules no reminder hook');
  assertExistingHookParity(launchEnabled, launchAbsent);
  assertWorkflowWarning(hookResult(launchEnabled, WORKFLOW_ID, 'reminder-enabled'));
  assertWorkflowWarning(hookResult(launchAbsent, WORKFLOW_ID, 'reminder-absent'));
  assertSilent(hookResult(launchEnabled, LEDGER_ID, 'reminder-enabled'));
  assertSilent(hookResult(launchAbsent, LEDGER_ID, 'reminder-absent'));
  assert.equal(contextOf(hookResult(launchEnabled, ID, 'reminder-enabled')).includes('explain codex'), true,
    'the manifest entry contributes the existing bounded advice');

  const commit = 'git commit -m "Bad Subject"';
  const ledgerAbsent = runManifest(noReminderManifest, fixtureWorkspace('ledger-absent'), commit);
  const ledgerEnabled = runManifest(reminderManifest, fixtureWorkspace('ledger-enabled'), commit);
  assertExistingHookParity(ledgerEnabled, ledgerAbsent);
  assertWorkflowWarning(hookResult(ledgerEnabled, WORKFLOW_ID, 'reminder-enabled'));
  assertWorkflowWarning(hookResult(ledgerAbsent, WORKFLOW_ID, 'reminder-absent'));
  assertLedgerLesson(hookResult(ledgerEnabled, LEDGER_ID, 'reminder-enabled'));
  assertLedgerLesson(hookResult(ledgerAbsent, LEDGER_ID, 'reminder-absent'));
  assertSilent(hookResult(ledgerEnabled, ID, 'reminder-enabled'));

  const droppedNeighbor = fixtureManifest(withReminder.filter(item => item.id !== WORKFLOW_ID));
  const negativeEnabled = runManifest(droppedNeighbor, fixtureWorkspace('negative-enabled'), launch);
  const negativeAbsent = runManifest(noReminderManifest, fixtureWorkspace('negative-absent'), launch);
  let negativeQuote = '';
  assert.throws(() => assertExistingHookParity(negativeEnabled, negativeAbsent), error => {
    negativeQuote = error.message;
    return /H4 requires harness:pre:workflow-remind to be invoked in the reminder-enabled manifest leg/.test(error.message);
  });
  console.log(`NEGATIVE CONTROL failed as expected: "${negativeQuote}"`);
  const restoredEnabled = runManifest(reminderManifest, fixtureWorkspace('restored-enabled'), launch);
  const restoredAbsent = runManifest(noReminderManifest, fixtureWorkspace('restored-absent'), launch);
  assertExistingHookParity(restoredEnabled, restoredAbsent);
  console.log('NEGATIVE CONTROL restored: workflow-remind and experience-deliver parity passes.');

  assert.deepEqual(withoutReminder.map(item => item.id), baselineIds,
    'removing the reminder entry leaves every other hook unchanged');
  assert.ok(withoutReminder.some(item => item.id === 'harness:pre:workflow-remind'));
  assert.ok(withoutReminder.some(item => item.id === 'harness:pre:experience-deliver' && item.matcher === 'Bash|PowerShell|Edit|Write'));
});

test('raw one-shot launches of codex, opencode and agy advise once with the supported explain path', () => {
  assertAdvisesRunner(`codex exec "${SECRET_PROMPT}"`, 'codex');
  assertAdvisesRunner(`opencode run "${SECRET_PROMPT}"`, 'opencode');
  assertAdvisesRunner(`agy -p "${SECRET_PROMPT}"`, 'agy');
});

test('quoted executable paths route like the bare command and claude -p / --print name the missing profile', () => {
  assertAdvisesRunner(`"/path with spaces/codex" exec "${SECRET_PROMPT}"`, 'codex');
  assertAdvisesRunner(`"C:\\Program Files\\codex.exe" exec "${SECRET_PROMPT}"`, 'codex');
  assertAdvisesClaude(`claude -p "${SECRET_PROMPT}"`);
  assertAdvisesClaude(`claude --print "${SECRET_PROMPT}"`);
});

test('already using worker-dispatch.js is silent, with a positive control on the same run', () => {
  assertSilent(run(bash(`node "/installed path/scripts/worker-dispatch.js" --runner codex --packet packet.md`)));
  assertSilent(run(bash(`node "${DISPATCH}" explain codex`)));
  assertSilent(run(bash(`node "${DISPATCH}" lint --runner codex --packet packet.md`)));
  assertAdvisesRunner(`codex exec "${SECRET_PROMPT}"`, 'codex');
});

test('non-launch commands and quoted data are silent, with a positive control', () => {
  assertSilent(run(bash('codex --version')));
  assertSilent(run(bash('claude --help')));
  assertSilent(run(bash(`git commit -m "codex exec ${SECRET_PROMPT}"`)));
  assertSilent(run(bash(`echo 'opencode run ${SECRET_PROMPT}'`)));
  assertAdvisesRunner(`codex exec "${SECRET_PROMPT}"`, 'codex');
});

test('wrappers, compound lists, substitutions and malformed commands are silent limits', () => {
  assertSilent(run(bash(`env CODEX_HOME=x codex exec "${SECRET_PROMPT}"`)));
  assertSilent(run(bash(`timeout 60 codex exec "${SECRET_PROMPT}"`)));
  assertSilent(run(bash(`codex exec "${SECRET_PROMPT}" | tee log.txt`)));
  assertSilent(run(bash(`echo start; codex exec "${SECRET_PROMPT}"`)));
  assertSilent(run(bash(`codex exec "$(cat packet.md)" "${SECRET_PROMPT}"`)));
  assertSilent(run(bash(`codex exec "\`cat packet.md\`" "${SECRET_PROMPT}"`)));
  assertSilent(run(bash(`codex exec "${SECRET_PROMPT}`)));
  assertSilent(run(bash(`opencode run 'unterminated ${SECRET_PROMPT}`)));
  assertSilent(run(bash('')));
  assertSilent(run(bash(`codex exec "${'x'.repeat(5000)}${SECRET_PROMPT}"`)));
  assertAdvisesRunner(`codex exec "${SECRET_PROMPT}"`, 'codex');
});

test('direct runner launches with simple trailing redirects advise once', () => {
  const witness = assertAdvisesRunner(`codex exec "${SECRET_PROMPT}" < /dev/null > log 2>&1`, 'codex');
  assert.equal(witness.split('\n').length, 3, 'the exact closed-stdin redirected launch emits one bounded context');
  assertAdvisesRunner(`codex exec "${SECRET_PROMPT}" <file`, 'codex');
  assertAdvisesRunner(`codex exec "${SECRET_PROMPT}" >>"log with spaces"`, 'codex');
  assertAdvisesRunner(`codex exec "${SECRET_PROMPT}" 2>err`, 'codex');
  assertAdvisesRunner(`codex exec "${SECRET_PROMPT}" 2>&1`, 'codex');
  assertAdvisesRunner(`codex exec "${SECRET_PROMPT}" > "log with spaces"`, 'codex');
});

test('redirect-looking argument text and redirected dispatcher commands stay silent', () => {
  assertAdvisesRunner(`codex exec "literal > log ${SECRET_PROMPT}"`, 'codex');
  assertSilent(run(bash(`codex exec "${SECRET_PROMPT}" >`)));
  assertSilent(run(bash(`codex exec "${SECRET_PROMPT}" <`)));
  assertSilent(run(bash(`codex exec "${SECRET_PROMPT}" 2>`)));
  assertSilent(run(bash(`codex exec "${SECRET_PROMPT}" 2>&`)));
  assertSilent(run(bash(`codex exec "${SECRET_PROMPT}" && tee log`)));
  assertSilent(run(bash(`codex exec "${SECRET_PROMPT}" &`)));
  assertSilent(run(bash(`codex exec "${SECRET_PROMPT}" <<EOF`)));
  assertSilent(run(bash(`codex exec "${SECRET_PROMPT}" <<<text`)));
  assertSilent(run(bash(`codex exec "${SECRET_PROMPT}" >|log`)));
  assertSilent(run(bash(`codex exec "${SECRET_PROMPT}" <>file`)));
  assertSilent(run(bash(`codex exec "${SECRET_PROMPT}" <&0`)));
  assertSilent(run(bash(`codex exec "${SECRET_PROMPT}" >&1`)));
  assertSilent(run(bash(`node "${DISPATCH}" --runner codex --packet packet.md > log 2>&1`)));
  assertAdvisesRunner(`codex exec "${SECRET_PROMPT}" < /dev/null > log 2>&1`, 'codex');
});

test('non-Bash tools, non-PreToolUse events, missing input, oversized and malformed payloads are silent', () => {
  const command = `codex exec "${SECRET_PROMPT}"`;
  assertSilent(run(bash(command, { tool_name: 'Write' })));
  assertSilent(run(bash(command, { hook_event_name: 'PostToolUse' })));
  assertSilent(run({ ...bash(command), tool_input: undefined }));
  assertSilent(run(bash(command, { padding: 'x'.repeat(65_536) })));
  assertSilent(run('{"hook_event_name":'));
  assertAdvisesRunner(command, 'codex');
});

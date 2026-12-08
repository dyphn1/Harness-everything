#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const HOOKS = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks/hooks.json'), 'utf8')).hooks;
const ID = 'harness:pre:dispatch-reminder';
const ADAPTER = path.join(ROOT, 'hooks/scripts/dispatch-reminder.js');
const SKILL_DIR = path.join(ROOT, 'skills/workflow/harness-everything');
const DISPATCH = path.join(SKILL_DIR, 'scripts/dispatch.js');
const REFERENCE = path.join(SKILL_DIR, 'references/agent-dispatch.md');
const SECRET_PROMPT = 'SECRET-PROMPT-647';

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
  assert.ok(text.includes(DISPATCH), 'advice names the installed dispatch.js path');
  assert.ok(text.includes(REFERENCE), 'advice names the installed reference');
  assert.ok(fs.existsSync(DISPATCH), 'the named dispatch.js exists on disk');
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
    command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/scripts/dispatch-reminder.js"'
  }]);
  assert.ok(HOOKS.PreToolUse.some(item => item.id === 'harness:pre:workflow-gate'),
    'the existing workflow gate registration is unchanged');
  assert.ok(HOOKS.PreToolUse.some(item => item.id === 'harness:pre:ledger-lesson' && item.matcher === 'Bash'),
    'the existing ledger-lesson Bash carrier is unchanged');
});

test('an absent Bash manifest entry contributes no advice and leaves existing hooks intact', () => {
  const withoutReminder = HOOKS.PreToolUse.filter(item => item.id !== ID);
  const baselineIds = withoutReminder.map(item => item.id);
  const launch = bash(`codex exec "${SECRET_PROMPT}"`);
  const runManifest = entries => {
    const entry = entries.find(item => item.id === ID && item.matcher === 'Bash');
    return entry ? [runEntry(entry, launch)] : [];
  };

  assert.equal(runManifest(withoutReminder).length, 0, 'missing entry schedules no reminder hook');
  const withReminder = [...withoutReminder, registration()];
  assert.equal(contextOf(runManifest(withReminder)[0]).includes('explain codex'), true,
    'the manifest entry contributes the existing bounded advice');
  assert.deepEqual(withoutReminder.map(item => item.id), baselineIds,
    'removing the reminder entry leaves every other hook unchanged');
  assert.ok(withoutReminder.some(item => item.id === 'harness:pre:workflow-gate'));
  assert.ok(withoutReminder.some(item => item.id === 'harness:pre:ledger-lesson' && item.matcher === 'Bash'));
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

test('already using dispatch.js is silent, with a positive control on the same run', () => {
  assertSilent(run(bash(`node "/installed path/scripts/dispatch.js" --runner codex --packet packet.md`)));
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

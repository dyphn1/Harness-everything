#!/usr/bin/env node
'use strict';
// The audit record of the gate says who runs a call, and no decision depends on it (#796).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const COMMAND = 'git push --force origin main';

// Runs a hook as its host does; the command is only classified. Returns the answer and the one audit record.
function gate(t, script, input, role) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-role-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const env = { ...process.env, HOME: dir, USERPROFILE: dir, HARNESS_HOME: path.join(dir, 'home'), HARNESS_STATE_HOME: path.join(dir, 'state') };
  delete env.HARNESS_ROLE;
  if (role) env.HARNESS_ROLE = role;
  const run = spawnSync(process.execPath, [path.join(ROOT, 'hooks', 'scripts', script)], { cwd: dir, env, encoding: 'utf8', input: JSON.stringify({ ...input, cwd: dir }) });
  const records = fs.readdirSync(dir, { recursive: true }).filter(name => name.endsWith('.json')).map(name => fs.readFileSync(path.join(dir, name), 'utf8')).filter(text => text.includes('"matchedRule"'));
  assert.equal(records.length, 1, run.stderr);
  return { answer: [run.status, run.stdout, run.stderr], text: records[0], record: JSON.parse(records[0]) };
}
const shell = { hook_event_name: 'PreToolUse', session_id: 's', tool_name: 'Bash', tool_use_id: 'u', tool_input: { command: COMMAND } };
const agy = { hookEventName: 'PreToolUse', conversationId: 'one', rootConversationId: 'one', toolCall: { name: 'run_command', args: { CommandLine: COMMAND } } };
const HOSTS = [
  ['claude', 'action-gate.js', { ...shell, transcript_path: '/x/.claude/projects/p/s.jsonl' }],
  ['codex', 'codex-action-gate.js', { ...shell, turn_id: 't', model: 'm' }],
  ['agy', 'antigravity-tool-guard.js', agy],
];

for (const [host, script, input] of HOSTS) {
  test(`${host}: a launched worker is recorded and gets the same answer`, (t) => {
    const person = gate(t, script, input);
    const worker = gate(t, script, input, 'worker');
    assert.deepEqual([person.record.role, person.record.roleSignal], [null, null]);
    assert.deepEqual([worker.record.role, worker.record.roleSignal], ['worker', 'HARNESS_ROLE']);
    assert.deepEqual(worker.answer, person.answer);
    assert.equal(gate(t, script, input, 'boss').record.role, null, 'another value is no signal');
  });
}

test('a Claude Code subagent is a worker, and agent_type alone is not', (t) => {
  const [, script, input] = HOSTS[0];
  assert.deepEqual([gate(t, script, { ...input, agent_id: 'a1', agent_type: 'x' }).record].map(r => [r.role, r.roleSignal]), [['worker', 'agent_id']]);
  assert.equal(gate(t, script, { ...input, agent_type: 'x' }).record.role, null);
});

test('the record names the input fields of the host and keeps no value', (t) => {
  const { record, text } = gate(t, HOSTS[2][1], { ...agy, conversationId: 'SECRETVALUE' });
  assert.deepEqual(record.inputKeys, ['conversationId', 'cwd', 'hookEventName', 'rootConversationId', 'toolCall']);
  assert.equal(record.isRootConversation, false);
  assert.doesNotMatch(text.replace(/"(?:sessionId|session)": .*/g, ''), /SECRETVALUE/);
  assert.equal(gate(t, HOSTS[2][1], agy).record.isRootConversation, true);
});

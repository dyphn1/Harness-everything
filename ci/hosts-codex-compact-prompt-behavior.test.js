// Refs #704
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-codex-compact-'));
const env = { ...process.env, HARNESS_STATE_HOME: path.join(temp, 'state'), HARNESS_CODEX_PROFILE: 'compact' };
const repo = path.join(temp, 'repo');
fs.mkdirSync(repo);
spawnSync('git', ['init', '-q', repo]);
function hook(layout, script, payload, args = [], overrides = {}) {
  const result = spawnSync(process.execPath, [path.join(layout, 'hooks/scripts', script), ...args], {
    cwd: repo, env: { ...env, HARNESS_ROLE: '', ...overrides }, input: JSON.stringify({ cwd: repo, ...payload }), encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim() ? JSON.parse(result.stdout) : {};
}
function fixture(layout, session) {
  const id = { session_id: session, turn_id: 'turn-1' };
  const user = { ...id, hook_event_name: 'UserPromptSubmit', prompt: 'Fix the bug in index.js and run the tests. Keep the tests unchanged.' };
  const stop = { ...id, hook_event_name: 'Stop', stop_hook_active: false };
  const context = hook(layout, 'codex-prompt-route.js', user).hookSpecificOutput.additionalContext;
  assert.match(context, /Harness compact execution/);
  assert.ok(context.length < 1800, 'compact injection must stay small');
  assert.doesNotMatch(context, /Record plan:|WORKFLOW SEMANTIC CONTRACT/);
  assert.equal(hook(layout, 'workflow-stop-gate.js', stop, ['--codex']).decision, 'block', 'no observed objective evidence must request continuation');
  assert.deepEqual(hook(layout, 'workflow-stop-gate.js', { ...stop, stop_hook_active: true }, ['--codex']), {});
  assert.deepEqual(hook(layout, 'workflow-stop-gate.js', { ...stop, last_assistant_message: 'Report.\nSTATUS: DONE' }, ['--codex']), {}, 'a finished report is not replaced by an answer (#789)');
  assert.deepEqual(hook(layout, 'workflow-stop-gate.js', { ...stop, turn_id: 'different-turn' }, ['--codex']), {});
  assert.deepEqual(hook(layout, 'workflow-stop-gate.js', { ...stop, stop_hook_active: undefined }, ['--codex']), {});
  hook(layout, 'session-state-save.js', { ...id, hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'npm test' }, tool_response: { exit_code: 0 } }, ['--codex']);
  assert.equal(hook(layout, 'workflow-stop-gate.js', stop, ['--codex']).decision, 'block', 'passing a check alone cannot establish a requested edit');
  fs.writeFileSync(path.join(repo, session + '-edit.js'), 'module.exports = 1;\n');
  hook(layout, 'session-state-save.js', { ...id, hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'npm test' }, tool_response: { exit_code: 0 } }, ['--codex']);
  assert.deepEqual(hook(layout, 'workflow-stop-gate.js', stop, ['--codex']), {}, 'observed edit and verification permit completion');
  hook(layout, 'session-state-save.js', { ...id, hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'npm test' }, tool_response: { exit_code: 1 } }, ['--codex']);
  assert.equal(hook(layout, 'workflow-stop-gate.js', stop, ['--codex']).decision, 'block', 'failed verification must not complete');
  // The CLI may expose structured completion only in its host transcript.
  const traceId = { ...id, session_id: session + '-transcript' };
  hook(layout, 'codex-prompt-route.js', { ...user, ...traceId });
  const transcript = path.join(temp, session + '-transcript.jsonl');
  const traceStop = { ...stop, ...traceId, transcript_path: transcript };
  function event(item, turn = id.turn_id) {
    return JSON.stringify({ type: 'event_msg', payload: { type: 'item_completed', thread_id: traceId.session_id, turn_id: turn, completed_at_ms: Date.now(), item } }) + '\n';
  }
  const verification = { type: 'CommandExecution', status: 'completed', command: ['/bin/zsh', '-lc', 'npm test'], cwd: repo, exit_code: 0 };
  fs.writeFileSync(transcript, event(verification, 'old-turn'));
  assert.equal(hook(layout, 'workflow-stop-gate.js', traceStop, ['--codex']).decision, 'block');
  fs.appendFileSync(transcript, event({ ...verification, exit_code: 1 }));
  assert.equal(hook(layout, 'workflow-stop-gate.js', traceStop, ['--codex']).decision, 'block');
  fs.appendFileSync(transcript, event(verification));
  assert.equal(hook(layout, 'workflow-stop-gate.js', traceStop, ['--codex']).decision, 'block');
  fs.writeFileSync(path.join(repo, session + '-transcript-edit.js'), 'module.exports = 2;\n');
  fs.appendFileSync(transcript, event(verification));
  assert.deepEqual(hook(layout, 'workflow-stop-gate.js', traceStop, ['--codex']), {}, 'host transcript zero exit is sufficient');
  fs.appendFileSync(transcript, event({ ...verification, command: ['/bin/zsh', '-lc', 'git grep -q x -- a.js'] }));
  assert.deepEqual(hook(layout, 'workflow-stop-gate.js', traceStop, ['--codex']), {}, 'a later command does not undo a check that passed');
  fs.appendFileSync(transcript, event({ type: 'FileChange', status: 'completed' }));
  assert.equal(hook(layout, 'workflow-stop-gate.js', traceStop, ['--codex']).decision, 'block', 'a later edit invalidates transcript evidence');

  const windowsTraceId = { ...id, session_id: session + '-powershell-transcript' };
  hook(layout, 'codex-prompt-route.js', { ...user, ...windowsTraceId });
  const windowsTranscript = path.join(temp, session + '-powershell-transcript.jsonl');
  const windowsTraceStop = { ...stop, ...windowsTraceId, transcript_path: windowsTranscript };
  fs.writeFileSync(path.join(repo, session + '-powershell-edit.js'), 'module.exports = 3;\n');
  const windowsEvent = item => event(item, id.turn_id).replaceAll(traceId.session_id, windowsTraceId.session_id);
  fs.writeFileSync(windowsTranscript, windowsEvent({ type: 'FileChange', status: 'completed' }) + windowsEvent({
    ...verification,
    command: ['C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', '-NoProfile', '-Command', 'git status'],
  }));
  assert.equal(hook(layout, 'workflow-stop-gate.js', windowsTraceStop, ['--codex']).decision, 'block', 'PowerShell command after edit preserves the unchecked state');
  fs.appendFileSync(windowsTranscript, windowsEvent({
    ...verification,
    command: ['C:\\Program Files\\PowerShell\\7\\pwsh.exe', '-NoLogo', '-c', 'npm test'],
  }));
  const { compactTurn, transcriptVerified } = require('../hooks/scripts/lib/codex-compact');
  const oldStateHome = process.env.HARNESS_STATE_HOME;
  process.env.HARNESS_STATE_HOME = env.HARNESS_STATE_HOME;
  const windowsContext = require('../hooks/scripts/lib/workflow-runtime').loadWorkflow(windowsTraceStop);
  if (oldStateHome === undefined) delete process.env.HARNESS_STATE_HOME;
  else process.env.HARNESS_STATE_HOME = oldStateHome;
  assert.equal(transcriptVerified(windowsContext, { transcript_path: windowsTranscript }, compactTurn(windowsContext, windowsTraceStop)), true, 'successful PowerShell verification counts after an edit');
  const testOnly = hook(layout, 'codex-prompt-route.js', { ...user, session_id: session + '-test-only', prompt: 'Run the test suite and report failures.' }).hookSpecificOutput.additionalContext;
  assert.match(testOnly, /WORKFLOW SEMANTIC CONTRACT/);
  const full = hook(layout, 'codex-prompt-route.js', { ...user, session_id: session + '-full' }, [], { HARNESS_CODEX_PROFILE: '' }).hookSpecificOutput.additionalContext;
  assert.match(full, /WORKFLOW SEMANTIC CONTRACT/);
  const fullStop = hook(layout, 'workflow-stop-gate.js', { ...stop, session_id: session + '-full' }, ['--codex']);
  assert.match(fullStop.systemMessage, /unresolved workflow evidence/);
  assert.equal(fullStop.decision, undefined, 'full profile keeps reminder-only workflow completion');
  const retained = hook(layout, 'codex-prompt-route.js', { ...user, session_id: session + '-full' }).hookSpecificOutput.additionalContext;
  assert.match(retained, /Same stage.*suggested and not started/);
  const complex = hook(layout, 'codex-prompt-route.js', { ...user, session_id: session + '-major', prompt: 'Build a large feature with multiple modules and integrate it.' }).hookSpecificOutput.additionalContext;
  assert.match(complex, /WORKFLOW SEMANTIC CONTRACT/);
  const read = hook(layout, 'codex-prompt-route.js', { ...user, session_id: session + '-read', prompt: 'Explain how this function works.' }).hookSpecificOutput.additionalContext;
  assert.doesNotMatch(read, /Harness compact execution/);
  assert.deepEqual(hook(layout, 'workflow-stop-gate.js', { ...stop, session_id: session + '-read' }, ['--codex']), {});
}
try {
  fixture(root, 'source');
  fixture(path.join(root, 'plugins/harness-everything'), 'package');
  const hooks = require('../plugins/harness-everything/hooks/hooks.json').hooks.Stop;
  assert.ok(hooks.flatMap(group => group.hooks).some(entry => entry.command.includes('workflow-stop-gate.js\" --codex') && entry.commandWindows.includes('workflow-stop-gate.js\" --codex')));
  console.log('PASS compact Codex routing, bounded Stop and objective evidence');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

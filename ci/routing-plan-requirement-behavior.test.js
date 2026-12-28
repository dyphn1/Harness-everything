#!/usr/bin/env node
'use strict';
// The plan command from the hook text works in every shell, because a requirement needs no JSON.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const CONTROL = path.join(ROOT, 'hooks', 'scripts', 'workflow-control.js');
const TWO = ['--requirement', 'req-1 :: behavior-change :: Fix a::b in C++ :: the case passes', '--requirement', 'req-verify :: verification :: Run the tests :: all pass'];

// A new session with a routed request; `line` is the command that the hook shows.
function session(t) {
  const state = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-req-')));
  t.after(() => fs.rmSync(state, { recursive: true, force: true, maxRetries: 5 }));
  const options = { cwd: ROOT, encoding: 'utf8', env: { ...process.env, HARNESS_STATE_HOME: state, HARNESS_WORKSPACE_ROOT: ROOT, HARNESS_PREDICTOR_MODE: 'off' } };
  const routed = spawnSync(process.execPath, [path.join(ROOT, 'skills/workflow/harness-everything/scripts/prompt-route.js')], {
    ...options, input: JSON.stringify({ session_id: 'req', cwd: ROOT, prompt: 'Fix this checkout bug and add a regression test.' }) });
  const line = routed.stdout.split('\n').find(text => text.includes('Record plan: '));
  assert.ok(line, routed.stderr);
  const plan = (...args) => spawnSync(process.execPath, [CONTROL, 'plan', '--session-id', 'req', ...args, '--strategy', 'solo-iterate', '--evidence', 'x'], options);
  return { options, plan, line: line.split('Record plan: ')[1].trim() };
}
const ids = result => JSON.parse(result.stdout).requirements.map(item => item.id);

test('requirements as plain text are recorded', (t) => {
  const result = session(t).plan(...TWO);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).requirements, [{ id: 'req-1', summary: 'Fix a::b in C++' }, { id: 'req-verify', summary: 'Run the tests' }]);
});

test('a wrong requirement says what is wrong', (t) => {
  const { plan } = session(t);
  assert.match(plan('--requirement', 'req-1 :: verification :: only three').stderr, /needs four parts.*got 3/);
  assert.match(plan('--requirement', 'req-1 :: nonsense :: a :: b').stderr, /unsupported requirement stepType: nonsense; registered step types/);
  assert.match(plan(...TWO, '--requirements-json', '[]').stderr, /not both/);
  assert.match(plan('--requirements-json', '[{id:req-1}]').stderr, /Without JSON: --requirement/);
});

test('the command from the hook text works when it is pasted into a shell', (t) => {
  const shells = process.platform === 'win32'
    ? [['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command']], ['cmd.exe', ['/d', '/s', '/c']]]
    : [['sh', ['-c']]];
  for (const [shell, flags] of shells) {
    const { line, options } = session(t);
    const command = line.replace('<step-type-id>', 'behavior-change');
    const cmd = shell === 'cmd.exe';
    const result = spawnSync(shell, [...flags, cmd ? `"${command}"` : command], { ...options, windowsVerbatimArguments: cmd });
    assert.equal(result.status, 0, `${shell}: ${result.stderr}`);
    assert.deepEqual(ids(result), ['req-1', 'req-verify'], shell);
  }
});

'use strict';
// What a hook process needs before it can work: the input, without the parts of Node that are slow to load.
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hooks-startup-')));
test.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
const env = { ...process.env, HOME: base, USERPROFILE: base, HARNESS_STATE_HOME: path.join(base, 'state'), HARNESS_HOME: path.join(base, '.harness'), CLAUDE_PROJECT_DIR: base, CLAUDE_PLUGIN_ROOT: ROOT, CLAUDECODE: '1' };

const reader = path.join(base, 'reader.js');
fs.writeFileSync(reader, `require(${JSON.stringify(path.join(ROOT, 'hooks/scripts/lib/hook-input'))}).readInput((error, bytes) => console.log(error ? error.code : bytes.toString('utf8').length), Number(process.argv[2]));`);

test('the input is read to its end, from a pipe that comes in parts, a file and nothing', async () => {
  for (const wait of ['0', '5000']) {
    for (const input of ['', 'short', '中'.repeat(100000)]) {
      assert.equal(spawnSync(process.execPath, [reader, wait], { input, encoding: 'utf8' }).stdout, `${input.length}\n`);
      const file = path.join(base, 'input');
      fs.writeFileSync(file, input);
      const fd = fs.openSync(file, 'r');
      assert.equal(spawnSync(process.execPath, [reader, wait], { stdio: [fd, 'pipe', 'pipe'], encoding: 'utf8' }).stdout, `${input.length}\n`);
      fs.closeSync(fd);
    }
    const child = spawn(process.execPath, [reader, wait]);
    let out = '';
    child.stdout.on('data', chunk => { out += chunk; });
    child.stdin.write('one');
    setTimeout(() => child.stdin.end('two'), 300);
    await new Promise(resolve => child.on('close', resolve));
    assert.equal(out, '6\n');
  }
});

test('with a limit, an input that does not end is taken as far as it came', async () => {
  const child = spawn(process.execPath, [reader, '200']);
  child.stdin.write('part');
  const out = await new Promise(resolve => child.stdout.once('data', chunk => resolve(String(chunk))));
  child.stdin.end();
  assert.equal(out, '4\n');
});

test('a command without a finding does not load child_process, and the mask loads no streams either', () => {
  const probe = path.join(base, 'probe.js');
  fs.writeFileSync(probe, `process.on('exit', () => require('fs').writeFileSync(${JSON.stringify(path.join(base, 'loaded'))}, process.moduleLoadList.join('\\n')));`);
  const loaded = (script, event, args = [], modules = /^NativeModule (?:child_process|net)$/) => {
    const r = spawnSync(process.execPath, ['-r', probe, path.join(ROOT, 'hooks/scripts', script), ...args], { env, cwd: base, encoding: 'utf8',
      input: JSON.stringify({ session_id: 's', cwd: base, hook_event_name: event, tool_name: 'Bash', tool_use_id: 't', tool_input: { command: 'ls && pwd' }, tool_response: { stdout: 'ok', stderr: '' } }) });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, '');
    return fs.readFileSync(path.join(base, 'loaded'), 'utf8').split('\n').filter(name => modules.test(name));
  };
  assert.deepEqual(loaded('action-gate.js', 'PreToolUse'), []);
  assert.deepEqual(loaded('action-gate.js', 'PostToolUse'), []);
  assert.deepEqual(loaded('secret-mask.js', 'PostToolUse', [], /^NativeModule (?:stream|crypto|child_process|net)$/), []);
  assert.deepEqual(loaded('hooks-run.js', 'PreToolUse', ['--claude']), []);
  assert.deepEqual(loaded('hooks-run.js', 'PostToolUse', ['--claude']), []);
});

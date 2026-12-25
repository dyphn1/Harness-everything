'use strict';
// #758: on Claude Code the closing reminder must reach the model, once for each unverified state.
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const HOOKS = path.join(ROOT, 'hooks', 'scripts');
const registered = file => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')).hooks.Stop
  .flatMap(group => group.hooks).map(hook => hook.command).find(command => command.includes('verification-remind.js'));
// The arguments come from the shipped registration, so that a missing flag fails here.
const ARGS = registered('hooks/hooks.json').split('verification-remind.js"')[1].trim().split(/\s+/).filter(Boolean);

function git(cwd, ...args) {
  const result = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'protocol.file.allow=always', ...args], { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
}

function fixture(t) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'verify-remind-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const repo = path.join(base, 'repo');
  fs.mkdirSync(repo);
  git(repo, 'init', '-q');
  fs.writeFileSync(path.join(repo, 'package.json'), '{"scripts":{"test":"node --test"}}\n');
  fs.writeFileSync(path.join(repo, 'a.js'), '1;\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'init');
  const env = { ...process.env, HARNESS_STATE_HOME: path.join(base, 'state') };
  const payload = (extra, session = 's1') => JSON.stringify({ session_id: session, cwd: repo, ...extra });
  const hook = (script, extra, session, args = []) => {
    const result = spawnSync(process.execPath, [path.join(HOOKS, script), ...args], { cwd: repo, env, input: payload(extra, session), encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result;
  };
  // File systems keep coarser times than the clock.
  const pause = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30);
  return {
    base, repo, env, payload,
    // The host starts a session before anything is edited in it.
    start(session = 's1') { this.shell('ls', 'PostToolUse', session); pause(); },
    edit(file = 'a.js', session = 's1') {
      const target = path.join(repo, file);
      pause();
      fs.appendFileSync(target, '2;\n');
      hook('session-state-save.js', { hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: target }, tool_response: {} }, session);
    },
    shell(command, event = 'PostToolUse', session = 's1') {
      hook('session-state-save.js', { hook_event_name: event, tool_name: 'Bash', tool_input: { command }, tool_response: { stdout: '', stderr: '' } }, session);
    },
    verified(session = 's1') { pause(); this.shell('npm test', 'PostToolUse', session); },
    stop(extra = {}, session = 's1', args = ARGS) {
      const { stdout } = hook('verification-remind.js', { hook_event_name: 'Stop', stop_hook_active: false, ...extra }, session, args);
      return stdout.trim() ? JSON.parse(stdout) : null;
    },
  };
}

function assertReminder(output) {
  assert.equal(output?.hookSpecificOutput?.hookEventName, 'Stop');
  assert.match(output.hookSpecificOutput.additionalContext, /no successful check/);
  assert.equal(output.decision, undefined, 'a reminder never blocks');
}

test('an unverified edit reaches the model once, and a newer edit once more', t => {
  const f = fixture(t);
  f.start();
  assert.equal(f.stop(), null, 'nothing was edited');
  f.edit();
  assertReminder(f.stop());
  assert.equal(f.stop(), null, 'same state');
  f.shell('gh issue comment 1 --body x');
  assert.equal(f.stop(), null, 'a command that changes no file is no new edit');
  f.shell('npm test', 'PostToolUseFailure');
  assert.equal(f.stop(), null, 'a failed check is no new edit');
  f.edit();
  assertReminder(f.stop());
});

test('a check that passed after the edit keeps it silent, until the next edit', t => {
  const f = fixture(t);
  f.start();
  f.edit();
  f.verified();
  f.shell('gh pr view 1 --web');
  assert.equal(f.stop(), null);
  f.edit();
  assertReminder(f.stop());
});

test('files that were dirty before the session do not count', t => {
  const f = fixture(t);
  f.start();
  fs.writeFileSync(path.join(f.repo, 'old.txt'), 'x');
  fs.utimesSync(path.join(f.repo, 'old.txt'), 1000, 1000);
  f.shell('gh issue comment 1 --body x');
  assert.equal(f.stop(), null);
});

test('never while a stop hook already continues the turn, and never without valid input', t => {
  const f = fixture(t);
  f.start();
  f.edit();
  assert.equal(f.stop({ stop_hook_active: true }), null);
  assert.equal(f.stop({ stop_hook_active: undefined }), null);
  const broken = spawnSync(process.execPath, [path.join(HOOKS, 'verification-remind.js'), ...ARGS], { cwd: f.repo, env: f.env, input: '{', encoding: 'utf8' });
  assert.deepEqual([broken.status, broken.stdout], [0, '']);
  assertReminder(f.stop());
});

test('sessions are separate, and stops at the same time give one reminder', async t => {
  const f = fixture(t);
  f.start();
  f.start('s2');
  f.edit('a.js', 's1');
  f.edit('a.js', 's2');
  const run = () => new Promise(resolve => {
    const child = spawn(process.execPath, [path.join(HOOKS, 'verification-remind.js'), ...ARGS], { cwd: f.repo, env: f.env });
    let out = '';
    child.stdout.on('data', chunk => { out += chunk; });
    child.on('close', () => resolve(out.trim()));
    child.stdin.end(f.payload({ hook_event_name: 'Stop', stop_hook_active: false }));
  });
  const outputs = await Promise.all([run(), run(), run()]);
  assert.equal(outputs.filter(Boolean).length, 1);
  assertReminder(f.stop({}, 's2'));
});

test('an edit inside a submodule counts in the superproject', t => {
  const f = fixture(t);
  f.start();
  const lib = path.join(f.base, 'lib');
  fs.mkdirSync(lib);
  git(lib, 'init', '-q');
  fs.writeFileSync(path.join(lib, 'b.js'), '1;\n');
  git(lib, 'add', '-A');
  git(lib, 'commit', '-qm', 'init');
  git(f.repo, 'submodule', '--quiet', 'add', lib, 'libs/lib');
  git(f.repo, 'commit', '-qm', 'submodule');
  f.edit('libs/lib/b.js');
  assertReminder(f.stop());
  f.edit('libs/lib/b.js');
  assertReminder(f.stop());
});

test('a deleted file counts, and a reverted edit does not', t => {
  const f = fixture(t);
  f.start();
  f.edit();
  git(f.repo, 'checkout', '--', 'a.js');
  assert.equal(f.stop(), null);
  fs.rmSync(path.join(f.repo, 'a.js'));
  f.shell('rm a.js');
  assertReminder(f.stop());
});

test('each file version is reminded once, whatever happens around it', t => {
  const f = fixture(t);
  f.start();
  fs.mkdirSync(path.join(f.repo, 'new'));
  f.edit('new/a.js');
  assertReminder(f.stop());
  f.edit('new/a.js');
  assertReminder(f.stop());
  f.edit('b.js');
  assertReminder(f.stop());
  git(f.repo, 'add', 'b.js');
  git(f.repo, 'commit', '-qm', 'part');
  f.shell('git commit -m part');
  assert.equal(f.stop(), null, 'the rest was reminded before the commit');
  fs.rmSync(path.join(f.repo, 'a.js'));
  f.shell('rm a.js');
  assertReminder(f.stop());
  fs.writeFileSync(path.join(f.repo, 'tmp.txt'), 'x');
  fs.rmSync(path.join(f.repo, 'tmp.txt'));
  f.shell('rm tmp.txt');
  assert.equal(f.stop(), null, 'the same deletion');
});

test('without a new edit a stop does not run git again', t => {
  const f = fixture(t);
  f.start();
  f.edit();
  assertReminder(f.stop());
  fs.appendFileSync(path.join(f.repo, 'package.json'), '\n');
  assert.equal(f.stop(), null, 'a change that no tool of this session made');
});

test('a scan that fails or times out is not repeated until the next edit', t => {
  const f = fixture(t);
  f.edit();
  const preload = path.join(f.base, 'git-fails.js');
  const log = path.join(f.base, 'git.log');
  fs.writeFileSync(preload, `const cp = require('child_process'); const real = cp.execFileSync;
cp.execFileSync = (file, args, ...rest) => { if (args[0] !== 'status') return real(file, args, ...rest); require('fs').appendFileSync(${JSON.stringify(log)}, 'x'); throw new Error('ETIMEDOUT'); };\n`);
  const stop = () => {
    const result = spawnSync(process.execPath, ['--require', preload, path.join(HOOKS, 'verification-remind.js'), ...ARGS], { cwd: f.repo, env: f.env, input: f.payload({ hook_event_name: 'Stop', stop_hook_active: false }), encoding: 'utf8' });
    assert.deepEqual([result.status, result.stdout], [0, '']);
  };
  stop();
  stop();
  assert.equal(fs.readFileSync(log, 'utf8'), 'x', 'one scan');
  f.edit();
  assertReminder(f.stop());
});

test('one unreadable file does not hide the others', t => {
  const f = fixture(t);
  f.start();
  f.edit();
  const preload = path.join(f.base, 'preload.js');
  fs.writeFileSync(path.join(f.repo, 'long.js'), '1;\n');
  fs.writeFileSync(preload, `const fs = require('fs'); const real = fs.lstatSync;
fs.lstatSync = (file, ...rest) => { if (String(file).endsWith('long.js')) throw Object.assign(new Error('x'), { code: 'ENAMETOOLONG' }); return real(file, ...rest); };\n`);
  const result = spawnSync(process.execPath, ['--require', preload, path.join(HOOKS, 'verification-remind.js'), ...ARGS], { cwd: f.repo, env: f.env, input: f.payload({ hook_event_name: 'Stop', stop_hook_active: false }), encoding: 'utf8' });
  assertReminder(JSON.parse(result.stdout || 'null'));
});

test('the Codex registration keeps its stderr reminder', t => {
  const f = fixture(t);
  f.start();
  assert.doesNotMatch(registered('plugins/harness-everything/hooks/hooks.json'), /--claude/);
  f.edit();
  const result = spawnSync(process.execPath, [path.join(HOOKS, 'verification-remind.js')], { cwd: f.repo, env: f.env, input: f.payload({ hook_event_name: 'Stop', stop_hook_active: false }), encoding: 'utf8' });
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /Verification Reminder/);
});

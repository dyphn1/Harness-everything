#!/usr/bin/env node
'use strict';

// Starting a runner that npm installed on Windows, where only a .cmd is on PATH (#783). No real runner is started.

const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test, after } = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const DISPATCH = path.join(ROOT, 'skills/workflow/harness-everything/scripts/worker-dispatch.js');
const { programOf } = require(DISPATCH);
const top = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'dispatch-start-')));
after(() => fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

const folder = name => { const dir = path.join(top, name); fs.mkdirSync(dir, { recursive: true }); return dir; };
const windows = { skip: process.platform !== 'win32' }; // real folders in the spelling of Windows
const env = (...dirs) => ({ PATH: dirs.join(';'), PATHEXT: '.COM;.EXE;.BAT;.CMD' });
// The two forms that npm writes.
const nodeShim = target => `@ECHO off\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n)\r\nendLocal & "%_prog%"  "%dp0%\\${target}" %*\r\n`;
const exeShim = target => `@ECHO off\r\n"%dp0%\\${target}"   %*\r\n`;

test('the program behind an npm .cmd is started without a shell', windows, () => {
  const bin = folder('shims');
  fs.writeFileSync(path.join(bin, 'codex.cmd'), nodeShim('node_modules\\codex\\bin\\codex.js'));
  fs.writeFileSync(path.join(bin, 'opencode.cmd'), exeShim('node_modules\\opencode\\opencode.exe'));
  const at = (...parts) => path.win32.join(bin, ...parts);
  assert.deepStrictEqual(programOf('codex', env(bin), 'win32'), { file: process.execPath, before: [at('node_modules', 'codex', 'bin', 'codex.js')] });
  assert.deepStrictEqual(programOf('opencode', env(bin), 'win32'), { file: at('node_modules', 'opencode', 'opencode.exe'), before: [] });
});

test('other systems start the plain name', () => {
  assert.deepStrictEqual(programOf('codex', env(top), 'linux'), { file: 'codex', before: [] });
});

test('the first folder on PATH wins, and an unknown file changes nothing', windows, () => {
  const [first, second] = [folder('one'), folder('two')];
  fs.writeFileSync(path.join(first, 'codex.exe'), '');
  fs.writeFileSync(path.join(second, 'codex.cmd'), nodeShim('x.js'));
  assert.strictEqual(programOf('codex', env(first, second), 'win32').file, path.win32.join(first, 'codex.exe'));
  assert.deepStrictEqual(programOf('codex', env(second, first), 'win32').before, [path.win32.join(second, 'x.js')]);
  const bare = { file: 'codex', before: [] };
  assert.deepStrictEqual(programOf('codex', env(folder('empty')), 'win32'), bare);
  fs.writeFileSync(path.join(folder('own'), 'codex.cmd'), '@echo off\r\n');
  assert.deepStrictEqual(programOf('codex', env(path.join(top, 'own')), 'win32'), bare);
});

function dispatch(bin, extra = {}) {
  const work = fs.mkdtempSync(path.join(top, 'run-'));
  const tree = path.join(work, 'tree');
  fs.mkdirSync(tree);
  const git = (...args) => assert.strictEqual(spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: tree }).status, 0);
  git('init', '-q');
  git('commit', '-q', '--allow-empty', '-m', 'x');
  const card = path.join(work, 'card.md');
  fs.writeFileSync(card, 'Do "this" & that %PATH% ^ | <x>\nsecond line $(no) `no`\n');
  const log = path.join(work, 'calls.jsonl');
  const result = spawnSync(process.execPath, [DISPATCH, '--runner', 'codex', '--model', 'm', '--card', card, '--worktree', tree, '--scratch', path.join(work, 'scratch'), '--report', path.join(work, 'report.md'), '--json'],
    { encoding: 'utf8', timeout: 60000, env: { ...process.env, NODE_ENV: 'test', DISPATCH_TEST_TIMEOUT_MS: '20000', FAKE_LOG: log, ...extra, PATH: bin, Path: bin } });
  return { response: JSON.parse(result.stdout), calls: () => fs.readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line)), work };
}

test('a runner that is not there is named', () => {
  const { response } = dispatch(folder('nothing'));
  assert.strictEqual(response.code, 'NOT_READY');
  assert.match(response.message, /codex could not be started: .*(?:ENOENT|not found)/);
  assert.match(response.message, /PATH/);
});

test('a runner behind a .cmd gets its text unchanged', windows, () => {
  const bin = folder('real');
  fs.writeFileSync(path.join(bin, 'codex.cmd'), nodeShim('codex.js'));
  fs.writeFileSync(path.join(bin, 'codex.js'), `const fs = require('fs'), a = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify(a) + '\\n');
fs.writeFileSync(a[a.indexOf('-o') + 1], a.at(-1).startsWith('Reply with') ? 'READY' : 'Done.\\nSTATUS: DONE\\n');`);
  const { response, calls, work } = dispatch(bin);
  assert.strictEqual(response.code, 'DONE', JSON.stringify(response));
  assert.strictEqual(calls().length, 2);
  assert.ok(calls()[1].at(-1).includes('\n'), 'line breaks arrive');
  assert.ok(calls()[1].at(-1).includes(path.join(work, 'card.md')), 'paths arrive');
});

test('a runner behind a .cmd is ended together with its children', windows, () => {
  const bin = folder('hangs');
  fs.writeFileSync(path.join(bin, 'codex.cmd'), nodeShim('codex.js'));
  fs.writeFileSync(path.join(bin, 'codex.js'), `const c = require('child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' });
require('fs').writeFileSync(process.env.FAKE_LOG, String(c.pid)); setInterval(() => {}, 1000);`);
  const { response, work } = dispatch(bin, { DISPATCH_TEST_TIMEOUT_MS: '3000' });
  assert.strictEqual(response.code, 'NOT_READY');
  const child = Number(fs.readFileSync(path.join(work, 'calls.jsonl'), 'utf8'));
  assert.throws(() => process.kill(child, 0), 'the program behind the start file is gone too');
});

test('harness next says why its second process did not start', () => {
  const block = path.join(top, 'block.js');
  fs.writeFileSync(block, "require('child_process').spawnSync = () => ({ status: null, error: new Error('spawn EPERM') });");
  const result = spawnSync(process.execPath, ['-r', block, path.join(ROOT, 'bin/cli.js'), 'next', 'x'], { encoding: 'utf8' });
  assert.strictEqual(result.status, 1);
  assert.match(result.stderr, /could not be started: spawn EPERM/);
});

'use strict';

// A superproject with submodules is one piece of work in several repositories: git answers for the
// repository of the current folder only, so the shared picture has to name the other half.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');
const { sense, summary } = require('../lib/sense');
const { load } = require('../lib/experience');
const { handle } = require('../lib/core');

function git(cwd, ...args) {
  const r = spawnSync('git', ['-c', 'protocol.file.allow=always', '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
}

function rule(root, id, text) {
  const dir = path.join(root, '.harness', 'experiences');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({
    id, scope: 'repo', status: 'active', text, witness: 'test', source: 'test',
    address: { phase: ['pre-action'], action: ['Bash'], command: '\\bgo\\s+build\\b' }
  }));
}

function setup(t) {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'submodule-'));
  t.after(() => fs.rmSync(top, { recursive: true, force: true }));
  const lib = path.join(top, 'core-src');
  const app = path.join(top, 'app');
  for (const dir of [lib, app]) { fs.mkdirSync(dir); git(dir, 'init', '-q'); }
  fs.writeFileSync(path.join(lib, 'go.mod'), 'module core\n');
  git(lib, 'add', '-A');
  git(lib, 'commit', '-qm', 'start');
  git(app, 'submodule', '-q', 'add', lib, 'libs/core');
  rule(app, 'build-rule', 'APP RULE');
  git(app, 'add', '-A');
  git(app, 'commit', '-qm', 'start');
  const env = { ...process.env, HARNESS_HOME: path.join(top, 'home') };
  delete env.HARNESS_BOARD;
  delete env.HARNESS_ITEM;
  const before = process.env.HARNESS_HOME;
  process.env.HARNESS_HOME = env.HARNESS_HOME;
  t.after(() => { if (before === undefined) delete process.env.HARNESS_HOME; else process.env.HARNESS_HOME = before; });
  const act = (cwd, command) => handle({ host: 'claude-code', hook: 'pre-action', session: 's', cwd, env, quiet: true, action: 'Bash', command }).context || '';
  return { app, sub: path.join(app, 'libs', 'core'), lib, env, act };
}

test('a rule of the superproject also applies inside its submodule', t => {
  const { sub, lib, env, act } = setup(t);
  assert.match(act(sub, 'go build ./...'), /APP RULE/);
  assert.deepEqual(load({ cwd: lib, env }).map(e => e.id), [], 'a plain repository gets no foreign rule');
});

test('a rule of the submodule wins over the one with the same id outside', t => {
  const { sub, env } = setup(t);
  rule(sub, 'build-rule', 'CORE RULE');
  assert.deepEqual(load({ cwd: sub, env }).map(e => e.text), ['CORE RULE']);
});

test('the header says which submodule this is, and what the superproject does not show', t => {
  const { app, sub, lib } = setup(t);
  assert.match(summary(sense({ cwd: sub })), /submodule libs\/core of app/);
  const outer = summary(sense({ cwd: app }));
  assert.match(outer, /submodules: libs\/core/);
  assert.match(outer, /when the work is complete, not after every commit/);
  assert.match(summary(sense({ cwd: sub })), /when the work is complete, not after every commit/);
  assert.doesNotMatch(summary(sense({ cwd: lib })), /submodule/);
});

test('long submodule paths do not cut off the advice', t => {
  const { app } = setup(t);
  const paths = [1, 2, 3, 4, 5].map(n => `components/${'x'.repeat(100)}/part-${n}`);
  fs.writeFileSync(path.join(app, '.gitmodules'), paths.map(p => `[submodule "${p}"]\n\tpath = ${p}\n`).join(''));
  const text = summary(sense({ cwd: app }), [{}]);
  assert.match(text, /not after every commit\n1 experience available\nsubmodules: components/);
  assert.ok(text.length <= 600);
});

test('moving between superproject and submodule shows each header once', t => {
  const { app, sub, act } = setup(t);
  assert.match(act(app, 'ls'), /repo app/);
  assert.match(act(sub, 'ls'), /submodule libs\/core of app/);
  assert.equal(act(app, 'ls'), '');
  assert.equal(act(sub, 'ls'), '');
});

test('a submodule that keeps its own .git folder is recognised, an unregistered clone is not', t => {
  const { app, lib, env, act } = setup(t);
  for (const name of ['old', 'stray']) git(app, 'clone', '-q', lib, name);
  git(app, 'submodule', '-q', 'add', lib, 'old');
  assert.ok(fs.statSync(path.join(app, 'old', '.git')).isDirectory());
  assert.match(act(path.join(app, 'old'), 'go build ./...'), /submodule old of app[\s\S]*APP RULE/);
  assert.deepEqual(load({ cwd: path.join(app, 'stray'), env }).map(e => e.id), []);
});

test('nested submodules belong to one superproject', t => {
  const { app, sub, lib, act } = setup(t);
  git(sub, 'submodule', '-q', 'add', lib, 'inner');
  const inner = path.join(sub, 'inner');
  assert.match(act(inner, 'go build ./...'), /APP RULE/);
  assert.deepEqual([app, sub, inner, sub, app, inner].map(cwd => /OS /.test(act(cwd, 'ls'))), [true, true, false, false, false, false]);
});

test('a submodule inside a linked worktree finds that worktree', t => {
  const { app, env } = setup(t);
  const linked = path.join(path.dirname(app), 'linked');
  git(app, 'worktree', 'add', '-q', '-b', 'side', linked);
  git(linked, 'submodule', '-q', 'update', '--init');
  assert.deepEqual(load({ cwd: path.join(linked, 'libs', 'core'), env }).map(e => e.id), ['build-rule']);
});

test('the names of the submodules are read as git reads them', t => {
  const { app } = setup(t);
  fs.writeFileSync(path.join(app, '.gitmodules'), '[submodule "a"]\n\tPATH = "Lib A"\n[submodule "b"]\n\tpath = old # comment\n');
  assert.match(summary(sense({ cwd: app })), /submodules: Lib A, old$/);
});

test('the shipped hook delivers a rule of the superproject without any machine rule', t => {
  const { sub, env } = setup(t);
  const run = spawnSync(process.execPath, [path.join(__dirname, '..', '..', 'hooks', 'scripts', 'experience-deliver.js')], {
    cwd: sub, env: { ...env, HOME: env.HARNESS_HOME, USERPROFILE: env.HARNESS_HOME, CLAUDE_PROJECT_DIR: sub }, encoding: 'utf8',
    input: JSON.stringify({ session_id: 'shipped', cwd: sub, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'go build ./...' } })
  });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /APP RULE/);
});

test('the usual Go and Rust checks count as verification', () => {
  const { legacyVerificationCommand: verifies } = require('../../skills/workflow/harness-everything/scripts/lib/verification-contract');
  for (const command of ['go test ./...', 'go vet ./...', 'go build ./...', 'cargo test', 'cargo check', 'cargo clippy --all-targets', 'cargo build', 'cargo nextest run', 'cargo test -- --help-me', 'go test -run Help ./...', 'cargo test -- -n']) assert.equal(verifies(command), true, command);
  for (const command of ['go run .', 'go get x', 'cargo run', 'cargo add x', 'cargo nextest list', 'go version', 'go build -n ./...', 'go vet -n ./...', 'cargo build --help', 'cargo clippy --version', 'cargo nextest run -h', 'go test -h']) assert.equal(verifies(command), false, command);
});

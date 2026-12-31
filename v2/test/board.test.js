'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const board = require('../lib/board');
const { treeHash } = require('../lib/witness');

function git(cwd, ...args) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd, encoding: 'utf8', windowsHide: true });
  assert.equal(r.status, 0, r.stderr);
}

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-board-home-'));
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-board-repo-'));
  t.after(() => { fs.rmSync(home, { recursive: true, force: true }); fs.rmSync(repo, { recursive: true, force: true }); });
  git(repo, 'init'); git(repo, 'config', 'user.email', 'test@example.com'); git(repo, 'config', 'user.name', 'Test');
  fs.writeFileSync(path.join(repo, 'seed.txt'), 'seed\n'); git(repo, 'add', '.'); git(repo, 'commit', '-m', 'seed');
  const env = { HARNESS_HOME: home };
  return { repo, env, home, get dir() { return board.boardHome(repo, env); } };
}

function card(id = 'alpha') {
  return { id, title: 'Alpha task', owner: 'worker', capability: 'standard', worktree: null, write_set: ['src/'], accept: 'node --test v2/test/board-accept.test.js', depends_on: [], slots: [{ name: 'fact', level: 'L1', value: 'known' }], notes: [] };
}

function witness(dir, id, rec) {
  fs.mkdirSync(path.join(dir, 'witness'), { recursive: true });
  fs.appendFileSync(path.join(dir, 'witness', `${id}.jsonl`), `${JSON.stringify(rec)}\n`);
}

test('findBoard follows override, then the per-repo board under the Harness home (never the checkout), then null', (t) => {
  const f = fixture(t);
  assert.equal(board.findBoard(f.repo, { HARNESS_BOARD: '/tmp/override-board' }), path.resolve('/tmp/override-board'));
  assert.equal(board.findBoard(f.repo, f.env), null);
  fs.mkdirSync(path.join(f.repo, '.harness', 'board'), { recursive: true });
  assert.equal(board.findBoard(f.repo, f.env), null, 'an in-repo board is no longer read');
  assert.ok(f.dir.startsWith(path.join(f.home, 'boards')));
  assert.equal(board.init(f.repo, { env: f.env }), f.dir);
  assert.ok(!fs.existsSync(path.join(f.repo, '.harness', 'board', 'items')), 'init writes nothing into the repo');
  assert.equal(board.findBoard(f.repo, f.env), f.dir);
  const linked = path.join(os.tmpdir(), `harness-linked-${process.pid}`);
  t.after(() => fs.rmSync(linked, { recursive: true, force: true }));
  git(f.repo, 'worktree', 'add', '-b', 'linked-test', linked);
  assert.equal(board.findBoard(linked, f.env), f.dir, 'linked worktrees share the board (E-0011: canonical key)');
});

test('validateCard enforces required fields, derived status, accept boundary and slot levels', () => {
  assert.deepEqual(board.validateCard(card()), []);
  for (const field of ['id', 'title', 'owner', 'write_set', 'accept']) {
    const bad = card(); delete bad[field]; assert.ok(board.validateCard(bad).length, `${field} should be required`);
  }
  assert.ok(board.validateCard({ ...card(), status: 'done' }).some((e) => e.includes('derived')));
  assert.ok(board.validateCard({ ...card(), accept: 'node --test src/test.test.js' }).some((e) => e.includes('write_set')));
  assert.ok(board.validateCard({ ...card(), write_set: ['v2/'], accept: 'node --test v2/test/foo.test.js' }).some((e) => e.includes('write_set')));
  assert.ok(board.validateCard({ ...card(), slots: [{ name: 'x', level: 'L4', value: 'x' }] }).some((e) => e.includes('slots')));
});

test('deriveStatus covers open, blocked, failing, done and stale', (t) => {
  const f = fixture(t); board.init(f.repo, { env: f.env }); board.addCard(f.dir, card());
  board.addCard(f.dir, { ...card('child'), depends_on: ['alpha'] });
  assert.equal(board.deriveStatus(f.dir, 'alpha', f.repo).status, 'open');
  assert.equal(board.deriveStatus(f.dir, 'child', f.repo).status, 'blocked');
  witness(f.dir, 'alpha', { kind: 'accept', exitCode: 2, treeHash: treeHash(f.repo) });
  assert.equal(board.deriveStatus(f.dir, 'alpha', f.repo).status, 'failing');
  witness(f.dir, 'alpha', { kind: 'accept', exitCode: 0, treeHash: treeHash(f.repo) });
  assert.equal(board.deriveStatus(f.dir, 'alpha', f.repo).status, 'done');
  assert.equal(board.deriveStatus(f.dir, 'child', f.repo).status, 'open');
  fs.writeFileSync(path.join(f.repo, 'seed.txt'), 'changed\n');
  assert.equal(board.deriveStatus(f.dir, 'alpha', f.repo).status, 'stale');
});

test('writeSetDiff lists out-of-set files and ignores board state', (t) => {
  const f = fixture(t); board.init(f.repo, { env: f.env }); fs.mkdirSync(path.join(f.repo, 'src'), { recursive: true });
  fs.writeFileSync(path.join(f.repo, 'src', 'inside.js'), 'ok'); fs.writeFileSync(path.join(f.repo, 'outside.txt'), 'bad');
  fs.writeFileSync(path.join(f.dir, 'overview.md'), 'board edit');
  assert.deepEqual(board.writeSetDiff(f.repo, { write_set: ['src/'] }), ['outside.txt']);
});

test('writeSetDiff expands a dirty submodule and keeps outside files distinct', (t) => {
  const f = fixture(t);
  const source = path.join(f.home, 'submodule-src'); fs.mkdirSync(source);
  git(source, 'init', '-q'); git(source, 'config', 'user.email', 'test@example.com'); git(source, 'config', 'user.name', 'Test');
  fs.mkdirSync(path.join(source, 'src'), { recursive: true });
  fs.writeFileSync(path.join(source, 'src', 'base.txt'), 'base');
  git(source, 'add', '.'); git(source, 'commit', '-m', 'submodule base');
  git(f.repo, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', source, 'mod/lib');
  git(f.repo, 'add', '.'); git(f.repo, 'commit', '-m', 'add submodule');
  const sub = path.join(f.repo, 'mod', 'lib');
  fs.writeFileSync(path.join(sub, 'src', 'inside.txt'), 'inside');
  fs.writeFileSync(path.join(sub, 'outside.txt'), 'outside');
  assert.deepEqual(board.writeSetDiff(f.repo, { write_set: ['mod/lib/src/'] }), ['mod/lib/outside.txt']);
  assert.deepEqual(board.writeSetDiff(sub, { write_set: ['mod/lib/src/'] }), ['mod/lib/outside.txt']);
  fs.writeFileSync(path.join(sub, 'moved.txt'), 'moved'); git(sub, 'add', '.'); git(sub, 'commit', '-m', 'move gitlink');
  assert.deepEqual(board.writeSetDiff(f.repo, { write_set: ['mod/lib/src/'] }), ['mod/lib']);
});

test('view stays within budget and resolves item override or matching worktree', (t) => {
  const f = fixture(t); board.init(f.repo, { overview: 'Board overview', env: f.env });
  board.addCard(f.dir, { ...card(), title: '本地化 task', notes: ['詳細記錄'] });
  for (let i = 0; i < 30; i++) board.addCard(f.dir, { ...card(`neighbor-${i}`), title: `Neighbour ${i}` });
  const rendered = board.view(f.dir, 'alpha', { cwd: f.repo });
  assert.ok(rendered.length <= 1600); assert.ok([...rendered].reduce((s, c) => s + (c.codePointAt(0) <= 127 ? .25 : .7), 0) <= 500);
  assert.match(rendered, /Card: alpha/); assert.match(rendered, /Done when:/);
  assert.equal(board.resolveItem(f.dir, f.repo, { HARNESS_ITEM: 'alpha' }), 'alpha');
  const matchDir = '.';
  const matching = { ...card('matched'), worktree: matchDir };
  board.addCard(f.dir, matching);
  assert.equal(board.resolveItem(f.dir, f.repo, {}), 'matched');
});

test('board files are ignored by git tree hash', (t) => {
  const f = fixture(t); board.init(f.repo, { env: f.env });
  const before = treeHash(f.repo);
  fs.writeFileSync(path.join(f.dir, 'overview.md'), 'mutable board state');
  assert.equal(treeHash(f.repo), before);
});

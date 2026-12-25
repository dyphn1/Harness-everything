'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test, after } = require('node:test');

const ROOT = path.resolve(__dirname, '../..');
const CLI = path.join(ROOT, 'v2/bin/harness.js');
const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'exp-find-')));
after(() => fs.rmSync(temp, { recursive: true, force: true }));

// A repository with the real ledger and two experiences of the machine.
const repo = path.join(temp, 'repo');
const home = path.join(temp, 'home');
fs.cpSync(path.join(ROOT, '.agents/harness-everything/errors'), path.join(repo, '.agents/harness-everything/errors'), { recursive: true });
fs.mkdirSync(path.join(home, 'experiences'), { recursive: true });
const experience = (id, text, extra = {}) => fs.writeFileSync(path.join(home, 'experiences', `${id}.json`), JSON.stringify({ id, scope: 'machine', status: 'active', address: { phase: ['pre-action'], command: 'codex exec' }, text, witness: 'probe', source: 'probe', ...extra }));
experience('one-shot-close-stdin', 'Close stdin with < /dev/null when a headless codex exec run is started, or it waits for input forever.');
experience('old-advice', 'Close stdin with an old trick for headless codex exec.', { status: 'stale' });
spawnSync('git', ['init', '-q'], { cwd: repo });
const run = (args, extra = {}) => spawnSync(process.execPath, [CLI, 'exp', ...args], { cwd: repo, encoding: 'utf8', env: { ...process.env, HARNESS_HOME: home, HARNESS_ITEM: '', HARNESS_SESSION_ID: 'asker', ...extra } });
const ids = text => text.split('\n').filter(Boolean).map(line => line.split(/\s/)[0]);

test('a question in other words finds the record', () => {
  const questions = {
    'is it safe to stash changes while another worker edits the worktree': 'E-0034',
    'my commit message was rejected by the linter': 'E-0003',
    'headless codex run hangs and waits for input': 'one-shot-close-stdin',
    'CI job on Windows takes very long, should I cancel it': 'E-0015',
    'parallel opencode workers get rate limited 429': 'E-0020',
    'add a note to the changelog unreleased section': 'E-0026',
    'test that kills a process with a signal on windows': 'E-0028',
    'reuse node_modules in a temporary worktree with a symlink': 'E-0037',
  };
  for (const [question, id] of Object.entries(questions)) {
    const result = run(['find', question]);
    assert.equal(result.status, 0, result.stderr);
    const found = ids(result.stdout);
    assert.ok(found.slice(0, 3).includes(id), `${question}: ${found}`);
    assert.ok(found.length <= 3);
  }
});

test('an unrelated question and a retired entry find nothing', () => {
  for (const question of ['bake sourdough bread at home', 'the and of to', '']) {
    const result = run(['find', question]);
    assert.equal(result.stdout, 'No matching experience.\n', question);
  }
  assert.ok(!ids(run(['find', 'close stdin headless codex exec trick']).stdout).includes('old-advice'));
});

test('a match on few of the words says so', () => {
  const line = (question, id) => run(['find', question]).stdout.split('\n').find(text => text.startsWith(id));
  assert.match(line('unit test fixture used simplified whitespace so the real file did not match', 'E-0008'), /^E-0008 \(weak match\)/);
  assert.doesNotMatch(line('git stash in a worker worktree', 'E-0034'), /weak/);
});

test('show prints what to do, not the whole history', () => {
  const ledger = run(['show', 'E-0034']).stdout;
  assert.match(ledger, /stash/);
  assert.ok(ledger.length < 2500, `${ledger.length} characters`);
  assert.doesNotMatch(ledger, /^episodes:/m);
  assert.match(run(['show', 'one-shot-close-stdin']).stdout, /\/dev\/null/);
  const unknown = run(['show', 'E-9999']);
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /E-9999/);
  assert.equal(run(['show', '../../secret']).status, 1);
});

test('finding and reading are recorded with the piece of work', () => {
  const state = path.join(temp, 'record');
  const env = { HARNESS_HOME: state, HARNESS_ITEM: 'card-7' };
  run(['find', 'git stash in a worker worktree'], env);
  run(['show', 'E-0034'], env);
  const files = fs.readdirSync(path.join(state, 'state')).map(dir => path.join(state, 'state', dir, 'deliveries.jsonl')).filter(fs.existsSync);
  const rows = files.flatMap(file => fs.readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse));
  assert.deepEqual(rows.map(({ phase, item, session }) => ({ phase, item, session })), [{ phase: 'find', item: 'card-7', session: 'asker' }, { phase: 'show', item: 'card-7', session: 'asker' }]);
  assert.ok(rows[0].exp_ids.includes('E-0034'));
  assert.deepEqual(rows[1].exp_ids, ['E-0034']);
});

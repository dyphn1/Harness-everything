'use strict';

// DIST-008: `harness` is one public command surface. This drives the published
// entry point (bin/cli.js), never the internal v2 script.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const CLI = path.resolve(__dirname, '..', 'bin', 'cli.js');
const ACCEPT = 'node -e "process.exit(require(\'fs\').existsSync(\'done.txt\')?0:7)"';

function fixture(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-cli-surface-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const repo = path.join(base, 'repo');
  const home = path.join(base, 'home');
  fs.mkdirSync(repo);
  fs.mkdirSync(home);
  const env = { ...process.env, HOME: home, USERPROFILE: home, HARNESS_HOME: path.join(home, '.harness') };
  for (const key of ['HARNESS_BOARD', 'HARNESS_ITEM', 'HARNESS_SESSION_ID', 'HARNESS_SKIP_PROJECT_CHECKS']) delete env[key];
  const git = (...args) => {
    const r = spawnSync('git', args, { cwd: repo, env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  };
  git('init', '-q');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  fs.writeFileSync(path.join(repo, 'seed.txt'), 'seed\n');
  git('add', '.');
  git('commit', '-q', '-m', 'seed');
  const run = (args, input) => spawnSync(process.execPath, [CLI, ...args], { cwd: repo, env, input, encoding: 'utf8' });
  // Every recorded run, wherever the state home puts it.
  const runs = () => {
    const state = path.join(env.HARNESS_HOME, 'state');
    if (!fs.existsSync(state)) return [];
    return fs.readdirSync(state, { recursive: true }).filter((f) => f.endsWith('.jsonl'))
      .flatMap((f) => fs.readFileSync(path.join(state, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)))
      .filter((row) => row.kind === 'run');
  };
  const addCard = () => {
    assert.equal(run(['board', 'init', '--overview', 'one task']).status, 0);
    const card = { id: 'alpha', title: 'Alpha', owner: 'worker', write_set: ['done.txt'], accept: ACCEPT };
    const added = run(['board', 'add', 'alpha', '--json', '-'], JSON.stringify(card));
    assert.equal(added.status, 0, added.stderr);
  };
  return { repo, home, run, runs, addCard };
}

test('a wrong or missing word is named, and only its own command is explained', (t) => {
  const { run } = fixture(t);
  for (const [args, said] of [
    [['board', 'list'], /unknown board command "list".*show/],
    [['exp', 'show'], /unknown exp command "show".*list/],
    [['board'], /board command is missing.*show/],
  ]) {
    const r = run(args);
    assert.equal(r.status, 2);
    assert.match(r.stderr, said);
    assert.ok(!r.stderr.includes('usage: harness sense'), r.stderr);
  }
  assert.match(run(['board', 'next']).stderr, /node ".*harness\.js" board init/, 'the hint works without harness on the path');
});

test('a card goes from open to done through the published commands', (t) => {
  const { repo, run, addCard } = fixture(t);
  addCard();
  assert.deepEqual(JSON.parse(run(['board', 'show', '--json']).stdout).cards.map((c) => c.id), ['alpha']);
  assert.match(run(['board', 'view', 'alpha']).stdout, /Card: alpha/);

  assert.equal(run(['verify', '--item', 'alpha']).status, 7, 'the accept command decides the exit code');
  assert.equal(run(['board', 'done', 'alpha']).status, 1);

  fs.writeFileSync(path.join(repo, 'done.txt'), 'x\n');
  assert.equal(run(['verify', '--item', 'alpha']).status, 0);
  const done = run(['board', 'done', 'alpha']);
  assert.equal(done.status, 0, done.stderr);
  assert.match(done.stdout, /alpha: done/);
});

test('completed phases count once per card, with statements apart from tool records', (t) => {
  const { repo, home, run, addCard } = fixture(t);
  addCard();
  const doc = { id: 'doc', title: 'Doc', owner: 'worker', write_set: ['a.md'], check: 'the page matches the decision' };
  const add = (card) => run(['board', 'add', card.id, '--json', '-'], JSON.stringify(card));
  assert.equal(add(doc).status, 0);
  assert.equal(add({ ...doc, id: 'open' }).status, 0);
  assert.equal(add({ ...doc, id: 'next', depends_on: ['doc'] }).status, 0);
  assert.match(add({ ...doc, id: 'both', accept: ACCEPT }).stderr, /accept or check, not both/);
  const count = () => JSON.parse(run(['board', 'count', '--json']).stdout);
  const statusOf = (id) => JSON.parse(run(['board', 'show', '--json']).stdout).cards.find((c) => c.id === id).derived_status;

  run(['verify', '--item', 'alpha']); // fails
  assert.deepEqual(count(), []);
  assert.equal(statusOf('next'), 'blocked');
  fs.writeFileSync(path.join(repo, 'done.txt'), 'x\n');
  run(['verify', '--item', 'alpha']);
  fs.rmSync(path.join(repo, 'done.txt')); // breaks, then is redone
  run(['verify', '--item', 'alpha']);
  fs.writeFileSync(path.join(repo, 'done.txt'), 'x\n');
  run(['verify', '--item', 'alpha']);

  assert.match(run(['board', 'view', 'doc']).stdout, /Check: the page matches the decision[\s\S]*harness\.js" board confirm doc/);
  assert.equal(run(['verify', '--item', 'doc']).status, 1, 'there is no command to run');
  const say = ['--what', 'read against the decision', '--evidence', 'docs/a.md'];
  assert.match(run(['board', 'confirm', 'doc', ...say]).stderr, /needs --by/);
  assert.match(run(['board', 'confirm', 'alpha', ...say, '--by', 'owner']).stderr, /accept command/);
  assert.equal(run(['board', 'done', 'doc']).status, 1);
  for (let i = 0; i < 2; i += 1) assert.equal(run(['board', 'confirm', 'doc', ...say, '--by', 'owner']).status, 0);
  assert.equal(run(['board', 'done', 'doc']).status, 0);
  assert.equal(statusOf('next'), 'open');

  const [row, ...rest] = count();
  assert.deepEqual(rest, []);
  assert.deepEqual({ command: row.command, confirmed: row.confirmed }, { command: 1, confirmed: 1 });

  // The month is the first pass, not the latest one.
  const boards = path.join(home, '.harness', 'boards');
  const log = path.join(boards, fs.readdirSync(boards)[0], 'witness', 'doc.jsonl');
  const lines = fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual([lines[0].what, lines[0].evidence, lines[0].by], ['read against the decision', 'docs/a.md', 'owner']);
  lines[0].ts = '2026-01-15T12:00:00.000Z';
  fs.writeFileSync(log, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  assert.deepEqual(count()[0], { month: '2026-01', command: 0, confirmed: 1 });
  assert.match(run(['board', 'count']).stdout, /\| 2026-01 \| 0 \| 1 \|/);
});

test('verify leaves everything after -- to the command it runs', (t) => {
  const { repo, run, runs, addCard } = fixture(t);
  addCard();
  fs.writeFileSync(path.join(repo, 'done.txt'), 'x\n'); // the card would pass, so running it by mistake exits 0
  const result = run(['verify', '--', process.execPath, '-e', 'console.log(process.argv.slice(1).join()); process.exit(5)', '--', '--item', 'alpha']);
  assert.equal(result.status, 5);
  assert.match(result.stdout, /--item,alpha/);
  assert.deepEqual(runs().map((row) => row.exitCode), [5]);
});

test('verify keeps its published forms apart', (t) => {
  const { repo, run, runs } = fixture(t);
  const recorded = run(['verify', '--', process.execPath, '-e', 'process.exit(5)']);
  assert.equal(recorded.status, 5);
  assert.equal(runs().length, 1);
  assert.equal(runs()[0].exitCode, 5);
  assert.match(runs()[0].cmd, /process\.exit\(5\)/);

  // Bare verify is still the project gate: it runs the package's own test script.
  fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ name: 'x', scripts: { test: 'node gate.js' } }));
  fs.writeFileSync(path.join(repo, 'gate.js'), "require('fs').writeFileSync('gate-ran.txt', '1'); process.exit(1);\n");
  // A form without its operand was accepted before the recording forms existed.
  for (const args of [['verify'], ['verify', '--']]) {
    fs.rmSync(path.join(repo, 'gate-ran.txt'), { force: true });
    const gate = run(args);
    assert.notEqual(gate.status, 0);
    assert.ok(fs.existsSync(path.join(repo, 'gate-ran.txt')), `${args.join(' ')} ran the gate\n${gate.stdout}${gate.stderr}`);
  }
  // `--item` without an id is a slip: a green gate would look like a card that passed (checklist HF-21).
  fs.rmSync(path.join(repo, 'gate-ran.txt'), { force: true });
  assert.equal(run(['verify', '--item']).status, 2);
  assert.ok(!fs.existsSync(path.join(repo, 'gate-ran.txt')));
  assert.equal(runs().length, 1, 'the gate records nothing');
});

test('sense and exp answer, and help names every shared command', (t) => {
  const { home, run } = fixture(t);
  const lessons = path.join(home, '.harness', 'experiences');
  fs.mkdirSync(lessons, { recursive: true });
  fs.writeFileSync(path.join(lessons, 'probe.json'), JSON.stringify({ id: 'probe', scope: 'machine', status: 'active', address: { phase: ['pre-action'], action: ['Bash'], command: 'x' }, text: 'PROBE LESSON', witness: 'probe', source: 'probe' }));
  const sense = run(['sense', '--json']);
  assert.equal(sense.status, 0, sense.stderr);
  assert.ok(JSON.parse(sense.stdout));
  assert.match(run(['exp', 'list']).stdout, /PROBE LESSON/);
  // `--` ends options only for verify; elsewhere it is an ordinary value.
  const board = run(['board', 'init', '--overview', '--']).stdout.trim();
  assert.equal(fs.readFileSync(path.join(board, 'overview.md'), 'utf8'), '--\n');
  const help = run(['--help']).stdout;
  for (const name of ['doctor', 'plugin-sync', 'verify', 'sense', 'exp', 'board']) {
    assert.match(help, new RegExp(`^  ${name}\\s`, 'm'), `help lists ${name}`);
  }
});

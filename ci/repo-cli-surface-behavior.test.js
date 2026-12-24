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
  for (const key of ['HARNESS_BOARD', 'HARNESS_ITEM', 'HARNESS_SESSION_ID']) delete env[key];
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
  return { repo, run };
}

test('a card goes from open to done through the published commands', (t) => {
  const { repo, run } = fixture(t);
  assert.equal(run(['board', 'init', '--overview', 'one task']).status, 0);
  const card = { id: 'alpha', title: 'Alpha', owner: 'worker', write_set: ['done.txt'], accept: ACCEPT };
  const added = run(['board', 'add', 'alpha', '--json', '-'], JSON.stringify(card));
  assert.equal(added.status, 0, added.stderr);

  assert.equal(run(['verify', '--item', 'alpha']).status, 7, 'the accept command decides the exit code');
  assert.equal(run(['board', 'done', 'alpha']).status, 1);

  fs.writeFileSync(path.join(repo, 'done.txt'), 'x\n');
  assert.equal(run(['verify', '--item', 'alpha']).status, 0);
  const done = run(['board', 'done', 'alpha']);
  assert.equal(done.status, 0, done.stderr);
  assert.match(done.stdout, /alpha: done/);
});

test('verify keeps both published forms apart', (t) => {
  const { repo, run } = fixture(t);
  const recorded = run(['verify', '--', process.execPath, '-e', 'process.exit(5)']);
  assert.equal(recorded.status, 5);
  assert.match(recorded.stderr, /witness recorded/);

  // Bare verify is still the project gate: it runs the package's own test script.
  fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ name: 'x', scripts: { test: 'node gate.js' } }));
  fs.writeFileSync(path.join(repo, 'gate.js'), "require('fs').writeFileSync('gate-ran.txt', '1'); process.exit(1);\n");
  const gate = run(['verify']);
  assert.notEqual(gate.status, 0);
  assert.ok(fs.existsSync(path.join(repo, 'gate-ran.txt')), `the gate ran the test script\n${gate.stdout}${gate.stderr}`);
  assert.doesNotMatch(gate.stderr, /witness recorded/);
});

test('sense and exp answer, and help names every shared command', (t) => {
  const { run } = fixture(t);
  const sense = run(['sense', '--json']);
  assert.equal(sense.status, 0, sense.stderr);
  assert.ok(JSON.parse(sense.stdout));
  assert.equal(run(['exp', 'list']).status, 0);
  const help = run(['--help']).stdout;
  for (const name of ['doctor', 'plugin-sync', 'verify', 'sense', 'exp', 'board']) {
    assert.match(help, new RegExp(`^  ${name}\\s`, 'm'), `help lists ${name}`);
  }
});

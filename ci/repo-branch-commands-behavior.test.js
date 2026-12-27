'use strict';
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { parse, setupCommand } = require('../scripts/worktree-create');
const CLI = path.resolve(__dirname, '..', 'bin', 'cli.js');

function fixture(t, scripts) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'branch-commands-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const env = { ...process.env, HOME: base, USERPROFILE: base, GIT_CONFIG_GLOBAL: path.join(base, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  fs.writeFileSync(env.GIT_CONFIG_GLOBAL, '[user]\n\tname = t\n\temail = t@example.com\n[init]\n\tdefaultBranch = main\n');
  const run = (file, args, cwd) => spawnSync(file, args, { cwd, env, encoding: 'utf8' });
  const git = (cwd, ...args) => { const r = run('git', args, cwd); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  const remote = path.join(base, 'remote.git');
  const seed = path.join(base, 'seed');
  git(base, 'init', '-q', '--bare', remote);
  git(base, 'init', '-q', seed);
  fs.writeFileSync(path.join(seed, 'package.json'), JSON.stringify({ name: 'x', version: '1.0.0', scripts }));
  fs.writeFileSync(path.join(seed, '.gitignore'), '.worktrees/\nmade.txt\n');
  git(seed, 'add', '.');
  git(seed, 'commit', '-qm', 'seed');
  git(seed, 'push', '-q', remote, 'main');
  const repo = path.join(base, 'repo');
  git(base, 'clone', '-q', remote, repo);
  return { base, repo, remote, git, cli: (args, cwd = repo) => run(process.execPath, [CLI, ...args], cwd) };
}
const makes = `node -e "require('fs').writeFileSync('made.txt','1')"`;

test('a worktree is ready: from the default branch, set up by the project', t => {
  const { repo, git, cli } = fixture(t, { 'worktree:setup': makes });
  const r = cli(['worktree', 'fix/one']);
  assert.equal(r.status, 0, r.stderr);
  const dir = path.join(repo, '.worktrees', 'fix-one');
  assert.ok(fs.existsSync(path.join(dir, 'made.txt')));
  assert.equal(git(dir, 'symbolic-ref', '--short', 'HEAD'), 'fix/one');
  assert.equal(cli(['worktree', 'two'], dir).status, 0, 'also from inside another worktree');
  assert.ok(fs.existsSync(path.join(repo, '.worktrees', 'two')));
  assert.equal(cli(['worktree', 'fix/one']).status, 1, 'an existing branch is not reused');
});

test('a setup that fails is no ready worktree', t => {
  const { cli } = fixture(t, { 'worktree:setup': 'node -e "process.exit(3)"' });
  const r = cli(['worktree', 'one']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /setup failed/);
});

test('the lock file decides the install when the project says nothing', t => {
  const { base } = fixture(t, {});
  const dir = path.join(base, 'plain');
  fs.mkdirSync(dir);
  assert.equal(setupCommand(dir), null);
  fs.writeFileSync(path.join(dir, 'package-lock.json'), '{}');
  assert.equal(setupCommand(dir), 'npm ci');
  fs.writeFileSync(path.join(dir, 'pnpm-lock.yaml'), '');
  assert.equal(setupCommand(dir), 'pnpm install --frozen-lockfile');
  const yarn = path.join(base, 'yarn');
  fs.mkdirSync(yarn);
  fs.writeFileSync(path.join(yarn, 'yarn.lock'), '');
  assert.equal(setupCommand(yarn), 'yarn install --frozen-lockfile');
  fs.writeFileSync(path.join(yarn, '.yarnrc.yml'), '');
  assert.equal(setupCommand(yarn), 'yarn install --immutable');
  assert.deepEqual(parse(['b', '--from', 'main']), { branch: 'b', from: 'main' });
  for (const wrong of [[], ['--from', 'x'], ['a', 'b'], ['a', '--other']]) assert.equal(parse(wrong), null);
});

test('push: the gate runs first, and the remote commit is compared', t => {
  const { repo, remote, git, cli } = fixture(t, { 'push:gate': makes });
  assert.equal(cli(['push']).status, 1, 'never the default branch');
  git(repo, 'switch', '-qc', 'topic');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'one');
  const r = cli(['push']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(repo, 'made.txt')), 'the gate ran');
  assert.equal(git(remote, 'rev-parse', 'topic'), git(repo, 'rev-parse', 'HEAD'));
  fs.appendFileSync(path.join(repo, 'package.json'), '\n');
  assert.match(cli(['push']).stderr, /without a commit/);
});

test('push: a gate must not pass with the help of a file that is not pushed', t => {
  const { repo, remote, git, cli } = fixture(t, { 'push:gate': 'node need.js' });
  git(repo, 'switch', '-qc', 'topic');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'one');
  fs.writeFileSync(path.join(repo, 'need.js'), '');
  const r = cli(['push']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /need\.js/);
  assert.notEqual(spawnSync('git', ['rev-parse', '--verify', 'topic'], { cwd: remote }).status, 0, 'nothing was pushed');
  fs.appendFileSync(path.join(repo, '.git', 'info', 'exclude'), '\nneed.js\n');
  assert.equal(cli(['push']).status, 0, 'an ignored file is the choice of the user');
  fs.mkdirSync(path.join(repo, 'build'));
  fs.writeFileSync(path.join(repo, 'build', '.cache'), '');
  fs.appendFileSync(path.join(repo, '.git', 'info', 'exclude'), 'build/.cache\n');
  assert.equal(cli(['push']).status, 0, 'a folder with ignored files only');
});

test('push: a failed gate or a rejected push is a failure', t => {
  const { repo, remote, git, cli } = fixture(t, { 'push:gate': 'node -e "process.exit(1)"' });
  git(repo, 'switch', '-qc', 'topic');
  assert.match(cli(['push']).stderr, /gate failed/);
  assert.notEqual(spawnSync('git', ['rev-parse', '--verify', 'topic'], { cwd: remote }).status, 0, 'nothing was pushed');

  const other = fixture(t, {});
  other.git(other.repo, 'switch', '-qc', 'topic');
  other.git(other.repo, 'commit', '-q', '--allow-empty', '-m', 'one');
  assert.equal(other.cli(['push']).status, 0);
  other.git(other.repo, 'commit', '-q', '--amend', '--allow-empty', '-m', 'rewritten');
  const r = other.cli(['push']);
  assert.equal(r.status, 1, 'it never forces');
  assert.match(r.stderr, /git push failed/);
});

test('the default branch is the one the remote has now', t => {
  const { repo, remote, git, cli } = fixture(t, {});
  git(remote, 'branch', 'trunk');
  git(remote, 'symbolic-ref', 'HEAD', 'refs/heads/trunk');
  git(repo, 'switch', '-qc', 'work');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'newer');
  git(repo, 'push', '-q', 'origin', 'work:trunk');
  assert.equal(cli(['worktree', 'one']).status, 0);
  assert.equal(git(path.join(repo, '.worktrees', 'one'), 'rev-parse', 'HEAD'), git(remote, 'rev-parse', 'trunk'));
});

test('push: a separate push address, a tag of the same name and a broken manifest', t => {
  const { base, repo, remote, git, cli } = fixture(t, {});
  git(repo, 'tag', 'main');
  assert.match(cli(['push']).stderr, /default branch/);
  const second = path.join(base, 'second.git');
  git(base, 'clone', '-q', '--bare', remote, second);
  git(second, 'branch', 'production');
  git(second, 'symbolic-ref', 'HEAD', 'refs/heads/production');
  git(repo, 'remote', 'set-url', '--push', 'origin', second);
  git(repo, 'switch', '-qc', 'production');
  assert.match(cli(['push']).stderr, /default branch/);
  git(repo, 'switch', '-qc', 'topic');
  assert.equal(cli(['push']).status, 0);
  assert.equal(git(second, 'rev-parse', 'topic'), git(repo, 'rev-parse', 'HEAD'));
  fs.writeFileSync(path.join(repo, 'package.json'), '{');
  git(repo, 'commit', '-qam', 'broken');
  assert.equal(cli(['push']).status, 1);
  assert.notEqual(git(second, 'rev-parse', 'topic'), git(repo, 'rev-parse', 'HEAD'));
});

test('an ordinary project needs no preparation: no remote, no ignore rule, submodules and local settings', t => {
  const { base, git, cli } = fixture(t, {});
  fs.appendFileSync(path.join(base, 'gitconfig'), '[protocol "file"]\n\tallow = always\n');
  const lib = path.join(base, 'lib');
  git(base, 'init', '-q', lib);
  fs.writeFileSync(path.join(lib, 'lib.c'), '1');
  git(lib, 'add', '.');
  git(lib, 'commit', '-qm', 'lib');
  const plain = path.join(base, 'plain');
  git(base, 'init', '-q', plain);
  fs.writeFileSync(path.join(plain, '.gitignore'), '.env\n');
  fs.writeFileSync(path.join(plain, '.env'), 'KEY=secret-value\n');
  git(plain, 'submodule', '--quiet', 'add', lib, 'libs/lib');
  git(plain, 'add', '.');
  git(plain, 'commit', '-qm', 'one');
  const r = cli(['worktree', 'fix/one'], plain);
  assert.equal(r.status, 0, r.stderr);
  const dir = path.join(plain, '.worktrees', 'fix-one');
  assert.ok(fs.existsSync(path.join(dir, 'libs', 'lib', 'lib.c')), 'submodules are filled');
  assert.ok(!fs.existsSync(path.join(dir, '.env')), 'settings are named and not copied');
  assert.match(r.stdout, /git ignores them: \.env\./);
  assert.doesNotMatch(r.stdout + r.stderr, /secret-value/);
  assert.equal(git(plain, 'status', '--porcelain'), '', 'the project stays clean');
  assert.equal(cli(['worktree', 'two'], plain).status, 0);
  assert.equal(fs.readFileSync(path.join(plain, '.git', 'info', 'exclude'), 'utf8').match(/\.worktrees/g).length, 1);
});

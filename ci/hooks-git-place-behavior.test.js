'use strict';
// v2/lib/paths.js answers where a repository is from its files, without git. The answer has to be that of git, for every
// kind of folder, and where git may judge in another way, git is asked.
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { gitPlace, rememberRepoRoots } = require('../v2/lib/paths');

const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'git-place-')));
test.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
const real = childProcess.spawnSync;
const git = (cwd, ...args) => {
  const r = real('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'protocol.file.allow=always', ...args], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};
const repository = (name, ...options) => {
  const dir = path.join(base, name);
  fs.mkdirSync(path.join(dir, 'a', 'b'), { recursive: true });
  git(dir, 'init', '-q', ...options);
  fs.writeFileSync(path.join(dir, 'a', 'b', 'file'), '1');
  git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'init');
  return dir;
};

// { place, asked }: what gitPlace says, and whether it started git for it.
function look(cwd) {
  let asked = false;
  childProcess.spawnSync = (...args) => { asked = true; return real(...args); };
  try { return { place: gitPlace(cwd), asked }; } finally { childProcess.spawnSync = real; }
}
function expected(cwd) {
  const one = flag => { const r = real('git', ['rev-parse', flag], { cwd, encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : null; };
  const root = one('--show-toplevel');
  const at = dir => path.resolve(fs.realpathSync.native(cwd), dir);
  return root ? { root: path.resolve(root), gitDir: at(one('--git-dir')), commonDir: at(one('--git-common-dir')) } : null;
}
const files = Boolean(process.geteuid); // on Windows git is always asked
function check(cwd, byFiles) {
  const { place, asked } = look(cwd);
  assert.deepEqual(place, expected(cwd), cwd);
  assert.equal(asked, !(byFiles && files), `git asked for ${cwd}`);
}

test('an ordinary repository and a linked worktree, also from a folder inside and through a link', () => {
  const dir = repository('plain');
  git(dir, 'worktree', 'add', '-q', '-b', 'side', path.join(base, 'side'));
  git(dir, 'remote', 'add', 'origin', 'https://example.com/a/b.git');
  fs.symlinkSync(dir, path.join(base, 'link'), 'junction');
  for (const at of ['plain', 'plain/a/b', 'side', 'side/a', 'link', 'link/a']) check(path.join(base, at), true);
  git(dir, 'checkout', '-q', '--detach');
  check(dir, true);
});

test('what git may see in another way is left to git', () => {
  const dir = repository('host');
  const inner = repository('inner');
  git(dir, 'submodule', 'add', '-q', inner, 'sub');
  check(dir, true);
  check(path.join(dir, 'sub'), false);
  check(path.join(dir, '.git'), false);
  check(path.join(dir, '.git', 'refs'), false);
  git(base, 'clone', '-q', '--bare', dir, 'bare.git');
  check(path.join(base, 'bare.git'), false);
  git(path.join(base, 'bare.git'), 'worktree', 'add', '-q', path.join(base, 'from-bare'));
  check(path.join(base, 'from-bare'), false);
  const outside = path.join(base, 'outside');
  fs.mkdirSync(path.join(outside, '.git'), { recursive: true }); // an empty .git is no repository
  check(outside, false);
  const moved = repository('moved');
  git(moved, 'config', 'core.worktree', path.join(moved, 'a'));
  check(moved, false);
  const extended = repository('extended');
  git(extended, 'config', 'extensions.worktreeConfig', 'true');
  git(extended, 'config', 'core.repositoryformatversion', '1');
  check(extended, false);
  // Git knows more ways to write a setting than the files reader: every one that is not plain is left to git.
  for (const [i, text] of ['\tbare\n', '\tbare ; note\n', '[core] bare\n', '\tbare = false\n\tbare\n', '\tbare = false x\n', '\tbare = fal\\\nse\n',
    '\trepositoryformatversion\n', '\trepositoryformatversion = 0 9\n', '\t= x\n', '[core\n', '\teditor = "x\n'].entries()) {
    const odd = repository(`odd-${i}`);
    fs.appendFileSync(path.join(odd, '.git', 'config'), `[core]\n${text}`);
    check(odd, false);
  }
  for (const [name, value] of [['GIT_DIR', path.join(inner, '.git')], ['GIT_CEILING_DIRECTORIES', dir]]) {
    process.env[name] = value;
    try { check(path.join(dir, 'a'), false); } finally { delete process.env[name]; }
  }
});

test('a repository of somebody else is judged by git', { skip: process.getuid?.() !== 0 && 'only root can give a folder away' }, () => {
  const dir = repository('foreign');
  for (const at of [path.join(dir, '.git'), dir]) fs.chownSync(at, 12345, 12345);
  check(dir, false);
});

test('a process that asks to remember looks once', () => {
  const dir = path.join(base, 'plain');
  rememberRepoRoots();
  const first = gitPlace(dir);
  assert.equal(gitPlace(dir), first);
});

'use strict';
// What a recursive delete or a `git clean` would lose (#796, GATE-003): 'lost' when Git cannot bring it back,
// 'committed' when it can, 'none' when only caches go. Any doubt counts as 'lost'.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

// Folders that a build or a package manager makes again. They count only when Git ignores them.
const CACHES = new Set(['node_modules', '__pycache__', 'dist', 'build', 'bin', 'coverage', 'target', '.cache', '.build-cache', '.pytest_cache', '.mypy_cache',
  '.ruff_cache', '.tox', '.nox', '.next', '.nuxt', '.turbo', '.parcel-cache', '.gradle', '.nyc_output']);

function git(folder, args) {
  const run = spawnSync('git', ['-c', 'core.fsmonitor=false', '-c', 'core.quotePath=false', '-C', folder, ...args], {
    encoding: 'utf8', timeout: 5000, windowsHide: true, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
    env: { ...process.env, LC_ALL: 'C', LANGUAGE: 'C', GIT_OPTIONAL_LOCKS: '0' },
  });
  return { ok: !run.error && run.status === 0, text: run.stdout || '' };
}

function repositoryOf(folder) {
  for (let at = path.resolve(folder); ; at = path.dirname(at)) {
    if (fs.existsSync(path.join(at, '.git'))) return at;
    if (at === path.dirname(at)) return null;
  }
}

// `file` is relative to the repository; a folder ends with a slash.
function cacheCheck(root) {
  const known = new Map();
  return file => {
    const parts = file.split('/');
    return parts.slice(0, -1).some((part, i) => {
      if (!CACHES.has(part)) return false;
      const folder = `${parts.slice(0, i + 1).join('/')}/`;
      if (!known.has(folder)) known.set(folder, git(root, ['check-ignore', '-q', '--', folder]).ok);
      return known.get(folder);
    });
  };
}

const slashes = file => file.split(path.sep).join('/');

function lostByDelete(target) {
  if (!path.isAbsolute(target)) return 'lost'; // C:\\x on macOS or Linux
  const file = path.resolve(target);
  // Nothing is there, as in `rm -rf out; mkdir out`. Without its folder the path may be read wrongly.
  if (!fs.lstatSync(file, { throwIfNoEntry: false }) && fs.existsSync(path.dirname(file))) return 'none';
  const root = file === path.dirname(file) ? null : repositoryOf(path.dirname(file));
  if (!root) return 'lost';
  const name = slashes(path.relative(root, file));
  if (name.split('/').includes('.git')) return 'lost';
  const status = git(root, ['--literal-pathspecs', 'status', '--porcelain=v1', '-z', '--ignored=matching', '--untracked-files=all', '--', name]);
  const tracked = git(root, ['--literal-pathspecs', 'ls-files', '-z', '--', name]);
  if (!status.ok || !tracked.ok) return 'lost';
  const isCache = cacheCheck(root);
  for (const entry of status.text.split('\0').filter(Boolean)) {
    if (/^(?: D|D ) /.test(entry) || (entry.startsWith('!! ') && isCache(entry.slice(3)))) continue;
    return 'lost';
  }
  if (tracked.text) return 'committed';
  return fs.existsSync(file) || isCache(`${name}/`) ? 'none' : 'lost';
}

// `args` are the words behind `git clean`. The same call with -n names what would go.
function lostByClean(folder, args) {
  const root = repositoryOf(folder);
  if (!root || args.some(arg => /^(?:-[A-Za-z]*i|--interactive$)/.test(arg))) return 'lost';
  const list = git(folder, ['clean', '-n', ...args.map(arg => (/^-[A-Za-z]*q/.test(arg) ? arg.replace(/q/g, '') : arg)).filter(arg => arg !== '-' && arg !== '--quiet')]);
  if (!list.ok) return 'lost';
  const isCache = cacheCheck(root);
  const base = slashes(path.relative(root, path.resolve(folder)));
  const gone = list.text.split('\n').filter(line => line.startsWith('Would remove ')).map(line => line.slice('Would remove '.length).replace(/\r$/, ''));
  return gone.every(name => isCache(path.posix.join(base, name))) ? 'none' : 'lost';
}

// Whether every folder called `name` below `folder`, at any depth, holds only what Git ignores. Only names that
// nothing but a tool uses: a `dist` or `bin` further down can hold real work.
function onlyCachesBelow(folder, name) {
  if (!CACHES.has(name) || !/^(?:__|\.|node_modules$)/.test(name) || !path.isAbsolute(folder) || !fs.existsSync(folder) || !repositoryOf(folder)) return false;
  const below = ['--', `:(glob)**/${name}/**`];
  const files = git(folder, ['ls-files', '-z', '--cached', '--others', '--exclude-standard', ...below]);
  return files.ok && !files.text;
}

module.exports = { CACHES, lostByClean, lostByDelete, onlyCachesBelow };

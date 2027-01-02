'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { sha256 } = require('../../hooks/scripts/lib/hash');
const spawnSync = (...args) => require('node:child_process').spawnSync(...args); // loaded when a program starts
const { gitPlace, harnessHome, submodulePaths, superproject } = require('./paths');

const runGit = (cwd, args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  return r.status === 0 ? r.stdout.trim() : null;
};
function shellName(env) {
  const value = `${env.SHELL || ''} ${env.ComSpec || ''} ${env.PSModulePath || ''}`.toLowerCase();
  if (value.includes('zsh')) return 'zsh';
  if (value.includes('bash')) return 'bash';
  if (value.includes('powershell') || env.PSModulePath) return 'pwsh';
  if (value.includes('cmd.exe')) return 'cmd';
  return 'unknown';
}
function hostName(env, host) {
  if (host) return host;
  if (env.CLAUDECODE === '1') return 'claude-code';
  // People export CODEX_HOME in their shell; it does not mean that Codex started this process.
  if (Object.keys(env).some(k => k.startsWith('CODEX_') && k !== 'CODEX_HOME')) return 'codex';
  if (Object.keys(env).some(k => k.startsWith('OPENCODE'))) return 'opencode';
  // CLI settings can be exported in an ordinary shell. Use session identifiers instead.
  if (env.ANTIGRAVITY_TRAJECTORY_ID || env.ANTIGRAVITY_CONVERSATION_ID) return 'agy';
  return 'unknown';
}
function filesAt(root) {
  const files = new Set();
  for (const name of ['package.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'bun.lock', 'pyproject.toml', 'pytest.ini', 'Cargo.toml', 'go.mod']) {
    if (fs.existsSync(path.join(root, name))) files.add(name);
  }
  return files;
}
function pkgInfo(root, files) {
  let pkg = null;
  if (files.has('package.json')) {
    try { pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')); } catch {}
  }
  if (pkg?.scripts?.test) {
    const manager = files.has('pnpm-lock.yaml') ? 'pnpm' : files.has('yarn.lock') ? 'yarn' : (files.has('bun.lockb') || files.has('bun.lock')) ? 'bun' : 'npm';
    return { pkg_manager: manager, test_cmd: `${manager} test` };
  }
  if (files.has('pyproject.toml') || files.has('pytest.ini')) return { pkg_manager: 'pip', test_cmd: 'pytest' };
  if (files.has('Cargo.toml')) return { pkg_manager: 'cargo', test_cmd: 'cargo test' };
  if (files.has('go.mod')) return { pkg_manager: 'go', test_cmd: 'go test ./...' };
  return { pkg_manager: null, test_cmd: null };
}
// Asked only when somebody reads it: most events need the place, and neither the name, the branch nor the tests.
function later(object, name, find) {
  const set = value => Object.defineProperty(object, name, { value, enumerable: true, configurable: true, writable: true }) && value;
  Object.defineProperty(object, name, { enumerable: true, configurable: true, get: () => set(find()), set });
}
function sense({ cwd = process.cwd(), env = process.env, host } = {}) {
  const place = gitPlace(cwd);
  const root = place && place.root;
  const real = p => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } }; // git prints canonical paths; cwd may be an alias (/var, 8.3)
  const absCwd = real(path.resolve(cwd));
  const node = process.version.replace(/^v/, '');
  const osName = process.platform;
  const shell = shellName(env);
  const hostId = hostName(env, host);
  const worktree = !root ? 'none' : real(place.gitDir) !== real(place.commonDir) ? 'linked' : 'main';
  const key = sha256([osName, shell, hostId, root, worktree, node].join('\0')).slice(0, 16);
  const fingerprint = { os: osName, shell, host: hostId, repo_root: root, repo_name: null, worktree, cwd_rel: root ? (path.relative(root, absCwd).split(path.sep).join('/') || '.') : '.', pkg_manager: null, test_cmd: null, node, key };
  if (!root) return fingerprint;
  later(fingerprint, 'repo_name', () => {
    const remote = runGit(cwd, ['config', '--get', 'remote.origin.url']);
    // A linked worktree has a folder name of its own; the project is named after the main one.
    return (remote && remote.replace(/[?#].*$/, '').split(/[/:\\]/).pop().replace(/\.git$/i, ''))
      || (worktree === 'linked' && path.basename(real(place.commonDir)) === '.git' && path.basename(path.dirname(real(place.commonDir))))
      || path.basename(root) || null;
  });
  // Not part of the key: the branch changes in the same place.
  later(fingerprint, 'branch', () => runGit(cwd, ['symbolic-ref', '--short', '-q', 'HEAD']) || 'none (detached HEAD)');
  const outer = superproject(root);
  // `root` is the outermost superproject: nested submodules are all parts of it.
  let top = outer;
  for (let up = outer && superproject(outer); up; up = superproject(up)) top = up;
  if (outer) fingerprint.submodule_of = { root: top, name: path.basename(outer), path: path.relative(real(outer), real(root)).split(path.sep).join('/') };
  let tests;
  for (const name of ['pkg_manager', 'test_cmd']) later(fingerprint, name, () => (tests ??= testsOf(root, place.gitDir, path.join(harnessHome(env), 'cache', `sense-${key}.json`)))[name]);
  return fingerprint;
}
function testsOf(root, gitDir, cacheFile) {
  const files = filesAt(root);
  const signature = {};
  for (const name of files) signature[name] = fs.statSync(path.join(root, name)).mtimeMs;
  try { signature['git:HEAD'] = fs.statSync(path.join(gitDir, 'HEAD')).mtimeMs; } catch {}
  try {
    const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    if (JSON.stringify(cached.signature) === JSON.stringify(signature)) return { pkg_manager: cached.pkg_manager, test_cmd: cached.test_cmd };
  } catch {}
  const info = pkgInfo(root, files);
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
  fs.writeFileSync(cacheFile, JSON.stringify({ signature, ...info }));
  return info;
}
// With an active board card, name its accept command: a light model told the repo
// suite (e.g. a 10-minute `npm test`) runs it instead of the card's focused check.
// Without a card, name the tests that cover the change (V1): the focused command when one is
// known, else a hint that keeps the full suite as a choice rather than the default.
function summary(fp, exps = [], { accept, found } = {}) {
  const { testLine } = require('./affected');
  const lines = [`OS ${fp.os}; host ${fp.host}; repo ${fp.repo_name || 'none'}${fp.submodule_of ? ` (submodule ${fp.submodule_of.path} of ${fp.submodule_of.name})` : ''}`, `cwd ${fp.cwd_rel}; ${fp.branch ? `branch ${fp.branch}; ` : ''}worktree ${fp.worktree}; test ${accept || testLine(fp, found)}`];
  if (fp.submodule_of) lines.push(`commits here do not change ${fp.submodule_of.name}: it keeps the recorded commit of ${fp.submodule_of.path} until someone updates it there. Do that when the work is complete, not after every commit`);
  const submodules = submodulePaths(fp.repo_root);
  if (submodules.length) lines.push('by default git status, diff and log here do not list the files changed inside submodules. Run git and tests in the submodule. Record its new commit here when the work is complete, not after every commit');
  if (exps.length) lines.push(`${exps.length} experience${exps.length === 1 ? '' : 's'} available`);
  // The paths come last: long ones may be cut off.
  if (submodules.length) lines.push(`submodules: ${submodules.slice(0, 4).join(', ')}${submodules.length > 4 ? ` and ${submodules.length - 4} more` : ''}`);
  return lines.join('\n').slice(0, 600);
}

module.exports = { sense, summary };

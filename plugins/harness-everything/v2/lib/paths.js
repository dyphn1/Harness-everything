'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const spawnSync = (...args) => require('node:child_process').spawnSync(...args); // loading it takes 8 ms, and most events start no program

function harnessHome(env = process.env) {
  return env.HARNESS_HOME || path.join(os.homedir(), '.harness');
}

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  return result.status === 0 ? result.stdout.trim() : null;
}

// Only what is known to be harmless: each line a comment, a section or `name = value` without quotes and line joins,
// and nothing that moves the working tree. Git has more ways to write the same setting, such as `bare` alone.
const plainConfig = text => /^(?:[ \t]*(?:[#;].*|\[[\w.-]+(?:[ \t]+"[^"\\\n]*")?\]|[a-z][\w-]*[ \t]*=[^"\\\n]*)?\n)*$/i.test(text)
  && !/worktree|\[extensions|bare[ \t]*=(?![ \t]*false[ \t]*\n)|version[ \t]*=(?![ \t]*0[ \t]*\n)/i.test(text);

// The same answer from the files of an ordinary repository or linked worktree, because starting git takes a hook 11 ms.
// Undefined for everything that git may judge in another way; then git is asked.
const ASK_GIT = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_CEILING_DIRECTORIES', 'GIT_DISCOVERY_ACROSS_FILESYSTEM'];
function placeFromFiles(cwd) {
  if (!process.geteuid || ASK_GIT.some(name => process.env[name] !== undefined)) return undefined; // Windows: the owner cannot be checked
  try {
    const start = fs.realpathSync.native(cwd);
    if (process.platform === 'darwin' && /[^\x20-\x7e]/.test(start)) return undefined; // git composes such names anew
    const { dev } = fs.statSync(start);
    const ours = at => { const stat = fs.statSync(at); return stat.uid === process.geteuid() && stat.dev === dev ? stat : null; };
    let root = start;
    for (; !fs.existsSync(path.join(root, '.git')); root = path.dirname(root)) {
      if (root === path.dirname(root) || fs.existsSync(path.join(root, 'HEAD'))) return undefined; // maybe a bare repository
    }
    const entry = path.join(root, '.git');
    const found = ours(root) && ours(entry);
    if (!found) return undefined;
    let gitDir = entry, commonDir = entry;
    if (found.isFile()) { // a linked worktree names its common folder; a submodule does not
      gitDir = path.resolve(root, /^gitdir: (.+)\n$/.exec(fs.readFileSync(entry, 'utf8'))[1]);
      commonDir = path.resolve(gitDir, fs.readFileSync(path.join(gitDir, 'commondir'), 'utf8').trim());
      if (!ours(gitDir)) return undefined;
    }
    const plain = /^(?:ref: refs\/\S+|[0-9a-f]{40})\n$/.test(fs.readFileSync(path.join(gitDir, 'HEAD'), 'utf8'))
      && ['objects', 'refs'].every(name => fs.statSync(path.join(commonDir, name)).isDirectory())
      && plainConfig(fs.readFileSync(path.join(commonDir, 'config'), 'utf8'));
    return plain ? { root, gitDir, commonDir } : undefined;
  } catch { return undefined; }
}

const real = (dir) => { try { return fs.realpathSync.native(dir); } catch { return path.resolve(dir); } };

// One event asked git for the same folder nine times. Only a process that ends after its event turns this on:
// in one that stays, a folder can become a repository later.
let knownPlaces = null;
function rememberRepoRoots() { knownPlaces ??= new Map(); }

// The working tree that holds `cwd`, its own git folder and the one it shares with other worktrees, from one
// start of git. Null outside a repository.
function gitPlace(cwd = process.cwd()) {
  const folder = path.resolve(cwd);
  if (knownPlaces?.has(folder)) return knownPlaces.get(folder);
  const seen = placeFromFiles(folder);
  if (seen) { knownPlaces?.set(folder, seen); return seen; }
  const flags = ['--show-toplevel', '--git-dir', '--git-common-dir'];
  let found = git(cwd, ['rev-parse', ...flags])?.split(/\r?\n/);
  if (found && found.length !== flags.length) found = flags.map(flag => git(cwd, ['rev-parse', flag]) || ''); // a line break in a folder name
  const at = dir => path.resolve(real(folder), dir); // git counts from the real folder, and prints C:/x on Windows
  const place = found?.[0] ? { root: path.resolve(found[0]), gitDir: at(found[1]), commonDir: at(found[2]) } : null;
  knownPlaces?.set(folder, place);
  return place;
}

const repoRoot = cwd => gitPlace(cwd)?.root || null;

// The repository that holds `root` as a submodule, or null. Only a folder with a `.gitmodules`
// above it can be one, so an ordinary repository costs no git call.
function superproject(root) {
  for (let dir = path.dirname(root); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, '.gitmodules'))) break;
    if (dir === path.dirname(dir)) return null;
  }
  const outer = git(root, ['rev-parse', '--show-superproject-working-tree']);
  return outer ? path.resolve(outer) : null;
}

// Paths of the submodules that `root` declares.
function submodulePaths(root) {
  if (!root || !fs.existsSync(path.join(root, '.gitmodules'))) return [];
  const listed = git(root, ['config', '--file', '.gitmodules', '--get-regexp', '^submodule\\..*\\.path$']);
  return (listed || '').split(/\r?\n/).map(line => /\.path (.+)$/.exec(line)?.[1]).filter(Boolean);
}

function stateDir(cwd = process.cwd(), env = process.env) {
  const root = repoRoot(cwd);
  const key = root ? require('../../hooks/scripts/lib/hash').sha256(root).slice(0, 16) : 'no-repo';
  const dir = path.join(harnessHome(env), 'state', key);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function cliCommand(args = []) {
  const cli = path.resolve(__dirname, '../bin/harness.js');
  return `node "${cli}"${args.length ? ` ${args.join(' ')}` : ''}`;
}

// A command of the installed package, as the user can type it here. npx and npm run put node_modules/.bin on the
// PATH of their own children only, so a harness found there is not one that the user has.
function packageCommand(args, env = process.env) {
  const windows = process.platform === 'win32';
  const known = (env.PATH || env.Path || '').split(path.delimiter)
    .some(dir => dir && !/[\\/]node_modules[\\/]\.bin[\\/]?$/.test(dir) && fs.existsSync(path.join(dir, windows ? 'harness.cmd' : 'harness')));
  return `${known ? (windows ? 'harness.cmd' : 'harness') : // PowerShell can refuse harness.ps1
     `npx${windows ? '.cmd' : ''} -y harness-everything@latest`} ${args}`;
}

module.exports = { packageCommand, harnessHome, gitPlace, repoRoot, rememberRepoRoots, stateDir, submodulePaths, superproject, cliCommand };

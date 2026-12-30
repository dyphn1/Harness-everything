'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function harnessHome(env = process.env) {
  return env.HARNESS_HOME || path.join(os.homedir(), '.harness');
}

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  return result.status === 0 ? result.stdout.trim() : null;
}

// One event asked git for the same folder nine times. Only a process that ends after its event turns this on:
// in one that stays, a folder can become a repository later.
let knownRoots = null;
function rememberRepoRoots() { knownRoots ??= new Map(); }

function repoRoot(cwd = process.cwd()) {
  const folder = path.resolve(cwd);
  if (knownRoots?.has(folder)) return knownRoots.get(folder);
  const found = git(cwd, ['rev-parse', '--show-toplevel']);
  const root = found ? path.resolve(found) : null; // git prints C:/x on Windows
  knownRoots?.set(folder, root);
  return root;
}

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
  const key = root ? crypto.createHash('sha256').update(root).digest('hex').slice(0, 16) : 'no-repo';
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

module.exports = { packageCommand, harnessHome, repoRoot, rememberRepoRoots, stateDir, submodulePaths, superproject, cliCommand };

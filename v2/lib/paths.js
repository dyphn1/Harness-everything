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
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  return result.status === 0 ? result.stdout.trim() : null;
}

function repoRoot(cwd = process.cwd()) {
  const root = git(cwd, ['rev-parse', '--show-toplevel']);
  return root ? path.resolve(root) : null; // git prints C:/x on Windows
}

// The repository that holds `root` as a submodule, or null. In a submodule `.git` is a file that
// points below `modules/` of the superproject, so an ordinary repository costs no git call.
function superproject(root) {
  let link;
  try { link = fs.readFileSync(path.join(root, '.git'), 'utf8'); } catch { return null; }
  if (!/^gitdir:.*[\\/]modules[\\/]/.test(link)) return null;
  const outer = git(root, ['rev-parse', '--show-superproject-working-tree']);
  return outer ? path.resolve(outer) : null;
}

// Paths of the submodules that `root` declares.
function submodulePaths(root) {
  let text;
  try { text = fs.readFileSync(path.join(root, '.gitmodules'), 'utf8'); } catch { return []; }
  return [...text.matchAll(/^\s*path\s*=\s*(.+?)\s*$/gm)].map(m => m[1]);
}

function stateDir(cwd = process.cwd(), env = process.env) {
  const root = repoRoot(cwd);
  const key = root ? crypto.createHash('sha256').update(root).digest('hex').slice(0, 16) : 'no-repo';
  const dir = path.join(harnessHome(env), 'state', key);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

module.exports = { harnessHome, repoRoot, stateDir, submodulePaths, superproject };

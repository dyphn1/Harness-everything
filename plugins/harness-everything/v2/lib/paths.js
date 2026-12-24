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

function stateDir(cwd = process.cwd(), env = process.env) {
  const root = repoRoot(cwd);
  const key = root ? crypto.createHash('sha256').update(root).digest('hex').slice(0, 16) : 'no-repo';
  const dir = path.join(harnessHome(env), 'state', key);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

module.exports = { harnessHome, repoRoot, stateDir };

#!/usr/bin/env node
'use strict';
// Creates a linked worktree that is ready to work in: packages installed, generated files built.
// The project says how in the package script `worktree:setup`; without it the lock file decides the install.

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const USAGE = 'Usage: harness worktree <new-branch> [--from <ref>] [--path <folder>]';
// Yarn has two incompatible flags for a locked install, so it gets none.
const INSTALL = [['pnpm-lock.yaml', 'pnpm install --frozen-lockfile'], ['yarn.lock', 'yarn install'], ['package-lock.json', 'npm ci']];

function parse(args) {
  const out = {};
  for (let i = 0; i < args.length; i++) {
    if (['--from', '--path'].includes(args[i]) && args[i + 1]) out[args[i].slice(2)] = args[++i];
    else if (!args[i].startsWith('-') && !out.branch) out.branch = args[i];
    else return null;
  }
  return out.branch ? out : null;
}

function git(args, cwd) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error((r.stderr || r.error?.message || `git ${args[0]} failed`).trim());
  return r.stdout.trim();
}

function setupCommand(dir) {
  let scripts = {};
  try { scripts = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).scripts || {}; } catch { /* Not a Node project. */ }
  const [, install] = INSTALL.find(([lock]) => fs.existsSync(path.join(dir, lock))) || [];
  if (scripts['worktree:setup']) return `${(install || 'npm').split(' ')[0]} run worktree:setup`;
  return install || null;
}

function create({ branch, from, path: target }, cwd = process.cwd()) {
  const main = path.dirname(path.resolve(cwd, git(['rev-parse', '--git-common-dir'], cwd)));
  const dir = target ? path.resolve(cwd, target) : path.join(main, '.worktrees', branch.replace(/[^\w.-]+/g, '-'));
  if (!target && spawnSync('git', ['check-ignore', '-q', dir], { cwd: main }).status !== 0) {
    throw new Error('.worktrees is not ignored by git here; name a folder with --path');
  }
  if (!from) {
    git(['fetch', '--quiet', 'origin'], cwd);
    from = git(['rev-parse', '--abbrev-ref', 'origin/HEAD'], cwd);
  }
  git(['worktree', 'add', '--quiet', '--no-track', '-b', branch, dir, from], cwd);
  const command = setupCommand(dir);
  if (command) {
    console.log(`${command}  (in ${dir})`);
    const r = spawnSync(command, { cwd: dir, shell: true, stdio: ['ignore', 'inherit', 'inherit'] });
    if (r.status !== 0) throw new Error(`the worktree exists, but its setup failed: ${command}`);
  }
  return dir;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const options = parse(args);
  if (!options) { console.log(USAGE); process.exit(args.includes('--help') ? 0 : 2); }
  try { console.log(`ready: ${create(options)}`); } catch (error) { console.error(error.message); process.exitCode = 1; }
}

module.exports = { parse, setupCommand };

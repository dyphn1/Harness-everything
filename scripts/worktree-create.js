#!/usr/bin/env node
'use strict';
// Creates a linked worktree that is ready to work in: packages installed, generated files built.
// The project says how in the package script `worktree:setup`; without it the lock file decides the install.

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const USAGE = 'Usage: harness worktree <new-branch> [--from <ref>] [--path <folder>]';
// Yarn 2 and later has a .yarnrc.yml and another flag for a locked install.
const INSTALL = [[['pnpm-lock.yaml'], 'pnpm install --frozen-lockfile'], [['yarn.lock', '.yarnrc.yml'], 'yarn install --immutable'],
  [['yarn.lock'], 'yarn install --frozen-lockfile'], [['package-lock.json'], 'npm ci'], [['uv.lock'], 'uv sync --frozen']];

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
  const [, install] = INSTALL.find(([files]) => files.every(file => fs.existsSync(path.join(dir, file)))) || [];
  if (scripts['worktree:setup']) return `${/^(?:p?npm|yarn)/.exec(install || '')?.[0] || 'npm'} run worktree:setup`;
  return install || null;
}

// Settings that a checkout does not bring along. They can hold secrets, so they are named and never copied.
function localFiles(main) {
  return fs.readdirSync(main).filter(name => /^\.env(?:\..+)?$|\.local(?:\.\w+)?$|^local\.settings\.json$/.test(name)
    && spawnSync('git', ['check-ignore', '-q', name], { cwd: main }).status === 0);
}

function create({ branch, from, path: target }, cwd = process.cwd()) {
  const main = path.dirname(path.resolve(cwd, git(['rev-parse', '--git-common-dir'], cwd)));
  const dir = target ? path.resolve(cwd, target) : path.join(main, '.worktrees', branch.replace(/[^\w.-]+/g, '-'));
  if (!target && spawnSync('git', ['check-ignore', '-q', dir], { cwd: main }).status !== 0) {
    // Only on this machine: a team decides itself what belongs in .gitignore.
    const exclude = path.resolve(main, git(['rev-parse', '--git-path', 'info/exclude'], main));
    fs.mkdirSync(path.dirname(exclude), { recursive: true });
    const before = fs.existsSync(exclude) ? fs.readFileSync(exclude, 'utf8') : '';
    fs.appendFileSync(exclude, `${before && !before.endsWith('\n') ? '\n' : ''}/.worktrees/\n`);
  }
  if (!from && !git(['remote'], cwd).split('\n').includes('origin')) {
    from = 'HEAD';
    console.log('No remote named origin: the branch starts at the current commit.');
  }
  if (!from) {
    git(['fetch', '--quiet', 'origin'], cwd);
    // Asked at the remote: the local origin/HEAD keeps the default branch of the day of the clone.
    const base = /^ref: refs\/heads\/(\S+)/m.exec(git(['ls-remote', '--symref', 'origin', 'HEAD'], cwd))?.[1];
    if (!base) throw new Error('the default branch of origin is unknown; name a start with --from');
    from = `refs/remotes/origin/${base}`;
  }
  git(['worktree', 'add', '--quiet', '--no-track', '-b', branch, dir, from], cwd);
  if (fs.existsSync(path.join(dir, '.gitmodules'))) {
    // Without this the folders of the submodules are empty.
    const r = spawnSync('git', ['submodule', 'update', '--init', '--recursive'], { cwd: dir, stdio: ['ignore', 'ignore', 'inherit'] });
    if (r.status !== 0) throw new Error(`the worktree exists, but its submodules could not be fetched: ${dir}`);
  }
  const local = localFiles(main);
  if (local.length) console.log(`Not in the worktree, because git ignores them: ${local.join(', ')}. Copy what the work needs.`);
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

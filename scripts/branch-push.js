#!/usr/bin/env node
'use strict';
// Runs the project's gate, pushes the current branch and proves that the remote has the same commit.
// The gate is the package script `push:gate`. Never forces, never pushes the default branch.

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

function git(...args) {
  const r = spawnSync('git', args, { encoding: 'utf8' });
  if (r.status !== 0) throw new Error((r.stderr || r.error?.message || `git ${args[0]} failed`).trim());
  return r.stdout.trim();
}

function push() {
  const branch = git('symbolic-ref', 'HEAD').replace(/^refs\/heads\//, '');
  // The push address can differ from the fetch address; every question goes to the one that is pushed to.
  const url = git('remote', 'get-url', '--push', 'origin');
  const head = git('rev-parse', 'HEAD');
  const root = git('rev-parse', '--show-toplevel');
  const base = /^ref: refs\/heads\/(\S+)/m.exec(git('ls-remote', '--symref', url, 'HEAD'))?.[1];
  if (!base) throw new Error('the default branch of origin is unknown, so nothing was pushed');
  if (branch === base) throw new Error(`${branch} is the default branch; push a branch of its own`);
  if (git('status', '--porcelain', '--untracked-files=no')) throw new Error('there are changes without a commit; the gate would test something else than what is pushed');

  let scripts = {};
  const manifest = path.join(root, 'package.json');
  if (fs.existsSync(manifest)) scripts = JSON.parse(fs.readFileSync(manifest, 'utf8')).scripts || {};
  if (scripts['push:gate']) {
    const unknown = git('ls-files', '--others', '--exclude-standard', '--directory', '--no-empty-directory', root).split('\n').filter(Boolean);
    if (unknown.length) throw new Error(`the gate could pass because of files that are not in the commit: ${unknown.slice(0, 5).join(', ')}${unknown.length > 5 ? ` and ${unknown.length - 5} more` : ''}\nCommit them, or name them in .gitignore or .git/info/exclude. Nothing was pushed`);
    const manager = fs.existsSync(path.join(root, 'pnpm-lock.yaml')) ? 'pnpm' : fs.existsSync(path.join(root, 'yarn.lock')) ? 'yarn' : 'npm';
    if (spawnSync(`${manager} run push:gate`, { cwd: root, shell: true, stdio: ['ignore', 'inherit', 'inherit'] }).status !== 0) throw new Error('the gate failed; nothing was pushed');
    if (git('rev-parse', 'HEAD') !== head) throw new Error('the commit changed while the gate ran; nothing was pushed');
  } else console.log('no push:gate script in package.json; pushing without a gate');

  const pushed = spawnSync('git', ['push', '--set-upstream', 'origin', `${head}:refs/heads/${branch}`], { stdio: ['ignore', 'inherit', 'inherit'] });
  if (pushed.status !== 0) throw new Error('git push failed');
  const ref = `refs/heads/${branch}`;
  const remote = git('ls-remote', url, ref).split('\n').map(line => line.split('\t')).find(row => row[1] === ref)?.[0] || '';
  if (remote !== head) throw new Error(`the remote has ${remote.slice(0, 8) || 'nothing'}, not ${head.slice(0, 8)}`);
  console.log(`pushed: ${branch} ${head.slice(0, 8)}, the same on the remote`);
}

if (require.main === module) {
  if (process.argv.length > 2) { console.log('Usage: harness push   runs the package script push:gate, pushes the current branch, compares the remote commit'); process.exit(process.argv[2] === '--help' ? 0 : 2); }
  try { push(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}

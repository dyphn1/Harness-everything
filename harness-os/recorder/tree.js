'use strict';

// Tree hashes bind facts to content, not to time. The old stop-gate compared lastVerifyAt with
// lastEditAt (problem P4): a check that ran before an edit could still look fresh after a clock
// skew or a rebase. Here a check counts only for the exact tree it ran against.

const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

function git(cwd, args, env = {}) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...env, GIT_TERMINAL_PROMPT: '0' } });
  if (result.status !== 0) {
    const error = new Error(`git ${args.join(' ')} failed: ${(result.stderr || '').trim()}`);
    error.code = 'HOS_GIT';
    throw error;
  }
  return result.stdout.trim();
}

function gitDir(cwd) {
  return path.resolve(cwd, git(cwd, ['rev-parse', '--git-common-dir']));
}

// Hash of the working tree as it would be committed with `git add -A`, computed in a throwaway
// index so the user's real index is never touched.
function workingTreeHash(cwd) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hos-index-'));
  const index = path.join(tmp, 'index');
  try {
    const env = { GIT_INDEX_FILE: index };
    // Start from a copy of the real index so git's stat cache lets `add -A` skip unchanged files
    // (decision 84: the tree is now also read after shell commands, so it has to be cheap). The
    // real index itself is never written.
    let seeded = false;
    try {
      const real = path.resolve(cwd, git(cwd, ['rev-parse', '--git-path', 'index']));
      if (fs.existsSync(real)) {
        fs.copyFileSync(real, index);
        // Keep the index's own mtime so git's racy-entry check works as it does on the real one.
        const stat = fs.statSync(real);
        fs.utimesSync(index, stat.atime, stat.mtime);
        seeded = true;
      }
    } catch (_) { seeded = false; }
    if (!seeded) { try { git(cwd, ['read-tree', 'HEAD'], env); } catch (_) { /* unborn branch: start empty */ } }
    git(cwd, ['add', '-A', '.'], env);
    return git(cwd, ['write-tree'], env);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function commitTreeHash(cwd, rev) {
  return git(cwd, ['rev-parse', `${rev}^{tree}`]);
}

module.exports = { git, gitDir, workingTreeHash, commitTreeHash };

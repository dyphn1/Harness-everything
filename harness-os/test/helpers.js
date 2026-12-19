'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const GIT_ENV = {
  GIT_AUTHOR_NAME: 'hos-test', GIT_AUTHOR_EMAIL: 'hos-test@example.invalid',
  GIT_COMMITTER_NAME: 'hos-test', GIT_COMMITTER_EMAIL: 'hos-test@example.invalid',
  GIT_CONFIG_NOSYSTEM: '1', HOME: os.tmpdir(),
};

function sh(cwd, cmd, args, extraEnv = {}) {
  const result = spawnSync(cmd, args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV, ...extraEnv } });
  if (result.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

// A throwaway repo with a bare "origin", so pre-push input can be produced realistically.
function tempRepo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hos-repo-'));
  const origin = path.join(root, 'origin.git');
  const work = path.join(root, 'work');
  sh(root, 'git', ['init', '-q', '--bare', origin]);
  sh(root, 'git', ['init', '-q', '-b', 'main', work]);
  fs.writeFileSync(path.join(work, 'README.md'), 'hello\n');
  sh(work, 'git', ['add', '-A']);
  sh(work, 'git', ['commit', '-q', '-m', 'init']);
  sh(work, 'git', ['remote', 'add', 'origin', origin]);
  sh(work, 'git', ['push', '-q', 'origin', 'main']);
  return {
    root, work,
    git: (...args) => sh(work, 'git', args),
    write: (rel, text) => { fs.mkdirSync(path.dirname(path.join(work, rel)), { recursive: true }); fs.writeFileSync(path.join(work, rel), text); },
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}

module.exports = { tempRepo, sh, GIT_ENV };

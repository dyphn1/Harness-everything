'use strict';
// A command that the fixed list knows is a check without a look at the repository. That is only right while every command that
// detectRoot can offer is on the list, or starts with a word for which the repository is read.
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { detectRoot, isVerificationCommand } = require('../scripts/lib/verification-contract');

const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'verify-detect-')));
test.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
function repository(name, files) {
  const dir = path.join(base, name);
  fs.mkdirSync(dir);
  assert.equal(childProcess.spawnSync('git', ['init', '-q'], { cwd: dir }).status, 0);
  for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), text);
  return dir;
}
const scripts = JSON.stringify({ scripts: Object.fromEntries(['lint', 'test', 'check', 'typecheck', 'verify', 'build'].map(name => [name, 'true'])) });
const everything = {
  'package.json': scripts, '.pre-commit-config.yaml': '', Makefile: 'test:\ncheck:\nlint:\nci:\n', justfile: 'test:\ncheck:\nci:\n',
  'pyproject.toml': '[tool.pytest.x]\n[tool.ruff]\n[tool.poetry]\n', 'tsconfig.json': '{}', 'eslint.config.js': '', 'tox.ini': '', 'noxfile.py': '',
  'mkdocs.yml': '', 'Cargo.toml': '', 'go.mod': '',
};
const empty = repository('empty', {});

test('every command that a repository offers counts as a check there', () => {
  for (const lock of ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock']) {
    const dir = repository(lock, { ...everything, [lock]: '' });
    const { checks, candidates } = detectRoot(dir);
    const offered = [...checks, ...candidates].filter(({ source }) => source !== 'git-hook').map(({ run }) => run);
    assert.ok(offered.length >= 20, offered.join());
    for (const command of offered) assert.equal(isVerificationCommand(command, { cwd: dir, root: dir }), true, command);
  }
});

test('a command that only some repositories offer counts only there', () => {
  for (const command of ['tox', 'nox', 'ruff check .', 'pre-commit run --all-files']) assert.equal(isVerificationCommand(command, { cwd: empty, root: empty }), false, command);
});

test('an everyday command starts no program', () => {
  const real = childProcess.spawnSync;
  childProcess.spawnSync = (...args) => { throw new Error(`started ${args.slice(0, 2).join(' ')}`); };
  try {
    for (const [command, verifies] of [['ls -la', false], ['git status', false], ['git commit -m x', false], ['node x.js', false], ['npm test', true], ['cargo test', true]]) {
      assert.equal(isVerificationCommand(command, { cwd: empty, root: empty }), verifies, command);
    }
  } finally { childProcess.spawnSync = real; }
});

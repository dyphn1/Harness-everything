'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { repoRoot, stateDir } = require('../lib/paths');
const { sense, summary } = require('../lib/sense');

function fixture() { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-sense-')); const env = { HARNESS_HOME: path.join(dir, 'home'), SHELL: '/bin/zsh' }; return { dir, env }; }
function git(dir, args) { const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); }
function init(dir) { fs.mkdirSync(dir, { recursive: true }); git(dir, ['init']); }
test('paths resolve repository, state directory, and non-repository', () => {
  const { dir, env } = fixture(); const repo = path.join(dir, 'repo'); init(repo);
  assert.equal(fs.realpathSync.native(repoRoot(repo)), fs.realpathSync.native(repo)); // macOS /var alias, Windows 8.3 (E-0011)
  assert.match(stateDir(repo, env), /state/);
  assert.equal(repoRoot(dir), null); assert.equal(path.basename(stateDir(dir, env)), 'no-repo');
});
test('sense detects package managers, host override, linked worktrees and summarizes', () => {
  const { dir, env } = fixture(); const repo = path.join(dir, 'repo'); init(repo);
  fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ scripts: { test: 'node test.js' } }));
  let fp = sense({ cwd: repo, env, host: 'codex' });
  assert.equal(fp.test_cmd, 'npm test'); assert.equal(fp.pkg_manager, 'npm'); assert.equal(fp.host, 'codex');
  fs.writeFileSync(path.join(repo, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n');
  fp = sense({ cwd: repo, env }); assert.equal(fp.test_cmd, 'pnpm test');
  assert.match(summary(fp), new RegExp(`OS ${process.platform}; host unknown`)); assert.ok(summary(fp).length <= 600);
  const linked = path.join(dir, 'linked'); git(repo, ['worktree', 'add', '-b', 'linked', linked]);
  assert.equal(sense({ cwd: linked, env }).worktree, 'linked');
});
test('sense cache invalidates when package manifest mtime changes and reports outside-git', () => {
  const { dir, env } = fixture(); const repo = path.join(dir, 'repo'); init(repo);
  const manifest = path.join(repo, 'package.json'); fs.writeFileSync(manifest, JSON.stringify({ scripts: { test: 'a' } }));
  assert.equal(sense({ cwd: repo, env }).test_cmd, 'npm test');
  fs.writeFileSync(manifest, JSON.stringify({ scripts: {} })); fs.utimesSync(manifest, new Date(Date.now() + 2000), new Date(Date.now() + 2000));
  assert.equal(sense({ cwd: repo, env }).test_cmd, null);
  assert.equal(sense({ cwd: dir, env }).repo_root, null);
});

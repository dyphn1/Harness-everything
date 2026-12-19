'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { handle, repoRel } = require('../lib/core');

function initRepo(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const git = (args) => spawnSync('git', args, { cwd: dir, stdio: 'ignore' });
  git(['init']);
  git(['config', 'user.email', 'test@example.com']);
  git(['config', 'user.name', 'Test']);
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'node --test' } }));
  fs.writeFileSync(path.join(dir, 'a.js'), 'before');
  git(['add', '.']);
  git(['commit', '-m', 'init']);
}

test('core stop returns the witness gap directly', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-core-'));
  const repo = path.join(home, 'repo');
  initRepo(repo);
  const env = process.env.HARNESS_HOME; process.env.HARNESS_HOME = path.join(home, 'harness');
  try {
    handle({ host: 'claude-code', hook: 'session-start', session: 'direct', cwd: repo });
    fs.writeFileSync(path.join(repo, 'a.js'), 'after');
    const result = handle({ host: 'claude-code', hook: 'stop', session: 'direct', cwd: repo });
    assert.match(result.stopReason, /no passing test run/);
  } finally { if (env === undefined) delete process.env.HARNESS_HOME; else process.env.HARNESS_HOME = env; fs.rmSync(home, { recursive: true, force: true }); }
});

test('F4a: core.handle pre-action Write into new nested dir under symlinked repo delivers path-addressed entry', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-core-f4a-'));
  const repo = path.join(home, 'repo');
  initRepo(repo);
  const expDir = path.join(repo, '.harness', 'experiences');
  fs.mkdirSync(expDir, { recursive: true });
  fs.writeFileSync(
    path.join(expDir, 'nested-path-rule.json'),
    JSON.stringify({
      id: 'nested-path-rule',
      scope: 'repo',
      status: 'active',
      address: {
        phase: ['pre-action'],
        action: ['Write'],
        path: '^(ci|v2/test)/.*\\.test\\.m?js$',
      },
      text: 'Watch nested test file writes.',
      witness: 'nested test write checked',
      source: 'test',
    })
  );
  fs.mkdirSync(path.join(repo, 'v2', 'test'), { recursive: true });
  const aliasRepo = path.join(home, 'alias-repo');
  fs.symlinkSync(repo, aliasRepo, 'dir');

  const env = process.env.HARNESS_HOME;
  process.env.HARNESS_HOME = path.join(home, 'harness');
  try {
    handle({ host: 'claude-code', hook: 'session-start', session: 'f4a', cwd: aliasRepo });
    const target = path.join(aliasRepo, 'v2', 'test', 'newsub', 'sig.test.js');
    const res = handle({
      host: 'claude-code',
      hook: 'pre-action',
      session: 'f4a',
      cwd: aliasRepo,
      action: 'Write',
      path: target,
      content: 'test',
    });
    assert.match(res.context || '', /Watch nested test file writes/);
  } finally {
    if (env === undefined) delete process.env.HARNESS_HOME; else process.env.HARNESS_HOME = env;
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('F4b: repoRel treats in-repo ..foo/x.js as inside the repo (E-0019)', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-core-f4b-'));
  const repo = path.join(home, 'repo');
  initRepo(repo);
  try {
    assert.equal(typeof repoRel, 'function');
    assert.equal(repoRel(repo, path.join(repo, '..foo', 'x.js')), '..foo/x.js');
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

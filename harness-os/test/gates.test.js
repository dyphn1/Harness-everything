'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { decide, runPrePush } = require('../gates/git-floor');
const { isCode, isPrivateData } = require('../gates/policy');
const { recordCheck } = require('../recorder');
const { tempRepo } = require('./helpers');

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);

test('decide: code change needs a passing check bound to the pushed tree', () => {
  assert.equal(decide({ changedFiles: ['README.md'], tipTree: A, checks: [] }).decision, 'allow', 'docs-only push is not gated');
  assert.equal(decide({ changedFiles: ['src/a.js'], tipTree: A, checks: [] }).reasons[0].code, 'no-verification-for-tree');
  assert.equal(decide({ changedFiles: ['src/a.js'], tipTree: A, checks: [{ ok: true, tree: B }] }).decision, 'block', 'a check on another tree proves nothing');
  assert.equal(decide({ changedFiles: ['src/a.js'], tipTree: A, checks: [{ ok: true, tree: null }] }).decision, 'block', 'an unbound check proves nothing');
  assert.equal(decide({ changedFiles: ['src/a.js'], tipTree: A, checks: [{ ok: false, tree: A }] }).reasons[0].code, 'verification-failed-on-tree');
  assert.equal(decide({ changedFiles: ['src/a.js'], tipTree: A, checks: [{ ok: false, tree: A }, { ok: true, tree: A }] }).decision, 'allow');
});

test('decide: private data paths are blocked only in a repo marked public', () => {
  const files = ['zh-routing-eval/fresh/holdout.jsonl'];
  assert.equal(decide({ changedFiles: files, tipTree: A, checks: [], publicRepo: true }).reasons[0].code, 'private-data-in-public-repo');
  assert.equal(decide({ changedFiles: files, tipTree: A, checks: [], publicRepo: false }).decision, 'allow');
  assert.ok(isPrivateData('.git/harness-os/ledger/run.jsonl'));
  assert.ok(isPrivateData('x/step-facts.jsonl'));
  assert.ok(!isPrivateData('harness-os/recorder/ledger.js'));
  assert.ok(isCode('a/b.ts') && !isCode('docs/a.md'));
});

function pushInput(repo) {
  const sha = repo.git('rev-parse', 'HEAD');
  const remote = repo.git('rev-parse', 'origin/main');
  return `refs/heads/main ${sha} refs/heads/main ${remote}\n`;
}

test('pre-push end to end: blocks unverified code, allows after a tree-bound check', () => {
  const repo = tempRepo();
  try {
    repo.write('src/a.js', 'module.exports = 1;\n');
    repo.git('add', '-A'); repo.git('commit', '-q', '-m', 'code');
    const log = [];
    const blocked = runPrePush({ cwd: repo.work, stdinText: pushInput(repo), env: {}, log: line => log.push(line) });
    assert.equal(blocked.exitCode, 1);
    assert.match(log.join('\n'), /no-verification-for-tree/);
    const report = runPrePush({ cwd: repo.work, stdinText: pushInput(repo), env: { HARNESS_OS_GIT_FLOOR: 'report' }, log: () => {} });
    assert.equal(report.exitCode, 0, 'report mode never blocks');
    assert.equal(report.results[0].decision, 'block', 'but still records what it would do');
    recordCheck({ cwd: repo.work, runId: 'dev', allow: () => true, command: process.execPath, args: ['-e', 'process.exit(0)'] });
    const allowed = runPrePush({ cwd: repo.work, stdinText: pushInput(repo), env: {}, log: () => {} });
    assert.equal(allowed.exitCode, 0);
    repo.write('src/a.js', 'module.exports = 2;\n');
    repo.git('commit', '-q', '-am', 'edit after check');
    assert.equal(runPrePush({ cwd: repo.work, stdinText: pushInput(repo), env: {}, log: () => {} }).exitCode, 1, 'an edit after the check needs a new check');
  } finally { repo.cleanup(); }
});

test('pre-push ignores branch deletions and docs-only pushes', () => {
  const repo = tempRepo();
  try {
    repo.write('docs/x.md', '# x\n');
    repo.git('add', '-A'); repo.git('commit', '-q', '-m', 'docs');
    assert.equal(runPrePush({ cwd: repo.work, stdinText: pushInput(repo), env: {}, log: () => {} }).exitCode, 0);
    const zero = '0'.repeat(40);
    assert.equal(runPrePush({ cwd: repo.work, stdinText: `(delete) ${zero} refs/heads/old ${'1'.repeat(40)}\n`, env: {}, log: () => {} }).results.length, 0);
  } finally { repo.cleanup(); }
});

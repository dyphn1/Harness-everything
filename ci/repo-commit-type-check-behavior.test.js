#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const CHECK = path.join(__dirname, '..', 'scripts', 'commit-type-check.js');
const RELEASERC = fs.readFileSync(path.join(__dirname, '..', '.releaserc.json'), 'utf8');
const SKILL = 'skills/dev/demo/SKILL.md';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'commit-type-'));
const git = (...args) => execFileSync('git', [
  '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args,
], { cwd: root, encoding: 'utf8' }).trim();
const head = () => git('rev-parse', 'HEAD');
let serial = 0;

function commit(message, file) {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), `${serial += 1}\n`);
  git('add', '--', file);
  git('commit', '-q', '-m', message);
  return head();
}

function check(base, tip = head()) {
  return spawnSync(process.execPath, [CHECK], {
    cwd: root, encoding: 'utf8', env: { ...process.env, PR_BASE_SHA: base, PR_HEAD_SHA: tip },
  });
}

function run(message, file) {
  const base = head();
  commit(message, file);
  return check(base);
}

try {
  git('init', '-q');
  commit('chore: init', '.seed');
  fs.writeFileSync(path.join(root, '.releaserc.json'), RELEASERC);

  // A behaviour change without a releasing commit is named with its file and the passing types.
  let base = head();
  commit('docs(demo): change what the skill says', SKILL);
  let result = check(base);
  assert.equal(result.status, 1, result.stderr);
  for (const text of [SKILL, 'feat, fix, perf, refactor, build, revert']) assert.ok(result.stderr.includes(text), result.stderr);

  for (const file of ['skills/dev/demo/references/a.md', 'skills/dev/demo/scripts/a.js', 'hooks/scripts/a.js', 'hooks/hooks.json']) {
    result = run('chore: change behaviour', file);
    assert.equal(result.status, 1, `${file}\n${result.stderr}`);
    assert.ok(result.stderr.includes(file), result.stderr);
  }

  // One releasing commit in the pull request is enough: that is also how a rejected branch is repaired.
  base = head();
  commit('docs(demo): change what the skill says', SKILL);
  assert.equal(check(base).status, 1);
  git('commit', '-q', '--allow-empty', '-m', 'fix(demo): change what the skill says');
  assert.equal(check(base).status, 0);

  // Releasing types, breaking commits and git's own revert message pass.
  for (const message of [
    'fix: change', 'feat(demo): change', 'docs!: change', 'docs(demo)!: change',
    'docs: change\n\nBREAKING CHANGE: contract', 'Revert "feat: change"\n\nThis reverts commit abc123.',
  ]) {
    result = run(message, SKILL);
    assert.equal(result.status, 0, `${message}\n${result.stderr}`);
  }

  // A real docs-only commit passes, as do files outside the behaviour set.
  for (const file of ['docs/a.md', 'evals/demo/eval.yaml', 'hooks/README.md', 'plugins/x/skills/demo/SKILL.md', 'ci/a.test.js']) {
    result = run('docs: change', file);
    assert.equal(result.status, 0, `${file}\n${result.stderr}`);
  }

  base = head();
  git('checkout', '-q', '-b', 'side');
  commit('fix: side', SKILL);
  git('checkout', '-q', '-');
  commit('docs: main', 'docs/b.md');
  git('merge', '-q', '--no-ff', '-m', 'Merge side', 'side');
  result = check(base);
  assert.equal(result.status, 0, result.stderr);

  // A change made while merging counts, and one that is taken back does not.
  base = head();
  git('checkout', '-q', '-b', 'side2');
  commit('docs: side', 'docs/c.md');
  git('checkout', '-q', '-');
  commit('docs: main', 'docs/d.md');
  git('merge', '-q', '--no-ff', '--no-commit', 'side2');
  fs.writeFileSync(path.join(root, SKILL), 'changed in the merge\n');
  git('commit', '-q', '-a', '-m', 'Merge side2');
  assert.equal(check(base).status, 1);
  base = head();
  const before = fs.readFileSync(path.join(root, SKILL), 'utf8');
  commit('docs: try', SKILL);
  fs.writeFileSync(path.join(root, SKILL), before);
  git('commit', '-q', '-a', '-m', 'docs: undo');
  assert.equal(check(base).status, 0);

  // Only the range is checked, and an unreadable range never passes.
  assert.equal(check(head()).status, 0);
  assert.notEqual(check('0'.repeat(40)).status, 0);
  assert.notEqual(check('').status, 0);

  // The releasing types come from .releaserc.json, not from a copy.
  const config = JSON.parse(RELEASERC);
  config.plugins[0][1].releaseRules.push({ type: 'docs', release: 'patch' });
  fs.writeFileSync(path.join(root, '.releaserc.json'), JSON.stringify(config));
  result = run('docs: change', SKILL);
  assert.equal(result.status, 0, result.stderr);
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}

console.log('commit-type-check behaviour: PASS');

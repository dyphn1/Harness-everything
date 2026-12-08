'use strict';

// End-to-end contract test for the explicit review-findings v1 check.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const CLI = path.resolve(__dirname, '../skills/verification/code-review/scripts/review-findings.js');
const ROOT = path.resolve(__dirname, '..');
const { checkReview } = require(CLI);
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'review-findings-'));
const gitConfig = path.join(scratch, 'empty.gitconfig');
fs.writeFileSync(gitConfig, '');
const ENV = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))),
  GIT_CONFIG_GLOBAL: gitConfig,
  GIT_CONFIG_SYSTEM: gitConfig,
  GIT_TERMINAL_PROMPT: '0',
};

function git(cwd, args, date) {
  const env = { ...ENV };
  if (date) Object.assign(env, { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date });
  const result = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
  assert.strictEqual(result.status, 0, `fixture git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function repo() {
  const cwd = fs.mkdtempSync(path.join(scratch, 'repo-'));
  git(cwd, ['init', '-q']);
  git(cwd, ['config', 'user.name', 'Fixture']);
  git(cwd, ['config', 'user.email', 'fixture@example.invalid']);
  git(cwd, ['config', 'commit.gpgsign', 'false']);
  fs.writeFileSync(path.join(cwd, 'source.txt'), 'before\nkeep\n');
  fs.writeFileSync(path.join(cwd, 'removed.txt'), 'removed\nstays\n');
  fs.writeFileSync(path.join(cwd, 'old-name.txt'), 'rename-before\nrename-keep\n');
  const baseDate = '2026-01-01T00:00:00Z';
  git(cwd, ['add', '-A']);
  git(cwd, ['commit', '-q', '-m', 'base'], baseDate);
  const base = git(cwd, ['rev-parse', 'HEAD']);
  fs.writeFileSync(path.join(cwd, 'source.txt'), 'after\nkeep\n');
  fs.rmSync(path.join(cwd, 'removed.txt'));
  fs.renameSync(path.join(cwd, 'old-name.txt'), path.join(cwd, 'new-name.txt'));
  fs.writeFileSync(path.join(cwd, 'new-name.txt'), 'rename-after\nrename-keep\n');
  git(cwd, ['add', '-A']);
  git(cwd, ['commit', '-q', '-m', 'head'], '2026-01-02T00:00:00Z');
  return { cwd, base, head: git(cwd, ['rev-parse', 'HEAD']) };
}

function finding() {
  return {
    id: 'R-1',
    title: 'Changed behavior is not validated',
    location: { path: 'source.txt', side: 'new', line: 1 },
    violates: 'The changed behavior must be validated.',
    witness: {
      start: 'The candidate change is present.',
      input: 'Run the affected command.',
      expected: 'The change is validated.',
      actual: 'The command accepts the invalid state.',
      positiveControl: 'A valid state continues to pass.',
    },
    evidenceTier: 'executed',
    evidenceRef: 'node test-fixture.js:1 (exit 1); positive control: valid input (exit 0)',
    scope: 'in-scope',
    severity: 'P2',
    reviewDisposition: 'blocker',
    cause: 'The validation path omits the changed state.',
    suggestion: 'Validate the state before accepting it.',
    boundary: { paths: ['source.txt'], limits: null },
    minimalChange: 'Add one validation check.',
    acceptance: {
      check: 'node test-fixture.js',
      expected: 'The invalid state fails and the valid control passes.',
      regression: {
        negative: 'Invalid state is accepted.',
        positiveControl: 'Valid state is accepted.',
      },
    },
  };
}

function document(overrides = {}) {
  return {
    schemaVersion: 1,
    reviewedDiff: { base, head },
    findings: [finding()],
    ...overrides,
  };
}

function checked(input, options = {}) {
  return checkReview({ document: input, base, head, repo: options.repo || cwd });
}

function run(cwd, base, head, document) {
  const file = path.join(scratch, 'review.json');
  fs.writeFileSync(file, JSON.stringify(document));
  return spawnSync(process.execPath, [CLI, 'check', '--file', file, '--base', base, '--head', head, '--repo', cwd, '--json'], {
    cwd, env: ENV, encoding: 'utf8',
  });
}

const { cwd, base, head } = repo();
const result = run(cwd, base, head, document());
assert.strictEqual(result.status, 0, result.stderr);
const parsed = JSON.parse(result.stdout);
assert.strictEqual(parsed.ok, true);
assert.strictEqual(parsed.report.findings[0].id, 'R-1');
assert.strictEqual(parsed.report.findings[0].insideDiff, true,
  'changed-line citation is derived from the reviewed base/head diff');

const unchanged = finding();
unchanged.id = 'R-2';
unchanged.location = { path: 'source.txt', side: 'new', line: 2 };
let outcome = checked(document({ findings: [unchanged] }));
assert.strictEqual(outcome.ok, true);
assert.strictEqual(outcome.report.findings[0].insideDiff, false,
  'an unchanged consumer cite is valid and annotated outside the diff');

const oldDeleted = finding();
oldDeleted.id = 'R-3';
oldDeleted.location = { path: 'removed.txt', side: 'old', line: 1 };
const oldRenamed = finding();
oldRenamed.id = 'R-4';
oldRenamed.location = { path: 'old-name.txt', side: 'old', line: 1 };
const newRenamed = finding();
newRenamed.id = 'R-5';
newRenamed.location = { path: 'new-name.txt', side: 'new', line: 1 };
outcome = checked(document({ findings: [oldDeleted, oldRenamed, newRenamed] }));
assert.strictEqual(outcome.ok, true, JSON.stringify(outcome.diagnostics));
assert.deepStrictEqual(outcome.report.findings.map(item => item.insideDiff), [true, true, true],
  'deleted and renamed locations are evaluated on their cited side');

outcome = checked(document({ findings: [] }));
assert.strictEqual(outcome.ok, true, JSON.stringify(outcome.diagnostics));
assert.deepStrictEqual(outcome.report.findings, [], 'an explicit empty findings array is a valid zero-findings report');

const unresolved = finding();
unresolved.id = 'R-6';
unresolved.scope = 'unresolved';
unresolved.violates = null;
unresolved.evidenceTier = 'inconclusive';
unresolved.evidenceRef = 'Reason: the required trace is unavailable in this run.';
for (const key of ['cause', 'suggestion', 'boundary', 'minimalChange', 'acceptance']) unresolved[key] = null;
outcome = checked(document({ findings: [unresolved] }));
assert.strictEqual(outcome.ok, true, JSON.stringify(outcome.diagnostics));
assert.strictEqual(outcome.report.findings[0].scope, 'unresolved');
assert.strictEqual(outcome.report.findings[0].evidenceRef, unresolved.evidenceRef);
assert.strictEqual(outcome.report.findings[0].suggestion, null,
  'unresolved and inconclusive findings remain visible with explicit reasons and nullable repair fields');

for (const key of ['suggestion', 'boundary', 'minimalChange', 'acceptance']) {
  const invalid = finding();
  delete invalid[key];
  outcome = checked(document({ findings: [invalid] }));
  assert.strictEqual(outcome.ok, false, `missing ${key} must fail`);
  assert.ok(outcome.diagnostics.some(item => item.path === `findings[0].${key}`), JSON.stringify(outcome.diagnostics));
}

const blankSuggestion = finding();
blankSuggestion.suggestion = '  ';
outcome = checked(document({ findings: [blankSuggestion] }));
assert.strictEqual(outcome.ok, false);
assert.ok(outcome.diagnostics.some(item => item.path === 'findings[0].suggestion'));

const missingControl = finding();
delete missingControl.witness.positiveControl;
outcome = checked(document({ findings: [missingControl] }));
assert.strictEqual(outcome.ok, false);
assert.ok(outcome.diagnostics.some(item => item.path === 'findings[0].witness.positiveControl'));

const badEnum = finding();
badEnum.reviewDisposition = 'accepted';
outcome = checked(document({ findings: [badEnum] }));
assert.strictEqual(outcome.ok, false);
assert.ok(outcome.diagnostics.some(item => item.path === 'findings[0].reviewDisposition'));

const badEvidenceTier = finding();
badEvidenceTier.evidenceTier = 'verified';
outcome = checked(document({ findings: [badEvidenceTier] }));
assert.strictEqual(outcome.ok, false);
assert.ok(outcome.diagnostics.some(item => item.path === 'findings[0].evidenceTier'));

const malformedBoundary = finding();
malformedBoundary.boundary.paths = [];
outcome = checked(document({ findings: [malformedBoundary] }));
assert.strictEqual(outcome.ok, false);
assert.ok(outcome.diagnostics.some(item => item.path === 'findings[0].boundary.paths'));

const malformedAcceptance = finding();
delete malformedAcceptance.acceptance.regression.positiveControl;
outcome = checked(document({ findings: [malformedAcceptance] }));
assert.strictEqual(outcome.ok, false);
assert.ok(outcome.diagnostics.some(item => item.path === 'findings[0].acceptance.regression.positiveControl'));

const duplicate = finding();
outcome = checked(document({ findings: [finding(), duplicate] }));
assert.strictEqual(outcome.ok, false);
assert.ok(outcome.diagnostics.some(item => item.path === 'findings[1].id' && /duplicate/.test(item.message)));

outcome = checked(document({ schemaVersion: 2 }));
assert.strictEqual(outcome.ok, false);
assert.ok(outcome.diagnostics.some(item => item.path === 'schemaVersion'));

outcome = checked(document({ unexpected: true }));
assert.strictEqual(outcome.ok, false);
assert.ok(outcome.diagnostics.some(item => item.path === '$.unexpected'));

const malformedSha = document();
malformedSha.reviewedDiff = { base: 'not-a-commit-id', head };
outcome = checked(malformedSha);
assert.strictEqual(outcome.ok, false);
assert.ok(outcome.diagnostics.some(item => item.path === 'reviewedDiff.base'));

const wrongPair = document();
wrongPair.reviewedDiff = { base: '0'.repeat(40), head };
outcome = checked(wrongPair);
assert.strictEqual(outcome.ok, false);
assert.ok(outcome.diagnostics.some(item => item.path === 'reviewedDiff.base'));

const wrongHead = document();
wrongHead.reviewedDiff = { base, head: '0'.repeat(40) };
outcome = checked(wrongHead);
assert.strictEqual(outcome.ok, false);
assert.ok(outcome.diagnostics.some(item => item.path === 'reviewedDiff.head'));

const forged = finding();
forged.insideDiff = true;
outcome = checked(document({ findings: [forged] }));
assert.strictEqual(outcome.ok, false);
assert.ok(outcome.diagnostics.some(item => item.path === 'findings[0].insideDiff'));

for (const location of [
  { path: '../source.txt', side: 'new', line: 1 },
  { path: 'source.txt', side: 'new', line: 0 },
  { path: 'missing.txt', side: 'new', line: 1 },
  { path: 'source.txt', side: 'new', line: 99 },
]) {
  const invalid = finding();
  invalid.location = location;
  outcome = checked(document({ findings: [invalid] }));
  assert.strictEqual(outcome.ok, false, JSON.stringify(location));
  assert.ok(outcome.diagnostics.some(item => /location/.test(item.path)), JSON.stringify(outcome.diagnostics));
}

const invalidJson = path.join(scratch, 'invalid.json');
fs.writeFileSync(invalidJson, '```json\n{"schemaVersion":1');
let cli = spawnSync(process.execPath, [CLI, 'check', '--file', invalidJson, '--base', base, '--head', head, '--repo', cwd, '--json'], {
  cwd, env: ENV, encoding: 'utf8',
});
assert.strictEqual(cli.status, 2);
assert.match(JSON.parse(cli.stdout).diagnostics[0].message, /invalid JSON/);

const uncheckedFile = path.join(scratch, 'unchecked.json');
fs.writeFileSync(uncheckedFile, JSON.stringify(document()));
cli = spawnSync(process.execPath, [CLI, 'check', '--file', uncheckedFile, '--base', base, '--head', head, '--repo', scratch, '--json'], {
  cwd, env: ENV, encoding: 'utf8',
});
assert.strictEqual(cli.status, 3);
const unchecked = JSON.parse(cli.stdout);
assert.strictEqual(unchecked.ok, true);
assert.strictEqual(unchecked.verification, 'unchecked');
assert.strictEqual(unchecked.report.findings[0].insideDiff.status, 'unchecked');
assert.match(unchecked.report.findings[0].insideDiff.diagnostic, /not inside a Git repository/);

const legacyReport = path.join(scratch, 'legacy-report.md');
fs.writeFileSync(legacyReport, 'Legacy Markdown report body.\n\nSTATUS: DONE\n');
cli = spawnSync('npm', ['run', 'report', '--', 'check', '--file', legacyReport], { cwd: ROOT, env: ENV, encoding: 'utf8' });
assert.strictEqual(cli.status, 0, cli.stderr);

console.log('PASS review-findings v1 validation matrix and legacy report control');

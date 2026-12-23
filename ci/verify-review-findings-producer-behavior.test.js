// Refs #648
'use strict';

// End-to-end producer contract for opt-in review findings sidecars.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const CODE_REVIEW = path.join(ROOT, 'skills/verification/code-review');
const SECURITY_REVIEW = path.join(ROOT, 'skills/verification/security-review');
const PLUGIN = path.join(ROOT, 'plugins/harness-everything/skills');
const SOURCE_CHECKER = path.join(path.dirname(SECURITY_REVIEW), 'code-review/scripts/review-findings.js');
const SOURCE_TEMPLATE = path.join(CODE_REVIEW, 'templates/finding.template.md');
const SECURITY_TEMPLATE = path.join(SECURITY_REVIEW, 'templates/finding.template.md');
const SOURCE_GUIDE = path.join(CODE_REVIEW, 'references/review-playbook.md');
const SECURITY_GUIDE = path.join(SECURITY_REVIEW, 'references/security-checklist.md');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'review-producer-648-'));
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

function fixtureRepo() {
  const cwd = fs.mkdtempSync(path.join(scratch, 'repo-'));
  git(cwd, ['init', '-q']);
  git(cwd, ['config', 'user.name', 'Fixture']);
  git(cwd, ['config', 'user.email', 'fixture@example.invalid']);
  fs.writeFileSync(path.join(cwd, 'source.txt'), 'before\nunchanged\n');
  git(cwd, ['add', '-A']);
  git(cwd, ['commit', '-q', '-m', 'base'], '2026-01-01T00:00:00Z');
  const base = git(cwd, ['rev-parse', 'HEAD']);
  fs.writeFileSync(path.join(cwd, 'source.txt'), 'after\nunchanged\n');
  git(cwd, ['add', '-A']);
  git(cwd, ['commit', '-q', '-m', 'head'], '2026-01-02T00:00:00Z');
  return { cwd, base, head: git(cwd, ['rev-parse', 'HEAD']) };
}

function finding() {
  return {
    id: 'CR-1',
    title: 'Changed behavior is not validated',
    location: { path: 'source.txt', side: 'new', line: 1 },
    violates: 'The changed behavior must be validated.',
    witness: {
      start: 'The candidate change is present.',
      input: 'Run the affected command.',
      expected: 'The invalid state is rejected.',
      actual: 'The invalid state is accepted.',
      positiveControl: 'A valid state continues to pass.',
    },
    evidenceTier: 'executed',
    evidenceRef: 'node check-fixture.js (exit 1); valid control (exit 0)',
    scope: 'in-scope',
    severity: 'P2',
    reviewDisposition: 'blocker',
    cause: 'The validation path omits the changed state.',
    suggestion: 'Validate the state before accepting it.',
    boundary: { paths: ['source.txt'], limits: null },
    minimalChange: 'Add one validation check.',
    acceptance: {
      check: 'node check-fixture.js',
      expected: 'The invalid state fails and the valid control passes.',
      regression: {
        negative: 'The invalid state is accepted.',
        positiveControl: 'The valid state is accepted.',
      },
    },
  };
}

function report(base, head, findings = [finding()]) {
  return { schemaVersion: 1, reviewedDiff: { base, head }, findings };
}

function run(checker, cwd, base, head, input, command = 'check', accept) {
  const file = path.join(scratch, `${path.basename(checker)}-${command}.json`);
  fs.writeFileSync(file, JSON.stringify(input));
  const args = [checker, command, '--file', file, '--base', base, '--head', head, '--repo', cwd, '--json'];
  if (command === 'render') {
    args.splice(args.length - 1, 1, '--accept', accept);
  }
  return spawnSync(process.execPath, args, { cwd: ROOT, env: ENV, encoding: 'utf8' });
}

function checkerForSecuritySkill(securitySkillRoot) {
  return path.join(path.dirname(securitySkillRoot), 'code-review/scripts/review-findings.js');
}

function inside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}

function assertSecurityReferencesStayInside(skillRoot) {
  function visit(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(file);
        continue;
      }
      if (!entry.isFile() || !/\.md$/i.test(file)) continue;
      const text = fs.readFileSync(file, 'utf8');
      const references = [
        ...[...text.matchAll(/\]\(<?([^\s)>]+)>?(?:\s+[^)]*)?\)/g)].map(match => match[1]),
        ...[...text.matchAll(/`((?:\.\.\/|\.\/)[^`]+)`/g)].map(match => match[1]),
      ];
      for (const reference of references) {
        if (/^(?:https?:|mailto:|#|\/)/i.test(reference)) continue;
        const target = path.resolve(path.dirname(file), reference.split('#')[0]);
        assert.ok(inside(skillRoot, target), `${path.relative(skillRoot, file)}: escaping reference ${reference}`);
      }
    }
  }
  visit(skillRoot);
}

const sourceTemplate = fs.readFileSync(SOURCE_TEMPLATE, 'utf8');
assert.ok(fs.existsSync(SECURITY_TEMPLATE), 'security-review producer template exists');
const securityTemplate = fs.readFileSync(SECURITY_TEMPLATE, 'utf8');
const playbook = fs.readFileSync(SOURCE_GUIDE, 'utf8');
const securityGuide = fs.readFileSync(SECURITY_GUIDE, 'utf8');

for (const [label, text] of [
  ['code-review template', sourceTemplate],
  ['code-review playbook', playbook],
  ['security-review template', securityTemplate],
  ['security-review reporting guide', securityGuide],
]) {
  assert.match(text, /opt[- ]in/i, `${label} states the activation condition`);
  assert.match(text, /\.w\/review-findings\.json/, `${label} names the standalone sidecar`);
  assert.match(text, /findings:\s*\[\]/, `${label} requires explicit zero-findings evidence`);
  assert.match(text, /UNCHECKED/, `${label} makes unavailable validation visible`);
  assert.match(text, /insideDiff/, `${label} says insideDiff is derived and omitted by the producer`);
  for (const field of ['suggestion', 'boundary', 'minimalChange', 'acceptance']) {
    assert.match(text, new RegExp(field), `${label} includes the fixed ${field} field`);
  }
}

assert.match(sourceTemplate, /pin(?:s|ned) (?:the )?(?:reviewed )?base and head/i);
assert.match(securityTemplate, /pin(?:s|ned) (?:the )?(?:reviewed )?base and head/i);
assert.match(securityTemplate, /code-review.*checker|checker.*code-review/i);
assert.match(securityGuide, /code-review.*checker|checker.*code-review/i);
assert.match(securityTemplate, /code-review[\s\S]*references\/review-findings\.md[\s\S]*scripts\/review-findings\.js check/i);
assert.match(securityGuide, /code-review[\s\S]*references\/review-findings\.md[\s\S]*scripts\/review-findings\.js check/i);
assertSecurityReferencesStayInside(SECURITY_REVIEW);
assert.match(playbook, /Markdown.*terminal `STATUS`|terminal `STATUS`.*Markdown/i);
assert.match(securityGuide, /Markdown.*terminal `STATUS`|terminal `STATUS`.*Markdown/i);

const pluginSecurityReview = path.join(PLUGIN, 'security-review');
const pluginCodeChecker = path.join(path.dirname(pluginSecurityReview), 'code-review/scripts/review-findings.js');
assert.strictEqual(checkerForSecuritySkill(SECURITY_REVIEW), SOURCE_CHECKER,
  'security-review source layout resolves the sibling code-review checker');
assert.strictEqual(checkerForSecuritySkill(pluginSecurityReview), pluginCodeChecker,
  'security-review shipped layout resolves the sibling code-review checker');
assert.ok(fs.existsSync(pluginCodeChecker), 'the shipped code-review checker exists');
assert.strictEqual(fs.readFileSync(pluginCodeChecker, 'utf8'), fs.readFileSync(SOURCE_CHECKER, 'utf8'),
  'the shipped checker matches the source checker');
assert.strictEqual(path.resolve(path.dirname(SECURITY_GUIDE), '../templates/finding.template.md'), SECURITY_TEMPLATE,
  'security-review reporting guide points to its own finding template');

const missingCheckerLayout = fs.mkdtempSync(path.join(scratch, 'missing-checker-'));
const missingSecurityReview = path.join(missingCheckerLayout, 'security-review');
const missingGuide = path.join(missingSecurityReview, 'references/security-checklist.md');
fs.mkdirSync(path.dirname(missingGuide), { recursive: true });
fs.copyFileSync(SECURITY_GUIDE, missingGuide);
const unavailableChecker = checkerForSecuritySkill(missingSecurityReview);
assert.strictEqual(fs.existsSync(unavailableChecker), false);
assert.match(fs.readFileSync(missingGuide, 'utf8'), /UNCHECKED[\s\S]*(?:unavailable|not installed|missing)|(?:unavailable|not installed|missing)[\s\S]*UNCHECKED/i,
  'missing checker guidance has a visible unchecked outcome');

const { cwd, base, head } = fixtureRepo();
for (const checker of [SOURCE_CHECKER, pluginCodeChecker]) {
  const result = run(checker, cwd, base, head, report(base, head));
  assert.strictEqual(result.status, 0, result.stderr);
  const checked = JSON.parse(result.stdout);
  assert.strictEqual(checked.verification, 'checked');
  assert.strictEqual(checked.report.findings[0].id, 'CR-1');
  assert.strictEqual(checked.report.findings[0].insideDiff, true);

  const rendered = run(checker, cwd, base, head, report(base, head), 'render', 'CR-1');
  assert.strictEqual(rendered.status, 0, rendered.stderr);
  assert.match(rendered.stdout, /CR-1/);
}

let empty = run(SOURCE_CHECKER, cwd, base, head, report(base, head, []));
assert.strictEqual(empty.status, 0, empty.stderr);
assert.deepStrictEqual(JSON.parse(empty.stdout).report.findings, []);

const forged = finding();
forged.insideDiff = true;
const rejected = run(SOURCE_CHECKER, cwd, base, head, report(base, head, [forged]));
assert.strictEqual(rejected.status, 2);
assert.match(rejected.stdout, /insideDiff/);

const legacy = path.join(scratch, 'ordinary-review.md');
fs.writeFileSync(legacy, 'Ordinary Markdown review.\n\nSTATUS: DONE\n');
const markdown = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'report-write.js'), 'check', '--file', legacy], {
  cwd: ROOT, env: ENV, encoding: 'utf8',
});
assert.strictEqual(markdown.status, 0, markdown.stderr);

console.log('PASS review-findings producer adoption, checker references, and Markdown compatibility');

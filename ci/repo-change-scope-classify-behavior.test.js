// Refs #349
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const yaml = require('js-yaml');
const { test } = require('node:test');
const { classifyPaths, classifyChangeSet } = require('../scripts/change-scope-classify');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'change-scope-classify.js');
const CHANGE_SCOPE_JOB = 'ci-change-scope';
const SELF_REGRESSION_GATE = 'self-regression-gate';
const SELF_REGRESSION_IF = "${{ !cancelled() && (needs.ci-change-scope.result != 'success' || needs.ci-change-scope.outputs.scope != 'docs-only') }}";
const SELF_REGRESSION_GATE_RUN = [
  "printf 'self-regression=%s\\nci-change-scope=%s scope=%s\\n' \"$SELF_REGRESSION_RESULT\" \"$CI_CHANGE_SCOPE_RESULT\" \"$CI_CHANGE_SCOPE\"",
  "if [ \"$SELF_REGRESSION_RESULT\" = 'success' ]; then exit 0; fi",
  "if [ \"$SELF_REGRESSION_RESULT\" = 'skipped' ] && [ \"$CI_CHANGE_SCOPE_RESULT\" = 'success' ] && [ \"$CI_CHANGE_SCOPE\" = 'docs-only' ]; then exit 0; fi",
  'exit 1',
].join('\n') + '\n';

function nulPaths(paths) {
  return paths.length ? Buffer.from(`${paths.join('\0')}\0`) : Buffer.alloc(0);
}

function runGit(cwd, args) {
  return execFileSync('git', ['-C', cwd, ...args], {
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' },
  });
}

function gitText(cwd, ...args) {
  return runGit(cwd, args).toString('utf8').trim();
}

function gitDiffPaths(cwd, base, head) {
  const mergeBase = gitText(cwd, 'merge-base', base, head);
  const bytes = runGit(cwd, ['diff', '--no-renames', '--name-only', '-z', mergeBase, head]);
  return bytes.toString('utf8').slice(0, -1).split('\0');
}

function runClassifier(event, base, head, cwd = ROOT) {
  const result = spawnSync(process.execPath, [SCRIPT, event, base, head], { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  return result.stdout.trim();
}

// This models the condition's truth table, not GitHub's scheduler.
function shouldRunSelfRegression(workflowCancelled, result, scope) {
  return !workflowCancelled && (result !== 'success' || scope !== 'docs-only');
}

function shouldPassSelfRegressionGate(selfRegressionResult, classifierResult, scope) {
  return selfRegressionResult === 'success' || (
    selfRegressionResult === 'skipped' && classifierResult === 'success' && scope === 'docs-only'
  );
}

// Assert the intended scope-gating invariants against parsed workflow documents.
// Taking documents (not git history or whole-file text) keeps unrelated CI edits
// green and lets the oracle be replayed against mutated copies of the YAML.
function assertScopeGating({ ci, release, governance }) {
  const jobs = ci.jobs;
  const classifier = jobs[CHANGE_SCOPE_JOB];
  const selfRegression = jobs['self-regression'];
  const selfRegressionGate = jobs[SELF_REGRESSION_GATE];
  assert.ok(classifier, 'the ci-change-scope job exists');
  assert.ok(selfRegression, 'the self-regression job exists');
  assert.ok(selfRegressionGate, 'the self-regression aggregate gate exists');

  // Every dependency chain that could inherit the docs-only skip has a first
  // job that needs the classifier or self-regression.
  const scopeJobs = [CHANGE_SCOPE_JOB, 'self-regression'];
  // Match needs.job and needs['job'] references while skipping quoted strings.
  const needsReference = /'(?:[^']|'')*'|(?<![\w.-])needs\s*(?:\.\s*([\w-]+)|\[\s*'([\w-]+)'\s*\])/gi;
  for (const [jobId, job] of Object.entries(jobs)) {
    if (jobId === SELF_REGRESSION_GATE) {
      // The aggregate gate is the one named consumer allowed to depend on
      // scope-gated jobs; its own condition must run it even after skips.
      assert.deepEqual(job.needs, [CHANGE_SCOPE_JOB, 'self-regression']);
      assert.equal(job.if, '${{ always() }}');
      assert.equal(job['runs-on'], 'ubuntu-latest');
      assert.ok(!String(job.if).includes('scope'), 'the aggregate gate itself is not scope-gated');
      continue;
    }
    if (scopeJobs.includes(jobId)) continue;
    const needs = Array.isArray(job.needs) ? job.needs : [job.needs];
    for (const scopeJob of scopeJobs) {
      assert.ok(!needs.includes(scopeJob), `${jobId} must not depend on ${scopeJob}`);
    }
    for (const [, dotJob, bracketJob] of String(job.if ?? '').matchAll(needsReference)) {
      const dependency = dotJob ?? bracketJob;
      assert.ok(!scopeJobs.includes(dependency?.toLowerCase()), `${jobId} must not reference scope-gated jobs in its condition`);
    }
  }

  // The classifier runs only on pull requests and wires its scope output.
  assert.equal(classifier.if, "${{ github.event_name == 'pull_request' }}");
  assert.deepEqual(classifier.outputs, { scope: '${{ steps.scope.outputs.scope }}' });
  const checkout = classifier.steps.find(step => step.uses === 'actions/checkout@v7');
  assert.ok(checkout, 'the classifier checks out the repository');
  assert.equal(checkout.with['fetch-depth'], 0, 'the classifier has complete Git history');
  const node = classifier.steps.find(step => step.uses === 'actions/setup-node@v7');
  assert.ok(node, 'the classifier sets up Node');
  assert.equal(node.with['node-version'], 24);
  const scope = classifier.steps.find(step => step.id === 'scope');
  assert.ok(scope, 'the classifier produces the scope output');
  assert.equal(scope.env.GITHUB_EVENT_NAME, undefined, 'the runner-provided GITHUB_EVENT_NAME is not overwritten');
  assert.equal(scope.env.PR_BASE_SHA, '${{ github.event.pull_request.base.sha }}');
  assert.equal(scope.env.PR_HEAD_SHA, '${{ github.event.pull_request.head.sha }}');
  assert.match(scope.run, /node scripts\/change-scope-classify\.js "\$GITHUB_EVENT_NAME" "\$PR_BASE_SHA" "\$PR_HEAD_SHA"/);
  assert.match(scope.run, /printf 'scope=%s\\n' "\$scope" >> "\$GITHUB_OUTPUT"/);

  // Self-regression depends on the classifier and keeps the exact predicate.
  assert.deepEqual(selfRegression.needs, [CHANGE_SCOPE_JOB]);
  assert.equal(selfRegression.if, SELF_REGRESSION_IF, 'the full fallback predicate stays exact');
  assert.ok(selfRegression.if.includes('!cancelled()'), 'workflow cancellation must disable self-regression');
  assert.ok(!selfRegression.if.includes('always()'), 'always() keeps self-regression eligible during cancellation');

  const gateStep = selfRegressionGate.steps?.find(step => step.name === 'Aggregate self-regression result');
  assert.ok(gateStep, 'the aggregate gate makes one explicit decision');
  assert.deepEqual(gateStep.env, {
    SELF_REGRESSION_RESULT: '${{ needs.self-regression.result }}',
    CI_CHANGE_SCOPE_RESULT: '${{ needs.ci-change-scope.result }}',
    CI_CHANGE_SCOPE: '${{ needs.ci-change-scope.outputs.scope }}',
  });
  assert.equal(gateStep.run, SELF_REGRESSION_GATE_RUN, 'the shell gate implements the aggregate decision using env inputs');

  // The three-OS matrix stays complete.
  assert.equal(selfRegression.strategy['fail-fast'], false);
  assert.deepEqual(selfRegression.strategy.matrix.os, ['ubuntu-latest', 'windows-latest', 'macos-latest']);

  // No workflow-level path filter may narrow what the classifier sees.
  assert.ok(ci.on && Object.hasOwn(ci.on, 'push') && Object.hasOwn(ci.on, 'pull_request') &&
    Object.hasOwn(ci.on, 'workflow_call'), 'push, pull_request and workflow_call triggers stay present');
  const events = [ci.on, ci.on.push];
  if (ci.on.pull_request && typeof ci.on.pull_request === 'object') events.push(ci.on.pull_request);
  for (const event of events) {
    assert.ok(!Object.hasOwn(event, 'paths'), 'no workflow-level paths filter');
    assert.ok(!Object.hasOwn(event, 'paths-ignore'), 'no workflow-level paths-ignore filter');
  }

  // The reusable callers stay ungated, including any job added later.
  assert.deepEqual(release.on.push.branches, ['main']);
  assert.ok(Object.hasOwn(release.on, 'workflow_dispatch'));
  assert.equal(release.jobs.gate.uses, './.github/workflows/ci.yml');
  for (const [label, doc] of [['release.yml', release], ['doc-governance.yml', governance]]) {
    assert.ok(doc && doc.jobs, `${label} declares jobs`);
    for (const [jobId, job] of Object.entries(doc.jobs)) {
      assert.ok(!Object.hasOwn(job, 'if'), `${label} job ${jobId} must not be gated`);
      const needs = Array.isArray(job.needs) ? job.needs : job.needs ? [job.needs] : [];
      assert.ok(!needs.includes(CHANGE_SCOPE_JOB), `${label} job ${jobId} must not depend on the classifier`);
    }
  }
}

test('each owner-approved path class and their combination classify as docs-only', () => {
  for (const file of [
    'docs/guide.md',
    'benchmarks/results/run/README.md',
    '.agents/harness-everything/errors/E-0001-example.md',
    'CHANGELOG.md',
  ]) {
    assert.equal(classifyPaths(nulPaths([file])), 'docs-only', file);
  }
  assert.equal(classifyPaths(nulPaths([
    'docs/guide.md',
    'benchmarks/results/run/README.md',
    '.agents/harness-everything/errors/E-0001-example.md',
    'CHANGELOG.md',
  ])), 'docs-only', 'all four approved classes remain eligible together');
  assert.equal(classifyPaths(nulPaths(['docs/space and\nnewline.md'])), 'docs-only', 'NUL framing preserves spaces and newlines');
});

test('empty, mixed, look-alike, malformed, and non-allowlisted paths run full regression', () => {
  for (const paths of [
    [],
    ['src/change.js'],
    ['docs/guide.md', 'src/change.js'],
    ['docs-extra/guide.md'],
    ['docs/../hooks/change.js'],
    ['CHANGELOG.md.js'],
    ['docs\\guide.md'],
    ['.github/workflows/ci.yml'],
    ['scripts/change-scope-classify.js'],
    ['docs//guide.md'],
    ['/docs/guide.md'],
    ['docs/./guide.md'],
  ]) {
    assert.equal(classifyPaths(nulPaths(paths)), 'full', JSON.stringify(paths));
  }

  for (const malformed of [
    Buffer.from('docs/guide.md'),
    Buffer.from('docs/guide.md\0\0'),
    Buffer.from('docs/../hooks/change.js\0'),
    Buffer.from([0x64, 0x6f, 0x63, 0x73, 0x2f, 0xff, 0x00]),
  ]) {
    assert.equal(classifyPaths(malformed), 'full', 'uncertain path records fail toward regression');
  }
});

test('non-PR events and Git failures, including partial diff output, classify as full', () => {
  let gitCalls = 0;
  const unusedGit = () => { gitCalls += 1; throw new Error('must not inspect a non-PR diff'); };
  assert.equal(classifyChangeSet('push', 'a'.repeat(40), 'b'.repeat(40), { runGit: unusedGit }), 'full');
  assert.equal(classifyChangeSet('workflow_dispatch', 'a'.repeat(40), 'b'.repeat(40), { runGit: unusedGit }), 'full');
  assert.equal(gitCalls, 0);

  const fakeGit = bytes => (_args, _options) => {
    if (_args[0] === 'merge-base') return Buffer.from(`${'a'.repeat(40)}\n`);
    return bytes;
  };
  assert.equal(classifyChangeSet('pull_request', 'b'.repeat(40), 'c'.repeat(40), {
    runGit: fakeGit(nulPaths(['docs/guide.md'])),
  }), 'docs-only');

  const partialError = new Error('git diff failed after writing bytes');
  partialError.stdout = nulPaths(['docs/guide.md']);
  const partialGit = (_args) => {
    if (_args[0] === 'merge-base') return Buffer.from(`${'a'.repeat(40)}\n`);
    throw partialError;
  };
  assert.equal(classifyChangeSet('pull_request', 'b'.repeat(40), 'c'.repeat(40), { runGit: partialGit }), 'full');
  assert.equal(classifyChangeSet('pull_request', '', 'c'.repeat(40), { runGit: unusedGit }), 'full');
  assert.equal(classifyChangeSet('pull_request', 'b'.repeat(40), 'c'.repeat(40), {
    runGit: fakeGit(Buffer.from('docs/guide.md')),
  }), 'full', 'a diff without its final NUL is malformed');
});

test('real Git merge-base diff includes earlier code, deletions, both rename endpoints, and unusual filenames', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-change-scope-'));
  const write = (relative, content) => {
    const file = path.join(repo, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };
  const commit = message => {
    runGit(repo, ['add', '--all']);
    runGit(repo, ['commit', '-m', message]);
    return gitText(repo, 'rev-parse', 'HEAD');
  };

  try {
    runGit(repo, ['init', '-q']);
    runGit(repo, ['config', 'user.name', 'CI Scope Test']);
    runGit(repo, ['config', 'user.email', 'ci-scope@example.invalid']);
    write('docs/delete.md', 'remove me');
    write('docs/move-to-code.md', 'move');
    write('src/move-to-docs.js', 'move');
    write('src/stable.js', 'stable');
    const base = commit('base');

    fs.rmSync(path.join(repo, 'docs/delete.md'));
    const deleted = commit('delete approved documentation');
    assert.deepEqual(gitDiffPaths(repo, base, deleted), ['docs/delete.md']);
    assert.equal(runClassifier('pull_request', base, deleted, repo), 'docs-only');

    write('src/earlier-code.js', 'code');
    commit('add code first');
    write('docs/final-doc.md', 'docs after code');
    const docsAfterCode = commit('add docs later');
    assert.ok(gitDiffPaths(repo, base, docsAfterCode).includes('src/earlier-code.js'));
    assert.equal(runClassifier('pull_request', base, docsAfterCode, repo), 'full', 'base…head includes code from an earlier commit');

    runGit(repo, ['mv', 'docs/move-to-code.md', 'src/moved-from-docs.md']);
    runGit(repo, ['mv', 'src/move-to-docs.js', 'docs/moved-from-code.js']);
    const renamed = commit('rename across the allowlist boundary both ways');
    const renamePaths = gitDiffPaths(repo, base, renamed);
    for (const file of [
      'docs/move-to-code.md', 'src/moved-from-docs.md',
      'src/move-to-docs.js', 'docs/moved-from-code.js',
    ]) assert.ok(renamePaths.includes(file), `--no-renames reports ${file}`);
    assert.equal(runClassifier('pull_request', base, renamed, repo), 'full');

    const unusual = process.platform === 'win32' ? 'docs/space and name.md' : 'docs/space and\nnewline.md';
    write(unusual, 'valid Git filename');
    const unusualHead = commit('add unusual documentation filename');
    assert.deepEqual(gitDiffPaths(repo, renamed, unusualHead), [unusual]);
    assert.equal(runClassifier('pull_request', renamed, unusualHead, repo), 'docs-only');
    assert.equal(runClassifier('push', renamed, unusualHead, repo), 'full');
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

function readScopeWorkflows() {
  const readWorkflow = file => yaml.load(fs.readFileSync(path.join(ROOT, file), 'utf8'));
  return {
    ci: readWorkflow('.github/workflows/ci.yml'),
    release: readWorkflow('.github/workflows/release.yml'),
    governance: readWorkflow('.github/workflows/doc-governance.yml'),
  };
}

test('the workflow gates only self-regression and fails open on every uncertain dependency/output state', () => {
  assertScopeGating(readScopeWorkflows());

  const gateCases = [
    ['successful docs-only classifier', false, 'success', 'docs-only', false],
    ['successful full classifier', false, 'success', 'full', true],
    ['partial producer output then failure', false, 'failure', 'docs-only', true],
    ['missing job output', false, 'success', undefined, true],
    ['malformed job output', false, 'success', 'docs_only', true],
    ['failed classifier dependency', false, 'failure', undefined, true],
    ['failed classifier with full output', false, 'failure', 'full', true],
    ['skipped classifier dependency', false, 'skipped', undefined, true],
    ['cancelled classifier dependency while workflow continues', false, 'cancelled', 'docs-only', true],
    ['cancelled workflow with successful docs-only classifier', true, 'success', 'docs-only', false],
    ['cancelled workflow with failed classifier', true, 'failure', 'full', false],
  ];
  for (const [label, workflowCancelled, result, output, expected] of gateCases) {
    assert.equal(shouldRunSelfRegression(workflowCancelled, result, output), expected, label);
  }

  assert.equal(classifyChangeSet('push', 'a'.repeat(40), 'b'.repeat(40), { runGit: unusedGitForWorkflow }), 'full');
});

test('the aggregate status passes only for a successful matrix or a successful docs-only skip', () => {
  const cases = [
    ['successful matrix with code changes', 'success', 'success', 'code', true],
    ['successful matrix when classifier is skipped on push', 'success', 'skipped', undefined, true],
    ['skipped matrix after successful docs-only classification', 'skipped', 'success', 'docs-only', true],
    ['skipped matrix after code classification', 'skipped', 'success', 'code', false],
    ['skipped matrix when classifier is skipped', 'skipped', 'skipped', undefined, false],
    ['skipped matrix when classifier fails', 'skipped', 'failure', undefined, false],
    ['failed matrix', 'failure', 'success', 'docs-only', false],
    ['cancelled matrix', 'cancelled', 'success', 'docs-only', false],
  ];
  for (const [label, matrix, classifier, scope, expected] of cases) {
    assert.equal(shouldPassSelfRegressionGate(matrix, classifier, scope), expected, label);
  }
});

test('the oracle accepts jobs with independent conditions and dependencies', () => {
  const workflows = readScopeWorkflows();
  const jobs = workflows.ci.jobs;
  jobs['pilot-offline-evidence'].if = "${{ github.event_name == 'push' }}";
  jobs['extra-check'] = {
    'runs-on': 'ubuntu-latest',
    steps: [{ run: 'echo check' }],
  };
  assertScopeGating(workflows);

  jobs['extra-check'].needs = 'pilot-offline-evidence';
  jobs['extra-check'].if = "${{ github.head_ref == 'docs-only' && contains(github.event.pull_request.body, 'needs.ci-change-scope') }}";
  assertScopeGating(workflows);
});

test('the oracle rejects additional jobs wired to scope gating', () => {
  for (const [job, expected] of [
    [{ needs: CHANGE_SCOPE_JOB }, /must not depend on ci-change-scope/],
    [{ needs: ['self-regression'] }, /must not depend on self-regression/],
    [{ if: "needs.ci-change-scope.outputs.scope != 'docs-only'" }, /must not reference scope-gated jobs/],
    [{ if: "needs[ 'ci-change-scope' ].outputs.scope != 'docs-only'" }, /must not reference scope-gated jobs/],
  ]) {
    const workflows = readScopeWorkflows();
    workflows.ci.jobs['extra-check'] = job;
    workflows.ci.jobs['downstream-check'] = { needs: 'extra-check' };
    assert.throws(() => assertScopeGating(workflows), expected);
  }
});

test('the oracle retains the existing scope-gating invariants', () => {
  for (const [mutate, expected] of [
    [({ ci }) => { delete ci.jobs['self-regression'].needs; }, /deep-equal/],
    [({ ci }) => { ci.jobs['self-regression'].if = "${{ needs.ci-change-scope.outputs.scope != 'docs-only' }}"; }, /fallback predicate/],
    [({ ci }) => { ci.jobs[CHANGE_SCOPE_JOB].outputs.scope = '${{ steps.wrong.outputs.scope }}'; }, /steps\.scope\.outputs\.scope/],
    [({ ci }) => { ci.jobs[CHANGE_SCOPE_JOB].steps.find(step => step.id === 'scope').env.PR_BASE_SHA = ''; }, /base\.sha/],
    [({ ci }) => { ci.jobs['self-regression'].strategy.matrix.os.pop(); }, /macos-latest/],
    [({ ci }) => { ci.on.push['paths-ignore'] = ['docs/**']; }, /no workflow-level paths-ignore filter/],
    [({ release }) => { release.jobs.gate.uses = './.github/workflows/other.yml'; }, /\.\/\.github\/workflows\/ci\.yml/],
    [({ release }) => { release.jobs.gate.needs = CHANGE_SCOPE_JOB; }, /release\.yml job gate must not depend on the classifier/],
    [({ governance }) => { Object.values(governance.jobs)[0].if = SELF_REGRESSION_IF; }, /doc-governance\.yml job .* must not be gated/],
  ]) {
    const workflows = readScopeWorkflows();
    mutate(workflows);
    assert.throws(() => assertScopeGating(workflows), expected);
  }
});

test('the oracle rejects mutations that could make the aggregate required check skip or pass falsely', () => {
  for (const [mutate, expected] of [
    [({ ci }) => { delete ci.jobs[SELF_REGRESSION_GATE].if; }, /always\(\)/],
    [({ ci }) => { ci.jobs[SELF_REGRESSION_GATE].needs = ['self-regression']; }, /deep-equal/],
    [({ ci }) => {
      ci.jobs[SELF_REGRESSION_GATE].steps.find(step => step.name === 'Aggregate self-regression result').run = [
        "printf 'self-regression=%s\\nci-change-scope=%s scope=%s\\n' \"$SELF_REGRESSION_RESULT\" \"$CI_CHANGE_SCOPE_RESULT\" \"$CI_CHANGE_SCOPE\"",
        "if [ \"$SELF_REGRESSION_RESULT\" = 'success' ]; then exit 0; fi",
        "if [ \"$SELF_REGRESSION_RESULT\" = 'skipped' ]; then exit 0; fi",
        'exit 1',
      ].join('\n');
    }, /implements the aggregate decision/],
  ]) {
    const workflows = readScopeWorkflows();
    mutate(workflows);
    assert.throws(() => assertScopeGating(workflows), expected);
  }
});

function unusedGitForWorkflow() {
  throw new Error('the release caller is a push/dispatch, so no PR diff may authorize a skip');
}

// Exported so the in-report mutant harness can replay the same oracle against
// parsed copies of the workflow documents without registering these tests.
module.exports = { assertScopeGating, shouldPassSelfRegressionGate };

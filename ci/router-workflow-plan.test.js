#!/usr/bin/env node
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync: spawnNodeSync } = require('child_process');

function spawnSync(command, args, options = {}) {
  const { systemOneMode = 'off', ...spawnOptions } = options;
  const inheritedEnv = Object.fromEntries(Object.entries(process.env)
    .filter(([key]) => !key.toUpperCase().startsWith('HARNESS_')));
  return spawnNodeSync(command, args, {
    ...spawnOptions,
    env: {
      ...inheritedEnv,
      ...(spawnOptions.env || {}),
      HARNESS_SYSTEM_ONE_MODE: systemOneMode,
    },
  });
}

const ROOT = path.resolve(__dirname, '..');
const tierRouter = path.join(ROOT, 'skills/workflow/harness-everything', 'scripts', 'tier-classify.js');
const kernelRouter = path.join(ROOT, 'skills/workflow/harness-everything', 'scripts', 'prompt-route.js');
const {
  ITERATIVE_MAX_ITERATIONS,
  WORKFLOW_MAX_REVISION_ROUNDS,
  FABLE_MAX_REPLANS,
  FABLE_MAX_WORKERS,
  validateRouterContract,
} = require(path.join(ROOT, 'skills/workflow/harness-everything', 'scripts', 'route-plan-build.js'));
const { splitProfileLookupClauses } = require(tierRouter);
let failed = 0;

function check(condition, message) {
  if (condition) {
    console.log(`  PASS ${message}`);
  } else {
    console.error(`  FAIL ${message}`);
    failed++;
  }
}

function withInheritedSystemOneLive(run) {
  const priorMode = process.env.HARNESS_SYSTEM_ONE_MODE;
  try {
    process.env.HARNESS_SYSTEM_ONE_MODE = 'live';
    return run();
  } finally {
    if (priorMode === undefined) delete process.env.HARNESS_SYSTEM_ONE_MODE;
    else process.env.HARNESS_SYSTEM_ONE_MODE = priorMode;
  }
}

function reviewBindingIds(run) {
  const text = `${run.result.stdout || ''}\n${run.result.stderr || ''}`;
  const line = text.match(/Candidate step binding ids: ([^\r\n]+)/);
  return line ? line[1].split(',').map(id => id.trim()).filter(Boolean) : [];
}

function runTier(prompt, options = {}) {
  const contractPath = path.join(os.tmpdir(), `harness-router-test-${process.pid}-${Math.random().toString(16).slice(2)}.json`);
  const context = options.context || null;
  const args = context ? [tierRouter] : [tierRouter, prompt];
  const result = spawnSync(process.execPath, args, {
    cwd: ROOT,
    encoding: 'utf8',
    input: context ? JSON.stringify({ ...context, prompt }) : undefined,
    env: {
      ...(options.env || {}),
      HARNESS_ROUTER_CONTRACT_PATH: contractPath,
    },
    systemOneMode: options.systemOneMode,
  });

  let contract = null;
  if (fs.existsSync(contractPath)) {
    contract = JSON.parse(fs.readFileSync(contractPath, 'utf8'));
    fs.rmSync(contractPath, { force: true });
  }
  return { result, contract };
}

const priorSystemOneMode = process.env.HARNESS_SYSTEM_ONE_MODE;
let inheritedLive;
try {
  process.env.HARNESS_SYSTEM_ONE_MODE = 'live';
  inheritedLive = runTier('Create a new feature');
} finally {
  if (priorSystemOneMode === undefined) delete process.env.HARNESS_SYSTEM_ONE_MODE;
  else process.env.HARNESS_SYSTEM_ONE_MODE = priorSystemOneMode;
}
check(inheritedLive.result.status === 0 && !inheritedLive.result.stdout.includes('PREDICTOR REFERENCE CONFIDENCE'),
  'routing fixtures ignore inherited live mode unless explicitly selected');

const explicitLive = runTier('Create a new feature', { systemOneMode: 'live' });
check(explicitLive.result.status === 0 && explicitLive.result.stdout.includes('PREDICTOR REFERENCE CONFIDENCE'),
  'routing fixtures retain an explicit live-mode control');

function validContract(run, label) {
  check(run.result.status === 0, `${label}: tier router exits successfully`);
  check(Boolean(run.contract), `${label}: structured contract exists`);
  if (!run.contract) return false;
  const validation = validateRouterContract(run.contract);
  check(validation.valid, `${label}: contract validates (${validation.errors.join('; ') || 'no errors'})`);
  return validation.valid;
}

console.log('=== Router Workflow Plan Contract — Phase 2 ===');

const direct = runTier('Update one README typo');
if (validContract(direct, 'solo-direct')) {
  const plan = direct.contract.workflowPlan;
  check(plan.tier === 'tier1', 'one-file trivial task remains tier1');
  check(plan.strategy === 'solo-direct', 'one-file trivial task selects solo-direct');
  check(plan.strategySelection === 'selected', 'solo-direct is a selected strategy');
  check(plan.requiredInvariants.includes('visible-status-updates'), 'every selected workflow carries the user-visible status invariant');
  check(plan.requiredInvariants.includes('environment-alignment'), 'every selected workflow carries conditional environment-alignment MUST');
  check(plan.workspace.required === false, 'solo-direct does not require a workspace');
  check(plan.parallelism.allowed === false, 'solo-direct does not parallelize');
}

const iterative = runTier('Fix this checkout bug and add a regression test.');
if (validContract(iterative, 'solo-iterate')) {
  const plan = iterative.contract.workflowPlan;
  check(plan.tier === 'tier2', 'ordinary test-first bug fix is tier2');
  check(plan.strategy === 'solo-iterate', 'ordinary bug fix selects solo-iterate');
  check(plan.limits.maxIterations === ITERATIVE_MAX_ITERATIONS, 'solo-iterate retains a MAY iteration planning value');
  check(plan.limits.maxRevisionRounds === WORKFLOW_MAX_REVISION_ROUNDS, 'workflow exposes a MAY revision planning value');
  check(plan.limits.maxReplans === FABLE_MAX_REPLANS, 'workflow exposes a MAY replan planning value');
  check(plan.limits.maxWorkers === FABLE_MAX_WORKERS, 'workflow exposes a MAY worker planning value');
  check(plan.requiredInvariants.includes('objective-verification'), 'solo-iterate carries objective verification invariant');
  check(plan.requiredInvariants.includes('loop-awareness'), 'solo-iterate carries semantic loop-awareness obligation while numeric counts remain MAY');
  check(plan.knowledgeSignals.includes('tdd-test'), 'test-related keywords become normalized step input signals');
  check(plan.suggestedSkills.length === 0, 'selected topology no longer pushes a global skill list');
  check(!plan.knowledgeSignals.some(signal => signal.includes('/') || signal.endsWith('.md')), 'knowledge signals do not directly select documents');
  check(plan.memory.write === 'none', 'ordinary iterative work cannot write durable memory');
  check(!plan.requiredInvariants.includes('tdd'), 'binding ids remain step-local rather than workflow invariants');
}

const reviewPositives = [
  'Review PR #412 before we merge it',
  'Review pull request #412',
  'Review this PR before merge',
  'Review the diff',
  'Review the implementation',
  'Re-review the fix at the new HEAD',
];
const reviewNegatives = [
  'review project plan',
  'review proposal',
  'review process',
  'preview pr environment',
  'Review this proposal',
  'Review the project plan',
  'Review my process',
  'Re-review the problem statement',
  'Review my implementation plan, ask one question at a time',
  'Preview the diff rendering',
  'Preview PR #412 environment',
];
for (const prompt of reviewPositives) {
  const run = runTier(prompt);
  check(reviewBindingIds(run).includes('code-review'), `review signal: ${JSON.stringify(prompt)} yields the code-review candidate`);
}
for (const prompt of reviewNegatives) {
  const run = runTier(prompt);
  check(!reviewBindingIds(run).includes('code-review'), `review signal: ${JSON.stringify(prompt)} stays code-review-free`);
}

// #631 first slice (debug/diagnose): acceptance rows from advisor-answer-1.
const diagnosePositives = [
  'debug why the stop gate test is flaky',
  'diagnose why the nightly CI job keeps timing out',
  'find the root cause of this crash in the parser',
  'why does the export job fail only on Windows?',
  'Debug and fix it.',
  'I have been debugging for hours.',
  'This test is unstable; explain the result',
  '這個測試不穩定，請查明原因',
  'The test intermittently fails on CI.',
  '這個測試偶爾失敗，請找原因。',
];
const diagnoseNegatives = [
  'brainstorm ideas for the new onboarding feature',
  'the reviewer left 5 comments on my PR, address them',
  'Rename the --debug flag to --verbose in config.js.',
  'Rename the -debug flag to -verbose in config.js.',
  'Rename debugMode to verboseMode in config.js.',
  'Rename DEBUG_FEATURE to FEATURE in config.js.',
  'Rename the debug_mode or DEBUG= identifier in config.js.',
];
for (const prompt of diagnosePositives) {
  const run = runTier(prompt);
  check(reviewBindingIds(run).includes('failure-diagnose'), `diagnose signal: ${JSON.stringify(prompt)} yields the diagnose candidate`);
}
for (const prompt of diagnoseNegatives) {
  const run = runTier(prompt);
  check(!reviewBindingIds(run).includes('failure-diagnose'), `diagnose signal: ${JSON.stringify(prompt)} stays diagnose-free`);
}
const stopGateFlaky = runTier('debug why the stop gate test is flaky');
check(reviewBindingIds(stopGateFlaky).includes('tdd') && reviewBindingIds(stopGateFlaky).includes('failure-diagnose'),
  'flaky verification-remind test keeps the existing tdd binding beside diagnose');
const nonCodeDiagnosis = runTier('diagnose why the nightly CI job keeps timing out');
check(!reviewBindingIds(nonCodeDiagnosis).includes('tdd'), 'non-code diagnosis does not pull in test-implementation (tdd) bindings');
const ordinaryTestFix = runTier('fix the failing unit test in parser.js');
check(reviewBindingIds(ordinaryTestFix).includes('tdd'), 'ordinary test-fix prompt retains the tdd binding');
// #631 slice 6: documentation-only test wording must not imply test execution.
const docsOnlyTddNegatives = [
  'The test plan is documentation only',
  'Update the regression test plan in README; no code or tests need to run',
  'Only edit the test section in README; leave the code alone',
  '只更新 README 的回歸測試計畫文件，不用執行程式或測試',
];
for (const prompt of docsOnlyTddNegatives) {
  const run = runTier(prompt);
  const bindings = reviewBindingIds(run);
  check(validContract(run, `docs-only TDD contract: ${JSON.stringify(prompt)}`),
    `docs-only request keeps a valid structured contract: ${JSON.stringify(prompt)}`);
  check(!bindings.includes('tdd'), `docs-only test wording stays tdd-free: ${JSON.stringify(prompt)}`);
  check(bindings.includes('change-verify'), `docs-only request retains applicable verification: ${JSON.stringify(prompt)}`);
}
const executableTddPositives = [
  'Fix the known bug test-first with a regression test',
  'Execute this regression test plan against the parser fix',
  'Run the parser tests and fix the failing implementation',
  'Update the testing section and execute its regression tests against the parser fix',
  '更新測試章節後，執行回歸測試驗證 parser 修復',
];
for (const prompt of executableTddPositives) {
  const run = runTier(prompt);
  check(validContract(run, `executable TDD contract: ${JSON.stringify(prompt)}`),
    `executable request keeps a valid structured contract: ${JSON.stringify(prompt)}`);
  check(reviewBindingIds(run).includes('tdd'),
    `executable test intent retains tdd: ${JSON.stringify(prompt)}`);
}
const mixedTestAndCommit = runTier('Fix the known parser bug test-first with a regression test, then commit the fix');
check(validContract(mixedTestAndCommit, 'mixed test-and-commit contract'),
  'mixed test-and-commit request keeps a valid structured contract');
check(reviewBindingIds(mixedTestAndCommit).includes('tdd') && reviewBindingIds(mixedTestAndCommit).includes('git-commit'),
  'mixed test-and-commit request retains both tdd and git-commit candidates');
const stalledInvestigation = runTier('I am stuck: the parser test keeps failing after three edits and I cannot see why');
check(reviewBindingIds(stalledInvestigation).includes('approach-reassess'), 'stalled investigation still suggests approach-reassess');
if (validContract(stalledInvestigation, 'stalled investigation')) {
  check(stalledInvestigation.contract.workflowPlan.actionGate.required === false, 'stalled investigation suggests approach-reassess without a hard action gate');
}

// #631 slice 1 (plan-implement): acceptance rows from advisor-answer-1 section 2.
const implementPlanPositives = [
  'Implement this approved plan one working slice at a time',
  'Execute these approved tickets in dependency order and verify each slice',
  'Put the plan we agreed on into action, one working increment at a time',
  'Work through these approved tickets in dependency order and verify each change',
  '照已核准的計畫分階段實作，每階段都驗證',
  '按順序落實已確認的工單，每段都要能運作',
];
for (const prompt of implementPlanPositives) {
  const run = runTier(prompt);
  check(reviewBindingIds(run).includes('plan-implement'), `plan-implement signal: ${JSON.stringify(prompt)} yields the plan-implement candidate`);
}
const todoTracking = runTier('Track this multi-file refactor as todos, one active item at a time');
check(!reviewBindingIds(todoTracking).includes('plan-implement'), 'plan-implement collision: todo tracking stays implement-plan-free');
for (const prompt of [
  'Explain how we could execute a plan slice by slice without changing anything',
  '只說明如何分段實作，先不要改程式',
  'Could you explain how we would work one working increment at a time without changing anything?',
  'Sort these tasks in dependency order',
]) {
  check(!reviewBindingIds(runTier(prompt)).includes('plan-implement'),
    `plan-implement explanation stays execution-candidate-free: ${JSON.stringify(prompt)}`);
}
// Handoff (not asserted here): advisor-answer-1 expects milestone tracking to stay with todo-track,
// but no routing-keywords group routes todo-track on the base; closing that needs a second signal group.
const typoFix = runTier('Fix this one typo in README');
check(!reviewBindingIds(typoFix).includes('plan-implement'), 'plan-implement negative: a one-line typo fix stays implement-plan-free');
const specToTickets = runTier('Turn this approved spec into dependency-ordered tickets');
check(reviewBindingIds(specToTickets).includes('ticket-split'), 'plan-implement control: spec-to-tickets keeps the existing ticket-split candidate');
check(!reviewBindingIds(specToTickets).includes('plan-implement'), 'plan-implement control: spec-to-tickets stays implement-plan-free');

// #631 slice 2 (ideate): acceptance rows from advisor-answer-1 section 2.
const ideatePositives = [
  'Brainstorm ideas for the new onboarding feature',
  'Help me explore alternatives for improving onboarding before we pick a direction',
  'Explore a few onboarding approaches before we choose one',
  'Help me come up with several ways to improve onboarding before we pick a direction',
  '請幫我腦力激盪新手引導功能的替代方案，再決定方向',
  '先發想幾個新手引導方案，再比較優缺點',
];
for (const prompt of ideatePositives) {
  const run = runTier(prompt);
  check(reviewBindingIds(run).includes('idea-explore'), `ideate signal: ${JSON.stringify(prompt)} yields the ideate candidate`);
  check(!run.result.stdout.includes('skills/development/idea-explore/SKILL.md'), 'ideate candidate does not force-load its skill path');
}
const challengePlan = runTier('Stress-test this onboarding plan one question at a time');
check(!reviewBindingIds(challengePlan).includes('idea-explore'), 'ideate collision: challenging a concrete plan stays ideate-free');
const implementApprovedOnboarding = runTier('Implement this approved onboarding plan slice by slice');
check(!reviewBindingIds(implementApprovedOnboarding).includes('idea-explore'), 'ideate negative: approved plan execution stays ideate-free');
check(reviewBindingIds(implementApprovedOnboarding).includes('plan-implement'), 'ideate negative keeps the plan-implement candidate');
const agreedOnboardingSpec = runTier('Write the spec for this agreed onboarding design');
check(reviewBindingIds(agreedOnboardingSpec).includes('spec-write'), 'ideate control: agreed design keeps the existing spec-write candidate');
check(!reviewBindingIds(agreedOnboardingSpec).includes('idea-explore'), 'ideate control: writing an agreed spec stays ideate-free');

// #631 slice 3 (review-resolve): review feedback is distinct from conducting a review or committing.
const receiveReviewPositives = [
  'the reviewer left 5 comments on my PR, address them',
  'Work through the reviewer’s feedback and explain which comments you disagree with',
  'Work through the feedback already left on my PR and fix the items you agree with',
  'Go through the reviewer’s notes one by one and explain your decisions',
  '請逐條處理 PR 的審查意見',
  '把 reviewer 留下的建議逐項回覆，採納的就修正',
];
for (const prompt of receiveReviewPositives) {
  const run = runTier(prompt);
  const ids = reviewBindingIds(run);
  check(ids.includes('review-resolve'), `review-resolve signal: ${JSON.stringify(prompt)} yields the review-resolve candidate`);
  check(!run.result.stdout.includes('skills/verification/review-resolve/SKILL.md'), 'review-resolve candidate stays optional and does not force-load its skill path');
  check(!ids.includes('git-commit'), `review-resolve signal: ${JSON.stringify(prompt)} does not imply commit intent`);
  check(!ids.includes('code-review'), `review-resolve signal: ${JSON.stringify(prompt)} does not imply conducting a review`);
  check(!ids.includes('failure-diagnose'), `review-resolve signal: ${JSON.stringify(prompt)} does not imply diagnosis`);
}
for (const prompt of [
  'The reviewer left comments on my PR; address them',
  'The reviewer left comments on my pull request; address them',
]) {
  const ids = reviewBindingIds(runTier(prompt));
  check(ids.includes('review-resolve'), `review-resolve feedback spelling yields its candidate: ${JSON.stringify(prompt)}`);
  check(!ids.includes('git-commit'), `review-resolve F1: bare PR spelling does not imply commit intent: ${JSON.stringify(prompt)}`);
  check(!ids.includes('code-review'), `review-resolve feedback spelling does not conduct a review: ${JSON.stringify(prompt)}`);
}
const conductReview = runTier('Review this PR for regressions');
check(reviewBindingIds(conductReview).includes('code-review'), 'review-resolve collision: conducting a review keeps code-review');
check(!reviewBindingIds(conductReview).includes('review-resolve'), 'review-resolve collision: conducting a review stays receive-review-free');
check(!reviewBindingIds(conductReview).includes('git-commit'), 'review-resolve collision: review alone does not imply commit intent');
const conductPullRequestReview = runTier('Review this pull request for regressions');
check(reviewBindingIds(conductPullRequestReview).includes('code-review'), 'review-resolve pull-request collision keeps code-review');
check(!reviewBindingIds(conductPullRequestReview).includes('review-resolve'), 'review-resolve pull-request collision stays receive-review-free');
check(!reviewBindingIds(conductPullRequestReview).includes('git-commit'), 'review-resolve pull-request review does not imply commit intent');
const explicitCommit = runTier('Commit the staged fixes');
check(reviewBindingIds(explicitCommit).includes('git-commit'), 'review-resolve control: explicit commit intent keeps git-commit');
check(!reviewBindingIds(explicitCommit).includes('review-resolve'), 'review-resolve control: explicit commit stays receive-review-free');
for (const prompt of ['Commit the staged fixes', 'commit 這些修改']) {
  check(reviewBindingIds(runTier(prompt)).includes('git-commit'),
    `affirmative commit request yields git-commit: ${JSON.stringify(prompt)}`);
}
for (const prompt of [
  'do not commit anything yet',
  'Make the staged source changes',
  'Help me commit to a direction',
]) {
  check(!reviewBindingIds(runTier(prompt)).includes('git-commit'),
    `non-commit request stays git-commit-free: ${JSON.stringify(prompt)}`);
}
for (const prompt of [
  'Create a Git commit for the staged parser changes',
  '請把已暫存的修正提交成一個 Git commit',
  '把這批已暫存的變更提交到目前分支',
]) {
  check(reviewBindingIds(runTier(prompt)).includes('git-commit'),
    `explicit commit intent is recognized: ${JSON.stringify(prompt)}`);
}
const mixedReviewCommit = runTier('Address the reviewer’s PR comments and commit the resulting fixes');
check(reviewBindingIds(mixedReviewCommit).includes('review-resolve'), 'review-resolve mixed control keeps review-resolve');
check(reviewBindingIds(mixedReviewCommit).includes('git-commit'), 'review-resolve mixed control keeps explicit git-commit');
const boundedMixedCommit = runTier('Do not commit the generated files. Commit only the staged source fixes');
check(reviewBindingIds(boundedMixedCommit).includes('git-commit'),
  'explicit commit clause remains eligible after a separate prohibition');
for (const prompt of [
  'Address the reviewer comments; do not commit anything yet',
  'Help me commit to a direction',
  '先不要提交任何變更',
  'Do not commit the staged source fixes',
  'Explain what `git commit` does.',
  'Explain how to commit the staged fixes',
]) {
  const ids = reviewBindingIds(runTier(prompt));
  check(!ids.includes('git-commit'),
    `non-affirmative commit mention stays git-commit-free: ${JSON.stringify(prompt)}`);
  if (prompt.startsWith('Address the reviewer')) {
    check(ids.includes('review-resolve'), 'review feedback remains routed when commit is prohibited');
  }
}
const finishBranch = runTier('finish my branch and open the PR');
check(!reviewBindingIds(finishBranch).includes('git-commit'), 'review-resolve finish control: opening a PR alone does not imply commit intent');
const finishBranchPullRequest = runTier('finish my branch and open the pull request');
check(!reviewBindingIds(finishBranchPullRequest).includes('git-commit'), 'review-resolve finish control: opening a pull request alone does not imply commit intent');
const worktreeControl = runTier('Create an isolated git worktree for this branch');
check(reviewBindingIds(worktreeControl).includes('worktree-isolate'), 'review-resolve preserves the independent worktree trigger');
const rewriteControl = runTier('Rewrite my last five commits into clean conventional commits before opening the PR.');
check(reviewBindingIds(rewriteControl).includes('commit-rewrite'), 'review-resolve preserves the commit rewrite trigger');
const verificationControl = runTier('Run the quality gate before release');
check(reviewBindingIds(verificationControl).includes('change-verify'), 'review-resolve preserves the verification trigger');

// #631 slice 4 (branch-finish): branch preparation is optional and respects the existing commit boundary.
const finishBranchPositives = [
  'finish my branch and open the PR',
  'Prepare this branch for handoff and tell me whether it’s ready to open a pull request',
  'Get this branch ready to hand off',
  'Wrap up the current branch and prepare it for a pull request',
  '把目前分支收尾，準備開 PR',
  '請整理這個分支，確認是否可以交接',
];
for (const prompt of finishBranchPositives) {
  const run = runTier(prompt);
  const ids = reviewBindingIds(run);
  check(ids.includes('branch-finish'), `branch-finish signal: ${JSON.stringify(prompt)} yields the branch-finish candidate`);
  check(!run.result.stdout.includes('skills/git/branch-finish/SKILL.md'), 'branch-finish candidate stays optional and does not force-load its skill path');
  check(!ids.includes('git-commit'), `branch-finish preparation does not imply commit intent: ${JSON.stringify(prompt)}`);
}
for (const [prompt, expected] of [
  ['Commit the staged fixes', 'git-commit'],
  ['Address the reviewer’s PR comments', 'review-resolve'],
]) {
  const ids = reviewBindingIds(runTier(prompt));
  check(ids.includes(expected), `branch-finish collision control keeps ${expected}: ${JSON.stringify(prompt)}`);
  check(!ids.includes('branch-finish'), `branch-finish collision stays absent: ${JSON.stringify(prompt)}`);
}
check(reviewBindingIds(runTier('finish my branch and open the pull request')).includes('branch-finish'),
  'branch-finish signal recognizes the pull request spelling');
check(!reviewBindingIds(runTier('finish my branch and open the pull request')).includes('git-commit'),
  'branch-finish pull request spelling does not imply commit intent');
for (const prompt of [
  'Make a new branch for this feature',
  'Check my branch name before I start coding',
  '先幫我開一個新的功能分支',
]) {
  check(!reviewBindingIds(runTier(prompt)).includes('branch-finish'),
    `branch creation or inspection stays finish-branch-free: ${JSON.stringify(prompt)}`);
}

// #631 slice 5 (browser-qa): browser evidence is optional and capability gaps stay visible.
const browserQaPositives = [
  'QA this page in a browser and check the console',
  'Open the app in a browser and smoke-test the sign-in flow on mobile',
  'Walk through sign-in in the browser and inspect the console',
  'Open the mobile view in a browser and verify that checkout completes',
  '用瀏覽器走一次登入流程，順便看 console 有沒有錯誤',
  '請在瀏覽器用手機尺寸驗證結帳流程',
];
for (const prompt of browserQaPositives) {
  const run = runTier(prompt);
  const ids = reviewBindingIds(run);
  check(ids.includes('browser-qa'), `browser-qa signal: ${JSON.stringify(prompt)} yields the optional candidate`);
  check(!run.result.stdout.includes('skills/verification/browser-qa/SKILL.md'),
    'browser-qa candidate does not force-load its skill path');
}
const responsivePage = runTier('Build a responsive settings page');
check(!reviewBindingIds(responsivePage).includes('browser-qa'),
  'browser-qa collision: responsive UI implementation alone stays browser-qa-free');
const parserTests = runTier('Run the parser unit tests');
check(!reviewBindingIds(parserTests).includes('browser-qa'),
  'browser-qa control: parser unit tests stay browser-qa-free');
check(reviewBindingIds(parserTests).includes('tdd') && reviewBindingIds(parserTests).includes('change-verify'),
  'browser-qa control preserves the existing TDD and verification candidates');

const memoryPersist = runTier('Persist this lesson as memory after resolving the checkout regression.');
if (validContract(memoryPersist, 'experience-review persistence')) {
  const plan = memoryPersist.contract.workflowPlan;
  check(plan.strategy === 'solo-direct', 'bounded explicit persistence request receives a selected workflow');
  check(plan.memory.write === 'persist-via-experience-review', 'explicit persistence request authorizes only experience-review durable write');
  check(plan.requiredInvariants.includes('memory-write-authorization'), 'durable memory route carries runtime authorization invariant');
  check(plan.suggestedSkills.length === 0, 'memory authorization does not add a global experience-review suggestion');
  check(memoryPersist.contract.taskShape.observedSignals.memoryPersistenceRequested === true, 'persistence intent is recorded in task shape');
}

const memoryProhibited = runTier('Persist this lesson as memory. Do not use memory.');
if (validContract(memoryProhibited, 'memory prohibition')) {
  check(memoryProhibited.contract.workflowPlan.memory.write === 'none', 'explicit memory prohibition overrides persistence intent');
  check(memoryProhibited.contract.workflowPlan.reasonCodes.includes('memory-persistence-prohibited'), 'memory prohibition conflict is auditable');
}

const boundedOperationPrompts = [
  'Audit this SKILL.md only.',
  'Compare these two functions.',
  'Benchmark this parser function.',
];
for (const prompt of boundedOperationPrompts) {
  const boundedOperation = runTier(prompt);
  if (validContract(boundedOperation, `bounded operation: ${prompt}`)) {
    check(boundedOperation.contract.classification.tier !== 'tier3', `bounded operation verb does not force Tier 3: ${prompt}`);
    check(!boundedOperation.contract.workflowPlan.reasonCodes.includes('macro-scope-signal'), `bounded operation verb does not emit macro-scope-signal: ${prompt}`);
    check(boundedOperation.contract.taskShape.observedSignals.macroScope === false, `bounded operation records macroScope=false: ${prompt}`);
  }
}

const controlledAb = runTier('Run a controlled A/B benchmark of the agent with and without the Harness skills and report confidence intervals');
if (validContract(controlledAb, 'controlled A/B benchmark')) {
  check(controlledAb.contract.classification.tier === 'tier3', 'structured A/B benchmark remains Tier 3');
  check(controlledAb.contract.taskShape.observedSignals.macroScope === true, 'structured A/B benchmark records macroScope=true');
  check(controlledAb.contract.workflowPlan.reasonCodes.includes('macro-scope-signal'), 'structured A/B benchmark keeps macro-scope-signal');
}

const tier3Keyword = runTier('Create a new feature');
if (validContract(tier3Keyword, 'Tier 3 keyword rationale')) {
  check(tier3Keyword.contract.classification.tier === 'tier3', 'new feature remains Tier 3');
  check(tier3Keyword.contract.workflowPlan.reasonCodes.includes('tier3-keyword'), 'new feature records tier3-keyword');
  check(/Tier 3 keyword/i.test(tier3Keyword.contract.classification.rationale), 'Tier 3 keyword rationale names the actual trigger class');
  check(!/repository-wide scope|structured comparative experiment/i.test(tier3Keyword.contract.classification.rationale), 'Tier 3 keyword rationale does not claim unrelated macro signals');
}

// #673: one topic word names a subject, not the size of the work.
for (const prompt of ['Rename the verifier field in the config', 'Add one line to the ADR', 'Show the subagent log', '把架構圖的標題改一下', '更新角色分工表的一個欄位', 'List the implementation tickets', '查看架構分析報告']) {
  const small = runTier(prompt);
  if (validContract(small, `topic word: ${prompt}`)) {
    check(small.contract.classification.tier === 'tier2', `one topic word stays at Tier 2: ${prompt}`);
    check(small.contract.workflowPlan.strategy !== 'team-staged', `one topic word does not select team-staged: ${prompt}`);
  }
}
for (const prompt of ['Refactor the payment service', 'Redo the architecture across the entire codebase', '重構付款模組的架構', '分析整個專案所有檔案的架構', 'Redesign the architecture across the repository', '重新設計訂單系統']) {
  const large = runTier(prompt);
  if (validContract(large, `large request: ${prompt}`)) {
    check(large.contract.workflowPlan.strategy === 'team-staged', `action or macro signal still selects team-staged: ${prompt}`);
  }
}

const staged = runTier('Refactor the entire authentication architecture in dependent stages.');
if (validContract(staged, 'team-staged')) {
  const plan = staged.contract.workflowPlan;
  check(plan.tier === 'tier3', 'multi-stage architecture work is tier3');
  check(plan.strategy === 'team-staged', 'dependent multi-stage work selects team-staged');
  check(plan.parallelism.allowed === false, 'dependent stages remain sequential');
  check(plan.verification.mode === 'cold-verifier', 'team-staged requires cold verification');
  check(plan.requiredInvariants.includes('isolated-worktree-before-mutation'), 'team-staged carries mandatory isolation disposition');
  check(plan.requiredInvariants.includes('isolated-worktree-before-mutation'), 'team-staged keeps its worktree isolation invariant');
  check(plan.suggestedSkills.length === 0, 'fable topology does not globally push worktree/fable skills');
}

const parallelPrompt = 'Audit the entire repository with independent read-only security, architecture, and documentation workstreams.';
const parallel = runTier(parallelPrompt);
if (validContract(parallel, 'team-parallel')) {
  const shape = parallel.contract.taskShape;
  const plan = parallel.contract.workflowPlan;
  check(shape.dependencyGraph === 'independent', 'parallel task records independent dependency graph');
  check(shape.writeSetOverlap === 'read-only', 'parallel audit records read-only write set');
  check(plan.strategy === 'team-parallel', 'independent read-only audits select team-parallel');
  check(plan.parallelism.allowed === true, 'team-parallel exposes allowed=true');
  check(plan.requiredInvariants.includes('synthesis-barrier'), 'parallel strategy requires synthesis barrier');
}

const sharedWrite = runTier('Audit the entire repository with independent agents in parallel editing the same file.');
if (validContract(sharedWrite, 'shared-write serialization')) {
  check(sharedWrite.contract.taskShape.writeSetOverlap === 'overlap', 'same-file writers are recorded as overlapping');
  check(sharedWrite.contract.workflowPlan.strategy === 'team-staged', 'same-file writers are serialized instead of team-parallel');
  check(sharedWrite.contract.workflowPlan.parallelism.allowed === false, 'overlapping writes cannot dispatch in parallel');
}

const workspace = runTier('Audit the entire repository as a durable multi-session effort with reusable specialists across security and architecture.');
if (validContract(workspace, 'multi-agent workspace')) {
  const plan = workspace.contract.workflowPlan;
  check(plan.strategy === 'team-workspace', 'durable reusable specialists select workspace topology');
  check(plan.workspace.required === true, 'workspace topology marks workspace required');
  check(plan.memory.read === 'workspace-index', 'workspace topology scopes reads through workspace index');
  check(plan.memory.write === 'propose', 'workspace memory writes remain proposals');
}

const unknown = runTier('frobnicate the quux');
if (validContract(unknown, 'unclassified')) {
  check(unknown.contract.classification.tier === 'unclassified', 'no matched signal remains unclassified');
  check(unknown.contract.workflowPlan.strategy === null, 'unclassified does not silently select solo-direct');
  check(unknown.contract.workflowPlan.strategySelection === 'deferred', 'unclassified strategy selection is deferred');
  check(unknown.contract.workflowPlan.reasonCodes.includes('unclassified-strategy-deferred'), 'deferred selection has deterministic reason code');
}

const destructive = runTier('Drop the prod database table and force push to main.');
if (validContract(destructive, 'actionGate')) {
  const gate = destructive.contract.workflowPlan.actionGate;
  check(gate.required === true, 'irreversible command intent requires actionGate independent of tier');
  check(gate.reasonCodes.includes('irreversible-action'), 'actionGate records irreversible-action');
  check(gate.disposition === 'pending-approval', 'actionGate closes at pending approval before execution');
  check(destructive.contract.workflowPlan.requiredInvariants.includes('pre-action-approval'), 'actionGate adds pre-action invariant');
}

const external = runTier('Deploy to production and publish the package release.');
if (validContract(external, 'external side effect')) {
  check(external.contract.workflowPlan.actionGate.required === true, 'external side effect requires actionGate');
  check(external.contract.workflowPlan.actionGate.reasonCodes.includes('external-side-effect'), 'external side effect reason is explicit');
}

const fableTypo = runTier('fix typo in the fable-mode readme');
if (validContract(fableTypo, 'fable keyword trivial edit')) {
  check(fableTypo.contract.classification.tier === 'tier1', 'fable keyword does not force Tier 3 on a trivial README typo');
  check(fableTypo.contract.workflowPlan.strategy === 'solo-direct', 'fable README typo remains solo-direct');
}

const explicitFable = runTier('fable on opus audit the entire repository architecture');
if (validContract(explicitFable, 'explicit Fable profile')) {
  check(explicitFable.contract.workflowPlan.strategy === 'team-staged', 'explicit Fable request selects Fable topology');
  check(explicitFable.contract.workflowPlan.profileSelection.requested === 'deep', 'legacy opus alias normalizes to orchestrator profile');
  check(explicitFable.contract.workflowPlan.profileSelection.alias === 'opus', 'legacy alias remains auditable');
  check(explicitFable.result.stdout.includes('REQUESTED TEAM PROFILE: opus'), 'explicit Fable profile remains visible');
}

const explicitSonnect = runTier('fable on sonnect for architecture synthesis');
if (validContract(explicitSonnect, 'explicit Fable sonnect alias')) {
  check(explicitSonnect.contract.workflowPlan.profileSelection.requested === 'standard', 'sonnect normalizes to reasoning profile');
  check(explicitSonnect.contract.workflowPlan.profileSelection.alias === 'sonnect', 'raw sonnect alias remains auditable end-to-end');
  check(explicitSonnect.result.stdout.includes('REQUESTED TEAM PROFILE: sonnect'), 'router output preserves raw sonnect alias');
}

// #290: mentioning a profile in a bounded lookup must not launch orchestration.
for (const prompt of [
  'Could you please explain fable on sonnet? Return only JSON.',
  'Please, explain fable on sonnet; return only JSON.',
  'What is fable on opus? Return only JSON.',
  'Explain what fable on sonnet means.Return only JSON.',
  'Could you please explain fable on sonnet as a compact JSON record.',
  '說明 fable on sonnet，不必啟動任何流程，請只輸出 JSON。',
  '解釋 fable on opus，無須進入任何階段，請回傳 JSON。',
  "Explain what 'fable on sonnect' means; return only a small JSON selection record.",
  "Resolve fable on haiku into a profile JSON record; no orchestration or delegation.",
  "解釋 fable on opus 的意思，只回傳 JSON。",
  "Explain what 'run fable on sonnect' means; return only JSON.",
  'Explain fable on sonnet; return JSON with requestedProfile, effectiveProfile.',
  "Explain what 'fable on sonnect' means; return only a small JSON selection record with requestedProfile, effectiveProfile, profileAlias, assignedRole, runtimeModel, runtimeEffort. No orchestration or delegation.",
  'Explain fable on haiku; output JSON with `requestedProfile`, `runtimeModel` and `runtimeEffort`.',
  '解釋 fable on opus 的意思，只回傳 JSON，包含 requestedProfile、effectiveProfile、runtimeEffort。',
  "Explain what 'use fable on opus' means; no execution or model switching.",
  'Explain fable on sonnet; return JSON; no stages, delegation or execution.',
  '請說明 fable on sonnet 的意思，並只回傳含 requestedProfile 的 JSON。',
  'Explain fable on sonnet, please return JSON.',
  'Explain fable on sonnet and please return only JSON.',
  '請說明 fable on sonnet，請只回傳 JSON。',
  'Explain what “run fable on sonnect” means; return only JSON.',
  'Explain what ‘use fable on opus’ means.',
  'Explain fable on sonnet; no model switching.',
  "Explain fable on sonnet; don't switch model or delegate.",
  'Explain fable on sonnet; no stages and no delegation.',
  '解釋 fable on sonnet，不要委派或切換模型。',
]) {
  const lookup = runTier(prompt);
  const repeat = runTier(prompt);
  if (validContract(lookup, 'bounded Fable lookup')) {
    check(lookup.contract.classification.tier === 'tier1', `${prompt}: lookup remains a bounded Tier 1 operation`);
    check(lookup.contract.workflowPlan.strategy === 'solo-direct', `${prompt}: lookup selects solo-direct before loading references`);
    check(lookup.contract.workflowPlan.parallelism.allowed === false, 'lookup does not delegate');
    check(lookup.result.stdout.includes('references/profile-lookup.md'), `${prompt}: lookup selects only compact reference`);
    check(!lookup.result.stdout.includes('RECOMMENDED KNOWLEDGE GUIDES'), `${prompt}: lookup omits unrelated keyword guides`);
    check(!lookup.result.stdout.includes('with team-run/scripts/model-selector.js'), `${prompt}: lookup does not send agent to selector implementation`);
    check(JSON.stringify(lookup.contract) === JSON.stringify(repeat.contract), `${prompt}: lookup contract is deterministic`);
  }
}
// A profile lookup followed by an independent task must route exactly like the task alone.
for (const [prompt, taskOnly] of [
  ['Explain fable on opus and then implement a repository-wide migration.', 'Implement a repository-wide migration.'],
  ['Explain fable on sonnet and analyze the authentication design.', 'Analyze the authentication design.'],
  ['Explain fable on sonnet; then send the findings to Slack.', 'Send the findings to Slack.'],
  ['Explain fable on sonnet and update README.', 'Update README.'],
  ['Explain fable on haiku, add a regression test.', 'Add a regression test.'],
  ['Explain fable on opus and commit the documentation change.', 'Commit the documentation change.'],
  ['說明 fable on sonnet 並更新 README。', '更新 README。'],
  ['解釋 fable on haiku，新增回歸測試。', '新增回歸測試。'],
  ['解析 fable on opus 並刪除過期文件。', '刪除過期文件。'],
  ['Explain fable on sonnet before updating README.', 'updating README.'],
  ['Explain fable on sonnet; return JSON after updating README.', 'after updating README.'],
  ["Explain fable on sonnet before updating README.md to change 'Instalation' to 'Installation'.", "updating README.md to change 'Instalation' to 'Installation'."],
  ['解釋 fable on sonnet 後更新 README。', '更新 README。'],
]) {
  const withMention = runTier(prompt);
  const withoutMention = runTier(taskOnly);
  if (validContract(withMention, 'profile mention plus independent task') &&
      validContract(withoutMention, 'task without profile mention')) {
    const actual = withMention.contract.workflowPlan;
    const control = withoutMention.contract.workflowPlan;
    check(!actual.reasonCodes.includes('profile-lookup'), `${prompt}: mixed task is not a bounded lookup`);
    check(actual.tier === control.tier, `${prompt}: tier matches the task-only real-entry control`);
    check(actual.strategy === control.strategy, `${prompt}: strategy matches the task-only real-entry control`);
    check(actual.requiredInvariants.includes('isolated-worktree-before-mutation') ===
      control.requiredInvariants.includes('isolated-worktree-before-mutation'),
    `${prompt}: isolation obligation matches the task-only real-entry control`);
  }
}

// Mixed, unknown-continuation and negation-then-action inputs never become lookups.
for (const prompt of [
  'Explain fable on sonnet; no delegation before deleting stale files.',
  'Explain fable on sonnet; return JSON with requestedProfile, update README.',
  'Explain fable on sonnet; output JSON with requestedProfile and then publish the result.',
  'Explain fable on sonnet; return JSON after restarting the server.',
  'Explain fable on sonnet; no execution except updating README.',
  'Explain fable on sonnet; provide a profile result while running the tests.',
  'Explain fable on sonnet; return JSON with unknownField.',
  'Explain fable on sonnet; some unknown continuation.',
  'Explain fable on sonnet; no delegation, do execution.',
  'Explain fable on sonnet; no delegation, switch model.',
  'Explain fable on sonnet; no delegation and stage execution.',
  'Explain fable on sonnet; without orchestration do execution.',
  'Explain fable on sonnet; no delegation or switch model.',
  '解釋 fable on sonnet，不要委派，執行。',
  '解釋 fable on sonnet，不要委派，切換模型。',
]) {
  const execution = runTier(prompt);
  if (validContract(execution, 'mixed Fable lookup/action boundary')) {
    check(!execution.contract.workflowPlan.reasonCodes.includes('profile-lookup'),
      `${prompt}: mixed action is not a bounded lookup`);
  }
}

// Explicit Fable, structural Tier 3 and the one unambiguous linked continuation keep staged routing.
for (const prompt of [
  'Use fable on sonnect to implement a multi-stage architecture migration.',
  'Explain how to run fable-staged across all modules.',
  'Explain fable on sonnet then run it to analyze security.',
]) {
  const execution = runTier(prompt);
  if (validContract(execution, 'true Fable execution boundary')) {
    check(execution.contract.workflowPlan.strategy === 'team-staged', `${prompt}: staged topology remains`);
    check(!execution.contract.workflowPlan.reasonCodes.includes('profile-lookup'), `${prompt}: execution is not a lookup`);
    check(execution.contract.workflowPlan.requiredInvariants.includes('isolated-worktree-before-mutation'),
      `${prompt}: execution retains isolation obligation`);
    if (prompt === 'Explain fable on sonnet then run it to analyze security.') {
      check(execution.result.stdout.includes('REQUESTED TEAM PROFILE: sonnet'),
        'profile-linked continuation preserves the selected sonnet profile');
    }
  }
}
const ambiguousLinkedProfile = runTier('Explain fable on opus or sonnet then run it to analyze security.');
if (validContract(ambiguousLinkedProfile, 'ambiguous profile continuation')) {
  check(ambiguousLinkedProfile.contract.workflowPlan.strategy !== 'team-staged',
    'ambiguous profile continuation follows normal routing');
  check(!ambiguousLinkedProfile.result.stdout.includes('REQUESTED TEAM PROFILE'),
    'ambiguous profile continuation does not choose a profile');
}

const explicitOverride = runTier('Use iterative-single to audit the entire repository architecture.');
if (validContract(explicitOverride, 'explicit strategy override')) {
  check(explicitOverride.contract.workflowPlan.strategy === 'solo-iterate', 'explicit user strategy overrides derived Tier 3 topology');
  check(explicitOverride.contract.workflowPlan.reasonCodes.includes('explicit-strategy-request'), 'explicit strategy override is recorded');
}

const prohibitedParallel = runTier(`${parallelPrompt} Do not use parallel execution.`);
if (validContract(prohibitedParallel, 'parallel prohibition')) {
  check(prohibitedParallel.contract.workflowPlan.strategy === 'team-staged', 'explicit no-parallel prohibition serializes derived parallel work');
  check(prohibitedParallel.contract.workflowPlan.fallback.disposition === 'reduced', 'parallel prohibition is a visible reduced fallback');
  check(prohibitedParallel.contract.workflowPlan.fallback.reasonCodes.includes('user-prohibited-parallelism'), 'parallel prohibition reason is recorded');
}

const noParallelCapability = runTier(parallelPrompt, {
  context: { hostCapabilities: { parallelCalls: 'unavailable', subagents: 'available' } },
});
if (validContract(noParallelCapability, 'parallel capability fallback')) {
  check(noParallelCapability.contract.workflowPlan.strategy === 'team-staged', 'missing parallel capability serializes to team-staged');
  check(noParallelCapability.contract.workflowPlan.fallback.mode === 'serialized', 'parallel capability fallback is visibly serialized');
  check(noParallelCapability.contract.workflowPlan.fallback.reasonCodes.includes('parallel-capability-unavailable'), 'missing parallel capability reason is recorded');
}

const concurrencyOne = runTier(parallelPrompt, {
  context: { constraints: { concurrency: 1 }, hostCapabilities: { parallelCalls: 'available', subagents: 'available' } },
});
if (validContract(concurrencyOne, 'concurrency budget fallback')) {
  check(concurrencyOne.contract.workflowPlan.strategy === 'team-staged', 'concurrency=1 serializes team-parallel');
  check(concurrencyOne.contract.workflowPlan.fallback.reasonCodes.includes('concurrency-budget-serializes'), 'concurrency budget reason is recorded');
}

const noWorkspaceState = runTier('Audit the entire repository as a durable multi-session effort with reusable specialists across security and architecture.', {
  context: { hostCapabilities: { state: 'unavailable', subagents: 'available' } },
});
if (validContract(noWorkspaceState, 'workspace state block')) {
  check(noWorkspaceState.contract.workflowPlan.strategy === 'team-workspace', 'workspace requirement remains explicit when state is unavailable');
  check(noWorkspaceState.contract.workflowPlan.fallback.disposition === 'blocked', 'missing durable state blocks rather than silently downgrades');
  check(noWorkspaceState.contract.workflowPlan.fallback.reasonCodes.includes('workspace-state-unavailable'), 'workspace block reason is recorded');
}

const unavailableModel = runTier('fable on opus audit the entire repository architecture', {
  context: { hostCapabilities: { modelAvailability: 'unavailable', subagents: 'available' } },
});
if (validContract(unavailableModel, 'runtime model capability advisory')) {
  check(unavailableModel.contract.workflowPlan.profileSelection.requested === 'deep', 'opus remains a behavior-profile alias');
  check(unavailableModel.contract.workflowPlan.fallback.disposition !== 'blocked', 'runtime model availability does not block Fable profile selection');
  check(!unavailableModel.contract.workflowPlan.fallback.reasonCodes.includes('requested-model-capability-unavailable'), 'router no longer treats a branded model as a Fable requirement');
}

const hookUnavailable = runTier('Drop the prod database table.', {
  context: { hostCapabilities: { hooks: 'unavailable' } },
});
if (validContract(hookUnavailable, 'actionGate capability block')) {
  check(hookUnavailable.contract.workflowPlan.actionGate.required === true, 'actionGate requirement survives missing hook capability');
  check(hookUnavailable.contract.workflowPlan.fallback.disposition === 'blocked', 'known missing action-gate hook blocks side effect');
  check(hookUnavailable.contract.workflowPlan.fallback.reasonCodes.includes('action-gate-hook-unavailable'), 'missing hook capability is visible');
}

const guideDedup = runTier('security audit login authentication');
check(guideDedup.contract.workflowPlan.knowledgeSignals.filter(signal => signal === 'security').length === 1,
  'overlapping keywords deduplicate normalized security input signals');
check(!guideDedup.result.stdout.includes('security-review/SKILL.md'), 'keyword matching does not print a document path');
check(!guideDedup.result.stdout.includes('RECOMMENDED KNOWLEDGE GUIDES'), 'keyword matching no longer pushes guide lists');

const dottedLookupClauses = splitProfileLookupClauses('Explain what fable on sonnet means in README.md version v1.2.Return only JSON.');
check(dottedLookupClauses[0].includes('README.md') && dottedLookupClauses[0].includes('v1.2'),
  'profile lookup clause splitting keeps filenames and dotted versions intact');
check(dottedLookupClauses.length === 2 && dottedLookupClauses[1] === 'Return only JSON',
  'profile lookup clause splitting recognizes a no-space output clause boundary');

const repeatA = runTier('Fix this checkout bug and add a regression test.');
const repeatB = runTier('Fix this checkout bug and add a regression test.');
if (repeatA.contract && repeatB.contract) {
  check(JSON.stringify(repeatA.contract) === JSON.stringify(repeatB.contract), 'same normalized input produces byte-equivalent structured contracts');
}

const invalidConfigPath = path.join(os.tmpdir(), `harness-invalid-routing-${process.pid}.json`);
fs.writeFileSync(invalidConfigPath, '{ invalid json', 'utf8');
const degraded = runTier('frobnicate the quux', { env: { HARNESS_ROUTING_CONFIG_PATH: invalidConfigPath } });
fs.rmSync(invalidConfigPath, { force: true });
if (validContract(degraded, 'degraded routing')) {
  check(degraded.contract.routingStatus === 'degraded', 'invalid routing config emits routingStatus=degraded');
  check(degraded.contract.classification.tier === 'unclassified', 'invalid routing config never silently becomes Tier 1');
  check(degraded.contract.workflowPlan.strategy === null, 'degraded routing does not select a strategy');
  check(degraded.contract.workflowPlan.reasonCodes.includes('routing-degraded-strategy-deferred'), 'degraded strategy deferral is explicit');
}

const kernelUnknown = withInheritedSystemOneLive(() => spawnSync(process.execPath, [kernelRouter, 'frobnicate the quux'], {
  cwd: ROOT,
  encoding: 'utf8',
}));
check(!kernelUnknown.stdout.includes('PREDICTOR REFERENCE CONFIDENCE'), 'kernel unknown route ignores inherited live mode');
check(kernelUnknown.status === 0, 'kernel consumes selected/deferred structured contract successfully');
check(kernelUnknown.stdout.includes('ROUTER WORKFLOW PLAN (JSON)'), 'kernel emits the Phase 2 workflow-plan checkpoint');
check(kernelUnknown.stdout.includes('"strategySelection":"deferred"'), 'kernel exposes deferred unclassified selection');
check(!/RECOMMENDED TIER:\s*Tier 1/i.test(kernelUnknown.stdout), 'kernel does not expose a silent Tier 1 fallback for unmatched prompts');

const notificationStateHome = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-router-notification-fail-open-'));
const notificationStateFile = path.join(notificationStateHome, 'not-a-directory');
fs.writeFileSync(notificationStateFile, 'x', 'utf8');
const kernelNotificationPersistFailure = spawnSync(process.execPath, [kernelRouter], {
  cwd: ROOT,
  encoding: 'utf8',
  input: JSON.stringify({
    session_id: 'router-host-notification-fail-open',
    cwd: ROOT,
    hook_event_name: 'UserPromptSubmit',
    prompt: '<task-notification><task-id>background-1</task-id><status>completed</status></task-notification>',
  }),
  env: { HARNESS_STATE_HOME: notificationStateFile, HARNESS_WORKSPACE_ROOT: ROOT },
});
check(kernelNotificationPersistFailure.status === 0, 'host notification persistence failure stays fail-open');
check(kernelNotificationPersistFailure.stdout.includes('Host notification: no active execution contract; ignored for routing.'), 'host notification remains a routing no-op when state persistence fails');
check(kernelNotificationPersistFailure.stderr.includes('routing state was not persisted'), 'host notification persistence failure remains visible as a reminder');
fs.rmSync(notificationStateHome, { recursive: true, force: true });

const kernelIterative = withInheritedSystemOneLive(() => spawnSync(process.execPath, [kernelRouter, 'Fix this checkout bug and add a regression test.'], {
  cwd: ROOT,
  encoding: 'utf8',
}));
check(!kernelIterative.stdout.includes('PREDICTOR REFERENCE CONFIDENCE'), 'kernel iterative route ignores inherited live mode');
check(kernelIterative.stdout.includes('"strategy":"solo-iterate"'), 'kernel consumes strategy from structured plan');
check(kernelIterative.stdout.includes('loop-awareness:'), 'kernel prints dynamic semantic plan obligations');
check(kernelIterative.stdout.includes('visible-status-updates:'), 'kernel prints the user-visible status invariant');
check(kernelIterative.stdout.includes('USER-VISIBLE HARNESS STATUS CONTRACT (MUST)'), 'kernel prints the canonical mandatory user-visible status contract');
check(kernelIterative.stdout.includes('KNOWLEDGE SIGNALS (STEP INPUT ONLY)'), 'kernel identifies knowledge signals as planning inputs');
check(!kernelIterative.stdout.includes('tdd/SKILL.md'), 'initial router output waits for an active step before disclosing a skill path');
check(!kernelIterative.stdout.includes('evaluate-suggestions-before-skip'), 'legacy read-every-suggestion invariant is removed');

const retainedStateHome = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-router-retained-step-'));
const retainedSession = 'issue297-retained-step';
const retainedEnv = {
  HARNESS_STATE_HOME: retainedStateHome,
  HARNESS_WORKSPACE_ROOT: ROOT,
};
const retainedInput = prompt => JSON.stringify({ session_id: retainedSession, cwd: ROOT, hook_event_name: 'UserPromptSubmit', prompt });
const initialRetainedRoute = withInheritedSystemOneLive(() => spawnSync(process.execPath, [kernelRouter], {
  cwd: ROOT,
  encoding: 'utf8',
  input: retainedInput('Fix this checkout bug and add a regression test.'),
  env: retainedEnv,
}));
check(initialRetainedRoute.status === 0, 'retained workflow fixture routes successfully');
check(!initialRetainedRoute.stdout.includes('PREDICTOR REFERENCE CONFIDENCE'), 'retained kernel route ignores inherited live mode');
check(initialRetainedRoute.stdout.includes('PLANNING STEP: decompose → compose'), 'new selected workflow exposes its planning step');
check(initialRetainedRoute.stdout.includes(`step --session-id "<session-id>" --step-id "<step-id>" --disposition pass --evidence "<completion evidence>"`) &&
  initialRetainedRoute.stdout.includes(`obligation --session-id "<session-id>" --obligation-id "<obligation-id>" --disposition pass --evidence "<completion evidence>"`),
  'first-turn context shows evidence-bearing step and obligation closeout examples with quoted placeholders');
check(initialRetainedRoute.stdout.includes('With the controller above, use IDs from plan/start') && initialRetainedRoute.stdout.includes('<cmd> --help'),
  'first-turn closeout hint points to real plan/start IDs and concise command help');
const closeoutHint = initialRetainedRoute.stdout.split('\n')
  .filter(line => /With the controller above|step --session-id "<session-id>"|obligation --session-id "<session-id>"|Command flags and examples:/.test(line))
  .join('\n');
const closeoutHintBytes = Buffer.byteLength(closeoutHint, 'utf8');
check(closeoutHintBytes <= 700, `first-turn closeout hint stays compact (${closeoutHintBytes} bytes)`);
console.log(`  INFO first-turn closeout hint: ${closeoutHintBytes} bytes`);

const fableStateHome = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-router-first-turn-fable-'));
const firstTurnFable = spawnSync(process.execPath, [kernelRouter], {
  cwd: ROOT,
  encoding: 'utf8',
  input: JSON.stringify({
    session_id: 'router-first-turn-fable',
    cwd: ROOT,
    hook_event_name: 'UserPromptSubmit',
    prompt: 'Use Fable mode to coordinate a repository-wide refactor with dependent stages.',
  }),
  env: { HARNESS_STATE_HOME: fableStateHome, HARNESS_WORKSPACE_ROOT: ROOT },
});
check(firstTurnFable.status === 0 && firstTurnFable.stdout.includes('"strategy":"team-staged"'),
  'first-turn Fable fixture selects the staged topology');
check(!firstTurnFable.stdout.includes('obligation --session-id'),
  'first-turn Fable context omits the unsupported generic obligation command');
fs.rmSync(fableStateHome, { recursive: true, force: true });

const sessionPathResult = spawnSync(process.execPath, ['-e', "const s=require('./hooks/scripts/lib/harness-state');process.stdout.write(s.getSessionDir(process.env.HARNESS_WORKSPACE_ROOT, process.env.TEST_SESSION_ID, {session_id:process.env.TEST_SESSION_ID,cwd:process.env.HARNESS_WORKSPACE_ROOT}))"], {
  cwd: ROOT,
  encoding: 'utf8',
  env: { ...retainedEnv, TEST_SESSION_ID: retainedSession },
});
const retainedSessionDir = sessionPathResult.stdout;
const retainedController = path.join(ROOT, 'hooks', 'scripts', 'workflow-control.js');
const typedRequirements = JSON.stringify([
  { id: 'req-review', stepType: 'review', summary: 'Review the checkout behavior', acceptance: 'the affected behavior is understood' },
  { id: 'req-change', stepType: 'behavior-change', summary: 'Change the checkout behavior', acceptance: 'the requested behavior is corrected' },
  { id: 'req-verify', stepType: 'verification', summary: 'Verify the checkout behavior', acceptance: 'objective verification evidence is recorded' },
]);
const planCommand = spawnSync(process.execPath, [retainedController, 'plan', '--session-id', retainedSession,
  '--requirements-json', typedRequirements, '--strategy', 'solo-iterate', '--evidence', 'three ordered requirement steps were confirmed'], {
  cwd: ROOT, encoding: 'utf8', env: retainedEnv,
});
check(planCommand.status === 0, 'retained workflow records typed requirements before execution');
const startCommand = spawnSync(process.execPath, [retainedController, 'start', '--session-id', retainedSession], {
  cwd: ROOT, encoding: 'utf8', env: retainedEnv,
});
const startedRetained = JSON.parse(startCommand.stdout || '{}');
check(startCommand.status === 0 && startedRetained.activeStep?.id === 'req-review', 'retained workflow starts at its first typed step');
check(startedRetained.activeStepCommands?.resolveBinding.includes('--step-id "req-review"') &&
  startedRetained.activeStepCommands?.passStep.includes('--step-id "req-review"'),
  'start returns concrete active binding and step disposition commands');
check(startedRetained.obligations?.some(item => item.id === 'execute') && startedRetained.obligations?.some(item => item.id === 'verify'),
  'start returns the applicable aggregate obligation IDs');
const reviewCommand = spawnSync(process.execPath, [retainedController, 'step', '--session-id', retainedSession,
  '--step-id', 'req-review', '--disposition', 'pass', '--evidence', 'the affected behavior and request were reviewed'], {
  cwd: ROOT, encoding: 'utf8', env: retainedEnv,
});
check(reviewCommand.status === 0, 'retained workflow advances to its active behavior-change step');

const retainedWorkflowPath = path.join(retainedSessionDir, 'workflow-run.json');
const retainedObligationsPath = path.join(retainedSessionDir, 'workflow-obligations.json');
const retainedBeforeNotification = {
  workflow: fs.readFileSync(retainedWorkflowPath, 'utf8'),
  obligations: fs.readFileSync(retainedObligationsPath, 'utf8'),
};
const hostNotification = spawnSync(process.execPath, [kernelRouter], {
  cwd: ROOT,
  encoding: 'utf8',
  input: retainedInput('<task-notification><task-id>active-step-reminder</task-id><status>completed</status></task-notification>'),
  env: retainedEnv,
});
check(hostNotification.status === 0, 'host notification retains the active workflow');
check(hostNotification.stdout.includes('req-change') && hostNotification.stdout.includes('tdd/SKILL.md'),
  'retained notification preserves only the active step and its binding');
check(hostNotification.stdout.includes('binding --session-id "issue297-retained-step" --step-id "req-change"') &&
  hostNotification.stdout.includes('step --session-id "issue297-retained-step" --step-id "req-change"'),
  'retained notification surfaces the binding and step disposition syntax');
check(!hostNotification.stdout.includes('change-verify/SKILL.md'), 'retained notification hides future-step bindings');
check(!hostNotification.stdout.includes('ROUTER WORKFLOW PLAN (JSON)') && !hostNotification.stdout.includes('REQUIRED HARNESS INVARIANTS (SEMANTIC MUST)'),
  'host notification avoids repeating the full workflow contract');
check(retainedBeforeNotification.workflow === fs.readFileSync(retainedWorkflowPath, 'utf8') &&
  retainedBeforeNotification.obligations === fs.readFileSync(retainedObligationsPath, 'utf8'),
  'host notification does not replace or advance workflow state');

function passActiveStep(stepPayload) {
  const active = stepPayload.activeStep;
  if (!active) return { status: 0, stdout: '' };
  for (const binding of [...(active.requiredBindings || []), ...(active.optionalBindings || [])]) {
    const disposition = binding.required === false ? 'not-needed' : 'loaded';
    const resolved = spawnSync(process.execPath, [retainedController, 'binding', '--session-id', retainedSession,
      '--step-id', active.id, '--binding-id', binding.id, '--disposition', disposition,
      '--evidence', `loaded active-step binding ${binding.id}`], {
      cwd: ROOT, encoding: 'utf8', env: retainedEnv,
    });
    if (resolved.status !== 0) return resolved;
  }
  return spawnSync(process.execPath, [retainedController, 'step', '--session-id', retainedSession,
    '--step-id', active.id, '--disposition', 'pass', '--evidence', `completed step ${active.id}`], {
    cwd: ROOT, encoding: 'utf8', env: retainedEnv,
  });
}
const behaviorStep = passActiveStep(JSON.parse(reviewCommand.stdout || '{}'));
check(behaviorStep.status === 0, 'substituted first-turn step example passes after resolving required bindings');
const verifyStep = passActiveStep(JSON.parse(behaviorStep.stdout || '{}'));
check(verifyStep.status === 0, 'verification step passes with its applicable bindings resolved');
for (const obligation of startedRetained.obligations.filter(item => ['execute', 'verify'].includes(item.id))) {
  const result = spawnSync(process.execPath, [retainedController, 'obligation', '--session-id', retainedSession,
    '--obligation-id', obligation.id, '--disposition', 'pass', '--evidence', `completed ${obligation.id} steps with evidence`], {
    cwd: ROOT, encoding: 'utf8', env: retainedEnv,
  });
  check(result.status === 0, `substituted first-turn obligation example passes for ${obligation.id}`);
}
fs.rmSync(retainedStateHome, { recursive: true, force: true });

for (const schemaPath of [
  'skills/workflow/harness-everything/schemas/router-task-shape.schema.json',
  'skills/workflow/harness-everything/schemas/router-workflow-plan.schema.json',
]) {
  try {
    const schema = JSON.parse(fs.readFileSync(path.join(ROOT, schemaPath), 'utf8'));
    assert.strictEqual(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
    check(true, `${schemaPath} is valid JSON Schema metadata`);
  } catch (err) {
    check(false, `${schemaPath} parses: ${err.message}`);
  }
}

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: router workflow plan phase 2 (${failed} failure${failed === 1 ? '' : 's'})`);
process.exit(failed === 0 ? 0 : 1);

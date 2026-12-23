#!/usr/bin/env node
// Refs #440
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { buildRouterContract } = require(path.join(__dirname, '..', 'skills', 'workflow', 'harness-everything', 'scripts', 'route-plan-build.js'));
const { prepareRun } = require(path.join(__dirname, '..', 'skills', 'workflow', 'team-run', 'scripts', 'workflow-plan-consumer.js'));

const ROOT = path.resolve(__dirname, '..');
const CLI = path.join(ROOT, 'skills', 'workflow', 'harness-everything', 'scripts', 'stage-validate.js');
const STAGE_SPEC = process.env.STAGE_SPEC_PATH || path.join(ROOT, 'skills', 'workflow', 'harness-everything', 'scripts', 'stage-validate.js');
const CANONICAL_STAGE_SPEC = path.join(ROOT, 'skills', 'workflow', 'harness-everything', 'scripts', 'stage-validate.js');
const stageSpec = require(STAGE_SPEC);
if (STAGE_SPEC !== CANONICAL_STAGE_SPEC) {
  require.cache[require.resolve(CANONICAL_STAGE_SPEC)] = { exports: stageSpec };
}
const { deriveStageDefaults, validateStageSpec } = stageSpec;

function parallelRouterContract(independent = false) {
  const routerContract = buildRouterContract({
    routingStatus: 'ok',
    recommendedTier: 'Tier 3 (Macro Task)',
    rationale: 'stage spec parallel validation fixture',
    reasonCodes: ['macro-scope-signal'],
    signals: { macroScope: true, dependentStages: true },
  });
  routerContract.workflowPlan.strategy = 'team-parallel';
  routerContract.workflowPlan.strategySelection = 'selected';
  routerContract.workflowPlan.parallelism = { allowed: true };
  routerContract.workflowPlan.verification = { independent };
  return routerContract;
}

function stage(stageId, writeSet, dependsOn = []) {
  return {
    stageId,
    goal: `goal ${stageId}`,
    task: `task ${stageId}`,
    agent: 'worker',
    dependsOn,
    writeSet,
    passCondition: 'done',
  };
}

function checkParallelCase(label, stages, expected, options = {}) {
  const independent = Boolean(options.independent);
  check(`${label}: validateStageSpec`, () => {
    let result;
    assert.doesNotThrow(() => { result = validateStageSpec(stages, { strategy: 'team-parallel', parallelism: { allowed: true }, verification: { independent } }); });
    assert.strictEqual(result.ok, expected.ok);
    for (const field of expected.fields || []) assert(result.errors.some(error => error.field === field), `missing ${field} error: ${JSON.stringify(result.errors)}`);
    if (expected.noOverlap) assert(!result.errors.some(error => /parallel write-set overlap/.test(error.message)), JSON.stringify(result.errors));
    if (expected.overlap) assert(result.errors.some(error => /parallel write-set overlap/.test(error.message)), JSON.stringify(result.errors));
  });

  check(`${label}: parallel-enabled CLI fixture`, () => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-spec-parallel-cli-'));
    const previousStateHome = process.env.HARNESS_STATE_HOME;
    const workspace = path.join(temp, 'workspace');
    const stateHome = path.join(temp, 'state-home');
    const sessionId = 'parallel-stage-spec-fixture';
    fs.mkdirSync(path.join(workspace, '.git'), { recursive: true });
    process.env.HARNESS_STATE_HOME = stateHome;
    try {
      const identity = require(path.join(ROOT, 'scripts', 'lib', 'workspace.js')).resolveWorkspaceIdentity({ cwd: workspace, session_id: sessionId });
      const sessionDir = path.join(identity.stateDir, 'state', 'sessions', sessionId);
      fs.mkdirSync(sessionDir, { recursive: true });
      writeJson(path.join(sessionDir, 'workflow-run.json'), { strategy: 'team-parallel', parallelism: { allowed: true }, verification: { independent } });
      const stagesFile = path.join(temp, 'stages.json');
      writeJson(stagesFile, stages);
      const cliPath = process.env.STAGE_SPEC_CLI_PATH || CLI;
      const result = spawnSync(process.execPath, [cliPath, '--stages-file', stagesFile, '--session-id', sessionId], {
        cwd: workspace,
        encoding: 'utf8',
        env: { ...process.env, HARNESS_STATE_HOME: stateHome, HARNESS_WORKSPACE_ROOT: workspace },
      });
      const output = JSON.parse(result.stdout);
      assert.strictEqual(result.status, expected.ok ? 0 : 2, result.stderr);
      assert.strictEqual(output.ok, expected.ok);
      for (const field of expected.fields || []) assert(output.errors.some(error => error.field === field), `missing ${field} error: ${JSON.stringify(output.errors)}`);
      if (expected.noOverlap) assert(!output.errors.some(error => /parallel write-set overlap/.test(error.message)), JSON.stringify(output.errors));
      if (expected.overlap) assert(output.errors.some(error => /parallel write-set overlap/.test(error.message)), JSON.stringify(output.errors));
    } finally {
      if (previousStateHome === undefined) delete process.env.HARNESS_STATE_HOME;
      else process.env.HARNESS_STATE_HOME = previousStateHome;
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  check(`${label}: prepareRun`, () => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-spec-parallel-run-'));
    const workspace = path.join(temp, 'workspace');
    const previousStateHome = process.env.HARNESS_STATE_HOME;
    process.env.HARNESS_STATE_HOME = path.join(temp, 'state-home');
    fs.mkdirSync(path.join(workspace, '.git'), { recursive: true });
    try {
      let error;
      try {
        prepareRun({ routerContract: parallelRouterContract(independent), stages, workspaceRoot: workspace, runId: `parallel-${label.replace(/[^a-z0-9]+/gi, '-')}` });
      } catch (caught) { error = caught; }
      if (expected.ok) assert.ifError(error);
      else {
        assert(error, 'expected prepareRun to reject the invalid specification');
        const result = JSON.parse(error.message);
        for (const field of expected.fields || []) assert(result.errors.some(item => item.field === field), `missing ${field} error: ${JSON.stringify(result.errors)}`);
        if (expected.noOverlap) assert(!result.errors.some(item => /parallel write-set overlap/.test(item.message)), JSON.stringify(result.errors));
        if (expected.overlap) assert(result.errors.some(item => /parallel write-set overlap/.test(item.message)), JSON.stringify(result.errors));
      }
    } finally {
      if (previousStateHome === undefined) delete process.env.HARNESS_STATE_HOME;
      else process.env.HARNESS_STATE_HOME = previousStateHome;
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });
}

function check(label, run) {
  try {
    run();
    console.log(`  PASS ${label}`);
  } catch (error) {
    console.error(`  FAIL ${label}: ${error.message}`);
    process.exitCode = 1;
  }
}

function writeJson(file, value) {
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
}

const mixed = [
  { stageId: 'a', task: 'do a', agent: 'worker', dependsOn: ['b'], writeSet: [], passCondition: 'done' },
  { stageId: 'b', goal: 'do b', agent: 'worker', dependsOn: ['a'], writeSet: [], passCondition: 'done' },
];
check('collects both missing semantic fields and the dependency cycle in one pass', () => {
  const result = validateStageSpec(mixed, {});
  assert.strictEqual(result.ok, false);
  for (const missing of ['a.goal', 'b.task']) assert(result.unavailable.some(item => `${item.stageId}.${item.field}` === missing));
  assert(result.errors.some(error => /cycl/i.test(error.message)));
});

check('empty arrays are structural errors and CLI includes a valid example', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-spec-'));
  try {
    const stagesFile = path.join(temp, 'stages.json');
    writeJson(stagesFile, []);
    const result = spawnSync(process.execPath, [CLI, '--stages-file', stagesFile], { encoding: 'utf8' });
    const output = JSON.parse(result.stdout);
    assert.strictEqual(result.status, 2);
    assert.strictEqual(output.ok, false);
    assert(output.errors.length > 0);
    assert.match(output.example, /stageId/);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

check('independent verification derives one read-only verifier from the session', () => {
  const result = deriveStageDefaults([
    { goal: 'implement', task: 'work', agent: 'worker', writeSet: [] },
  ], { verification: { independent: true } });
  assert.strictEqual(result.stages.length, 2);
  assert.strictEqual(result.stages[1].agent, 'reviewer');
  assert.deepStrictEqual(result.stages[1].writeSet, []);
  assert.deepStrictEqual(result.stages[1].dependsOn, [result.stages[0].stageId]);
  assert(['goal', 'task', 'passCondition'].every(field => result.unavailable.some(item => item.stageId === result.stages[1].stageId && item.field === field)));
  assert(result.derived.some(item => item.stageId === result.stages[1].stageId && item.field === 'agent' &&
    item.source === 'workflow-run.json' && item.key === 'verification.independent'));
  const validation = validateStageSpec([{ goal: 'implement', task: 'work', agent: 'worker', writeSet: [] }], { verification: { independent: true } });
  assert.strictEqual(validation.ok, true);
  assert(validation.unavailable.some(item => item.field === 'goal' && item.stageId === 'stage-2'));
});

check('absent session sources stay unavailable instead of being guessed', () => {
  const result = deriveStageDefaults([{ goal: 'g', task: 't', passCondition: 'p', agent: 'worker' }], {
    strategy: null,
    suggestedSkills: [],
  });
  assert(result.unavailable.some(item => item.field === 'strategy'));
  assert(result.unavailable.some(item => item.field === 'suggestedSkills'));
});

check('stage ids and sequential dependencies use the documented defaults', () => {
  const result = deriveStageDefaults([
    { goal: 'first', task: 'first', agent: 'worker' },
    { goal: 'second', task: 'second', agent: 'worker' },
  ], {});
  assert.strictEqual(result.stages[0].stageId, 'stage-1');
  assert.deepStrictEqual(result.stages[0].dependsOn, []);
  assert.strictEqual(result.stages[1].stageId, 'stage-2');
  assert.deepStrictEqual(result.stages[1].dependsOn, ['stage-1']);
  assert(result.derived.some(item => item.field === 'checkCommand' && item.source === 'project-verify.js'));
});

check('bad JSON is one JSON error without a stack trace', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-spec-'));
  try {
    const stagesFile = path.join(temp, 'stages.json');
    fs.writeFileSync(stagesFile, '{bad json');
    const result = spawnSync(process.execPath, [CLI, '--stages-file', stagesFile], { encoding: 'utf8' });
    const output = JSON.parse(result.stdout);
    assert.strictEqual(result.status, 2);
    assert.strictEqual(output.errors.length, 1);
    assert(!result.stderr.includes('SyntaxError'));
    assert(!result.stderr.includes('at '));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

check('consumer and CLI report the same aggregated cycle errors', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-spec-'));
  try {
    const workspace = path.join(temp, 'workspace');
    fs.mkdirSync(path.join(workspace, '.git'), { recursive: true });
    const stages = [
      { stageId: 'a', goal: 'a', task: 'a', agent: 'worker', dependsOn: ['b'], writeSet: [], passCondition: 'done' },
      { stageId: 'b', goal: 'b', task: 'b', agent: 'worker', dependsOn: ['a'], writeSet: [], passCondition: 'done' },
    ];
    const stagesFile = path.join(temp, 'stages.json');
    writeJson(stagesFile, stages);
    const cli = spawnSync(process.execPath, [CLI, '--stages-file', stagesFile], { encoding: 'utf8' });
    const cliErrors = JSON.parse(cli.stdout).errors;
    const routerContract = buildRouterContract({ routingStatus: 'ok', recommendedTier: 'Tier 3 (Macro Task)', rationale: 'stage spec test', reasonCodes: ['macro-scope-signal'], signals: { macroScope: true, dependentStages: true } });
    let consumerError;
    try { prepareRun({ routerContract, stages, workspaceRoot: workspace, runId: 'cyclic-stage-spec' }); }
    catch (error) { consumerError = JSON.parse(error.message); }
    assert(consumerError);
    assert.deepStrictEqual(consumerError.errors, cliErrors);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

check('workflow start proceeds with unavailable goal and reports it', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-spec-start-'));
  const workspace = path.join(temp, 'workspace');
  const stateHome = path.join(temp, 'state-home');
  const previousStateHome = process.env.HARNESS_STATE_HOME;
  process.env.HARNESS_STATE_HOME = stateHome;
  fs.mkdirSync(path.join(workspace, '.git'), { recursive: true });
  try {
    const sessionId = 'stage-spec-start';
    const plan = buildRouterContract({ routingStatus: 'ok', recommendedTier: 'Tier 3 (Macro Task)', rationale: 'stage spec start test', reasonCodes: ['macro-scope-signal'], signals: { macroScope: true, dependentStages: true } }).workflowPlan;
    plan.strategySelection = 'selected';
    const state = require(path.join(ROOT, 'hooks', 'scripts', 'lib', 'harness-state.js'));
    const runtime = require(path.join(ROOT, 'hooks', 'scripts', 'lib', 'workflow-runtime.js'));
    const obligations = require(path.join(ROOT, 'hooks', 'scripts', 'lib', 'workflow-obligations.js'));
    const sessionDir = state.getSessionDir(workspace, sessionId, { cwd: workspace, session_id: sessionId });
    const workflow = {
      schemaVersion: 2, workflowId: `wf-${sessionId}`, sessionId, revision: 0, state: 'pending',
      strategy: plan.strategy, tier: plan.tier, strategySelection: plan.strategySelection,
      workflowPlan: plan, lastMutationAt: 1, escapes: [],
    };
    const context = { root: workspace, sessionId, sessionDir, file: path.join(sessionDir, 'workflow-run.json'), workflow };
    obligations.initializePlanningContract(context, plan);
    obligations.recordPlanning(context, JSON.stringify([{ id: 'change', summary: 'Apply the stage-spec change', acceptance: 'The required behavior is available' }]), plan, plan.strategy, 'workflow start integration fixture');
    runtime.saveWorkflow(context);
    writeJson(path.join(sessionDir, 'workflow-stages.json'), [{
      stageId: 'stage-1', task: 'make the change', agent: 'worker', dependsOn: [], writeSet: [], passCondition: 'done',
    }]);
    const controller = path.join(ROOT, 'hooks', 'scripts', 'workflow-control.js');
    const result = spawnSync(process.execPath, [controller, 'start', '--session-id', sessionId], {
      cwd: workspace, encoding: 'utf8', timeout: 20000,
      env: { ...process.env, HARNESS_STATE_HOME: stateHome, HARNESS_WORKSPACE_ROOT: workspace },
    });
    const output = JSON.parse(result.stdout);
    assert.strictEqual(result.status, 0, result.stderr);
    assert.strictEqual(output.state, 'running');
    assert(output.unavailable.some(item => item.stageId === 'stage-1' && item.field === 'goal'));
  } finally {
    if (previousStateHome === undefined) delete process.env.HARNESS_STATE_HOME;
    else process.env.HARNESS_STATE_HOME = previousStateHome;
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

checkParallelCase('row 1: null writeSet entry is reported without throwing', [
  stage('a', [null]), stage('b', ['a']),
], { ok: false, fields: ['writeSet[0]'], noOverlap: true });

checkParallelCase('row 2: string writeSet is a field error without a bogus conflict', [
  stage('a', 'src'), stage('b', ['s']),
], { ok: false, fields: ['writeSet'], noOverlap: true });

checkParallelCase('row 3: numeric writeSet is reported without throwing', [
  stage('a', 5), stage('b', ['a']),
], { ok: false, fields: ['writeSet'], noOverlap: true });

checkParallelCase('row 4: normalized ./ path overlaps its parent', [
  stage('a', ['./a/b']), stage('b', ['a']),
], { ok: false, overlap: true });

checkParallelCase('row 5: mixed invalid and valid entries report both problems', [
  stage('a', [null, 'a/b']), stage('b', ['a']),
], { ok: false, fields: ['writeSet[0]'], overlap: true });

const invalidVerifier = stage('verifier', [], 5);
invalidVerifier.agent = 'reviewer';
checkParallelCase('row 6: non-array verifier dependsOn is a structured error', [
  stage('a', []), invalidVerifier,
], { ok: false, fields: ['dependsOn'] }, { independent: true });

checkParallelCase('row 7 control: valid paths still overlap', [
  stage('a', ['a/b']), stage('b', ['a']),
], { ok: false, overlap: true });

const validVerifier = stage('verifier', [], ['a']);
validVerifier.agent = 'reviewer';
checkParallelCase('row 7 control: verifier with array dependency passes', [
  stage('a', []), validVerifier,
], { ok: true }, { independent: true });

console.log(`\n${process.exitCode ? 'FAIL' : 'PASS'}: #440 shared stage-spec (${process.exitCode ? 'one or more failures' : 'all assertions'})`);

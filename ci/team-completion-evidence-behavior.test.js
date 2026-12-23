#!/usr/bin/env node
// Refs #590
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const { skillPath } = require('./lib/skill-paths');
const { prepareRun, activeStageBindings } = require(skillPath('team-run', 'scripts/workflow-plan-consumer.js'));
const { getSessionDir } = require('../hooks/scripts/lib/harness-state');
const stopGate = path.join(ROOT, 'hooks/scripts/workflow-stop-gate.js');

function withFixture(run) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-completion-'));
  const workspace = path.join(temp, 'workspace');
  const stateHome = path.join(temp, 'state-home');
  fs.mkdirSync(path.join(workspace, '.git'), { recursive: true });
  fs.mkdirSync(path.join(workspace, 'guidance'), { recursive: true });
  fs.writeFileSync(path.join(workspace, 'guidance', 'SKILL.md'), '# Current guidance\n');
  const previousStateHome = process.env.HARNESS_STATE_HOME;
  process.env.HARNESS_STATE_HOME = stateHome;
  try { run({ workspace, stateHome }); } finally {
    if (previousStateHome === undefined) delete process.env.HARNESS_STATE_HOME;
    else process.env.HARNESS_STATE_HOME = previousStateHome;
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

function createRun(workspace, sessionId, runId, optional = false) {
  const workflowId = `workflow-${runId}`;
  const run = prepareRun({
    routerContract: { workflowPlan: { strategySelection: 'selected', strategy: 'team-staged', tier: 'tier3' } },
    workspaceRoot: workspace, runId, sessionId, workflowId,
    stages: [{
      stageId: 'implement', goal: 'implement', agent: 'fable-worker', task: 'use guidance', dependsOn: [],
      writeSet: ['src/change.js'],
      requiredBindings: optional ? [] : [{ id: 'guidance', path: 'guidance/SKILL.md' }],
      optionalBindings: optional ? [{ id: 'guidance', path: 'guidance/SKILL.md' }] : [],
      checkCommand: 'node check.js', passCondition: 'exit 0',
    }, {
      stageId: 'verify', goal: 'verify', agent: 'reviewer', task: 'verify independently', dependsOn: ['implement'],
      writeSet: [], requiredBindings: [], optionalBindings: [],
      checkCommand: 'node verify.js', passCondition: 'exit 0',
    }],
  });
  const sessionDir = getSessionDir(workspace, sessionId, { cwd: workspace, session_id: sessionId });
  fs.writeFileSync(path.join(sessionDir, 'workflow-run.json'), JSON.stringify({
    schemaVersion: 2, sessionId, workflowId, state: 'running', strategy: 'team-staged', tier: 'tier1', revision: 1,
    workflowPlan: { strategySelection: 'selected', strategy: 'team-staged', tier: 'tier1' },
    runId, escapes: [], verification: { independent: false },
  }));
  passStage(run, 'verify');
  return { ...run, sessionDir, workflowId, sessionId };
}

function passStage(run, stageId, bindingStatus = 'loaded', resolvedPath) {
  const contractPath = path.join(run.runRoot, 'contracts', `${stageId}.json`);
  const contract = JSON.parse(fs.readFileSync(contractPath, 'utf8'));
  contract.status = 'pass';
  contract.workerId = `worker-${stageId}`;
  contract.verifiedAt = new Date().toISOString();
  for (const binding of [...contract.requiredBindings, ...contract.optionalBindings]) {
    binding.status = bindingStatus;
    binding.availability = bindingStatus === 'loaded' ? 'available' : 'missing';
    binding.resolvedPath = bindingStatus === 'loaded' ? resolvedPath : null;
  }
  fs.writeFileSync(contractPath, JSON.stringify(contract));
  fs.writeFileSync(path.join(run.runRoot, 'evidence', `${stageId}.json`), JSON.stringify({
    status: 'pass', exitCode: 0, planId: contract.planId, runId: contract.runId, stageId,
    sessionId: contract.sessionId, checkCommand: contract.checkCommand,
    observedAt: contract.verifiedAt, workerId: contract.workerId,
  }));
}

function runStop(run, stateHome) {
  const result = spawnSync(process.execPath, [stopGate], {
    cwd: run.workspaceRoot,
    encoding: 'utf8',
    input: JSON.stringify({ hook_event_name: 'Stop', session_id: run.sessionId, cwd: run.workspaceRoot }),
    env: { ...process.env, HARNESS_STATE_HOME: stateHome },
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(fs.readFileSync(path.join(run.sessionDir, 'workflow-run.json'), 'utf8'));
}

test('Stop leaves a passed stage unresolved when its loaded binding file was removed', () => withFixture(({ workspace, stateHome }) => {
  const run = createRun(workspace, 'removed-binding', 'run-removed-binding');
  const boundFile = path.join(workspace, 'guidance', 'SKILL.md');
  passStage(run, 'implement', 'loaded', boundFile);
  fs.rmSync(boundFile);

  const ready = activeStageBindings(run.runRoot);
  assert.equal(ready[0].status, 'binding-unresolved');
  assert.equal(ready.some(stage => stage.stageId === 'verify'), false);
  const workflow = runStop(run, stateHome);
  assert.equal(workflow.state, 'running');
  assert.ok(workflow.unresolved.includes('implement:binding-unresolved:guidance'));
}));

test('Stop leaves a passed stage unresolved when a readable loaded path is not the current binding', () => withFixture(({ workspace, stateHome }) => {
  const run = createRun(workspace, 'stale-binding', 'run-stale-binding');
  const staleFile = path.join(workspace, 'old-guidance.md');
  fs.writeFileSync(staleFile, '# Old but readable guidance\n');
  passStage(run, 'implement', 'loaded', staleFile);

  const ready = activeStageBindings(run.runRoot);
  assert.equal(ready[0].status, 'binding-unresolved');
  assert.equal(ready.some(stage => stage.stageId === 'verify'), false);
  const workflow = runStop(run, stateHome);
  assert.equal(workflow.state, 'running');
  assert.ok(workflow.unresolved.includes('implement:binding-unresolved:guidance'));
}));

test('Stop rejects a correlated run manifest whose workspace root is not the active workspace', () => withFixture(({ workspace, stateHome }) => {
  const run = createRun(workspace, 'wrong-run-root', 'run-wrong-root');
  const foreignRoot = path.join(path.dirname(workspace), 'foreign-workspace');
  const foreignBinding = path.join(foreignRoot, 'guidance', 'SKILL.md');
  fs.mkdirSync(path.dirname(foreignBinding), { recursive: true });
  fs.writeFileSync(foreignBinding, '# Foreign guidance\n');
  fs.rmSync(path.join(workspace, 'guidance', 'SKILL.md'));
  passStage(run, 'implement', 'loaded', foreignBinding);

  const manifestPath = path.join(run.runRoot, 'run.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.workspaceRoot = foreignRoot;
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));

  const workflow = runStop(run, stateHome);
  assert.equal(workflow.state, 'running');
  assert.ok(workflow.unresolved.includes('correlated-run-missing'));
}));

test('Stop satisfies a passed stage with a genuinely current loaded binding', () => withFixture(({ workspace, stateHome }) => {
  const run = createRun(workspace, 'current-binding', 'run-current-binding');
  passStage(run, 'implement', 'loaded', path.join(workspace, 'guidance', 'SKILL.md'));
  assert.equal(runStop(run, stateHome).state, 'satisfied');
}));

test('Stop accepts loaded binding evidence through a symlinked path to the same file', () => withFixture(({ workspace, stateHome }) => {
  const run = createRun(workspace, 'aliased-current-binding', 'run-aliased-current-binding');
  const alias = path.join(path.dirname(workspace), 'workspace-alias');
  fs.symlinkSync(workspace, alias, process.platform === 'win32' ? 'junction' : 'dir');
  passStage(run, 'implement', 'loaded', path.join(alias, 'guidance', 'SKILL.md'));
  assert.equal(runStop(run, stateHome).state, 'satisfied');
}));

test('Stop keeps a valid optional not-needed disposition resolved', () => withFixture(({ workspace, stateHome }) => {
  const run = createRun(workspace, 'optional-binding', 'run-optional-binding', true);
  passStage(run, 'implement', 'not-needed');
  assert.equal(runStop(run, stateHome).state, 'satisfied');
}));

test('Stop preserves a valid stage escape with stale loaded binding evidence', () => withFixture(({ workspace, stateHome }) => {
  const run = createRun(workspace, 'escaped-binding', 'run-escaped-binding');
  passStage(run, 'implement', 'loaded', path.join(workspace, 'old-guidance.md'));
  const workflowPath = path.join(run.sessionDir, 'workflow-run.json');
  const workflow = JSON.parse(fs.readFileSync(workflowPath, 'utf8'));
  workflow.escapes = [{
    stageId: 'implement', runId: run.runId, reasonCode: 'workflow-uncovered-scope',
    uncoveredScope: 'The approved workflow does not cover this path.', evidence: 'Owner-approved escape record.',
  }];
  fs.writeFileSync(workflowPath, JSON.stringify(workflow));
  const contractPath = path.join(run.runRoot, 'contracts', 'implement.json');
  const evidencePath = path.join(run.runRoot, 'evidence', 'implement.json');
  const originalContract = JSON.parse(fs.readFileSync(contractPath, 'utf8'));
  const originalEvidence = JSON.parse(fs.readFileSync(evidencePath, 'utf8'));
  assert.equal(runStop(run, stateHome).state, 'satisfied');
  assert.deepEqual(JSON.parse(fs.readFileSync(contractPath, 'utf8')), originalContract);
  assert.deepEqual(JSON.parse(fs.readFileSync(evidencePath, 'utf8')), originalEvidence);
}));

test('dependency-ready display excludes a dependent when its passed predecessor has a stale binding', () => withFixture(({ workspace }) => {
  const run = createRun(workspace, 'display-binding', 'run-display-binding');
  const staleFile = path.join(workspace, 'old-guidance.md');
  fs.writeFileSync(staleFile, '# Old but readable guidance\n');
  passStage(run, 'implement', 'loaded', staleFile);
  const ready = activeStageBindings(run.runRoot);
  assert.deepEqual(ready.map(stage => stage.stageId), ['implement']);
  assert.equal(ready[0].status, 'binding-unresolved');
  assert.equal(ready.some(stage => stage.stageId === 'verify'), false);
}));

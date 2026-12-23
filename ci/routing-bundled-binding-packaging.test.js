#!/usr/bin/env node
// Refs #590
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { resolveBinding, bindingIdentity, isBindingCurrent } = require('../hooks/scripts/lib/binding-resolver');
const obligations = require('../hooks/scripts/lib/workflow-obligations');
const { unresolvedStages } = require('../hooks/scripts/lib/workflow-runtime');
const { skillPath } = require('./lib/skill-paths');
const consumer = require(skillPath('team-run', 'scripts/workflow-plan-consumer.js'));

function withRoot(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-bundled-'));
  try { run(root); } finally { fs.rmSync(root, { recursive: true, force: true }); }
}

function addSkill(root, family, id, body = `---\nname: ${id}\ndescription: bundled fixture\n---\n`) {
  const dir = path.join(root, 'skills', family, id);
  fs.mkdirSync(dir, { recursive: true });
  const entry = path.join(dir, 'SKILL.md');
  if (id === 'optional-fixture') fs.copyFileSync(path.join(__dirname, 'fixtures/590-r1/optional-skill/SKILL.md'), entry);
  else fs.writeFileSync(entry, body);
  return dir;
}

function artifact(root, layout = 'source') {
  addSkill(root, layout === 'source' ? 'workflow' : '', 'harness-everything');
  if (layout === 'source') {
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'harness-everything', version: '1.7.0' }));
    fs.mkdirSync(path.join(root, '.claude-plugin'), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'harness-everything', version: '1.7.0' }));
  } else {
    fs.mkdirSync(path.join(root, '.codex-plugin'), { recursive: true });
    fs.writeFileSync(path.join(root, '.codex-plugin/plugin.json'), JSON.stringify({ name: 'harness-everything', version: '1.7.0' }));
  }
}

function selectArtifact(root, layout, run) {
  const oldClaude = process.env.CLAUDE_PLUGIN_ROOT;
  const oldPlugin = process.env.PLUGIN_ROOT;
  delete process.env.CLAUDE_PLUGIN_ROOT;
  delete process.env.PLUGIN_ROOT;
  process.env[layout === 'source' ? 'CLAUDE_PLUGIN_ROOT' : 'PLUGIN_ROOT'] = root;
  try { return run(); } finally {
    if (oldClaude === undefined) delete process.env.CLAUDE_PLUGIN_ROOT;
    else process.env.CLAUDE_PLUGIN_ROOT = oldClaude;
    if (oldPlugin === undefined) delete process.env.PLUGIN_ROOT;
    else process.env.PLUGIN_ROOT = oldPlugin;
  }
}

function ordinaryContext(root, plan, requirements) {
  const sessionDir = path.join(root, 'session');
  fs.mkdirSync(sessionDir, { recursive: true });
  const context = { root, sessionId: 'bundled-session', sessionDir,
    workflow: { workflowId: 'bundled-workflow', tier: 'tier2', state: 'running', strategy: plan.strategy, workflowPlan: plan } };
  obligations.initializePlanningContract(context, plan);
  obligations.recordPlanning(context, JSON.stringify(requirements), plan, plan.strategy, 'bundled binding fixture');
  return context;
}

test('bundled resolution uses one admitted SKILL.md entry and preserves other source rules', () => {
  for (const [layout, family] of [['source', 'development'], ['flat', 'workflow']]) withRoot(root => {
    artifact(root, layout);
    const bundledDir = addSkill(root, layout === 'source' ? family : '', 'optional-fixture');
    addSkill(root, layout === 'source' ? 'development' : '', 'tdd');
    const workspace = path.join(root, 'workspace');
    fs.mkdirSync(path.join(workspace, 'optional-fixture'), { recursive: true });
    fs.writeFileSync(path.join(workspace, 'optional-fixture/SKILL.md'), 'workspace collision');
    const generatedDir = path.join(workspace, '.claude/harness-everything/skills/generated/optional-fixture');
    fs.mkdirSync(generatedDir, { recursive: true });
    fs.writeFileSync(path.join(generatedDir, 'SKILL.md'), 'generated collision');
    fs.mkdirSync(path.dirname(path.join(workspace, '.claude/harness-everything/manifest.json')), { recursive: true });
    fs.writeFileSync(path.join(workspace, '.claude/harness-everything/manifest.json'), JSON.stringify({
      generated: [{ id: 'optional-fixture', dirPath: generatedDir, triggers: ['fixture'] }],
    }));
    const expected = fs.realpathSync.native(path.join(bundledDir, 'SKILL.md'));
    selectArtifact(root, layout, () => {
      assert.equal(resolveBinding({ id: 'optional-fixture', source: 'bundled' }, workspace).file, expected);
      assert.equal(resolveBinding({ id: 'optional-fixture', source: 'bundled', path: 'elsewhere.md' }, workspace).availability, 'missing');
      assert.equal(resolveBinding({ id: 'tdd', path: 'tdd/SKILL.md' }, workspace).availability, 'available', 'Core ID keeps its registered resolver');
      const workspaceFile = path.join(workspace, 'optional-fixture/SKILL.md');
      const resolvedWorkspaceFile = resolveBinding({ id: 'workspace-ref', path: 'optional-fixture/SKILL.md' }, workspace).file;
      assert.equal(resolvedWorkspaceFile, workspaceFile, 'unqualified path preserves the supplied workspace spelling');
      assert.equal(fs.realpathSync.native(resolvedWorkspaceFile), fs.realpathSync.native(workspaceFile),
        'unqualified path identifies the workspace file even when an admitted skill shares the ID');
    });
  });
});

test('ordinary active-step binding carries provenance, exposes missing optional, and rejects stale required credit', () => withRoot(root => {
  artifact(root);
  const entry = path.join(addSkill(root, 'workflow', 'optional-fixture'), 'SKILL.md');
  addSkill(root, 'development', 'tdd');
  addSkill(root, 'verification', 'change-verify');
  const workspace = path.join(root, 'workspace');
  fs.mkdirSync(path.join(workspace, 'optional-fixture'), { recursive: true });
  fs.writeFileSync(path.join(workspace, 'optional-fixture/SKILL.md'), 'workspace collision');
  const plan = { strategySelection: 'selected', strategy: 'solo-iterate', tier: 'tier2' };
  const requirements = [
    { id: 'edit', stepType: 'behavior-change', summary: 'edit', acceptance: 'done',
      requiredBindings: [{ id: 'optional-fixture', source: 'bundled' }],
      optionalBindings: [{ id: 'missing-optional', source: 'bundled' }] },
    { id: 'verify', stepType: 'verification', summary: 'verify', acceptance: 'passed',
      optionalBindings: [{ id: 'late-binding', source: 'bundled' }] },
  ];
  selectArtifact(root, 'source', () => {
    const context = ordinaryContext(workspace, plan, requirements);
    let set = JSON.parse(fs.readFileSync(path.join(context.sessionDir, 'workflow-obligations.json')));
    assert.equal(obligations.activeStepSnapshot(set, workspace).optionalBindings.some(item => item.id === 'late-binding'), false,
      'inactive step bindings are not disclosed');
    let binding = set.requirements[0].requiredBindings.find(item => item.id === 'optional-fixture');
    assert.equal(binding.source, 'bundled');
    assert.equal(binding.availability, 'available');
    assert.equal(set.requirements[0].optionalBindings[0].source, 'bundled');
    assert.equal(set.requirements[0].optionalBindings[0].availability, 'missing', 'optional missing binding remains visible');
    assert.equal(obligations.activeStepSnapshot(set, workspace).optionalBindings
      .find(item => item.id === 'missing-optional').availability, 'missing');
    obligations.updateBinding(context, 'edit', 'optional-fixture', 'loaded', { evidence: 'read bundled entry' });
    obligations.updateBinding(context, 'edit', 'missing-optional', 'not-needed', { evidence: 'optional entry is absent' });
    obligations.updateBinding(context, 'edit', 'tdd', 'loaded', { evidence: 'read Core TDD binding' });
    set = JSON.parse(fs.readFileSync(path.join(context.sessionDir, 'workflow-obligations.json')));
    binding = set.requirements[0].requiredBindings.find(item => item.id === 'optional-fixture');
    assert.ok(binding.identity);
    assert.equal(isBindingCurrent(binding, workspace), true);
    obligations.updateStep(context, 'edit', 'pass', { evidence: 'implementation complete' });
    fs.rmSync(path.dirname(entry), { recursive: true, force: true }); // release unregister/uninstall
    set = JSON.parse(fs.readFileSync(path.join(context.sessionDir, 'workflow-obligations.json')));
    assert.equal(obligations.refreshLoadedBindings(set, workspace), true);
    fs.writeFileSync(path.join(context.sessionDir, 'workflow-obligations.json'), JSON.stringify(set));
    assert.equal(set.requirements[0].status, 'pending', 'stale binding reopens prior step credit');
    assert.equal(set.requirements[0].requiredBindings.find(item => item.id === 'optional-fixture').availability, 'missing');
    assert.throws(() => obligations.updateStep(context, 'edit', 'pass', { evidence: 'verifier says pass' }), /resolve active-step bindings/);
  });
}));

test('ordinary normalization rejects duplicate qualifier conflicts and unsupported bundled paths', () => withRoot(root => {
  artifact(root);
  const plan = { strategySelection: 'selected', strategy: 'solo-iterate', tier: 'tier2' };
  const context = { root, sessionId: 'invalid', sessionDir: path.join(root, 'session'),
    workflow: { workflowId: 'invalid', tier: 'tier2', state: 'running', strategy: plan.strategy, workflowPlan: plan } };
  fs.mkdirSync(context.sessionDir);
  obligations.initializePlanningContract(context, plan);
  const base = { id: 'edit', stepType: 'behavior-change', summary: 'edit', acceptance: 'done' };
  const verify = { id: 'verify', stepType: 'verification', summary: 'verify', acceptance: 'pass' };
  assert.throws(() => obligations.recordPlanning(context, JSON.stringify([{ ...base,
    requiredBindings: [{ id: 'optional-fixture', source: 'bundled' }, { id: 'optional-fixture' }] }, verify]), plan, plan.strategy, 'conflict'), /conflicting/);
  assert.throws(() => obligations.recordPlanning(context, JSON.stringify([{ ...base,
    requiredBindings: [{ id: 'optional-fixture', source: 'bundled', path: 'optional-fixture/guide.md' }] }, verify]), plan, plan.strategy, 'path'), /registered path/);
  assert.throws(() => obligations.recordPlanning(context, JSON.stringify([
    { id: 'review', stepType: 'review', summary: 'review', acceptance: 'reviewed', requiredBindings: [{ id: 'tdd', source: 'bundled' }] }, verify,
  ]), plan, plan.strategy, 'forbidden'), /review steps cannot bind tdd/);
  assert.throws(() => consumer.normalizeStage({ stageId: 'edit', dependsOn: [], writeSet: [],
    requiredBindings: [{ id: 'optional-fixture', source: 'bundled' }, { id: 'optional-fixture' }] }), /duplicate binding/);
  assert.throws(() => consumer.normalizeStage({ stageId: 'edit', dependsOn: [], writeSet: [],
    requiredBindings: [{ id: 'optional-fixture', source: 'bundled' }],
    optionalBindings: [{ id: 'optional-fixture', source: 'bundled' }] }), /both required and optional/);
  assert.throws(() => consumer.normalizeStage({ stageId: 'edit', dependsOn: [], writeSet: [],
    requiredBindings: [{ id: 'optional-fixture', source: 'bundled' }],
    optionalBindings: [{ id: 'optional-fixture' }] }), /both required and optional/);
}));

test('ordinary planning rejects cross-list qualifier and path conflicts before persisting', () => withRoot(root => {
  artifact(root);
  const workspace = path.join(root, 'workspace');
  fs.mkdirSync(path.join(workspace, 'spec-write'), { recursive: true });
  fs.writeFileSync(path.join(workspace, 'spec-write/SKILL.md'), 'workspace lookalike');
  fs.mkdirSync(path.join(workspace, 'alternate'), { recursive: true });
  fs.writeFileSync(path.join(workspace, 'alternate/SKILL.md'), 'alternate workspace declaration');
  const plan = { strategySelection: 'selected', strategy: 'solo-iterate', tier: 'tier2' };
  const base = { id: 'edit', stepType: 'behavior-change', summary: 'edit', acceptance: 'done' };
  const verify = { id: 'verify', stepType: 'verification', summary: 'verify', acceptance: 'pass' };
  for (const [index, [requiredBindings, optionalBindings]] of [
    [[{ id: 'spec-write', path: 'spec-write/SKILL.md' }], [{ id: 'spec-write', source: 'bundled' }]],
    [[{ id: 'spec-write', source: 'bundled' }], [{ id: 'spec-write', path: 'spec-write/SKILL.md' }]],
    [[{ id: 'spec-write', path: 'spec-write/SKILL.md' }], [{ id: 'spec-write', path: 'alternate/SKILL.md' }]],
  ].entries()) {
    const context = { root: workspace, sessionId: 'conflict', sessionDir: path.join(root, `session-${index}`),
      workflow: { workflowId: 'conflict', tier: 'tier2', state: 'running', strategy: plan.strategy, workflowPlan: plan } };
    fs.mkdirSync(context.sessionDir);
    obligations.initializePlanningContract(context, plan);
    const contractPath = path.join(context.sessionDir, 'workflow-obligations.json');
    const before = fs.readFileSync(contractPath);
    assert.throws(() => obligations.recordPlanning(context, JSON.stringify([
      { ...base, requiredBindings, optionalBindings }, verify,
    ]), plan, plan.strategy, 'cross-list conflict'), /binding spec-write.*conflict/i);
    assert.deepEqual(fs.readFileSync(contractPath), before, 'rejection leaves the planning contract bytes unchanged');
  }
}));

test('ordinary matching defaults collapse while explicit qualifiers survive router hints', () => withRoot(root => {
  artifact(root);
  const workspace = path.join(root, 'workspace');
  fs.mkdirSync(workspace, { recursive: true });
  const plan = { strategySelection: 'selected', strategy: 'solo-iterate', tier: 'tier2' };
  const requirements = [
    { id: 'edit', stepType: 'behavior-change', summary: 'edit', acceptance: 'done',
      requiredBindings: [{ id: 'optional-fixture', source: 'bundled' }],
      optionalBindings: [{ id: 'optional-fixture', source: 'bundled', path: '.\\optional-fixture\\SKILL.md' },
        { id: 'tdd', path: './tdd/SKILL.md' }, { id: 'workspace-binding', path: 'workspace-binding/SKILL.md' },
        { id: 'generated-binding' }],
      suggestedSkills: ['optional-fixture'] },
    { id: 'verify', stepType: 'verification', summary: 'verify', acceptance: 'pass' },
  ];
  const context = { root: workspace, sessionId: 'matching', sessionDir: path.join(root, 'matching-session'),
    workflow: { workflowId: 'matching', tier: 'tier2', state: 'running', strategy: plan.strategy, workflowPlan: plan } };
  fs.mkdirSync(context.sessionDir);
  obligations.initializePlanningContract(context, plan);
  obligations.recordPlanning(context, JSON.stringify(requirements), plan, plan.strategy, 'matching declarations');
  const set = JSON.parse(fs.readFileSync(path.join(context.sessionDir, 'workflow-obligations.json')));
  const edit = set.requirements[0];
  assert.deepEqual(edit.requiredBindings.map(({ id, source, path: bindingPath }) => ({ id, source, path: bindingPath })), [
    { id: 'tdd', source: undefined, path: 'tdd/SKILL.md' },
    { id: 'optional-fixture', source: 'bundled', path: 'optional-fixture/SKILL.md' },
  ]);
  assert.deepEqual(edit.optionalBindings.map(({ id, path: bindingPath }) => ({ id, path: bindingPath })), [
    { id: 'workspace-binding', path: 'workspace-binding/SKILL.md' },
    { id: 'generated-binding', path: null },
  ]);
  assert.equal(edit.requiredBindings.find(binding => binding.id === 'optional-fixture').source, 'bundled',
    'a router hint for an explicitly bound ID must not erase its qualifier');
}));

test('Fable ready-stage binding keeps bundled identity and loses readiness after unregister despite verifier evidence', () => withRoot(root => {
  artifact(root);
  const entry = path.join(addSkill(root, 'workflow', 'optional-fixture'), 'SKILL.md');
  const workspace = path.join(root, 'workspace');
  fs.mkdirSync(path.join(workspace, 'optional-fixture'), { recursive: true });
  fs.writeFileSync(path.join(workspace, 'optional-fixture/SKILL.md'), 'workspace collision');
  const oldStateHome = process.env.HARNESS_STATE_HOME;
  process.env.HARNESS_STATE_HOME = path.join(root, 'state');
  try {
    const run = selectArtifact(root, 'source', () => consumer.prepareRun({
      routerContract: { workflowPlan: { strategySelection: 'selected', strategy: 'team-staged', tier: 'tier3' } },
      workspaceRoot: workspace, runId: 'bundled-fable', sessionId: 'bundled-fable', workflowId: 'bundled-fable',
      stages: [
        { stageId: 'edit', goal: 'edit', agent: 'fable-worker', task: 'use bundled binding', dependsOn: [], writeSet: ['src/edit.js'],
          requiredBindings: [{ id: 'optional-fixture', source: 'bundled' }], checkCommand: 'node check.js', passCondition: 'exit 0' },
        { stageId: 'verify', goal: 'verify', agent: 'reviewer', task: 'verify', dependsOn: ['edit'], writeSet: [],
          requiredBindings: [], checkCommand: 'node verify.js', passCondition: 'exit 0' },
      ],
    }));
    const contractPath = path.join(run.runRoot, 'contracts/edit.json');
    const contract = JSON.parse(fs.readFileSync(contractPath, 'utf8'));
    const binding = contract.requiredBindings[0];
    assert.equal(binding.source, 'bundled');
    selectArtifact(root, 'source', () => {
      const resolver = require('../hooks/scripts/lib/binding-resolver');
      Object.assign(binding, { status: 'loaded', resolvedPath: fs.realpathSync(entry) });
      binding.identity = resolver.bindingIdentity(binding, workspace);
      contract.status = 'pass';
      contract.workerId = 'worker-edit';
      contract.verifiedAt = new Date().toISOString();
      fs.writeFileSync(contractPath, JSON.stringify(contract));
      fs.mkdirSync(path.join(run.runRoot, 'evidence'), { recursive: true });
      fs.writeFileSync(path.join(run.runRoot, 'evidence/edit.json'), JSON.stringify({ status: 'pass', exitCode: 0,
        planId: contract.planId, runId: contract.runId, stageId: 'edit', sessionId: contract.sessionId,
        checkCommand: contract.checkCommand, observedAt: contract.verifiedAt, workerId: contract.workerId }));
      assert.deepEqual(consumer.activeStageBindings(run.runRoot).map(stage => stage.stageId), ['verify']);
      const completionMatch = { runRoot: run.runRoot, run: { ...run, stageIds: ['edit'] } };
      assert.deepEqual(unresolvedStages(completionMatch, { escapes: [], verification: { independent: false } }), [],
        'current bundled identity and verifier evidence are a positive completion control');
      fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'harness-everything', version: '1.8.0' }));
      fs.writeFileSync(path.join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'harness-everything', version: '1.8.0' }));
      const refreshed = consumer.activeStageBindings(run.runRoot);
      assert.deepEqual(refreshed.map(stage => stage.stageId), ['edit']);
      assert.equal(refreshed[0].status, 'binding-unresolved', 'same-path release refresh invalidates old binding identity');
      assert.ok(unresolvedStages(completionMatch, { escapes: [], verification: { independent: false } })
        .includes('edit:binding-unresolved:optional-fixture'), 'verifier evidence cannot credit the refreshed stale binding');
      fs.rmSync(path.dirname(entry), { recursive: true, force: true }); // release unregister/uninstall
      const active = consumer.activeStageBindings(run.runRoot);
      assert.deepEqual(active.map(stage => stage.stageId), ['edit']);
      assert.equal(active[0].status, 'binding-unresolved');
      assert.equal(active[0].requiredBindings[0].availability, 'missing');
    });
  } finally {
    if (oldStateHome === undefined) delete process.env.HARNESS_STATE_HOME;
    else process.env.HARNESS_STATE_HOME = oldStateHome;
  }
}));

test('Skills-only Fable consumer leaves bundled availability unverified when no resolver ships', () => withRoot(root => {
  const standalone = path.join(root, 'skills');
  fs.mkdirSync(path.join(standalone, 'workflow'), { recursive: true });
  fs.cpSync(path.resolve(__dirname, '../skills/workflow/team-run'), path.join(standalone, 'workflow/team-run'), { recursive: true });
  fs.cpSync(path.resolve(__dirname, '../skills/workflow/harness-everything'), path.join(standalone, 'workflow/harness-everything'), { recursive: true });
  const isolated = require(path.join(standalone, 'workflow/team-run/scripts/workflow-plan-consumer.js'));
  addSkill(root, 'workflow', 'optional-fixture');
  const oldStateHome = process.env.HARNESS_STATE_HOME;
  process.env.HARNESS_STATE_HOME = path.join(root, 'state');
  try {
    const run = consumer.prepareRun({
      routerContract: { workflowPlan: { strategySelection: 'selected', strategy: 'team-staged', tier: 'tier3' } },
      workspaceRoot: path.join(root, 'workspace'), runId: 'skills-only',
      stages: [{ stageId: 'edit', goal: 'edit', agent: 'worker', task: 'use binding', dependsOn: [], writeSet: [],
        requiredBindings: [{ id: 'optional-fixture', source: 'bundled' }], checkCommand: 'node check.js', passCondition: 'exit 0' }],
    });
    const contract = JSON.parse(fs.readFileSync(path.join(run.runRoot, 'contracts/edit.json'), 'utf8'));
    contract.requiredBindings[0].status = 'loaded';
    contract.requiredBindings[0].resolvedPath = path.join(root, 'skills/workflow/optional-fixture/SKILL.md');
    fs.writeFileSync(path.join(run.runRoot, 'contracts/edit.json'), JSON.stringify(contract));
    const ready = isolated.activeStageBindings(run.runRoot);
    assert.equal(ready[0].requiredBindings[0].source, 'bundled');
    assert.equal(ready[0].requiredBindings[0].availability, 'unverified');
    assert.equal(ready[0].requiredBindings[0].status, 'pending');
  } finally {
    if (oldStateHome === undefined) delete process.env.HARNESS_STATE_HOME;
    else process.env.HARNESS_STATE_HOME = oldStateHome;
  }
}));

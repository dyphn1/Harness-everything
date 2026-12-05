const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');

const { bindingIdentity, isBindingCurrent } = require('../hooks/scripts/lib/binding-resolver');
const { updateBinding, updateStep } = require('../hooks/scripts/lib/workflow-obligations');
const { unresolvedStages } = require('../hooks/scripts/lib/workflow-runtime');
const { activeStageBindings } = require('../skills/workflow/fable-mode/scripts/workflow-plan-consumer');
const { prepareRun } = require('../skills/workflow/fable-mode/scripts/workflow-plan-consumer');
const { getSessionDir } = require('../hooks/scripts/lib/harness-state');
const pluginSync = require('../scripts/plugin-sync');

function withRoot(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-upgrade-'));
  try { run(root); } finally { fs.rmSync(root, { recursive: true, force: true }); }
}

function artifact(root, layout, version = '1.7.0', contents = '# tdd\n') {
  const skill = layout === 'source' ? 'skills/development/tdd/SKILL.md' : 'skills/tdd/SKILL.md';
  fs.mkdirSync(path.dirname(path.join(root, skill)), { recursive: true });
  fs.writeFileSync(path.join(root, skill), `---\nname: tdd\ndescription: fixture\n---\n${contents}`);
  const core = layout === 'source' ? 'skills/workflow/harness-everything/SKILL.md' : 'skills/harness-everything/SKILL.md';
  fs.mkdirSync(path.dirname(path.join(root, core)), { recursive: true });
  fs.writeFileSync(path.join(root, core), '---\nname: harness-everything\ndescription: fixture Core\n---\n');
  if (layout === 'source') {
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'harness-everything', version }));
    fs.mkdirSync(path.join(root, '.claude-plugin'), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'harness-everything', version }));
  } else {
    fs.mkdirSync(path.join(root, '.codex-plugin'), { recursive: true });
    fs.writeFileSync(path.join(root, '.codex-plugin/plugin.json'), JSON.stringify({ name: 'harness-everything', version }));
  }
}

function select(root, layout, run) {
  const previousClaude = process.env.CLAUDE_PLUGIN_ROOT;
  const previousPlugin = process.env.PLUGIN_ROOT;
  delete process.env.CLAUDE_PLUGIN_ROOT;
  delete process.env.PLUGIN_ROOT;
  process.env[layout === 'source' ? 'CLAUDE_PLUGIN_ROOT' : 'PLUGIN_ROOT'] = root;
  try { run(); } finally {
    if (previousClaude === undefined) delete process.env.CLAUDE_PLUGIN_ROOT;
    else process.env.CLAUDE_PLUGIN_ROOT = previousClaude;
    if (previousPlugin === undefined) delete process.env.PLUGIN_ROOT;
    else process.env.PLUGIN_ROOT = previousPlugin;
  }
}

test('bundle identity invalidates old path-only, replaced-entry, different-release and different-root evidence', () => {
  for (const [layout, version] of [['source', 'package.json'], ['flat', '.codex-plugin/plugin.json']]) withRoot(root => {
    artifact(root, layout);
    const file = path.join(root, layout === 'source' ? 'skills/development/tdd/SKILL.md' : 'skills/tdd/SKILL.md');
    const loaded = { id: 'tdd', path: 'tdd/SKILL.md', status: 'loaded', resolvedPath: file };
    select(root, layout, () => {
      assert.equal(isBindingCurrent(loaded, '/workspace'), false, 'pre-cutover path-only evidence fails closed');
      loaded.identity = bindingIdentity(loaded, '/workspace');
      assert.ok(loaded.identity, 'a bundled load records an identity');
      assert.equal(isBindingCurrent(loaded, '/workspace'), true, 'unchanged artifact remains current');

      fs.writeFileSync(file, '---\nname: tdd\ndescription: fixture\n---\n# replaced at the same path\n');
      assert.equal(isBindingCurrent(loaded, '/workspace'), false, 'same-path entry replacement is stale');
      fs.writeFileSync(file, '---\nname: tdd\ndescription: fixture\n---\n# tdd\n');

      const manifest = path.join(root, version);
      const data = JSON.parse(fs.readFileSync(manifest, 'utf8'));
      data.version = '1.8.0';
      fs.writeFileSync(manifest, JSON.stringify(data));
      assert.equal(isBindingCurrent(loaded, '/workspace'), false, 'release refresh is stale even at the same path');
    });
  });

  withRoot(root => withRoot(other => {
    artifact(root, 'flat');
    artifact(other, 'flat');
    const binding = { id: 'tdd', path: 'tdd/SKILL.md', status: 'loaded' };
    select(root, 'flat', () => {
      binding.resolvedPath = path.join(root, 'skills/tdd/SKILL.md');
      binding.identity = bindingIdentity(binding, '/workspace');
      select(other, 'flat', () => assert.equal(isBindingCurrent(binding, '/workspace'), false,
        'an identical release at another admitted root cannot inherit evidence'));
    });
  }));
});

test('normal Codex plugin refresh upgrades an old flat install and invalidates its saved binding', () => withRoot(root => {
  const installedRoot = path.join(root, 'installed-plugin');
  const oldFixture = path.join(__dirname, 'fixtures/590-c2/old-flat-install');
  const immutableOriginal = path.join(root, 'original-old-plugin');
  fs.cpSync(oldFixture, installedRoot, { recursive: true });
  fs.cpSync(oldFixture, immutableOriginal, { recursive: true });
  const coreEntry = path.join(__dirname, '../plugins/harness-everything/skills/harness-everything/SKILL.md');
  for (const artifactRoot of [installedRoot, immutableOriginal]) {
    const coreDestination = path.join(artifactRoot, 'skills/harness-everything/SKILL.md');
    fs.mkdirSync(path.dirname(coreDestination), { recursive: true });
    fs.copyFileSync(coreEntry, coreDestination);
  }
  const installedEntry = path.join(installedRoot, 'skills/tdd/SKILL.md');
  const originalBinding = { id: 'tdd', path: 'tdd/SKILL.md', status: 'loaded',
    resolvedPath: path.join(immutableOriginal, 'skills/tdd/SKILL.md') };
  const refreshedBinding = { id: 'tdd', path: 'tdd/SKILL.md', status: 'loaded', resolvedPath: installedEntry };
  const previous = process.env.PLUGIN_ROOT;
  const previousClaude = process.env.CLAUDE_PLUGIN_ROOT;
  try {
    select(immutableOriginal, 'flat', () => {
      originalBinding.identity = bindingIdentity(originalBinding, '/workspace');
      assert.equal(isBindingCurrent(originalBinding, '/workspace'), true, 'saved run begins pinned to the original artifact');
    });
    select(installedRoot, 'flat', () => {
      refreshedBinding.identity = bindingIdentity(refreshedBinding, '/workspace');
      assert.equal(isBindingCurrent(refreshedBinding, '/workspace'), true, 'installed flat run begins current before refresh');
    });
    delete process.env.CLAUDE_PLUGIN_ROOT;
    process.env.PLUGIN_ROOT = installedRoot;
    const calls = [];
    const summary = pluginSync.sync({ host: 'codex' }, {
      commandAvailable: () => true,
      warn: () => {}, log: () => {},
      codexHooksInstall: () => ({ status: 'updated' }),
      runner(_command, args) {
        calls.push([...args]);
        if (args[0] === '--version') return { status: 0, stdout: 'codex test', stderr: '' };
        if (args[0] === 'plugin' && args[1] === 'marketplace' && args[2] === 'list') {
          return { status: 0, stdout: JSON.stringify([{ name: 'harness-everything' }]), stderr: '' };
        }
        if (args[0] === 'plugin' && args[1] === 'list') {
          return { status: 0, stdout: JSON.stringify([{ name: 'harness-everything', marketplace: 'harness-everything',
            source: { source: 'local', path: installedRoot } }]), stderr: '' };
        }
        if (args[0] === 'plugin' && args[1] === 'marketplace' && args[2] === 'upgrade') {
          const current = path.resolve(__dirname, '../plugins/harness-everything');
          fs.copyFileSync(path.join(current, 'plugin.json'), path.join(installedRoot, 'plugin.json'));
          fs.copyFileSync(path.join(current, 'skills/tdd/SKILL.md'), installedEntry);
          return { status: 0, stdout: '', stderr: '' };
        }
        return { status: 1, stdout: '', stderr: 'unexpected fixture command' };
      },
    });
    assert.equal(summary.synchronized, 1, JSON.stringify(summary));
    assert.equal(summary.results[0].action, 'update');
    assert.ok(calls.some(args => args[0] === 'plugin' && args[2] === 'upgrade'), 'installed plugins use the update path');
    assert.equal(isBindingCurrent(refreshedBinding, '/workspace'), false,
      'saved evidence at the refreshed flat path expires when its release changes');
    const current = path.resolve(__dirname, '../plugins/harness-everything');
    assert.equal(fs.readFileSync(installedEntry, 'utf8'), fs.readFileSync(path.join(current, 'skills/tdd/SKILL.md'), 'utf8'));
    assert.equal(fs.readFileSync(path.join(immutableOriginal, 'skills/tdd/SKILL.md'), 'utf8'),
      fs.readFileSync(path.join(oldFixture, 'skills/tdd/SKILL.md'), 'utf8'), 'the retained original artifact stays immutable');
    select(immutableOriginal, 'flat', () => assert.equal(isBindingCurrent(originalBinding, '/workspace'), true,
      'a saved run against the unaffected immutable artifact remains current'));
  } finally {
    if (previous === undefined) delete process.env.PLUGIN_ROOT;
    else process.env.PLUGIN_ROOT = previous;
    if (previousClaude === undefined) delete process.env.CLAUDE_PLUGIN_ROOT;
    else process.env.CLAUDE_PLUGIN_ROOT = previousClaude;
  }
}));

test('ordinary binding disposition persists the same artifact identity used by readiness and completion', () => withRoot(root => {
  artifact(root, 'source');
  const sessionDir = path.join(root, 'session');
  fs.mkdirSync(sessionDir);
  const plan = { strategySelection: 'selected', strategy: 'iterative-single', tier: 'tier2' };
  const binding = { id: 'tdd', required: true, status: 'pending', path: 'tdd/SKILL.md', availability: 'available', resolvedPath: null };
  const set = {
    schemaVersion: 1, workflowId: 'workflow-1', sessionId: 'session-1', tier: 'tier2', phase: 'execution',
    stepBindingsEnabled: true, activeStepId: 'edit',
    obligations: [{ id: 'execute', status: 'pending' }],
    requirements: [{ id: 'edit', order: 1, stepType: 'behavior-change', summary: 'edit', acceptance: 'done',
      status: 'pending', requiredBindings: [binding], optionalBindings: [] }],
  };
  fs.writeFileSync(path.join(sessionDir, 'workflow-obligations.json'), JSON.stringify(set));
  const context = { root: '/workspace', sessionId: 'session-1', sessionDir,
    workflow: { workflowId: 'workflow-1', workflowPlan: plan, tier: 'tier2', state: 'running', revision: 1 } };
  select(root, 'source', () => {
    const result = updateBinding(context, 'edit', 'tdd', 'loaded', { evidence: 'read the current bundled skill' });
    assert.ok(result.binding.identity, 'ordinary binding disposition stores identity');
    const persisted = JSON.parse(fs.readFileSync(path.join(sessionDir, 'workflow-obligations.json'), 'utf8'));
    assert.equal(isBindingCurrent(persisted.requirements[0].requiredBindings[0], '/workspace'), true);
    updateStep(context, 'edit', 'pass', { evidence: 'completed implementation' });
    const entry = path.join(root, 'skills/development/tdd/SKILL.md');
    fs.writeFileSync(entry, '---\nname: tdd\ndescription: fixture\n---\n# changed after load\n');
    assert.throws(() => updateStep(context, 'edit', 'pass', { evidence: 'completion after upgrade' }),
      /resolve active-step bindings/);
    const reopened = JSON.parse(fs.readFileSync(path.join(sessionDir, 'workflow-obligations.json'), 'utf8'));
    assert.equal(reopened.requirements[0].status, 'pending', 'same-path replacement clears prior completion evidence');
    assert.equal(reopened.requirements[0].evidence, null);
  });
}));

test('Fable readiness accepts current identity and reopens a passed stage after an upgrade', () => withRoot(root => withRoot(replacement => {
  artifact(root, 'source', '1.7.0');
  artifact(replacement, 'source', '1.8.0', '# refreshed\n');
  const entry = path.join(root, 'skills/development/tdd/SKILL.md');
  const originalEntry = fs.readFileSync(entry);
  const runRoot = path.join(root, 'run');
  fs.mkdirSync(path.join(runRoot, 'contracts'), { recursive: true });
  fs.mkdirSync(path.join(runRoot, 'evidence'), { recursive: true });
  const observedAt = new Date().toISOString();
  const run = { runId: 'run-1', planId: 'plan-1', sessionId: 'session-1', workspaceRoot: path.join(root, 'workspace'),
    stageIds: ['implement'], createdAt: observedAt };
  fs.writeFileSync(path.join(runRoot, 'run.json'), JSON.stringify({
    ...run,
  }));
  fs.mkdirSync(path.join(root, 'workspace/tdd'), { recursive: true });
  fs.writeFileSync(path.join(root, 'workspace/tdd/SKILL.md'), 'unrelated workspace lookalike');
  const binding = { id: 'tdd', path: 'tdd/SKILL.md', required: true, status: 'loaded',
    availability: 'available', resolvedPath: entry };
  select(root, 'source', () => { binding.identity = bindingIdentity(binding, path.join(root, 'workspace')); });
  const writeStages = () => {
    fs.writeFileSync(path.join(runRoot, 'contracts/implement.json'), JSON.stringify({
      runId: 'run-1', planId: 'plan-1', sessionId: 'session-1', stageId: 'implement', status: 'pass', dependsOn: [],
      agent: 'worker', workerId: 'worker-1', writeSet: [], checkCommand: 'node check.js', verifiedAt: observedAt,
      requiredBindings: [binding], optionalBindings: [],
    }));
    fs.writeFileSync(path.join(runRoot, 'evidence/implement.json'), JSON.stringify({ status: 'pass', exitCode: 0,
      planId: 'plan-1', runId: 'run-1', stageId: 'implement', sessionId: 'session-1', checkCommand: 'node check.js',
      observedAt, workerId: 'worker-1' }));
  };
  writeStages();
  select(root, 'source', () => {
    const match = { runRoot, run };
    assert.deepEqual(unresolvedStages(match, { escapes: [] }), [], 'current identity and verifier evidence satisfy completion');
    const currentIdentity = binding.identity;
    delete binding.identity;
    writeStages();
    assert.equal(activeStageBindings(runRoot)[0].status, 'binding-unresolved',
      'Fable rejects same-path path-only evidence from before the cutover');
    const legacyUnresolved = unresolvedStages(match, { escapes: [] });
    assert.ok(legacyUnresolved.includes('implement:binding-unresolved:tdd'));
    assert.ok(!legacyUnresolved.includes('implement:verification-unresolved'),
      'valid verifier evidence does not make old binding evidence current');
    binding.identity = currentIdentity;
    writeStages();
    assert.deepEqual(unresolvedStages(match, { escapes: [] }), [], 'matching identity remains a positive control');
    fs.writeFileSync(entry, '---\nname: tdd\ndescription: fixture\n---\n# replaced at the same path\n');
    assert.equal(activeStageBindings(runRoot)[0].status, 'binding-unresolved');
    assert.ok(unresolvedStages(match, { escapes: [] }).includes('implement:binding-unresolved:tdd'),
      'same-path replacement blocks active status and completion despite a workspace lookalike');
    fs.writeFileSync(entry, originalEntry);
    assert.deepEqual(unresolvedStages(match, { escapes: [] }), [], 'restoring the immutable entry restores its identity');
    fs.rmSync(entry);
    assert.ok(unresolvedStages(match, { escapes: [] }).includes('implement:binding-unresolved:tdd'),
      'a removed current dependency fails closed');
    fs.writeFileSync(entry, originalEntry);
    assert.deepEqual(unresolvedStages(match, { escapes: [] }), []);
    process.env.CLAUDE_PLUGIN_ROOT = replacement;
    const reopened = activeStageBindings(runRoot);
    assert.equal(reopened[0].status, 'binding-unresolved', 'same Fable run cannot keep active credit after artifact refresh');
    assert.ok(unresolvedStages(match, { escapes: [] }).includes('implement:binding-unresolved:tdd'),
      'completion rechecks identity even with valid verifier evidence');
    assert.ok(!unresolvedStages(match, { escapes: [] }).includes('implement:verification-unresolved'));
    assert.equal(fs.readFileSync(entry, 'utf8').includes('# tdd'), true, 'the retained original artifact is unchanged');
  });
})));

test('Fable stage-binding disposition persists selected artifact identity', () => withRoot(root => {
  artifact(root, 'source');
  const repository = path.resolve(__dirname, '..');
  for (const relative of ['skills/workflow/fable-mode', 'skills/workflow/harness-everything', 'hooks/scripts', 'scripts/lib']) {
    fs.mkdirSync(path.dirname(path.join(root, relative)), { recursive: true });
    fs.cpSync(path.join(repository, relative), path.join(root, relative), { recursive: true });
  }
  const workspace = path.join(root, 'workspace');
  const stateHome = path.join(root, 'state');
  fs.mkdirSync(path.join(workspace, '.git'), { recursive: true });
  const previousStateHome = process.env.HARNESS_STATE_HOME;
  process.env.HARNESS_STATE_HOME = stateHome;
  const sessionId = 'fable-590-identity';
  const workflowId = 'workflow-fable-590';
  const controller = path.resolve(__dirname, '../hooks/scripts/workflow-disposition.js');
  try {
    select(root, 'source', () => {
      const run = prepareRun({
        routerContract: { workflowPlan: { strategySelection: 'selected', strategy: 'fable-staged', tier: 'tier3' } },
        workspaceRoot: workspace, runId: 'run-fable-590', sessionId, workflowId,
        stages: [{ stageId: 'implement', goal: 'implement', agent: 'worker', task: 'read tdd', dependsOn: [],
          writeSet: [], requiredBindings: [{ id: 'tdd', path: 'tdd/SKILL.md' }], checkCommand: 'node check.js', passCondition: 'exit 0' }],
      });
      const sessionDir = getSessionDir(workspace, sessionId);
      fs.writeFileSync(path.join(sessionDir, 'workflow-run.json'), JSON.stringify({
        schemaVersion: 2, sessionId, workflowId, state: 'running', strategy: 'fable-staged', tier: 'tier3', revision: 1,
        workflowPlan: { strategySelection: 'selected', strategy: 'fable-staged', tier: 'tier3' },
        runId: run.runId, escapes: [],
      }));
      const result = spawnSync(process.execPath, [controller, 'stage-binding', '--session-id', sessionId,
        '--stage-id', 'implement', '--binding-id', 'tdd', '--disposition', 'loaded', '--evidence', 'Read current TDD skill.'], {
        cwd: workspace, encoding: 'utf8', env: { ...process.env, HARNESS_STATE_HOME: stateHome, CLAUDE_PLUGIN_ROOT: root },
      });
      assert.equal(result.status, 0, result.stderr);
      const persisted = JSON.parse(fs.readFileSync(path.join(run.runRoot, 'contracts/implement.json'), 'utf8'));
      assert.ok(persisted.requiredBindings[0].identity);
      assert.equal(isBindingCurrent(persisted.requiredBindings[0], workspace), true);
    });
  } finally {
    if (previousStateHome === undefined) delete process.env.HARNESS_STATE_HOME;
    else process.env.HARNESS_STATE_HOME = previousStateHome;
  }
}));

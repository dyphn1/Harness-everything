const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { skillPath } = require('./lib/skill-paths');
const { resolveBinding } = require('../hooks/scripts/lib/binding-resolver');
const { refreshLoadedBindings, updateStep } = require('../hooks/scripts/lib/workflow-obligations');
const { activeStageBindings } = require(skillPath('fable-mode', 'scripts/workflow-plan-consumer.js'));

const testOwnedRoots = new Set();

function withRoot(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-bindings-'));
  testOwnedRoots.add(root);
  try { run(root); } finally {
    testOwnedRoots.delete(root);
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function addSkill(root, relative, id, files = {}) {
  const dir = path.join(root, 'skills', relative);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${id}\ndescription: fixture\n---\n`);
  for (const [file, body] of Object.entries(files)) {
    const target = path.join(dir, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, body);
  }
  return dir;
}

function withArtifact(root, layout, run) {
  const coreRelative = layout === 'source' ? 'workflow/harness-everything' : 'harness-everything';
  const requiredFiles = [path.join('skills', coreRelative, 'SKILL.md')];
  if (layout === 'source') {
    requiredFiles.push('package.json', path.join('.claude-plugin', 'plugin.json'));
  } else requiredFiles.push(path.join('.codex-plugin', 'plugin.json'));

  for (const relative of requiredFiles) {
    assert.ok(fs.existsSync(path.join(root, relative)), `required artifact missing: ${relative}`);
  }

  withArtifactEnvironment(root, layout, run);
}

function withSeededArtifact(root, layout, run) {
  assert.ok(testOwnedRoots.has(root), 'fixture seeding requires a test-owned temp root');
  const coreRelative = layout === 'source' ? 'workflow/harness-everything' : 'harness-everything';
  if (!fs.existsSync(path.join(root, 'skills', coreRelative, 'SKILL.md'))) addSkill(root, coreRelative, 'harness-everything');
  if (layout === 'source') {
    const packageFile = path.join(root, 'package.json');
    const claudeManifest = path.join(root, '.claude-plugin', 'plugin.json');
    if (!fs.existsSync(packageFile)) fs.writeFileSync(packageFile, JSON.stringify({ name: 'harness-everything' }));
    if (!fs.existsSync(claudeManifest)) {
      fs.mkdirSync(path.dirname(claudeManifest), { recursive: true });
      fs.writeFileSync(claudeManifest, JSON.stringify({ name: 'harness-everything' }));
    }
  } else {
    const manifest = path.join(root, '.codex-plugin', 'plugin.json');
    if (!fs.existsSync(manifest)) {
      fs.mkdirSync(path.dirname(manifest), { recursive: true });
      fs.writeFileSync(manifest, JSON.stringify({ name: 'harness-everything' }));
    }
  }
  withArtifact(root, layout, run);
}

function withArtifactEnvironment(root, layout, run) {
  const previousClaudeRoot = process.env.CLAUDE_PLUGIN_ROOT;
  const previousPluginRoot = process.env.PLUGIN_ROOT;
  delete process.env.CLAUDE_PLUGIN_ROOT;
  delete process.env.PLUGIN_ROOT;
  process.env[layout === 'source' ? 'CLAUDE_PLUGIN_ROOT' : 'PLUGIN_ROOT'] = root;
  try { run(); } finally {
    if (previousClaudeRoot === undefined) delete process.env.CLAUDE_PLUGIN_ROOT;
    else process.env.CLAUDE_PLUGIN_ROOT = previousClaudeRoot;
    if (previousPluginRoot === undefined) delete process.env.PLUGIN_ROOT;
    else process.env.PLUGIN_ROOT = previousPluginRoot;
  }
}

test('repository artifact setup refuses to synthesize missing Core or manifests', () => {
  withRoot(root => {
    const core = path.join(root, 'skills', 'workflow', 'harness-everything', 'SKILL.md');
    assert.throws(() => withArtifact(root, 'source', () => {}), /required artifact missing: skills[\\/]workflow[\\/]harness-everything[\\/]SKILL\.md/);
    assert.equal(fs.existsSync(core), false, 'missing Core stays absent');

    addSkill(root, 'workflow/harness-everything', 'harness-everything');
    const packageFile = path.join(root, 'package.json');
    assert.throws(() => withArtifact(root, 'source', () => {}), /required artifact missing: package\.json/);
    assert.equal(fs.existsSync(packageFile), false, 'missing package manifest stays absent');

    fs.writeFileSync(packageFile, JSON.stringify({ name: 'harness-everything' }));
    const claudeManifest = path.join(root, '.claude-plugin', 'plugin.json');
    assert.throws(() => withArtifact(root, 'source', () => {}), /required artifact missing: \.claude-plugin[\\/]plugin\.json/);
    assert.equal(fs.existsSync(claudeManifest), false, 'missing Claude manifest stays absent');

    const flatRoot = path.join(root, 'flat');
    addSkill(flatRoot, 'harness-everything', 'harness-everything');
    const codexManifest = path.join(flatRoot, '.codex-plugin', 'plugin.json');
    assert.throws(() => withArtifact(flatRoot, 'flat', () => {}), /required artifact missing: \.codex-plugin[\\/]plugin\.json/);
    assert.equal(fs.existsSync(codexManifest), false, 'missing flat manifest stays absent');

    assert.throws(() => withSeededArtifact(path.resolve(__dirname, '..'), 'source', () => {}), /test-owned temp root/);
  });
});

test('Core skill bindings resolve through the selected source or flat inventory', () => {
  for (const [layout, relative] of [['source', 'development/tdd'], ['flat', 'tdd']]) withRoot(root => {
    const expected = fs.realpathSync.native(path.join(addSkill(root, relative, 'tdd'), 'SKILL.md'));
    withSeededArtifact(root, layout, () => {
      assert.deepEqual(resolveBinding({ id: 'tdd', path: 'tdd/SKILL.md' }, '/missing/workspace'), {
        availability: 'available', file: expected,
      });
    });
  });
});

test('Core reference binding resolves under its declared owner in both layouts', () => {
  for (const [layout, relative] of [['source', 'workflow/harness-everything'], ['flat', 'harness-everything']]) withRoot(root => {
    const owner = addSkill(root, relative, 'harness-everything', { 'references/triage-and-tiers.md': 'guidance' });
    const expected = fs.realpathSync.native(path.join(owner, 'references', 'triage-and-tiers.md'));
    withSeededArtifact(root, layout, () => {
      assert.equal(resolveBinding({
        id: 'review-guidance', owner: 'harness-everything',
        path: 'harness-everything/references/triage-and-tiers.md',
      }, '/missing/workspace').file, expected);
    });
  });
});

test('a stale path, wrong owner, or missing selected entry cannot fall through to another root', () => {
  withRoot(root => withRoot(secondary => withRoot(workspace => {
    addSkill(secondary, 'tdd', 'tdd');
    const workspaceTdd = path.join(workspace, 'tdd');
    fs.mkdirSync(workspaceTdd, { recursive: true });
    fs.writeFileSync(path.join(workspaceTdd, 'SKILL.md'), '---\nname: tdd\n---\n');
    const generatedDir = path.join(workspace, '.claude', 'harness-everything', 'skills', 'generated', 'tdd');
    fs.mkdirSync(generatedDir, { recursive: true });
    fs.writeFileSync(path.join(generatedDir, 'SKILL.md'), '---\nname: tdd\n---\n');
    fs.writeFileSync(path.join(workspace, '.claude', 'harness-everything', 'manifest.json'), JSON.stringify({
      generated: [{ id: 'tdd', dirPath: generatedDir, triggers: ['tdd'] }],
    }));
    addSkill(root, 'development/tdd', 'tdd');
    withSeededArtifact(root, 'source', () => {
      assert.equal(resolveBinding({ id: 'tdd', path: 'old/tdd/SKILL.md' }, workspace).availability, 'missing');
      assert.equal(resolveBinding({ id: 'review-guidance', owner: 'wrong', path: 'harness-everything/references/triage-and-tiers.md' }, workspace).availability, 'missing');
      fs.rmSync(path.join(root, 'skills', 'development', 'tdd', 'SKILL.md'));
      process.env.PLUGIN_ROOT = secondary;
      assert.equal(resolveBinding({ id: 'tdd', path: 'tdd/SKILL.md' }, workspace).availability, 'missing');
    });
  })));
});

test('an escaping Core skill entry is rejected', t => {
  withRoot(root => withRoot(outside => {
    addSkill(root, 'development/tdd', 'tdd');
    const entry = path.join(outside, 'SKILL.md');
    fs.writeFileSync(entry, '---\nname: tdd\n---\n');
    fs.rmSync(path.join(root, 'skills', 'development', 'tdd', 'SKILL.md'));
    try { fs.symlinkSync(entry, path.join(root, 'skills', 'development', 'tdd', 'SKILL.md')); }
    catch (error) {
      if (process.platform === 'win32' && ['EPERM', 'EACCES'].includes(error.code)) {
        t.skip('Windows symlink privilege is unavailable');
        return;
      }
      throw error;
    }
    withSeededArtifact(root, 'source', () => {
      assert.equal(resolveBinding({ id: 'tdd', path: 'tdd/SKILL.md' }, '/missing/workspace').availability, 'missing');
    });
  }));
});

test('old loaded ordinary binding evidence is invalidated before a step can complete', () => {
  withRoot(root => {
    const current = path.join(addSkill(root, 'development/tdd', 'tdd'), 'SKILL.md');
    const set = { stepBindingsEnabled: true, requirements: [{
      status: 'pass', evidence: 'old run', requiredBindings: [{
        id: 'tdd', path: 'tdd/SKILL.md', status: 'loaded', availability: 'available',
        resolvedPath: path.join(root, 'tdd', 'SKILL.md'), evidence: 'read old location',
      }], optionalBindings: [],
    }] };
    withSeededArtifact(root, 'source', () => {
      assert.equal(refreshLoadedBindings(set, '/workspace'), true);
      assert.equal(set.requirements[0].status, 'pending');
      assert.equal(set.requirements[0].requiredBindings[0].status, 'pending');
      assert.equal(set.requirements[0].requiredBindings[0].resolvedPath, null);
      assert.equal(set.requirements[0].requiredBindings[0].availability, 'available');
      assert.equal(fs.existsSync(current), true);
    });
  });
});

test('the ordinary step completion path rejects persisted pre-cutover binding evidence', () => {
  withRoot(root => {
    const sessionDir = path.join(root, 'session');
    fs.mkdirSync(sessionDir, { recursive: true });
    const plan = { strategySelection: 'selected', strategy: 'iterative-single', tier: 'tier2' };
    const context = {
      root: '/workspace', sessionId: 'session-1', sessionDir,
      workflow: { workflowId: 'workflow-1', workflowPlan: plan, tier: 'tier2', strategy: plan.strategy },
    };
    fs.writeFileSync(path.join(sessionDir, 'workflow-obligations.json'), JSON.stringify({
      schemaVersion: 1, workflowId: 'workflow-1', sessionId: 'session-1', tier: 'tier2', phase: 'execution',
      stepBindingsEnabled: true, activeStepId: null,
      obligations: [{ id: 'execute', status: 'pass' }, { id: 'verify', status: 'pending' }],
      requirements: [{
        id: 'req-edit', order: 1, stepType: 'behavior-change', summary: 'edit', acceptance: 'done',
        status: 'pass', evidence: 'old run completed', requiredBindings: [{
          id: 'tdd', required: true, path: 'tdd/SKILL.md', status: 'loaded', availability: 'available',
          resolvedPath: '/workspace/tdd/SKILL.md', evidence: 'read before cutover',
        }], optionalBindings: [],
      }],
    }));
    withArtifact(path.resolve(__dirname, '..'), 'source', () => {
      assert.throws(() => updateStep(context, 'req-edit', 'pass', { evidence: 'attempt completion' }), /resolve active-step bindings/);
    });
  });
});

test('old loaded Fable evidence cannot activate a passed stage or its dependent', () => {
  withRoot(root => {
    const skill = addSkill(root, 'development/tdd', 'tdd');
    const runRoot = path.join(root, 'run');
    fs.mkdirSync(path.join(runRoot, 'contracts'), { recursive: true });
    fs.writeFileSync(path.join(runRoot, 'run.json'), JSON.stringify({
      runId: 'run-1', workspaceRoot: root, stageIds: ['implement', 'verify'],
    }));
    fs.writeFileSync(path.join(runRoot, 'contracts', 'implement.json'), JSON.stringify({
      runId: 'run-1', stageId: 'implement', status: 'pass', dependsOn: [], requiredBindings: [{
        id: 'tdd', required: true, status: 'loaded', availability: 'available', path: 'tdd/SKILL.md',
        resolvedPath: path.join(root, 'tdd', 'SKILL.md'),
      }], optionalBindings: [],
    }));
    fs.writeFileSync(path.join(runRoot, 'contracts', 'verify.json'), JSON.stringify({
      runId: 'run-1', stageId: 'verify', status: 'planned', dependsOn: ['implement'],
      requiredBindings: [{ id: 'verification-loop', required: true, status: 'pending', availability: 'missing' }], optionalBindings: [],
    }));
    withSeededArtifact(root, 'source', () => {
      const active = activeStageBindings(runRoot);
      assert.deepEqual(active.map(stage => stage.stageId), ['implement']);
      assert.equal(active[0].status, 'binding-unresolved');
      assert.equal(active[0].requiredBindings[0].status, 'pending');
      assert.equal(active[0].requiredBindings[0].resolvedPath, null);
      assert.ok(fs.existsSync(path.join(skill, 'SKILL.md')));
    });
  });
});

test('the flat Fable public consumer resolves an active required Core binding', () => {
  withRoot(root => {
    const packageRoot = path.join(root, 'package');
    fs.cpSync(path.resolve(__dirname, '../plugins/harness-everything'), packageRoot, { recursive: true });
    assert.ok(fs.existsSync(path.join(packageRoot, '.codex-plugin/plugin.json')), 'flat fixture must carry its package marker');
    for (const skill of ['fable-mode', 'harness-everything', 'tdd']) {
      assert.ok(fs.existsSync(path.join(packageRoot, 'skills', skill, 'SKILL.md')), `flat fixture must own ${skill}/SKILL.md`);
    }
    const previous = process.env.PLUGIN_ROOT;
    const previousStateHome = process.env.HARNESS_STATE_HOME;
    process.env.PLUGIN_ROOT = packageRoot;
    process.env.HARNESS_STATE_HOME = path.join(root, 'state');
    try {
      const consumer = require(path.join(packageRoot, 'skills/fable-mode/scripts/workflow-plan-consumer.js'));
      const run = consumer.prepareRun({
        routerContract: { workflowPlan: { strategySelection: 'selected', strategy: 'fable-staged', tier: 'tier3' } },
        workspaceRoot: root, runId: 'flat-fable-run',
        stages: [{
          stageId: 'implement', goal: 'implement', agent: 'fable-worker-sonnet', task: 'use TDD',
          dependsOn: [], writeSet: [], requiredBindings: [{ id: 'tdd', path: 'tdd/SKILL.md' }],
          checkCommand: 'node check.js', passCondition: 'exit 0',
        }],
      });
      const stage = JSON.parse(fs.readFileSync(path.join(run.runRoot, 'contracts/implement.json'), 'utf8'));
      assert.equal(stage.requiredBindings[0].availability, 'available');
      assert.equal(stage.requiredBindings[0].resolvedPath, fs.realpathSync.native(path.join(packageRoot, 'skills/tdd/SKILL.md')));
    } finally {
      if (previous === undefined) delete process.env.PLUGIN_ROOT;
      else process.env.PLUGIN_ROOT = previous;
      if (previousStateHome === undefined) delete process.env.HARNESS_STATE_HOME;
      else process.env.HARNESS_STATE_HOME = previousStateHome;
    }
  });
});

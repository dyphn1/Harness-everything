'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const REPO = path.resolve(__dirname, '..');
const TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-location-'));
const HELPER = path.join(REPO, 'scripts/lib/skill-root.js');
const { classifyArtifactRoot } = require(HELPER);

function write(file, content = '') {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function copy(source, destination) {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination);
}

function canonical(file) {
  return fs.realpathSync.native(file);
}

function makeLayout(name, layout, skillId, entryRelative) {
  const root = path.join(TEMP, name);
  let skillDir;
  if (layout === 'source') {
    skillDir = path.join(root, 'skills', 'workflow', skillId);
    write(path.join(root, 'package.json'), JSON.stringify({ name: 'harness-everything' }));
    write(path.join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'harness-everything' }));
  } else if (layout === 'flat') {
    skillDir = path.join(root, 'skills', skillId);
    write(path.join(root, 'plugin.json'), JSON.stringify({ name: 'harness-everything' }));
  } else {
    skillDir = root;
  }
  write(path.join(skillDir, 'SKILL.md'), '---\nname: fixture\n---\n');
  const entry = path.join(skillDir, entryRelative);
  fs.mkdirSync(path.dirname(entry), { recursive: true });
  return { root: canonical(root), skillDir: canonical(skillDir), entry };
}

function installEntry(fixture, sourceRelative) {
  fs.copyFileSync(path.join(REPO, sourceRelative), fixture.entry);
  fs.mkdirSync(path.join(fixture.skillDir, 'scripts/lib'), { recursive: true });
  fs.copyFileSync(HELPER, path.join(fixture.skillDir, 'scripts/lib/skill-root.js'));
}

function makeLegacyRuntime(name, { layout = 'flat', markerName = 'harness-everything', malformed = false, mixed = false, core = true, invalidInventory = false } = {}) {
  const root = path.join(TEMP, name);
  fs.mkdirSync(path.join(root, 'hooks/scripts/lib'), { recursive: true });
  fs.copyFileSync(path.join(REPO, 'hooks/scripts/lib/binding-resolver.js'),
    path.join(root, 'hooks/scripts/lib/binding-resolver.js'));
  fs.cpSync(path.join(REPO, 'scripts/lib'), path.join(root, 'scripts/lib'), { recursive: true });
  fs.rmSync(path.join(root, 'scripts/lib/skill-root.js'));

  const marker = JSON.stringify({ name: markerName });
  const sourceMarker = malformed ? '{' : marker;
  if (layout === 'source' || mixed) {
    write(path.join(root, 'package.json'), sourceMarker);
    write(path.join(root, '.claude-plugin/plugin.json'), sourceMarker);
  }
  if (layout === 'flat' || mixed) write(path.join(root, 'plugin.json'), malformed ? '{' : marker);
  if (core) {
    const skillDir = layout === 'source'
      ? path.join(root, 'skills/workflow/harness-everything')
      : path.join(root, 'skills/harness-everything');
    write(path.join(skillDir, 'SKILL.md'), '---\nname: harness-everything\n---\n');
    write(path.join(skillDir, 'scripts/kernel-router.js'), 'module.exports = {};\n');
  }
  if (invalidInventory) write(path.join(root, 'skills/invalid-fixture/SKILL.md'), '---\nname: wrong-name\n---\n');
  return root;
}

function makeNormalRuntime(name, { removeCore = false, invalidInventory = false } = {}) {
  const root = path.join(TEMP, name);
  fs.cpSync(path.join(REPO, 'plugins/harness-everything'), root, { recursive: true });
  fs.copyFileSync(path.join(REPO, 'hooks/scripts/lib/binding-resolver.js'), path.join(root, 'hooks/scripts/lib/binding-resolver.js'));
  if (removeCore) fs.rmSync(path.join(root, 'skills/harness-everything'), { recursive: true, force: true });
  if (invalidInventory) write(path.join(root, 'skills/invalid-fixture/SKILL.md'), '---\nname: wrong-name\n---\n');
  return canonical(root);
}

function withLegacyResolver(root, run) {
  const pluginRoot = process.env.PLUGIN_ROOT;
  const claudePluginRoot = process.env.CLAUDE_PLUGIN_ROOT;
  delete process.env.PLUGIN_ROOT;
  delete process.env.CLAUDE_PLUGIN_ROOT;
  try {
    const resolver = require(path.join(root, 'hooks/scripts/lib/binding-resolver.js'));
    return run(resolver);
  } finally {
    if (pluginRoot === undefined) delete process.env.PLUGIN_ROOT;
    else process.env.PLUGIN_ROOT = pluginRoot;
    if (claudePluginRoot === undefined) delete process.env.CLAUDE_PLUGIN_ROOT;
    else process.env.CLAUDE_PLUGIN_ROOT = claudePluginRoot;
  }
}

test('artifact layout classification uses colocated markers and rejects malformed or ambiguous roots', () => {
  const source = makeLayout('arbitrary-source-name', 'source', 'harness-everything', 'scripts/runtime-paths.js');
  const flat = makeLayout('fingerprinted-runtime-name', 'flat', 'harness-everything', 'scripts/runtime-paths.js');
  const standalone = makeLayout('unmarked-copy', 'standalone', 'harness-everything', 'scripts/runtime-paths.js');
  assert.deepEqual(classifyArtifactRoot(source.root), { kind: 'source', root: source.root });
  assert.deepEqual(classifyArtifactRoot(flat.root), { kind: 'flat', root: flat.root });
  assert.equal(classifyArtifactRoot(standalone.root), null);

  write(path.join(flat.root, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'harness-everything' }));
  assert.equal(classifyArtifactRoot(flat.root).kind, 'invalid', 'both layout marker families are ambiguous');

  const malformed = makeLayout('malformed-flat', 'flat', 'harness-everything', 'scripts/runtime-paths.js');
  write(path.join(malformed.root, 'plugin.json'), JSON.stringify({ name: 'other-package' }));
  assert.equal(classifyArtifactRoot(malformed.root).kind, 'invalid', 'recognized but malformed package metadata is not an unknown root');
});

test('legacy resolver fallback validates marker metadata and Core before admitting an artifact', () => {
  for (const [name, options] of [
    ['legacy-wrong-name', { markerName: 'other-package' }],
    ['legacy-malformed', { malformed: true }],
    ['legacy-mixed', { mixed: true }],
    ['legacy-missing-core', { core: false }],
    ['legacy-invalid-inventory', { invalidInventory: true }],
  ]) {
    const root = makeLegacyRuntime(name, options);
    withLegacyResolver(root, resolver => {
      assert.equal(resolver.selectedArtifact().layout, null, `${name} must be rejected`);
      assert.equal(resolver.resolveCoreScript('kernel-router.js'), null, `${name} cannot provide Core`);
    });
  }

  for (const layout of ['source', 'flat']) {
    const root = makeLegacyRuntime(`legacy-valid-${layout}`, { layout });
    withLegacyResolver(root, resolver => {
      const artifact = resolver.selectedArtifact();
      const expectedRoot = root;
      const expectedScript = path.join(root, 'skills', ...(layout === 'source' ? ['workflow'] : []), 'harness-everything', 'scripts/kernel-router.js');
      assert.equal(artifact.layout, layout);
      assert.equal(canonical(artifact.root), canonical(expectedRoot), `${layout} resolver selects the expected physical artifact`);
      assert.equal(canonical(resolver.resolveCoreScript('kernel-router.js')), canonical(expectedScript),
        `${layout} resolver selects the expected physical Core script`);
    });
  }
});

test('normal classifier admission requires a valid inventory and Core in the selected relocated artifact', () => {
  const intactRoot = makeNormalRuntime('relocated-flat-intact');
  const missingCoreRoot = makeNormalRuntime('relocated-flat-missing-core', { removeCore: true });
  const invalidInventoryRoot = makeNormalRuntime('relocated-flat-invalid-inventory', { invalidInventory: true });

  for (const [name, root] of [
    ['missing Core', missingCoreRoot],
    ['invalid inventory', invalidInventoryRoot],
  ]) {
    const selected = withLegacyResolver(root, resolver => {
      const artifact = resolver.selectedArtifact();
      return {
        artifact,
        binding: resolver.resolveBinding({ id: 'tdd' }),
        identity: resolver.bindingIdentity({ id: 'tdd' }),
      };
    });
    assert.equal(selected.artifact.layout, null, `${name} selected artifact must be rejected`);
    assert.deepEqual(selected.binding, { availability: 'missing', file: null }, `${name} cannot supply a Core binding`);
    assert.equal(selected.identity, null, `${name} cannot mint a binding identity`);
  }

  const intact = withLegacyResolver(intactRoot, resolver => ({
    artifact: resolver.selectedArtifact(),
    binding: resolver.resolveBinding({ id: 'tdd' }),
    identity: resolver.bindingIdentity({ id: 'tdd' }),
  }));
  const expectedEntry = path.join(intactRoot, 'skills/tdd/SKILL.md');
  assert.equal(intact.artifact.root, intactRoot);
  assert.equal(intact.artifact.layout, 'flat');
  assert.equal(intact.binding.availability, 'available');
  assert.equal(canonical(intact.binding.file), canonical(expectedEntry));
  assert.deepEqual(intact.identity, {
    schemaVersion: 1,
    artifactRoot: intactRoot,
    layout: 'flat',
    release: JSON.parse(fs.readFileSync(path.join(intactRoot, 'plugin.json'), 'utf8')).version,
    bindingId: 'tdd',
    entry: 'skills/tdd/SKILL.md',
    sha256: crypto.createHash('sha256').update(fs.readFileSync(expectedEntry)).digest('hex'),
  });
});

test('Core runtime lookup resolves source and flat package roots, and names standalone unavailability', () => {
  const source = makeLayout('core-source', 'source', 'harness-everything', 'scripts/runtime-paths.js');
  const flat = makeLayout('core-flat', 'flat', 'harness-everything', 'scripts/runtime-paths.js');
  const standalone = makeLayout('core-copy', 'standalone', 'harness-everything', 'scripts/runtime-paths.js');
  for (const fixture of [source, flat, standalone]) installEntry(fixture, 'skills/workflow/harness-everything/scripts/runtime-paths.js');
  for (const fixture of [source, flat]) write(path.join(fixture.root, 'scripts/lib/workspace.js'), 'module.exports = {};\n');

  assert.equal(require(source.entry).getHarnessRoot(), source.root);
  assert.equal(require(flat.entry).getHarnessRoot(), flat.root);
  assert.throws(() => require(standalone.entry).getHarnessRoot(), /Harness runtime root (?:not found|unavailable)/i);
});

test('cross-skill audit lookup resolves source and flat artifacts and reports a missing standalone dependency', () => {
  const source = makeLayout('audit-source', 'source', 'verification-loop', 'scripts/contract-integrity-audit.js');
  const flat = makeLayout('audit-flat', 'flat', 'verification-loop', 'scripts/contract-integrity-audit.js');
  const standalone = makeLayout('audit-copy', 'standalone', 'verification-loop', 'scripts/contract-integrity-audit.js');
  for (const fixture of [source, flat, standalone]) installEntry(fixture, 'skills/verification/verification-loop/scripts/contract-integrity-audit.js');
  for (const fixture of [source, flat]) write(path.join(fixture.root, 'contract-integrity/scripts/audit.js'), '');

  assert.equal(require(source.entry).resolveAuditRuntime(), path.join(source.root, 'contract-integrity/scripts/audit.js'));
  assert.equal(require(flat.entry).resolveAuditRuntime(), path.join(flat.root, 'contract-integrity/scripts/audit.js'));
  assert.throws(() => require(standalone.entry).resolveAuditRuntime(), /contract-integrity audit runtime is not packaged/i);
});

test('copied self-regression stays standalone with an unrelated checkout as cwd', () => {
  const standalone = makeLayout('self-evolve-copy', 'standalone', 'self-evolve', 'scripts/self-regression.js');
  fs.copyFileSync(path.join(REPO, 'skills/learning/self-evolve/SKILL.md'), path.join(standalone.skillDir, 'SKILL.md'));
  fs.copyFileSync(path.join(REPO, 'skills/learning/self-evolve/scripts/self-regression.js'), standalone.entry);
  fs.mkdirSync(path.dirname(path.join(standalone.skillDir, 'scripts/lib/skill-root.js')), { recursive: true });
  fs.copyFileSync(HELPER, path.join(standalone.skillDir, 'scripts/lib/skill-root.js'));
  const result = require('node:child_process').spawnSync(process.execPath, [standalone.entry], {
    cwd: REPO,
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /repo CI was not run/i);
});

test('self-regression rejects a damaged checkout instead of downgrading to standalone', () => {
  const damaged = makeLayout('damaged-self-evolve', 'source', 'self-evolve', 'scripts/self-regression.js');
  fs.copyFileSync(path.join(REPO, 'skills/learning/self-evolve/SKILL.md'), path.join(damaged.skillDir, 'SKILL.md'));
  fs.copyFileSync(path.join(REPO, 'skills/learning/self-evolve/scripts/self-regression.js'), damaged.entry);
  fs.mkdirSync(path.dirname(path.join(damaged.skillDir, 'scripts/lib/skill-root.js')), { recursive: true });
  fs.copyFileSync(HELPER, path.join(damaged.skillDir, 'scripts/lib/skill-root.js'));
  write(path.join(damaged.root, 'package.json'), JSON.stringify({ name: 'wrong-package' }));
  const result = require('node:child_process').spawnSync(process.execPath, [damaged.entry, '--repo-required'], {
    cwd: TEMP,
    encoding: 'utf8',
  });
  assert.notEqual(result.status, 0, result.stdout);
  assert.match(`${result.stdout}\n${result.stderr}`, /valid skill installation|Harness package\/plugin markers/i);
});

test('plugin sync materializes byte-identical helpers into canonical and packaged skills', () => {
  const root = path.join(TEMP, 'sync-fixture');
  const families = {
    'harness-everything': 'workflow', 'fable-mode': 'workflow', 'multi-agent-workspace': 'workflow',
    'self-evolve': 'learning', 'error-ledger-bootstrap': 'learning', 'find-skills': 'skill-authoring',
    'eval-harness': 'verification', 'security-review': 'verification', 'grill-with-docs': 'documentation',
    'repo-docs': 'documentation', 'to-tickets': 'documentation',
    'verification-loop': 'verification', 'to-spec': 'documentation',
  };
  write(path.join(root, 'package.json'), JSON.stringify({ name: 'harness-everything', version: '0.0.0' }));
  write(path.join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'harness-everything', version: '0.0.0' }));
  write(path.join(root, 'AGENTS.md'), 'fixture\n');
  for (const [id, family] of Object.entries(families)) write(path.join(root, 'skills', family, id, 'SKILL.md'), `---\nname: ${id}\n---\n`);
  for (const guide of ['maintenance', 'writing-craft']) {
    copy(path.join(REPO, 'skills/documentation/references', `${guide}.md`), path.join(root, 'skills/documentation/references', `${guide}.md`));
  }
  fs.mkdirSync(path.join(root, 'skills/workflow/fable-mode/agents'), { recursive: true });
  fs.cpSync(path.join(REPO, 'scripts/lib'), path.join(root, 'scripts/lib'), { recursive: true });
  const core = path.join(root, 'skills/workflow/harness-everything');
  copy(path.join(REPO, 'skills/workflow/harness-everything/scripts/stage-spec.js'), path.join(core, 'scripts/stage-spec.js'));
  copy(path.join(REPO, 'scripts/lib/skill-root.js'), path.join(core, 'scripts/lib/skill-root.js'));
  copy(path.join(REPO, 'skills/workflow/harness-everything/providers.json'), path.join(core, 'providers.json'));
  fs.cpSync(path.join(REPO, 'skills/workflow/harness-everything/scripts/providers'), path.join(core, 'scripts/providers'), { recursive: true });
  copy(path.join(REPO, 'scripts/sync-openai-plugin.js'), path.join(root, 'scripts/sync-openai-plugin.js'));
  copy(path.join(REPO, 'scripts/handoff-file.js'), path.join(root, 'scripts/handoff-file.js'));
  copy(path.join(REPO, 'scripts/installer.js'), path.join(root, 'scripts/installer.js'));
  copy(path.join(REPO, 'hooks/scripts/openai-session-start.js'), path.join(root, 'hooks/scripts/openai-session-start.js'));
  copy(path.join(REPO, 'hooks/scripts/lib/harness-state.js'), path.join(root, 'hooks/scripts/lib/harness-state.js'));
  copy(path.join(REPO, 'contract-integrity/scripts/audit.js'), path.join(root, 'contract-integrity/scripts/audit.js'));
  copy(path.join(REPO, 'contract-integrity/scripts/node-probe-adapter.js'), path.join(root, 'contract-integrity/scripts/node-probe-adapter.js'));
  copy(path.join(REPO, 'contract-integrity/ADAPTERS.md'), path.join(root, 'contract-integrity/ADAPTERS.md'));
  const result = require('node:child_process').spawnSync(process.execPath, [
    path.join(root, 'scripts/sync-openai-plugin.js'), '--root', root,
  ], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  const expected = fs.readFileSync(HELPER);
  for (const id of ['harness-everything', 'fable-mode', 'multi-agent-workspace', 'self-evolve', 'error-ledger-bootstrap', 'find-skills', 'eval-harness', 'security-review', 'verification-loop', 'to-spec']) {
    assert.deepEqual(fs.readFileSync(path.join(root, 'skills', families[id], id, 'scripts/lib/skill-root.js')), expected, `${id} canonical copy`);
    assert.deepEqual(fs.readFileSync(path.join(root, 'plugins/harness-everything/skills', id, 'scripts/lib/skill-root.js')), expected, `${id} plugin copy`);
  }
  for (const id of ['grill-with-docs', 'repo-docs', 'to-spec', 'to-tickets']) {
    for (const guide of ['maintenance', 'writing-craft']) {
      const expectedGuide = fs.readFileSync(path.join(REPO, 'skills/documentation/references', `${guide}.md`));
      assert.deepEqual(fs.readFileSync(path.join(root, 'skills/documentation', id, 'references/documentation/_shared', `${guide}.md`)), expectedGuide, `${id} canonical guide`);
      assert.deepEqual(fs.readFileSync(path.join(root, 'plugins/harness-everything/skills', id, 'references/documentation/_shared', `${guide}.md`)), expectedGuide, `${id} plugin guide`);
    }
  }
});

test('skill scripts contain no source-versus-package depth guess', () => {
  const files = [];
  function walk(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile() && /\.js$/.test(entry.name) && file.includes(`${path.sep}scripts${path.sep}`)) files.push(file);
    }
  }
  walk(path.join(REPO, 'skills'));
  const depthGuess = /source\s*\?\s*['"]\.\.\/\.\.\/\.\.\/\.\.\/['"]\s*:\s*['"]\.\.\/\.\.\/\.\.\/['"]/;
  const matches = files.filter(file => depthGuess.test(fs.readFileSync(file, 'utf8')));
  assert.deepEqual(matches, [], `Remove source/package depth guesses from: ${matches.map(file => path.relative(REPO, file)).join(', ')}`);
});

test.after(() => fs.rmSync(TEMP, { recursive: true, force: true }));

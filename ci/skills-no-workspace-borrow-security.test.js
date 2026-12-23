// Refs #590
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const toSpec = 'skills/documentation/spec-write';
const selfEvolve = 'skills/learning/experience-review';
function write(file, contents) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
}

function workspace(base) {
  const dir = path.join(base, 'workspace');
  fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
  return dir;
}

function addWorkspaceLookalikes(dir, sentinelDir) {
  fs.mkdirSync(sentinelDir, { recursive: true });
  for (const [index, candidate] of [
    'harness-everything/scripts/lib/manifest.js',
    'skills/workflow/harness-everything/scripts/lib/manifest.js',
    'scripts/lib/manifest.js',
  ].entries()) {
    const marker = path.join(sentinelDir, `loaded-${index}`);
    const source = `require('fs').writeFileSync(${JSON.stringify(marker)}, ${JSON.stringify(candidate)}); module.exports = { getManifestPath: () => '', readManifest: () => ({}), writeManifest: () => {}, recordGeneratedSkill: () => {} };`;
    write(path.join(dir, candidate), source);
  }
}

function assertWorkspaceLookalikesUnused(sentinelDir) {
  assert.deepEqual(fs.readdirSync(sentinelDir), []);
}

function makeArtifact(base, id, layout, withHelper = true) {
  const artifact = path.join(base, id);
  const skillDir = layout === 'flat'
    ? path.join(artifact, 'skills', id)
    : layout === 'source'
      ? path.join(artifact, 'skills', id === 'spec-write' ? 'documentation' : 'learning', id)
      : path.join(artifact, id);
  write(path.join(skillDir, 'SKILL.md'), '---\nname: fixture\ndescription: fixture\n---\n');
  const entry = path.join(skillDir, 'scripts', id === 'spec-write' ? 'check-project-docs.js' : 'register-dynamic-skill.js');
  if (id === 'spec-write') {
    for (const file of ['scripts/check-project-docs.js', 'scripts/project-docs-resolver.js', 'scripts/lib/skill-root.js']) {
      fs.mkdirSync(path.dirname(path.join(skillDir, file)), { recursive: true });
      fs.copyFileSync(path.join(root, 'skills/documentation/spec-write', file), path.join(skillDir, file));
    }
  } else {
    fs.cpSync(path.join(root, selfEvolve, 'scripts'), path.join(skillDir, 'scripts'), { recursive: true });
    write(path.join(artifact, 'scripts/lib/workspace.js'), fs.readFileSync(path.join(root, 'scripts/lib/workspace.js')));
  }
  if (layout === 'source') {
    write(path.join(artifact, 'package.json'), JSON.stringify({ name: 'harness-everything' }));
    write(path.join(artifact, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'harness-everything' }));
  } else if (layout === 'flat') {
    write(path.join(artifact, '.codex-plugin/plugin.json'), JSON.stringify({ name: 'harness-everything' }));
  }
  if (withHelper) {
    const helper = path.join(artifact, 'scripts/lib/manifest.js');
    fs.mkdirSync(path.dirname(helper), { recursive: true });
    const actual = fs.readFileSync(path.join(root, 'scripts/lib/manifest.js'), 'utf8');
    fs.writeFileSync(helper, `require('fs').appendFileSync(process.env.ARTIFACT_SENTINEL, ${JSON.stringify(id)});\n${actual}`);
  }
  return { artifact, skillDir, entry };
}

function run(entry, args, cwd, env) {
  return spawnSync(process.execPath, [entry, ...args], { cwd, env, encoding: 'utf8' });
}

test('spec-write copied-alone uses embedded helper despite workspace lookalikes', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-borrow-'));
  try {
    const dir = workspace(base);
    const sentinel = path.join(base, 'workspace-sentinels');
    addWorkspaceLookalikes(dir, sentinel);
    const artifact = makeArtifact(base, 'spec-write', 'standalone', false);
    const result = run(artifact.entry, ['--help'], dir, process.env);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Usage:/);
    assertWorkspaceLookalikesUnused(sentinel);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('spec-write source and flat artifacts load their own helper', () => {
  for (const layout of ['source', 'flat']) {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-artifact-'));
    try {
      const dir = workspace(base);
      const artifactSentinel = path.join(base, 'artifact-loaded');
      const workspaceSentinel = path.join(base, 'workspace-sentinels');
      addWorkspaceLookalikes(dir, workspaceSentinel);
      const artifact = makeArtifact(base, 'spec-write', layout);
      const result = run(artifact.entry, ['--help'], dir, {
        ...process.env,
        ARTIFACT_SENTINEL: artifactSentinel,
      });
      assert.equal(result.status, 0, result.stderr);
      assert.ok(fs.existsSync(artifactSentinel), `${layout} helper was not loaded`);
      assertWorkspaceLookalikesUnused(workspaceSentinel);
    } finally { fs.rmSync(base, { recursive: true, force: true }); }
  }
});

test('classified spec-write artifact without helper never loads workspace JavaScript', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-missing-'));
  try {
    const dir = workspace(base);
    const sentinel = path.join(base, 'workspace-sentinels');
    addWorkspaceLookalikes(dir, sentinel);
    const artifact = makeArtifact(base, 'spec-write', 'source', false);
    const result = run(artifact.entry, ['--help'], dir, process.env);
    assert.equal(result.status, 0, result.stderr);
    assertWorkspaceLookalikesUnused(sentinel);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('experience-review registers through its selected artifact helper and preserves manifest destinations', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-register-'));
  try {
    const dir = workspace(base);
    const sentinel = path.join(base, 'workspace-sentinels');
    const artifactSentinel = path.join(base, 'artifact-loaded');
    addWorkspaceLookalikes(dir, sentinel);
    const artifact = makeArtifact(base, 'experience-review', 'source');
    const generated = path.join(dir, '.claude/harness-everything/skills/generated/fixture-skill');
    write(path.join(generated, 'SKILL.md'), '---\nname: fixture-skill\ndescription: fixture skill\ntriggers: [fixture]\n---\n');
    const home = path.join(base, 'home');
    fs.mkdirSync(path.join(home, '.agents/harness-everything'), { recursive: true });
    fs.mkdirSync(path.join(home, '.claude/harness-everything'), { recursive: true });
    const result = run(artifact.entry, [generated], dir, {
      ...process.env,
      HOME: home,
      ARTIFACT_SENTINEL: artifactSentinel,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Registered 1 skill/);
    assert.ok(fs.existsSync(artifactSentinel), 'artifact helper was not loaded');
    assertWorkspaceLookalikesUnused(sentinel);
    for (const manifest of [
      path.join(dir, '.claude/harness-everything/manifest.json'),
      path.join(home, '.agents/harness-everything/manifest.json'),
      path.join(home, '.claude/harness-everything/manifest.json'),
    ]) {
      const data = JSON.parse(fs.readFileSync(manifest, 'utf8'));
      assert.ok(data.generated.some(item => item.id === 'fixture-skill'));
    }
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('experience-review missing or invalid artifact helper fails before writes despite workspace lookalikes', () => {
  for (const state of ['missing', 'invalid']) {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), `harness-590-register-${state}-`));
    try {
      const dir = workspace(base);
      const sentinel = path.join(base, 'workspace-sentinels');
      addWorkspaceLookalikes(dir, sentinel);
      const artifact = makeArtifact(base, 'experience-review', 'source', false);
      if (state === 'invalid') write(path.join(artifact.artifact, 'scripts/lib/manifest.js'), 'module.exports = {};\n');
      const generated = path.join(dir, '.claude/harness-everything/skills/generated/fixture-skill');
      write(path.join(generated, 'SKILL.md'), '---\nname: fixture-skill\ndescription: fixture skill\n---\n');
      const result = run(artifact.entry, [generated], dir, { ...process.env, HOME: path.join(base, 'home') });
      assert.equal(result.status, 1);
      assert.match(result.stderr, /Failed to locate manifest helper module/);
      assertWorkspaceLookalikesUnused(sentinel);
      assert.equal(fs.existsSync(path.join(dir, '.claude/harness-everything/manifest.json')), false);
      assert.equal(fs.existsSync(path.join(base, 'home/.agents/harness-everything/manifest.json')), false);
    } finally { fs.rmSync(base, { recursive: true, force: true }); }
  }
});

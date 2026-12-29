// Refs #590
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const { build } = require('../scripts/openai-submission-build');

const repoRoot = path.resolve(__dirname, '..');
const skills = require('../scripts/lib/skills');
const EXPECTED = [
  'browser-qa', 'code-review', 'failure-diagnose', 'environment-sense', 'experience-bootstrap', 'agent-evaluate',
  'team-stage-check', 'team-run', 'skill-find', 'branch-finish', 'git-commit', 'plan-challenge',
  'plan-docs-challenge', 'harness-everything', 'idea-explore', 'plan-implement', 'architecture-improve',
  'cognition-apply', 'agent-workspace-scaffold', 'review-resolve', 'repo-docs-write', 'commit-rewrite',
  'security-review', 'experience-review', 'skill-write', 'skill-style-apply', 'tdd',
  'spec-write', 'ticket-split', 'todo-track', 'worktree-isolate',
  'change-verify', 'claim-verify', 'approach-reassess',
].sort();

function fixtureRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-dist-'));
  for (const name of ['skills', 'scripts/lib', 'hooks/scripts', 'v2/bin', 'v2/lib', 'v2/hooks', 'contract-integrity', '.claude-plugin']) {
    fs.cpSync(path.join(repoRoot, name), path.join(root, name), { recursive: true });
  }
  for (const name of ['scripts/harness-install.js', 'scripts/handoff-write.js', 'AGENTS.md', 'package.json']) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.copyFileSync(path.join(repoRoot, name), path.join(root, name));
  }
  const auditPath = path.join(root, 'contract-integrity/scripts/audit.js');
  const audit = fs.readFileSync(auditPath, 'utf8').replace(
    "require('../../tdd/scripts/quality-gate')",
    "require('../../skills/development/tdd/scripts/quality-gate')",
  );
  fs.writeFileSync(auditPath, audit);
  return root;
}

function runSync(root) {
  const result = spawnSync(process.execPath, [path.join(repoRoot, 'scripts/host-plugin-generate.js'), '--root', root], {
    cwd: repoRoot, encoding: 'utf8',
  });
  return { ...result, output: `${result.stdout || ''}${result.stderr || ''}` };
}

function treeBytes(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).map(entry => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? `${entry.name}/{${treeBytes(full)}}` : `${entry.name}:${fs.readFileSync(full).toString('base64')}`;
  }).join('\n');
}

test('installer inventory follows source and flat layouts and rejects invalid sources before writes', () => {
  assert.deepEqual(skills.getAvailableSkills(repoRoot), EXPECTED);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-invalid-'));
  try {
    fs.mkdirSync(path.join(root, '.claude-plugin'), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude-plugin/plugin.json'), '{}\n');
    fs.mkdirSync(path.join(root, 'skills/workflow/bad'), { recursive: true });
    fs.writeFileSync(path.join(root, 'skills/workflow/bad/SKILL.md'), 'invalid');
    const target = path.join(root, 'target');
    assert.throws(() => skills.installSkillsToTargets({
      chosenSkills: ['bad'], targetDirs: [{ path: target, manifestPath: path.join(root, 'manifest.json'), label: 'fixture' }],
      harnessSourceDir: root, packageVersion: '1.0.0', linkMode: 'copy',
    }), /Invalid source skill tree/);
    assert.equal(fs.existsSync(target), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('source installer admission uses its own index and ignores an untracked lookalike', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-tracked-'));
  try {
    const sourceEntries = skills.getSkillInventory(repoRoot, { layout: 'source' });
    assert.ok(Array.isArray(sourceEntries), sourceEntries.errors?.map(error => error.message).join('; '));
    for (const id of EXPECTED) {
      const entry = sourceEntries.find(candidate => candidate.id === id);
      assert.ok(entry, `expected source skill exists: ${id}`);
      fs.cpSync(path.join(repoRoot, entry.dir), path.join(root, entry.dir), { recursive: true });
    }
    fs.mkdirSync(path.join(root, '.claude-plugin'), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude-plugin/plugin.json'), '{}\n');

    const initialized = spawnSync('git', ['init', '--quiet'], { cwd: root, encoding: 'utf8' });
    assert.equal(initialized.status, 0, initialized.stderr);
    assert.ok(fs.statSync(path.join(root, '.git')).isDirectory(), 'fixture owns a normal Git directory');
    const added = spawnSync('git', ['add', '--force', '--', 'skills'], {
      cwd: root, encoding: 'utf8',
    });
    assert.equal(added.status, 0, added.stderr);

    const indexed = () => spawnSync('git', ['ls-files', '--stage', '-z', '--', 'skills'], {
      cwd: root, encoding: 'utf8',
    });
    const indexBefore = indexed();
    assert.equal(indexBefore.status, 0, indexBefore.stderr);
    const indexedIds = indexBefore.stdout.split('\0').filter(Boolean)
      .map(record => record.slice(record.indexOf('\t') + 1))
      .filter(file => file.split('/').length === 4 && file.endsWith('/SKILL.md'))
      .map(file => path.basename(path.dirname(file))).sort();
    assert.deepEqual(indexedIds, EXPECTED, 'fixture index contains the independently expected skills');
    assert.deepEqual(skills.getAvailableSkills(root), EXPECTED, 'indexed skills are admitted');

    const untracked = path.join(root, 'skills/workflow/untracked-lookalike');
    fs.mkdirSync(untracked, { recursive: true });
    fs.writeFileSync(path.join(untracked, 'SKILL.md'), '---\nname: untracked-lookalike\ndescription: fixture\n---\n');
    const indexAfter = indexed();
    assert.equal(indexAfter.status, 0, indexAfter.stderr);
    assert.equal(indexAfter.stdout, indexBefore.stdout, 'adding the lookalike does not change the fixture index');
    assert.ok(skills.getSkillInventory(root, { layout: 'source' }).some(entry => entry.id === 'untracked-lookalike'),
      'lookalike is a valid inventory candidate');
    assert.deepEqual(skills.getAvailableSkills(root), EXPECTED);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OpenAI sync derives flat package membership, is byte-stable, and prunes removed skills', () => {
  const root = fixtureRoot();
  try {
    let result = runSync(root);
    assert.equal(result.status, 0, result.output);
    const packageSkills = path.join(root, 'plugins/harness-everything/skills');
    assert.deepEqual(fs.readdirSync(packageSkills).sort(), EXPECTED);
    const claudeManifest = JSON.parse(fs.readFileSync(path.join(root, '.claude-plugin/plugin.json'), 'utf8'));
    assert.deepEqual(claudeManifest.skills.map(entry => path.basename(entry)).sort(), EXPECTED);
    assert.deepEqual(claudeManifest.agents.map(entry => path.basename(entry)).sort(), [
      'coordinator.md', 'reviewer.md', 'worker-light.md', 'worker-standard.md',
    ]);
    const first = treeBytes(path.join(root, 'plugins/harness-everything'));
    result = runSync(root);
    assert.equal(result.status, 0, result.output);
    assert.equal(treeBytes(path.join(root, 'plugins/harness-everything')), first);

    const added = path.join(root, 'skills/workflow/optional-fixture');
    fs.mkdirSync(added, { recursive: true });
    fs.writeFileSync(path.join(added, 'SKILL.md'), '---\nname: optional-fixture\ndescription: fixture\n---\n');
    result = runSync(root);
    assert.equal(result.status, 0, result.output);
    assert.ok(fs.existsSync(path.join(packageSkills, 'optional-fixture', 'SKILL.md')));
    const withOptional = JSON.parse(fs.readFileSync(path.join(root, '.claude-plugin/plugin.json'), 'utf8'));
    assert.ok(withOptional.skills.includes('./skills/workflow/optional-fixture'));
    fs.rmSync(added, { recursive: true, force: true });
    result = runSync(root);
    assert.equal(result.status, 0, result.output);
    assert.equal(fs.existsSync(path.join(packageSkills, 'optional-fixture')), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('invalid inventory leaves the previous package tree intact', () => {
  const root = fixtureRoot();
  try {
    const result = runSync(root);
    assert.equal(result.status, 0, result.output);
    const packageSkills = path.join(root, 'plugins/harness-everything/skills');
    const before = treeBytes(packageSkills);
    const manifestBefore = fs.readFileSync(path.join(root, '.claude-plugin/plugin.json'));
    fs.mkdirSync(path.join(root, 'skills/workflow/broken'), { recursive: true });
    fs.writeFileSync(path.join(root, 'skills/workflow/broken/SKILL.md'), 'name: broken');
    const invalid = runSync(root);
    assert.notEqual(invalid.status, 0);
    assert.match(invalid.output, /Invalid source skill tree/);
    assert.equal(treeBytes(packageSkills), before);
    assert.deepEqual(fs.readFileSync(path.join(root, '.claude-plugin/plugin.json')), manifestBefore);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('OpenAI submission archives only validated flat skills and refuses invalid trees before output writes', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-submission-'));
  try {
    fs.mkdirSync(path.join(root, 'skills/safe'), { recursive: true });
    fs.writeFileSync(path.join(root, 'skills/safe/SKILL.md'), '---\nname: safe\ndescription: fixture\n---\n');
    fs.writeFileSync(path.join(root, 'plugin.json'), JSON.stringify({
      name: 'fixture', version: '1.0.0', extensions: { 'com.openai': { interface: {} } },
    }));
    const output = path.join(root, 'out/bundle.zip');
    const built = build(output, root);
    assert.deepEqual(built.manifest.files.map(file => file.path), ['plugin.json', 'skills/safe/SKILL.md']);
    const before = fs.readFileSync(output);
    fs.mkdirSync(path.join(root, 'skills/broken'), { recursive: true });
    fs.writeFileSync(path.join(root, 'skills/broken/SKILL.md'), 'invalid');
    assert.throws(() => build(output, root), /Invalid flat skill tree/);
    assert.deepEqual(fs.readFileSync(output), before);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

#!/usr/bin/env node
// Refs #590
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync, spawnSync } = require('node:child_process');
const test = require('node:test');
const repoRoot = path.resolve(__dirname, '..');
const fixtureRoot = path.join(__dirname, 'fixtures/590-r1');
const skills = require('../scripts/lib/skills');
const manifest = require('../scripts/lib/manifest');
const stageSpec = require('../skills/workflow/harness-everything/scripts/stage-validate');

function releaseRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-provider-admission-'));
  for (const name of ['skills', 'scripts/lib', 'hooks/scripts', 'v2/bin', 'v2/lib', 'v2/hooks', 'contract-integrity', '.claude-plugin', 'evals']) {
    fs.cpSync(path.join(repoRoot, name), path.join(root, name), { recursive: true });
  }
  for (const name of ['scripts/harness-install.js', 'scripts/handoff-write.js', 'AGENTS.md', 'package.json']) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.copyFileSync(path.join(repoRoot, name), path.join(root, name));
  }
  const audit = path.join(root, 'contract-integrity/scripts/audit.js');
  fs.writeFileSync(audit, fs.readFileSync(audit, 'utf8').replace(
    "require('../../tdd/scripts/quality-gate')", "require('../../skills/development/tdd/scripts/quality-gate')"));
  return root;
}

function addOptional(root) {
  const skill = path.join(root, 'skills/workflow/optional-fixture');
  fs.mkdirSync(skill, { recursive: true });
  fs.copyFileSync(path.join(fixtureRoot, 'optional-skill/SKILL.md'), path.join(skill, 'SKILL.md'));
  const evals = path.join(root, 'evals/optional-fixture/tasks');
  fs.mkdirSync(evals, { recursive: true });
  fs.copyFileSync(path.join(fixtureRoot, 'eval.yaml'), path.join(root, 'evals/optional-fixture/eval.yaml'));
  fs.copyFileSync(path.join(fixtureRoot, 'optional-eval.yaml'), path.join(evals, 'positive-fixture.yaml'));
}

function trackedIndex(root) {
  const tracked = execFileSync('git', ['ls-files', '-z', '--', 'skills'], { cwd: repoRoot })
    .toString().split('\0').filter(Boolean);
  tracked.push('skills/workflow/optional-fixture/SKILL.md');
  const gitDir = path.join(root, '.git');
  fs.mkdirSync(path.join(gitDir, 'objects/info'), { recursive: true });
  fs.mkdirSync(path.join(gitDir, 'refs/heads'), { recursive: true });
  fs.writeFileSync(path.join(gitDir, 'HEAD'), 'ref: refs/heads/main\n');
  fs.writeFileSync(path.join(gitDir, 'config'), '[core]\n\trepositoryformatversion = 0\n\tbare = false\n');
  const header = Buffer.alloc(12);
  header.write('DIRC'); header.writeUInt32BE(2, 4); header.writeUInt32BE(tracked.length, 8);
  const entries = tracked.map(file => {
    const name = Buffer.from(file); const size = Math.ceil((62 + name.length + 1) / 8) * 8;
    const entry = Buffer.alloc(size); entry.writeUInt16BE(Math.min(name.length, 0x0fff), 60); name.copy(entry, 62); return entry;
  });
  const body = Buffer.concat([header, ...entries]);
  fs.writeFileSync(path.join(gitDir, 'index'), Buffer.concat([body, crypto.createHash('sha1').update(body).digest()]));
}

function sync(root) {
  const result = spawnSync(process.execPath, [path.join(repoRoot, 'scripts/host-plugin-generate.js'), '--root', root], { cwd: repoRoot, encoding: 'utf8' });
  return { ...result, output: `${result.stdout || ''}${result.stderr || ''}` };
}

function installCli(root) {
  const result = spawnSync(process.execPath, [path.join(root, 'scripts/harness-install.js'), 'install', '--global', '--yes'], { cwd: root, encoding: 'utf8' });
  return { ...result, output: `${result.stdout || ''}${result.stderr || ''}` };
}

function install(root, target) {
  return skills.installSkillsToTargets({
    chosenSkills: ['harness-everything', 'optional-fixture'], targetDirs: [target], harnessSourceDir: root,
    packageVersion: '1.7.0', canonicalDir: path.join(root, '.agents/skills'), linkMode: 'copy',
    workspaceRoot: root, userHome: path.join(root, 'home'),
  });
}

function target(root) {
  const home = path.join(root, '.claude');
  return { path: path.join(home, 'skills'), manifestPath: manifest.getManifestPath(home), label: 'fixture' };
}

function treeSnapshot(root) {
  if (!fs.existsSync(root)) return null;
  const entries = [];
  function walk(directory) {
    for (const item of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(directory, item.name);
      const relative = path.relative(root, full).split(path.sep).join('/');
      if (item.isSymbolicLink()) entries.push([relative, 'link', fs.readlinkSync(full)]);
      else if (item.isDirectory()) { entries.push([relative, 'directory']); walk(full); }
      else if (item.isFile()) entries.push([relative, 'file', crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex')]);
      else entries.push([relative, 'other']);
    }
  }
  walk(root);
  return entries;
}

function snapshot(root, targetDir) {
  const read = file => fs.existsSync(file) ? fs.readFileSync(file) : null;
  return {
    pluginManifest: read(path.join(root, '.claude-plugin/plugin.json')),
    generatedSkillTree: treeSnapshot(path.join(root, 'plugins/harness-everything/skills')),
    installedManifest: read(targetDir.manifestPath),
    installedSkillTree: treeSnapshot(targetDir.path),
  };
}

function assertPriorArtifactWorks(root, message) {
  const file = path.join(root, 'plugins/harness-everything/skills/harness-everything/scripts/stage-validate.js');
  const packagedStageSpec = require(file);
  const result = packagedStageSpec.deriveStageDefaults([{ goal: 'goal', task: 'task', agent: 'worker' }], {
    strategy: 'team-staged', parallelism: { allowed: false }, verification: { independent: false }, suggestedSkills: [],
  });
  assert.equal(result.stages[0].stageId, 'stage-1', message);
}

function prepare() {
  const root = releaseRoot(); addOptional(root); trackedIndex(root);
  const built = sync(root);
  assert.equal(built.status, 0, built.output);
  const host = target(root); install(root, host);
  return { root, host };
}

function rejectWithoutMutation(label, invalidate, { validatorUnavailable = false, rootSpelling = 'canonical' } = {}) {
  const prepared = prepare();
  const rootAlias = `${prepared.root}-alias`;
  if (rootSpelling === 'alias') fs.symlinkSync(prepared.root, rootAlias, 'dir');
  const root = rootSpelling === 'alias' ? rootAlias : prepared.root;
  const host = root === prepared.root ? prepared.host : target(root);
  try {
    assertPriorArtifactWorks(root, `${label}: prior package entry works before rejection`);
    const before = snapshot(root, host);
    invalidate(root);
    const rejectedSync = sync(root);
    assert.notEqual(rejectedSync.status, 0, `${label}: sync should reject`);
    if (validatorUnavailable) {
      const diagnostic = /Provider validator unavailable in candidate release: skills\/workflow\/harness-everything\/scripts\/stage-validate\.js/;
      assert.match(rejectedSync.stderr, diagnostic, `${label}: sync reports the candidate-relative validator path`);
      assert.doesNotMatch(rejectedSync.stderr, /(?:Require stack|\n\s+at )/, `${label}: sync omits a Node stack`);
    }
    assert.deepEqual(snapshot(root, host), before, `${label}: sync preserves prior package/install snapshot`);
    assertPriorArtifactWorks(root, `${label}: prior package entry works after sync rejection`);
    if (validatorUnavailable) {
      assert.throws(() => skills.validateReleaseInventory(root), { code: 'ERR_PROVIDER_VALIDATOR_UNAVAILABLE' }, `${label}: direct admission rejects`);
    }
    let refreshError;
    assert.throws(() => install(root, host), error => {
      refreshError = error;
      return /provider|Core|registered|required/i.test(error.message);
    }, `${label}: refresh should reject`);
    if (validatorUnavailable) {
      assert.equal(refreshError.code, 'ERR_PROVIDER_VALIDATOR_UNAVAILABLE');
      assert.match(refreshError.message, /skills\/workflow\/harness-everything\/scripts\/stage-validate\.js/);
      const installer = installCli(root);
      assert.notEqual(installer.status, 0, `${label}: installer CLI should reject`);
      assert.match(installer.output, /Provider validator unavailable in candidate release: skills\/workflow\/harness-everything\/scripts\/stage-validate\.js/);
      assert.doesNotMatch(installer.output, /(?:Require stack|\n\s+at )/, `${label}: installer CLI omits a Node stack`);
    }
    assert.deepEqual(snapshot(root, host), before, `${label}: refresh preserves prior package/install snapshot`);
    assertPriorArtifactWorks(root, `${label}: prior package entry works after refresh rejection`);
  } finally {
    if (rootSpelling === 'alias') fs.rmSync(rootAlias, { force: true });
    fs.rmSync(prepared.root, { recursive: true, force: true });
  }
}

test('release admission rejects broken provider registrations before sync and refresh mutate artifacts', () => {
  const core = 'skills/workflow/harness-everything';
  rejectWithoutMutation('missing required slot', root => {
    const file = path.join(root, core, 'providers.json');
    const data = JSON.parse(fs.readFileSync(file, 'utf8')); data.providers.pop();
    fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
  });
  rejectWithoutMutation('missing declared entry', root => fs.rmSync(path.join(root, core, 'scripts/providers/stage-defaults.js')));
  rejectWithoutMutation('extra Core provider file', root => {
    fs.writeFileSync(path.join(root, core, 'scripts/providers/extra.js'), 'module.exports = {};\n');
  });
  rejectWithoutMutation('extra provider file under admitted rowless skill', root => {
    const dir = path.join(root, 'skills/workflow/optional-fixture/scripts/providers');
    fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'extra.js'), 'module.exports = {};\n');
  });
});

test('release admission reports unavailable candidate validators without stacks or writes', () => {
  const core = 'skills/workflow/harness-everything';
  for (const rootSpelling of ['canonical', ...(process.platform === 'darwin' ? ['alias'] : [])]) {
    rejectWithoutMutation(`${rootSpelling} root: missing candidate validator`, root => {
      fs.rmSync(path.join(root, core, 'scripts/stage-validate.js'));
    }, { validatorUnavailable: true, rootSpelling });
    rejectWithoutMutation(`${rootSpelling} root: broken sibling validator helper`, root => {
      fs.writeFileSync(path.join(root, core, 'scripts/lib/skill-root.js'), 'module.exports = ;\n');
    }, { validatorUnavailable: true, rootSpelling });
    rejectWithoutMutation(`${rootSpelling} root: candidate validator without callable export`, root => {
      fs.writeFileSync(path.join(root, core, 'scripts/stage-validate.js'), 'module.exports = {};\n');
    }, { validatorUnavailable: true, rootSpelling });
  }
});

test('Core owner removal keeps R1 release rejection and preserved-manifest provider diagnostic', () => {
  rejectWithoutMutation('required Core owner removed', root => {
    fs.rmSync(path.join(root, 'skills/workflow/harness-everything'), { recursive: true, force: true });
    fs.rmSync(path.join(root, 'evals/harness-everything'), { recursive: true, force: true });
  });

  const { root } = prepare();
  try {
    const preserved = JSON.parse(fs.readFileSync(path.join(root, 'skills/workflow/harness-everything/providers.json'), 'utf8'));
    const roots = skills.getSkillInventory(root, { layout: 'source' })
      .filter(entry => entry.id !== 'harness-everything')
      .map(entry => ({ id: entry.id, root: path.join(root, entry.dir) }));
    const result = stageSpec.validateProviderManifest(preserved, { skillRoots: roots });
    assert.equal(result.ok, false);
    assert.ok(result.errors.some(error => /missing provider owner: harness-everything/.test(error)), result.errors.join('; '));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('provider admission inspects the release without executing provider code', () => {
  const { root, host } = prepare();
  try {
    const sentinel = path.join(root, 'provider-executed');
    fs.writeFileSync(path.join(root, 'skills/workflow/harness-everything/scripts/providers/stage-defaults.js'),
      `require('node:fs').writeFileSync(${JSON.stringify(sentinel)}, 'executed'); module.exports = {};\n`);
    assert.doesNotThrow(() => skills.validateReleaseInventory(root));
    assert.equal(fs.existsSync(sentinel), false);
    assert.ok(fs.existsSync(path.join(host.path, 'harness-everything/scripts/providers/stage-defaults.js')));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

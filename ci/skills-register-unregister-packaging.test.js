// Refs #590
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const repoRoot = path.resolve(__dirname, '..');
const fixtureRootPath = path.join(__dirname, 'fixtures/590-r1');
const skills = require('../scripts/lib/skills');
const manifest = require('../scripts/lib/manifest');

function releaseRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-r1-'));
  for (const name of ['skills', 'scripts/lib', 'hooks/scripts', 'v2/bin', 'v2/lib', 'v2/hooks', 'contract-integrity', '.claude-plugin', 'evals']) {
    fs.cpSync(path.join(repoRoot, name), path.join(root, name), { recursive: true });
  }
  for (const name of ['scripts/harness-install.js', 'scripts/handoff-write.js', 'AGENTS.md', 'package.json']) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.copyFileSync(path.join(repoRoot, name), path.join(root, name));
  }
  const auditPath = path.join(root, 'contract-integrity/scripts/audit.js');
  fs.writeFileSync(auditPath, fs.readFileSync(auditPath, 'utf8').replace(
    "require('../../tdd/scripts/quality-gate')",
    "require('../../skills/development/tdd/scripts/quality-gate')",
  ));
  return root;
}

function addFixture(root) {
  const skillDir = path.join(root, 'skills/workflow/optional-fixture');
  fs.mkdirSync(skillDir, { recursive: true });
  fs.copyFileSync(path.join(fixtureRootPath, 'optional-skill/SKILL.md'), path.join(skillDir, 'SKILL.md'));
  const evalDir = path.join(root, 'evals/optional-fixture/tasks');
  fs.mkdirSync(evalDir, { recursive: true });
  fs.copyFileSync(path.join(fixtureRootPath, 'eval.yaml'), path.join(root, 'evals/optional-fixture/eval.yaml'));
  fs.copyFileSync(path.join(fixtureRootPath, 'optional-eval.yaml'), path.join(evalDir, 'positive-fixture.yaml'));
}

// Construct a read-only Git index fixture directly; no git write command or
// shared checkout index is touched. The optional SKILL.md is explicitly tracked.
function writeTrackedIndex(root, includeOptional = true) {
  const tracked = execFileSync('git', ['ls-files', '-z', '--', 'skills'], { cwd: repoRoot })
    .toString().split('\0').filter(Boolean);
  if (includeOptional) tracked.push('skills/workflow/optional-fixture/SKILL.md');
  const gitDir = path.join(root, '.git');
  fs.mkdirSync(path.join(gitDir, 'objects/info'), { recursive: true });
  fs.mkdirSync(path.join(gitDir, 'refs/heads'), { recursive: true });
  fs.writeFileSync(path.join(gitDir, 'HEAD'), 'ref: refs/heads/main\n');
  fs.writeFileSync(path.join(gitDir, 'config'), '[core]\n\trepositoryformatversion = 0\n\tbare = false\n');
  const header = Buffer.alloc(12);
  header.write('DIRC');
  header.writeUInt32BE(2, 4);
  header.writeUInt32BE(tracked.length, 8);
  const entries = tracked.map(file => {
    const name = Buffer.from(file);
    const size = Math.ceil((62 + name.length + 1) / 8) * 8;
    const entry = Buffer.alloc(size);
    entry.writeUInt16BE(Math.min(name.length, 0x0fff), 60);
    name.copy(entry, 62);
    return entry;
  });
  const body = Buffer.concat([header, ...entries]);
  fs.writeFileSync(path.join(gitDir, 'index'), Buffer.concat([body, crypto.createHash('sha1').update(body).digest()]));
}

function sync(root) {
  const result = spawnSync(process.execPath, [path.join(repoRoot, 'scripts/host-plugin-generate.js'), '--root', root], {
    cwd: repoRoot, encoding: 'utf8',
  });
  return { ...result, output: `${result.stdout || ''}${result.stderr || ''}` };
}

function snapshot(root) {
  const read = file => fs.existsSync(file) ? fs.readFileSync(file) : null;
  return {
    claude: read(path.join(root, '.claude-plugin/plugin.json')),
    package: read(path.join(root, 'plugins/harness-everything/skills/optional-fixture/SKILL.md')),
  };
}

function targets(root) {
  return ['.claude/skills', '.cursor/skills'].map((relative, i) => {
    const home = path.join(root, relative.split('/')[0]);
    return {
      path: path.join(root, relative),
      manifestPath: manifest.getManifestPath(home),
      label: `fixture-${i}`,
    };
  });
}

function install(root, targetDirs, chosenSkills) {
  return skills.installSkillsToTargets({
    chosenSkills, targetDirs, harnessSourceDir: root, packageVersion: '1.7.0',
    canonicalDir: path.join(root, '.agents/skills'), linkMode: 'symlink',
    workspaceRoot: root, userHome: path.join(root, 'home'),
  });
}

test('register, sync, install, unregister, and refresh prune only manifest-owned copies', () => {
  const root = releaseRoot();
  try {
    addFixture(root);
    writeTrackedIndex(root);
    const inventory = skills.getSkillInventory(root, { layout: 'source' });
    assert.ok(Array.isArray(inventory));
    assert.ok(inventory.some(entry => entry.id === 'optional-fixture'));

    let result = sync(root);
    assert.equal(result.status, 0, result.output);
    const packageSkills = path.join(root, 'plugins/harness-everything/skills');
    assert.ok(fs.existsSync(path.join(packageSkills, 'optional-fixture/SKILL.md')));
    const claude = JSON.parse(fs.readFileSync(path.join(root, '.claude-plugin/plugin.json'), 'utf8'));
    assert.ok(claude.skills.includes('./skills/workflow/optional-fixture'));

    const [first, second] = targets(root);
    const unrelatedId = 'team-run';
    install(root, [first, second], ['harness-everything', 'optional-fixture', unrelatedId]);
    for (const target of [first, second]) {
      const data = manifest.readManifest(target.manifestPath);
      assert.ok(data.skills.some(entry => entry.id === 'optional-fixture'));
      assert.ok(data.skills.some(entry => entry.id === unrelatedId));
    }
    const canonical = path.join(root, '.agents/skills/optional-fixture');
    assert.ok(fs.existsSync(canonical));

    // A user-owned same-name directory in a different target has no Harness manifest row.
    const userCopy = path.join(root, '.github/skills/optional-fixture');
    fs.mkdirSync(userCopy, { recursive: true });
    fs.writeFileSync(path.join(userCopy, 'owner.txt'), 'user-owned');

    fs.rmSync(path.join(root, 'skills/workflow/optional-fixture'), { recursive: true, force: true });
    fs.rmSync(path.join(root, 'evals/optional-fixture'), { recursive: true, force: true });
    result = sync(root);
    assert.equal(result.status, 0, result.output);
    assert.equal(fs.existsSync(path.join(packageSkills, 'optional-fixture')), false);
    assert.ok(!JSON.parse(fs.readFileSync(path.join(root, '.claude-plugin/plugin.json'), 'utf8')).skills
      .some(entry => entry.endsWith('/optional-fixture')));

    // Refreshing one host removes its owned link while the other host still uses the shared canonical copy.
    install(root, [first], ['harness-everything']);
    assert.equal(fs.existsSync(path.join(first.path, 'optional-fixture')), false);
    assert.ok(fs.existsSync(path.join(second.path, 'optional-fixture')));
    assert.ok(fs.existsSync(canonical));
    assert.ok(fs.existsSync(userCopy));
    assert.ok(fs.existsSync(path.join(second.path, unrelatedId)));

    // The final refresh removes the last owned copy and canonical directory, and is idempotent.
    install(root, [second], ['harness-everything', unrelatedId]);
    assert.equal(fs.existsSync(path.join(second.path, 'optional-fixture')), false);
    assert.equal(fs.existsSync(canonical), false);
    assert.ok(fs.existsSync(userCopy));
    assert.ok(fs.existsSync(path.join(second.path, unrelatedId)));
    install(root, [second], ['harness-everything', unrelatedId]);
    assert.ok(!manifest.readManifest(second.manifestPath).skills.some(entry => entry.id === 'optional-fixture'));
    assert.equal(fs.existsSync(canonical), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('sync and installer reject invalid registration before changing prior outputs', () => {
  const cases = [
    ['missing eval', root => { fs.rmSync(path.join(root, 'evals/optional-fixture'), { recursive: true, force: true }); }],
    ['untracked candidate', root => writeTrackedIndex(root, false)],
    ['duplicate id', root => {
      const dir = path.join(root, 'skills/development/optional-fixture');
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(path.join(fixtureRootPath, 'optional-skill/SKILL.md'), path.join(dir, 'SKILL.md'));
    }],
    ['required Core skill removal', root => {
      fs.rmSync(path.join(root, 'skills/workflow/harness-everything'), { recursive: true, force: true });
      fs.rmSync(path.join(root, 'evals/harness-everything'), { recursive: true, force: true });
    }],
  ];

  for (const [label, invalidate] of cases) {
    const root = releaseRoot();
    try {
      addFixture(root);
      writeTrackedIndex(root);
      const baseline = sync(root);
      assert.equal(baseline.status, 0, `${label}: ${baseline.output}`);
      const before = snapshot(root);
      const target = targets(root)[0];
      install(root, [target], ['harness-everything', 'optional-fixture']);
      const installedManifest = fs.readFileSync(target.manifestPath, 'utf8');
      const installedEntries = fs.readdirSync(target.path).sort();
      invalidate(root);
      const invalid = sync(root);
      assert.notEqual(invalid.status, 0, `${label} should reject`);
      assert.deepEqual(snapshot(root), before, `${label}: sync outputs remain usable`);

      assert.throws(() => install(root, [target], ['harness-everything']), /Invalid|untracked|registered|required/i, label);
      assert.equal(fs.readFileSync(target.manifestPath, 'utf8'), installedManifest, `${label}: install manifest remains intact`);
      assert.deepEqual(fs.readdirSync(target.path).sort(), installedEntries, `${label}: installed membership remains intact`);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  }
});

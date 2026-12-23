#!/usr/bin/env node
// Refs #590
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const stageSpec = require('../skills/workflow/harness-everything/scripts/stage-validate');

const ROOT = path.resolve(__dirname, '..');
const CORE = path.join(ROOT, 'skills/workflow/harness-everything');

function check(label, run) {
  try { run(); console.log(`  PASS ${label}`); }
  catch (error) { console.error(`  FAIL ${label}: ${error.message}`); process.exitCode = 1; }
}

check('manifest registers exactly the two core stage providers', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(CORE, 'providers.json'), 'utf8'));
  assert.deepStrictEqual(manifest.providers.map(row => row.slot), ['stage.deriveDefaults', 'stage.writeSet.compare']);
  assert(stageSpec.validateProviderManifest(manifest, { ownerRoot: CORE }).ok);
});

check('derivation preserves supplied fields and records provider provenance', () => {
  const result = stageSpec.deriveStageDefaults([
    { stageId: 'given', goal: 'authored', task: 'task', passCondition: 'done', agent: 'worker', writeSet: [], dependsOn: ['manual'], checkCommand: 'manual-check' },
    { goal: 'second', task: 'task', passCondition: 'done', agent: 'worker', writeSet: [] },
  ], { strategy: 'team-staged', parallelism: { allowed: false }, verification: { independent: false }, suggestedSkills: ['review'] });
  assert.equal(result.stages[0].stageId, 'given');
  assert.deepStrictEqual(result.stages[0].dependsOn, ['manual']);
  assert.equal(result.stages[0].checkCommand, 'manual-check');
  assert.equal(result.stages[1].stageId, 'stage-2');
  assert.deepStrictEqual(result.stages[1].dependsOn, ['given']);
  assert(result.derived.some(item => item.stageId === 'stage-2' && item.field === 'stageId' && item.source === 'stage-validate.js'));
});

check('manifest validation rejects duplicate, unknown, wrong-owner, wrong-version and unsafe entries', () => {
  const base = { schemaVersion: 1, providers: [
    { slot: 'stage.deriveDefaults', ownerSkill: 'harness-everything', entry: 'scripts/providers/stage-defaults.js', contractVersion: 1 },
    { slot: 'stage.writeSet.compare', ownerSkill: 'harness-everything', entry: 'scripts/providers/card-write-set-check.js', contractVersion: 1 },
  ] };
  const cases = [
    ['duplicate slot', m => { m.providers[1].slot = m.providers[0].slot; }],
    ['duplicate entry', m => { m.providers[1].entry = m.providers[0].entry; }],
    ['unknown slot', m => { m.providers[0].slot = 'stage.unknown'; }],
    ['ambiguous owner', m => { m.providers[0].ownerSkill = 'missing'; }],
    ['unsupported contract', m => { m.providers[0].contractVersion = 2; }],
    ['absolute entry', m => { m.providers[0].entry = path.join(CORE, 'scripts/providers/stage-defaults.js'); }],
    ['absolute POSIX entry', m => { m.providers[0].entry = '/tmp/provider.js'; }],
    ['traversing entry', m => { m.providers[0].entry = 'scripts/providers/../../outside.js'; }],
    ['missing entry', m => { m.providers[0].entry = 'scripts/providers/missing.js'; }],
  ];
  for (const [label, change] of cases) {
    const manifest = structuredClone(base);
    change(manifest);
    assert.equal(stageSpec.validateProviderManifest(manifest, { ownerRoot: CORE }).ok, false, label);
  }
  assert.equal(stageSpec.validateProviderManifest({ ...base, schemaVersion: 2 }, { ownerRoot: CORE }).ok, false, 'unsupported schema');
  assert.equal(stageSpec.validateProviderManifest(base, {
    skillRoots: [{ id: 'harness-everything', root: CORE }, { id: 'harness-everything', root: CORE }],
  }).errors.some(error => /ambiguous provider owner/.test(error)), true);
  assert.equal(stageSpec.validateProviderManifest({ ...base, providers: base.providers.slice(1) }, { ownerRoot: CORE }).errors.some(error => /missing required provider slot/.test(error)), true);

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'providers-590-validation-'));
  try {
    const copied = path.join(temp, 'core');
    fs.cpSync(CORE, copied, { recursive: true });
    const providerDir = path.join(copied, 'scripts/providers');
    fs.writeFileSync(path.join(providerDir, 'quick-drop.js'), 'module.exports = {};\n');
    assert.equal(stageSpec.validateProviderManifest(base, { ownerRoot: copied }).errors.some(error => /unregistered provider file/.test(error)), true);
    fs.rmSync(path.join(providerDir, 'quick-drop.js'));
    const symlink = path.join(providerDir, 'stage-defaults.js');
    const target = fs.readFileSync(symlink, 'utf8');
    fs.rmSync(symlink);
    fs.writeFileSync(path.join(temp, 'target.js'), target);
    let linked = false;
    try {
      fs.symlinkSync(path.join(temp, 'target.js'), symlink);
      linked = true;
    } catch (err) {
      if (!err || (err.code !== 'EPERM' && err.code !== 'EACCES')) throw err;
      console.log(`  SKIP symlinked provider entry subcase: symlink creation unavailable (${err.code})`);
    }
    if (linked) {
      assert.equal(stageSpec.validateProviderManifest(base, { ownerRoot: copied }).errors.some(error => /symlinked provider entry/.test(error)), true);
      fs.rmSync(symlink);
    }
    fs.mkdirSync(symlink);
    assert.equal(stageSpec.validateProviderManifest(base, { ownerRoot: copied }).errors.some(error => /not a regular file/.test(error)), true);
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
});

check('write-set comparison distinguishes match, mismatch, and unavailable inputs', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'providers-590-'));
  try {
    const repo = path.join(temp, 'repo');
    fs.mkdirSync(repo);
    const git = (...args) => require('node:child_process').spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
    assert.equal(git('init', '-q').status, 0);
    assert.equal(git('config', 'user.email', 'test@example.invalid').status, 0);
    assert.equal(git('config', 'user.name', 'Test').status, 0);
    fs.writeFileSync(path.join(repo, 'allowed.txt'), 'base\n');
    assert.equal(git('add', 'allowed.txt').status, 0);
    assert.equal(git('commit', '-qm', 'base').status, 0);
    const base = git('rev-parse', 'HEAD').stdout.trim();
    fs.writeFileSync(path.join(repo, 'allowed.txt'), 'changed\n');
    const checked = stageSpec.compareWriteSet({ cwd: repo, base, allow: ['allowed.txt'] });
    assert.equal(checked.status, 'checked');
    const mismatch = stageSpec.compareWriteSet({ cwd: repo, base, allow: ['other.txt'] });
    assert.equal(mismatch.status, 'mismatch');
    const unavailable = stageSpec.compareWriteSet({ cwd: temp, base, allow: ['allowed.txt'] });
    assert.equal(unavailable.status, 'unavailable');
    assert.notEqual(unavailable.status, 'checked', 'missing Git checkout never earns comparison credit');

    const cli = path.join(ROOT, 'scripts/card-write-set-check.js');
    const runCli = (args, cwd = repo) => spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
    const matching = runCli(['--base', base, '--allow', 'allowed.txt']);
    assert.equal(matching.status, 0);
    assert.equal(matching.stdout, 'ALLOWED "allowed.txt"\n');
    assert.equal(matching.stderr, '');

    const outsideWrite = runCli(['--base', base, '--allow', 'other.txt']);
    assert.equal(outsideWrite.status, 1, 'an out-of-set change is a CLI failure');
    assert.equal(outsideWrite.stdout, 'OUT_OF_SET "allowed.txt"\n');
    assert.equal(outsideWrite.stderr, '');

    const malformed = runCli(['--unknown', 'value']);
    assert.equal(malformed.status, 2);
    assert.equal(malformed.stdout, '');
    assert.equal(malformed.stderr, [
      'error: unknown option "--unknown"',
      'Usage: node scripts/card-write-set-check.js --base <sha> [--head <rev>] --allow <path-or-glob>... [--allow-file <file>]',
      '',
    ].join('\n'));

    const outsideRepo = runCli(['--base', base, '--allow', 'allowed.txt'], temp);
    assert.equal(outsideRepo.status, 2);
    assert.equal(outsideRepo.stdout, '');
    assert.equal(outsideRepo.stderr, [
      'error: current working directory is not inside a Git repository',
      'Usage: node scripts/card-write-set-check.js --base <sha> [--head <rev>] --allow <path-or-glob>... [--allow-file <file>]',
      '',
    ].join('\n'));
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
});

check('provider discovery does not execute provider code and Core-alone copy loads both providers', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'providers-590-copy-'));
  try {
    const copied = path.join(temp, 'harness-everything');
    fs.cpSync(CORE, copied, { recursive: true });
    const coreSpec = require(path.join(copied, 'scripts/stage-validate.js'));
    assert.equal(coreSpec.validateProviderManifest().ok, true);
    assert.equal(coreSpec.deriveStageDefaults([{ goal: 'g', task: 't', passCondition: 'p', agent: 'worker' }], {
      strategy: 'team-staged', parallelism: { allowed: false }, verification: { independent: false }, suggestedSkills: ['x'],
    }).stages[0].stageId, 'stage-1');
    const standaloneRepo = path.join(temp, 'standalone-repo');
    fs.mkdirSync(standaloneRepo);
    const git = (...args) => spawnSync('git', args, { cwd: standaloneRepo, encoding: 'utf8' });
    assert.equal(git('init', '-q').status, 0);
    assert.equal(git('config', 'user.email', 'test@example.invalid').status, 0);
    assert.equal(git('config', 'user.name', 'Test').status, 0);
    fs.writeFileSync(path.join(standaloneRepo, 'allowed.txt'), 'base\n');
    assert.equal(git('add', 'allowed.txt').status, 0);
    assert.equal(git('commit', '-qm', 'base').status, 0);
    const standaloneBase = git('rev-parse', 'HEAD').stdout.trim();
    fs.writeFileSync(path.join(standaloneRepo, 'allowed.txt'), 'changed\n');
    assert.equal(coreSpec.compareWriteSet({ cwd: standaloneRepo, base: standaloneBase, allow: ['allowed.txt'] }).status, 'checked');

    const malformedCopy = path.join(temp, 'malformed-core');
    fs.cpSync(CORE, malformedCopy, { recursive: true });
    fs.writeFileSync(path.join(malformedCopy, 'scripts/providers/card-write-set-check.js'), "module.exports = { compare: () => ({ status: 'match' }) };\n");
    const malformedSpec = require(path.join(malformedCopy, 'scripts/stage-validate.js'));
    assert.equal(malformedSpec.compareWriteSet({ cwd: malformedCopy, base: 'missing', allow: ['x'] }).status, 'error');

    const errorCopy = path.join(temp, 'error-core');
    fs.cpSync(CORE, errorCopy, { recursive: true });
    fs.writeFileSync(path.join(errorCopy, 'scripts/providers/card-write-set-check.js'), "module.exports = { compare() { throw new Error('provider exploded'); } };\n");
    const errorSpec = require(path.join(errorCopy, 'scripts/stage-validate.js'));
    assert.equal(errorSpec.compareWriteSet({ cwd: errorCopy, base: 'missing', allow: ['x'] }).status, 'error');
    assert.match(errorSpec.compareWriteSet({ cwd: errorCopy, base: 'missing', allow: ['x'] }).error, /provider exploded/);

    const sentinelCopy = path.join(temp, 'sentinel-core');
    fs.cpSync(CORE, sentinelCopy, { recursive: true });
    const sentinel = path.join(temp, 'provider-invoked');
    fs.writeFileSync(path.join(sentinelCopy, 'scripts/providers/stage-defaults.js'), `require('node:fs').writeFileSync(${JSON.stringify(sentinel)}, 'called'); module.exports = { deriveDefaults() { return {}; } };\n`);
    const sentinelSpec = require(path.join(sentinelCopy, 'scripts/stage-validate.js'));
    assert.equal(sentinelSpec.validateProviderManifest().ok, true);
    assert.equal(fs.existsSync(sentinel), false, 'manifest discovery only inspects registered paths');
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
});

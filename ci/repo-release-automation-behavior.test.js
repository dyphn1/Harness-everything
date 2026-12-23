'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { VERSION_TARGETS, isStableSemVer, syncReleaseVersion } = require('../scripts/release-version-sync');

const ROOT = path.resolve(__dirname, '..');
const config = JSON.parse(fs.readFileSync(path.join(ROOT, '.releaserc.json'), 'utf8'));

assert.deepStrictEqual(config.branches, ['main']);
assert.ok(config.branches.every(branch => typeof branch === 'string'), 'release branches must not declare prerelease channels');
assert.strictEqual(config.tagFormat, 'v${version}');

// The npm release must authenticate through the trusted workflow identity only.
const releaseWorkflow = require('js-yaml').load(fs.readFileSync(path.join(ROOT, '.github/workflows/release.yml'), 'utf8'));
const releaseJob = releaseWorkflow.jobs.release;
assert.strictEqual(releaseWorkflow.permissions['id-token'], 'none', 'non-publishing jobs must not inherit OIDC permission');
assert.strictEqual(releaseJob.permissions['id-token'], 'write', 'publish job must have OIDC permission');
const setupNode = releaseJob.steps.find(step => step.uses && step.uses.startsWith('actions/setup-node@'));
assert.ok(setupNode, 'release Node setup is required');
assert.strictEqual(setupNode.with['package-manager-cache'], false, 'release build must not use dependency caching');
assert.ok(!Object.hasOwn(setupNode.with, 'registry-url'), 'setup-node must not create a token-based npmrc for semantic-release');
const publish = releaseJob.steps.find(step => step.run && step.run.includes('npx --no-install semantic-release'));
assert.ok(publish, 'semantic-release publish step is required');
for (const key of ['NPM_TOKEN', 'NODE_AUTH_TOKEN']) {
  assert.ok(!Object.hasOwn(publish.env || {}, key), `publish must not inject ${key}`);
  assert.ok(!Object.hasOwn(releaseJob.env || {}, key), `release job must not inject ${key}`);
  assert.ok(!Object.hasOwn(releaseWorkflow.env || {}, key), `release workflow must not inject ${key}`);
}

const analyzer = config.plugins.find(plugin => Array.isArray(plugin) && plugin[0] === '@semantic-release/commit-analyzer');
assert.ok(analyzer, 'commit analyzer configuration missing');
const rules = new Map(analyzer[1].releaseRules.filter(rule => rule.type).map(rule => [rule.type, rule.release]));
for (const [type, release] of Object.entries({
  feat: 'minor',
  fix: 'patch',
  perf: 'patch',
  refactor: 'patch',
  build: 'patch',
  revert: 'patch'
})) {
  assert.strictEqual(rules.get(type), release, `${type} release rule`);
}
for (const type of ['docs', 'test', 'ci', 'style', 'chore']) {
  assert.ok(!rules.has(type), `${type} must fall through to semantic-release's no-release default`);
}
assert.ok(analyzer[1].releaseRules.some(rule => rule.breaking === true && rule.release === 'major'));

const execPlugin = config.plugins.find(plugin => Array.isArray(plugin) && plugin[0] === '@semantic-release/exec');
assert.ok(execPlugin, 'release preparation hook missing');
assert.match(execPlugin[1].verifyReleaseCmd, /--validate \$\{nextRelease\.version\}/);
assert.match(execPlugin[1].prepareCmd, /release-version-sync\.js \$\{nextRelease\.version\}/);
assert.match(execPlugin[1].prepareCmd, /--base \$\{lastRelease\.gitTag\}/, 'changed skills must be computed from the previous release tag');
assert.match(execPlugin[1].prepareCmd, /--check \$\{nextRelease\.version\} --base \$\{lastRelease\.gitTag\}/);

const gitPlugin = config.plugins.find(plugin => Array.isArray(plugin) && plugin[0] === '@semantic-release/git');
assert.ok(gitPlugin, 'release commit plugin missing');
assert.match(gitPlugin[1].message, /\[skip ci\]/);
assert.ok(gitPlugin[1].assets.includes('package-lock.json'));
assert.ok(gitPlugin[1].assets.includes('opencode-plugin/plugin.json'));
assert.ok(gitPlugin[1].assets.includes('plugins/harness-everything/.antigravity-plugin/plugin.json'));
assert.ok(gitPlugin[1].assets.includes('*/SKILL.md'));
// #706: generated host package copies are never committed by a release.
assert.ok(gitPlugin[1].assets.some(asset => Array.isArray(asset) && asset[0] === '*/**/SKILL.md' &&
  asset.includes('!plugins/harness-everything/**')), 'release must commit canonical SKILL.md files but not generated package copies');

assert.ok(isStableSemVer('1.2.3'));
for (const invalid of ['1.2.3-beta', '1.2.3+build', '01.2.3', '1.2', 'v1.2.3', '']) {
  assert.ok(!isStableSemVer(invalid), invalid);
}

// Once semantic-release has established the stable release line, every
// release-owned checked-in version target must remain in lockstep. This is a
// normal CI invariant, not something deferred until the next release run.
const packageVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
assert.ok(isStableSemVer(packageVersion), `package.json must use stable SemVer, got ${packageVersion}`);
for (const target of VERSION_TARGETS) {
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, target.file), 'utf8'));
  const current = target.get(data);
  const values = Array.isArray(current) ? current : [current];
  assert.ok(values.every(value => value === packageVersion), `${target.file} must match package.json version ${packageVersion}`);
  assert.ok(values.every(isStableSemVer), `${target.file} must not carry a prerelease/build suffix`);
}

function json(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function skill(file, name, version) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `---\nname: ${name}\nmetadata:\n  author: Test\n  version: ${version}\n---\n\n# ${name}\n`);
}

function versionOfSkill(file) {
  const match = fs.readFileSync(file, 'utf8').match(/^  version:\s*(\S+)$/m);
  return match && match[1];
}

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-release-'));
  fs.mkdirSync(path.join(root, 'skills'), { recursive: true });
  json(path.join(root, 'package.json'), { name: 'harness-everything', version: '0.3.8-beta' });
  json(path.join(root, 'package-lock.json'), {
    name: 'harness-everything',
    version: '0.3.7-beta',
    packages: { '': { name: 'harness-everything', version: '0.3.7-beta' } }
  });
  json(path.join(root, '.claude-plugin/plugin.json'), { name: 'harness-everything', version: '0.3.8-beta', skills: [] });
  json(path.join(root, '.claude-plugin/marketplace.json'), { plugins: [{ name: 'harness-everything', version: '0.3.8-beta' }] });
  json(path.join(root, 'plugins/harness-everything/plugin.json'), { name: 'harness-everything', version: '0.3.8-beta' });
  json(path.join(root, 'plugins/harness-everything/.codex-plugin/plugin.json'), { name: 'harness-everything', version: '0.3.8-beta' });
  json(path.join(root, 'plugins/harness-everything/.antigravity-plugin/plugin.json'), { name: 'harness-everything', version: '0.3.8-beta' });
  json(path.join(root, 'opencode-plugin/plugin.json'), { name: 'harness-enforcement', version: '0.3.6' });
  return root;
}

const root = fixture();
const files = syncReleaseVersion(root, '1.2.3');
assert.strictEqual(files.length, 8);
syncReleaseVersion(root, '1.2.3', { checkOnly: true });

const first = new Map(files.map(file => [file, fs.readFileSync(path.join(root, file), 'utf8')]));
syncReleaseVersion(root, '1.2.3');
for (const file of files) {
  assert.strictEqual(fs.readFileSync(path.join(root, file), 'utf8'), first.get(file), `${file} must be idempotent`);
}

const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
assert.strictEqual(lock.version, '1.2.3');
assert.strictEqual(lock.packages[''].version, '1.2.3');
const market = JSON.parse(fs.readFileSync(path.join(root, '.claude-plugin/marketplace.json'), 'utf8'));
assert.strictEqual(market.plugins[0].version, '1.2.3');

const portable = path.join(root, 'plugins/harness-everything/plugin.json');
const tampered = JSON.parse(fs.readFileSync(portable, 'utf8'));
tampered.version = '1.2.2';
json(portable, tampered);
assert.throws(() => syncReleaseVersion(root, '1.2.3', { checkOnly: true }), /Release version drift/);
assert.throws(() => syncReleaseVersion(root, '1.2.3-beta'), /stable SemVer/);

const lockDrift = fixture();
syncReleaseVersion(lockDrift, '1.2.3');
const driftedLock = JSON.parse(fs.readFileSync(path.join(lockDrift, 'package-lock.json'), 'utf8'));
driftedLock.packages[''].version = '1.2.2';
json(path.join(lockDrift, 'package-lock.json'), driftedLock);
assert.throws(
  () => syncReleaseVersion(lockDrift, '1.2.3', { checkOnly: true }),
  /package-lock\.json/,
  'release verification must reject package-lock drift'
);

const missing = fixture();
const packageBefore = fs.readFileSync(path.join(missing, 'package.json'), 'utf8');
fs.rmSync(path.join(missing, 'opencode-plugin/plugin.json'));
assert.throws(() => syncReleaseVersion(missing, '2.0.0'), /Missing release version target/);
assert.strictEqual(fs.readFileSync(path.join(missing, 'package.json'), 'utf8'), packageBefore, 'validation failure must happen before writes');

// A release bumps only canonical skills changed since the previous release tag.
// Nested sub-skills inherit the parent version whenever any file under that
// top-level skill changed, while untouched skills keep their last-change version.
const changed = fixture();
const sourceManifest = JSON.parse(fs.readFileSync(path.join(changed, '.claude-plugin/plugin.json'), 'utf8'));
sourceManifest.skills = ['./skills/workflow/alpha', './skills/workflow/beta'];
json(path.join(changed, '.claude-plugin/plugin.json'), sourceManifest);
skill(path.join(changed, 'skills/workflow/alpha/SKILL.md'), 'alpha', '0.1.0');
skill(path.join(changed, 'skills/workflow/alpha/nested/SKILL.md'), 'nested', '0.1.0');
skill(path.join(changed, 'skills/workflow/beta/SKILL.md'), 'beta', '0.1.0');
execFileSync('git', ['init'], { cwd: changed, stdio: 'ignore' });
execFileSync('git', ['config', 'user.email', 'release-test@example.com'], { cwd: changed });
execFileSync('git', ['config', 'user.name', 'Release Test'], { cwd: changed });
execFileSync('git', ['add', '.'], { cwd: changed });
execFileSync('git', ['commit', '-m', 'feat: baseline'], { cwd: changed, stdio: 'ignore' });
execFileSync('git', ['tag', 'v0.1.0'], { cwd: changed });
fs.writeFileSync(path.join(changed, 'skills/workflow/alpha/behavior.txt'), 'changed\n');
execFileSync('git', ['add', '.'], { cwd: changed });
execFileSync('git', ['commit', '-m', 'feat(alpha): change behavior'], { cwd: changed, stdio: 'ignore' });
const changedFiles = syncReleaseVersion(changed, '0.2.0', { base: 'v0.1.0' });
assert.ok(changedFiles.includes('skills/workflow/alpha/SKILL.md'));
assert.ok(changedFiles.includes('skills/workflow/alpha/nested/SKILL.md'));
assert.ok(!changedFiles.includes('skills/workflow/beta/SKILL.md'));
assert.strictEqual(versionOfSkill(path.join(changed, 'skills/workflow/alpha/SKILL.md')), '0.2.0');
assert.strictEqual(versionOfSkill(path.join(changed, 'skills/workflow/alpha/nested/SKILL.md')), '0.2.0');
assert.strictEqual(versionOfSkill(path.join(changed, 'skills/workflow/beta/SKILL.md')), '0.1.0');
syncReleaseVersion(changed, '0.2.0', { base: 'v0.1.0', checkOnly: true });

console.log('Release automation contract verified: stable SemVer rules, full manifest lockstep, changed-skill versioning, drift detection, idempotency, and fail-before-write behavior.');

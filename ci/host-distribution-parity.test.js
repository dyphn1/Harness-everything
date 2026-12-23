'use strict';

// #706 Phase 2: fresh-install and upgrade parity between the tracked host
// package (plugins/harness-everything) and the standalone generated package
// (scripts/stage-host-plugin.js), through each consumer's own install path.
// Consumers: Codex local/managed marketplace identity, Codex compatibility
// hooks, Antigravity plugin sync, the npm tarball, and the public Skills
// submission. Claude Code installs from the repository root and does not read
// this package. Live host CLIs (codex, agy) are not exercised here.

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const TRACKED = path.join(ROOT, 'plugins', 'harness-everything');
const compat = require('../scripts/codex-hooks-compat');
const pluginSync = require('../scripts/plugin-sync');
const submission = require('../scripts/build-openai-submission');
const { assertCompleteHostPackage } = require('../scripts/lib/host-package');

const MANIFESTS = ['plugin.json', '.codex-plugin/plugin.json', '.antigravity-plugin/plugin.json'];

function sha256(file) {
  const bytes = fs.readFileSync(file);
  const normalized = bytes.includes(0) ? bytes : Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

function isNoise(name) {
  return name === '__pycache__' || /\.py[co]$/.test(name);
}

function filesUnder(root, base = root, out = []) {
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (isNoise(entry.name)) continue;
    const full = path.join(root, entry.name);
    const relative = path.relative(base, full).replace(/\\/g, '/');
    if (entry.isDirectory()) filesUnder(full, base, out);
    else if (entry.isFile()) out.push(relative);
    else throw new Error(`unsupported non-regular entry: ${relative}`);
  }
  return out.sort();
}

function treeDigest(root) {
  return filesUnder(root).map(relative => `${relative}:${sha256(path.join(root, relative))}`);
}

function copyTree(source, destination) {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.cpSync(source, destination, { recursive: true, filter: file => !isNoise(path.basename(file)) });
  return destination;
}

function setVersion(packageRoot, version) {
  for (const relative of MANIFESTS) {
    const file = path.join(packageRoot, relative);
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
    manifest.version = version;
    fs.writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
  }
}

// An older installed release: different version and a changed hook script.
function previousRelease(destination) {
  copyTree(TRACKED, destination);
  setVersion(destination, '0.0.1-previous');
  fs.appendFileSync(path.join(destination, 'hooks', 'scripts', 'verification-remind.js'), '\n// previous release\n');
  fs.writeFileSync(path.join(destination, 'hooks', 'scripts', 'retired-previous.js'), 'module.exports = 0;\n');
  return destination;
}

// Replace a Codex home path with a placeholder so two homes compare equal.
function normalizeHome(value, home) {
  const forward = home.replace(/\\/g, '/');
  const backward = home.replace(/\//g, '\\');
  const escapedBackward = JSON.stringify(backward).slice(1, -1);
  return JSON.parse(JSON.stringify(value)
    .split(escapedBackward).join('<HOME>')
    .split(forward).join('<HOME>'));
}

function compatState(home) {
  const paths = compat.pathsFor(home);
  const manifest = JSON.parse(fs.readFileSync(paths.manifestFile, 'utf8'));
  delete manifest.installedAt;
  // Entry hashes cover the absolute runtime path; compare the entries themselves.
  manifest.entries = manifest.entries.map(({ event, entry }) => ({ event, entry }));
  const runtimes = fs.readdirSync(paths.runtimeRoot).sort();
  return normalizeHome({
    hooks: JSON.parse(fs.readFileSync(paths.hooksFile, 'utf8')),
    manifest,
    runtimes,
    runtimeDigests: runtimes.map(name => compat.treeHash(path.join(paths.runtimeRoot, name))),
  }, home);
}

function installCompat(home, sourcePluginRoot) {
  const result = compat.install({ codexHome: home, sourcePluginRoot, allowUnreleasedSource: true });
  return normalizeHome({ ...result, codexHome: home }, home);
}

function agySync(target, agySourcePackage) {
  const [result] = pluginSync.sync({
    host: 'agy', agyTarget: target, agySourcePackage,
    commandAvailable: () => false, log() {}, warn() {},
  }).results;
  return result;
}

function runNpmPack() {
  const args = ['pack', '--dry-run', '--json', '--ignore-scripts'];
  const options = { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 };
  const result = process.env.npm_execpath && /\.c?js$/.test(process.env.npm_execpath)
    ? spawnSync(process.execPath, [process.env.npm_execpath, ...args], options)
    : spawnSync('npm', args, { ...options, shell: process.platform === 'win32' });
  const hint = /husky: not found|Cannot find module/.test(result.stderr || '') ? ' (dev dependencies missing: run `npm ci` first)' : '';
  assert.strictEqual(result.status, 0, `npm pack --dry-run failed${hint}: ${result.stderr || (result.error && result.error.message)}`);
  const start = result.stdout.indexOf('[');
  return JSON.parse(result.stdout.slice(start));
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-host-distribution-'));
const checks = [];
function check(name, run) {
  run();
  checks.push(name);
}

try {
  const staged = path.join(work, 'staged');
  const stage = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'stage-host-plugin.js'), staged], { encoding: 'utf8' });
  assert.strictEqual(stage.status, 0, stage.stderr);

  check('package completeness contract', () => {
    const tracked = assertCompleteHostPackage(TRACKED);
    const generated = assertCompleteHostPackage(staged);
    assert.deepStrictEqual({ ...generated, root: null }, { ...tracked, root: null },
      'generated package must satisfy the same completeness contract as the tracked package');
    assert.deepStrictEqual(treeDigest(staged), treeDigest(TRACKED), 'generated and tracked packages must be identical');
  });

  check('codex marketplace identity (local and managed)', () => {
    const marketplaceFile = path.join(ROOT, '.agents', 'plugins', 'marketplace.json');
    const marketplace = JSON.parse(fs.readFileSync(marketplaceFile, 'utf8'));
    const entry = marketplace.plugins.find(plugin => plugin.name === 'harness-everything');
    assert.ok(entry && entry.source && entry.source.source === 'git-subdir', 'marketplace must list harness-everything from the distribution branch');
    // What Codex resolves: a checkout of the distribution ref whose
    // entry.source.path holds the package. Compare a root holding the
    // generated package with one holding the tracked package.
    const resolvedRoot = (label, packageRoot) => {
      const root = path.join(work, `marketplace-${label}`);
      const listing = { ...marketplace, plugins: marketplace.plugins.map(plugin => (plugin.name === entry.name
        ? { ...plugin, source: { source: 'local', path: entry.source.path } } : plugin)) };
      fs.mkdirSync(path.join(root, '.agents', 'plugins'), { recursive: true });
      fs.writeFileSync(path.join(root, '.agents', 'plugins', 'marketplace.json'), `${JSON.stringify(listing, null, 2)}\n`);
      copyTree(packageRoot, path.join(root, entry.source.path));
      return root;
    };
    const identity = marketplaceRoot => {
      const listing = JSON.parse(fs.readFileSync(path.join(marketplaceRoot, '.agents', 'plugins', 'marketplace.json'), 'utf8'));
      const plugin = listing.plugins.find(candidate => candidate.name === entry.name);
      const packageRoot = path.resolve(marketplaceRoot, plugin.source.path);
      const manifest = JSON.parse(fs.readFileSync(path.join(packageRoot, '.codex-plugin', 'plugin.json'), 'utf8'));
      return {
        marketplace: listing.name, plugin: plugin.name, policy: plugin.policy, category: plugin.category,
        manifest: { name: manifest.name, version: manifest.version, skills: manifest.skills, hooks: manifest.hooks },
        contract: { ...assertCompleteHostPackage(packageRoot), root: null },
        treeHash: compat.treeHash(packageRoot),
      };
    };
    assert.deepStrictEqual(identity(resolvedRoot('generated', staged)), identity(resolvedRoot('tracked', TRACKED)),
      'a marketplace serving the generated package must present the same identity and bytes');
  });

  check('codex compatibility hooks fresh install', () => {
    const trackedHome = path.join(work, 'compat-fresh-tracked');
    const generatedHome = path.join(work, 'compat-fresh-generated');
    const fromTracked = installCompat(trackedHome, copyTree(TRACKED, path.join(work, 'compat-tracked-source')));
    const fromGenerated = installCompat(generatedHome, staged);
    assert.strictEqual(fromGenerated.status, 'installed');
    assert.deepStrictEqual(fromGenerated, fromTracked, 'fresh install result must match');
    assert.deepStrictEqual(compatState(generatedHome), compatState(trackedHome), 'fresh installed state must match');
  });

  check('codex compatibility hooks upgrade from a previous release', () => {
    const previous = previousRelease(path.join(work, 'previous-release'));
    const trackedHome = path.join(work, 'compat-upgrade-tracked');
    const generatedHome = path.join(work, 'compat-upgrade-generated');
    installCompat(trackedHome, previous);
    installCompat(generatedHome, previous);
    const fromTracked = installCompat(trackedHome, copyTree(TRACKED, path.join(work, 'compat-upgrade-tracked-source')));
    const fromGenerated = installCompat(generatedHome, staged);
    assert.strictEqual(fromGenerated.status, 'updated');
    assert.deepStrictEqual(fromGenerated, fromTracked, 'upgrade result must match');
    const state = compatState(generatedHome);
    assert.deepStrictEqual(state, compatState(trackedHome), 'upgraded state must match');
    assert.ok(state.manifest.previousRuntimeDir, 'upgrade must retain the previous runtime for rollback');
  });

  check('codex compatibility hooks: switching an existing install to the generated source is a no-op', () => {
    const home = path.join(work, 'compat-switch');
    const before = installCompat(home, copyTree(TRACKED, path.join(work, 'compat-switch-source')));
    const hooksBefore = fs.readFileSync(compat.pathsFor(home).hooksFile, 'utf8');
    const after = installCompat(home, staged);
    assert.strictEqual(after.sourcePluginSha256, before.sourcePluginSha256);
    assert.strictEqual(after.runtimeDir, before.runtimeDir);
    assert.strictEqual(fs.readFileSync(compat.pathsFor(home).hooksFile, 'utf8'), hooksBefore, 'hooks.json must not change');
  });

  check('antigravity fresh install and upgrade', () => {
    for (const [label, source] of [['tracked', TRACKED], ['generated', staged]]) {
      const fresh = path.join(work, `agy-fresh-${label}`, 'harness-everything');
      const installed = agySync(fresh, source);
      assert.strictEqual(installed.status, 'synchronized', installed.error);
      assert.strictEqual(installed.action, 'install');
      assert.deepStrictEqual(treeDigest(fresh), treeDigest(TRACKED), `${label}: fresh AGY install must equal the package`);

      const upgraded = path.join(work, `agy-upgrade-${label}`, 'harness-everything');
      previousRelease(upgraded);
      const updated = agySync(upgraded, source);
      assert.strictEqual(updated.status, 'synchronized', updated.error);
      assert.strictEqual(updated.action, 'update');
      assert.deepStrictEqual(treeDigest(upgraded), treeDigest(TRACKED),
        `${label}: AGY upgrade must replace the previous release exactly (no stale files)`);
    }
  });

  check('antigravity from a checkout installs a freshly staged package', () => {
    const target = path.join(work, 'agy-checkout', 'harness-everything');
    const installed = agySync(target, undefined);
    assert.strictEqual(installed.status, 'synchronized', installed.error);
    assert.deepStrictEqual(treeDigest(target), treeDigest(staged), 'checkout AGY install must equal a fresh staging');
  });

  check('npm tarball carries the complete generated package', () => {
    const [pack] = runNpmPack();
    const prefix = 'plugins/harness-everything/';
    const packed = pack.files.map(file => file.path.replace(/\\/g, '/'))
      .filter(file => file.startsWith(prefix)).map(file => file.slice(prefix.length))
      .filter(file => !file.split('/').some(isNoise)).sort();
    assert.deepStrictEqual(packed, filesUnder(staged), 'npm tarball package files must match the generated package');
  });

  check('public Skills submission reproduces from the generated package', () => {
    const fromTracked = submission.build(path.join(work, 'submission-tracked', 'bundle.zip'), TRACKED);
    const fromGenerated = submission.build(path.join(work, 'submission-generated', 'bundle.zip'), staged);
    assert.strictEqual(fromGenerated.manifest.bundle_sha256, fromTracked.manifest.bundle_sha256,
      'Skills-only bundle must be byte-identical');
    assert.deepStrictEqual(fromGenerated.manifest.files, fromTracked.manifest.files);
  });

  check('incomplete packages are refused by every installing consumer', () => {
    const broken = copyTree(staged, path.join(work, 'broken'));
    fs.rmSync(path.join(broken, 'hooks', 'scripts', 'verification-remind.js'));
    const missing = /Incomplete host package.*missing hook script hooks\/scripts\/verification-remind\.js/;

    assert.throws(() => assertCompleteHostPackage(broken), missing);

    const home = path.join(work, 'compat-broken');
    assert.throws(() => compat.install({ codexHome: home, sourcePluginRoot: broken, allowUnreleasedSource: true }), missing);
    assert.ok(!fs.existsSync(path.join(home, 'hooks.json')), 'refused compat install must not write hooks.json');

    const target = path.join(work, 'agy-broken', 'harness-everything');
    previousRelease(target);
    const before = treeDigest(target);
    const refused = agySync(target, broken);
    assert.strictEqual(refused.status, 'failed');
    assert.match(refused.error, missing);
    assert.deepStrictEqual(treeDigest(target), before, 'refused AGY sync must leave the installed release untouched');

    const mismatched = copyTree(staged, path.join(work, 'mismatched'));
    setVersion(mismatched, '1.0.0');
    const codexManifest = path.join(mismatched, '.codex-plugin', 'plugin.json');
    fs.writeFileSync(codexManifest, fs.readFileSync(codexManifest, 'utf8').replace('"1.0.0"', '"9.9.9"'));
    assert.throws(() => assertCompleteHostPackage(mismatched), /manifest versions disagree/);
  });

  console.log(`Host distribution parity verified (${checks.length} checks): ${checks.join('; ')}.`);
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}

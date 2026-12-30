'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const compat = require('../scripts/codex-hooks-manage');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-323-'));
let failures = 0;
function test(name, run) {
  try { run(); console.log('PASS ' + name); }
  catch (error) { failures++; console.error('FAIL ' + name + ': ' + error.message); }
}
// Git for Windows rejects the NUL device as a config file; use real empty paths.
const gitConfig = path.join(root, 'empty.gitconfig');
const gitHooks = path.join(root, 'no-git-hooks');
fs.writeFileSync(gitConfig, '');
fs.mkdirSync(gitHooks);
function samePathOf(left, right) {
  const normalize = value => path.resolve(value).toLowerCase();
  return Boolean(left && right) && normalize(left) === normalize(right);
}
function git(cwd, args) {
  const result = spawnSync('git', ['-c', 'core.hooksPath=' + gitHooks, ...args], {
    cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: gitConfig, GIT_CONFIG_NOSYSTEM: '1' },
  });
  assert.strictEqual(result.status, 0, result.stderr);
  return result.stdout.trim();
}
try {
  test('A survives B; C collects A; repeat C retains B; uninstall removes retained runtimes', () => {
    const source = path.join(root, 'cache', 'plugin');
    fs.cpSync(compat.SOURCE_PLUGIN_ROOT, source, { recursive: true });
    const codexHome = path.join(root, 'retention-home');
    const install = () => compat.install({ codexHome, sourcePluginRoot: source });
    const a = install();
    fs.writeFileSync(path.join(source, 'revision.txt'), 'B');
    const b = install();
    const oldScript = path.join(a.runtimeDir, 'hooks', 'scripts', 'codex-action-gate.js');
    assert(fs.existsSync(oldScript), 'A hook script must still resolve after B');
    // Resolve the retained script without executing a hook against any user state.
    assert.strictEqual(require.resolve(oldScript), fs.realpathSync(oldScript));
    fs.writeFileSync(path.join(source, 'revision.txt'), 'C');
    const c = install();
    assert(!fs.existsSync(a.runtimeDir), 'third distinct install must collect A');
    assert(fs.existsSync(b.runtimeDir));
    install();
    assert(fs.existsSync(b.runtimeDir), 'same-fingerprint update must retain B');
    assert.deepStrictEqual(fs.readdirSync(path.dirname(c.runtimeDir)).sort(),
      [path.basename(b.runtimeDir), path.basename(c.runtimeDir)].sort());
    compat.uninstall({ codexHome });
    assert(!fs.existsSync(path.dirname(c.runtimeDir)), 'uninstall removes every retained runtime');
  });

  test('status reports a lost previous runtime; same-fingerprint reinstall resets it', () => {
    const source = path.join(root, 'cache', 'plugin-health');
    fs.cpSync(compat.SOURCE_PLUGIN_ROOT, source, { recursive: true });
    const codexHome = path.join(root, 'health-home');
    const install = () => compat.install({ codexHome, sourcePluginRoot: source });
    const a = install();
    fs.writeFileSync(path.join(source, 'revision.txt'), 'B');
    const b = install();
    let report = compat.status({ codexHome });
    assert.strictEqual(report.healthy, true);
    assert.strictEqual(report.runtimes.previous.status, 'present');
    assert(report.runtimes.previous.runtimeDir === a.runtimeDir);
    fs.writeFileSync(path.join(a.runtimeDir, 'tampered.txt'), 'x');
    report = compat.status({ codexHome });
    assert.strictEqual(report.healthy, false);
    assert.strictEqual(report.runtimes.previous.status, 'modified');
    fs.rmSync(a.runtimeDir, { recursive: true, force: true });
    report = compat.status({ codexHome });
    assert.strictEqual(report.healthy, false, 'missing previous runtime must not report healthy');
    assert.strictEqual(report.runtimes.current.healthy, true);
    assert.strictEqual(report.runtimes.previous.status, 'missing');
    assert.strictEqual(report.observationCapture.status, 'configured-unverified');
    assert.strictEqual(report.observationCapture.reason, 'previous-runtime-missing');
    const cli = spawnSync(process.execPath, [path.resolve(__dirname, '../scripts/codex-hooks-manage.js'),
      'status', '--codex-home', codexHome], { encoding: 'utf8' });
    assert.strictEqual(cli.status, 1, 'CLI status must fail when the previous runtime is lost');
    const again = install();
    assert.strictEqual(again.runtimeDir, b.runtimeDir);
    report = compat.status({ codexHome });
    assert.strictEqual(report.healthy, true);
    assert.strictEqual(report.runtimes.previous.status, 'none');
    compat.uninstall({ codexHome });
  });

  test('a lock guard that a peer removes during the path check does not fail the install (#722)', () => {
    const codexHome = path.join(root, 'vanishing-guard-home');
    const guard = path.join(codexHome, 'harness-everything', 'compat-hooks.lock.guard');
    const source = path.join(root, 'cache', 'plugin-vanishing-guard');
    fs.cpSync(compat.SOURCE_PLUGIN_ROOT, source, { recursive: true });
    fs.mkdirSync(guard, { recursive: true });
    const existsSync = fs.existsSync;
    let removed = 0;
    fs.existsSync = file => {
      const exists = existsSync(file);
      if (exists && !removed && path.resolve(String(file)) === path.resolve(guard)) { fs.rmdirSync(guard); removed += 1; }
      return exists;
    };
    try { compat.install({ codexHome, sourcePluginRoot: source }); } finally { fs.existsSync = existsSync; }
    assert.strictEqual(removed, 1, 'the guard vanished between the check and its use');
    assert.strictEqual(compat.status({ codexHome }).healthy, true);
    compat.uninstall({ codexHome });
  });

  test('guard release retries transient EPERM and clears the guard (#846)', () => {
    const codexHome = path.join(root, 'guard-eperm-home');
    const source = path.join(root, 'cache', 'plugin-guard-eperm');
    fs.cpSync(compat.SOURCE_PLUGIN_ROOT, source, { recursive: true });
    const lockParent = path.dirname(compat.pathsFor(codexHome).ownerRoot);
    const renameSync = fs.renameSync;
    let remaining = 3;
    let fired = 0;
    fs.renameSync = (src, dst) => {
      if (remaining > 0 && String(src).endsWith('.lock.guard') && String(dst).includes('.tomb-')) {
        remaining -= 1;
        fired += 1;
        throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
      }
      return renameSync(src, dst);
    };
    try {
      compat.install({ codexHome, sourcePluginRoot: source, lockTimeoutMs: 300 });
      // A second install needs the guard again; an unretried EPERM leaves it held by this live PID.
      compat.install({ codexHome, sourcePluginRoot: source, lockTimeoutMs: 300 });
    } finally {
      fs.renameSync = renameSync;
    }
    assert.strictEqual(fired, 3, 'EPERM fault must have fired on guard release');
    assert.strictEqual(compat.status({ codexHome }).healthy, true);
    const leftovers = fs.readdirSync(lockParent).filter(name => name !== 'compat-hooks');
    assert.deepStrictEqual(leftovers, [], 'no lock, guard, or tomb directory may remain');
    compat.uninstall({ codexHome });
  });

  test('main lock release retries transient EPERM so a second install succeeds (#846)', () => {
    const codexHome = path.join(root, 'lock-eperm-home');
    const source = path.join(root, 'cache', 'plugin-lock-eperm');
    fs.cpSync(compat.SOURCE_PLUGIN_ROOT, source, { recursive: true });
    const lockParent = path.dirname(compat.pathsFor(codexHome).ownerRoot);
    const renameSync = fs.renameSync;
    let remaining = 3;
    let fired = 0;
    fs.renameSync = (src, dst) => {
      if (remaining > 0 && String(src).endsWith('.lock') && String(dst).includes('.tomb-')) {
        remaining -= 1;
        fired += 1;
        throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
      }
      return renameSync(src, dst);
    };
    try {
      const first = compat.install({ codexHome, sourcePluginRoot: source, lockTimeoutMs: 300 });
      assert.strictEqual(first.status, 'installed');
      const second = compat.install({ codexHome, sourcePluginRoot: source, lockTimeoutMs: 300 });
      assert.strictEqual(second.status, 'updated');
    } finally {
      fs.renameSync = renameSync;
    }
    assert.strictEqual(fired, 3, 'EPERM fault must have fired on main lock release');
    assert.strictEqual(compat.status({ codexHome }).healthy, true);
    const leftovers = fs.readdirSync(lockParent).filter(name => name !== 'compat-hooks');
    assert.deepStrictEqual(leftovers, [], 'no lock, guard, or tomb directory may remain');
    compat.uninstall({ codexHome });
  });

  test('permanent EPERM on release ends in bounded time without replacing install result (#846)', () => {
    const codexHome = path.join(root, 'perm-eperm-home');
    const source = path.join(root, 'cache', 'plugin-perm-eperm');
    fs.cpSync(compat.SOURCE_PLUGIN_ROOT, source, { recursive: true });
    const lockDir = compat.pathsFor(codexHome).ownerRoot + '.lock';
    const renameSync = fs.renameSync;
    let attempts = 0;
    fs.renameSync = (src, dst) => {
      if ((String(src).endsWith('.lock.guard') || String(src).endsWith('.lock')) && String(dst).includes('.tomb-')) {
        attempts += 1;
        throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
      }
      return renameSync(src, dst);
    };
    const started = Date.now();
    let result;
    try {
      result = compat.install({ codexHome, sourcePluginRoot: source });
    } finally {
      fs.renameSync = renameSync;
    }
    const elapsed = Date.now() - started;
    assert.strictEqual(result.status, 'installed', 'install result must not be replaced by release EPERM');
    assert(attempts > 2, 'release must have retried transient-style errors before giving up');
    assert(elapsed < 10000, 'permanent EPERM release must finish within bounded time, took ' + elapsed + 'ms');
    assert.strictEqual(compat.status({ codexHome }).healthy, true);
    fs.rmSync(lockDir + '.guard', { recursive: true, force: true });
    fs.rmSync(lockDir, { recursive: true, force: true });
    compat.uninstall({ codexHome });
  });

  test('overlapping installs serialize; neither collects the other current runtime', () => {
    const codexHome = path.join(root, 'concurrent-home');
    const base = path.join(root, 'cache', 'plugin-concurrent');
    fs.cpSync(compat.SOURCE_PLUGIN_ROOT, base, { recursive: true });
    const a = compat.install({ codexHome, sourcePluginRoot: base });
    const sources = {};
    for (const id of ['B', 'C']) {
      sources[id] = path.join(root, 'cache', 'plugin-concurrent-' + id);
      fs.cpSync(base, sources[id], { recursive: true });
      fs.writeFileSync(path.join(sources[id], 'revision.txt'), id);
    }
    const barrier = path.join(root, 'barrier');
    fs.mkdirSync(barrier);
    // Each child waits after preparing its runtime until the peer has also prepared one,
    // forcing the reviewer's interleaving. A serialized peer never arrives, so the wait
    // is bounded and the first holder proceeds alone.
    const child = path.join(root, 'concurrent-child.js');
    fs.writeFileSync(child, `
      const fs = require('fs');
      const path = require('path');
      const [compatPath, codexHome, source, barrier, id, peer] = process.argv.slice(2);
      const compat = require(compatPath);
      const result = compat.install({ codexHome, sourcePluginRoot: source, onRuntimeReady() {
        fs.writeFileSync(path.join(barrier, id), '');
        const deadline = Date.now() + 1500;
        while (!fs.existsSync(path.join(barrier, peer)) && Date.now() < deadline) {
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
        }
      } });
      process.stdout.write(JSON.stringify(result));
    `);
    const driver = path.join(root, 'concurrent-driver.js');
    fs.writeFileSync(driver, `
      const { spawn } = require('child_process');
      const [child, compatPath, codexHome, barrier, sourceB, sourceC] = process.argv.slice(2);
      const runs = [['B', 'C', sourceB], ['C', 'B', sourceC]].map(([id, peer, source]) => new Promise(resolve => {
        const proc = spawn(process.execPath, [child, compatPath, codexHome, source, barrier, id, peer]);
        let out = '', err = '';
        proc.stdout.on('data', chunk => { out += chunk; });
        proc.stderr.on('data', chunk => { err += chunk; });
        proc.on('close', code => resolve({ id, code, out, err }));
      }));
      Promise.all(runs).then(results => process.stdout.write(JSON.stringify(results)));
    `);
    const compatPath = path.resolve(__dirname, '../scripts/codex-hooks-manage.js');
    const run = spawnSync(process.execPath, [driver, child, compatPath, codexHome, barrier, sources.B, sources.C],
      { encoding: 'utf8', timeout: 120000 });
    assert.strictEqual(run.status, 0, run.stderr);
    const results = JSON.parse(run.stdout);
    for (const result of results) assert.strictEqual(result.code, 0, result.id + ': ' + result.err);
    const installed = Object.fromEntries(results.map(result => [result.id, JSON.parse(result.out).runtimeDir]));

    const manifest = JSON.parse(fs.readFileSync(compat.pathsFor(codexHome).manifestFile, 'utf8'));
    assert(fs.existsSync(manifest.runtimeDir), 'final current runtime must exist');
    assert.strictEqual(compat.treeHash(manifest.runtimeDir), manifest.sourcePluginSha256);
    const other = samePathOf(manifest.runtimeDir, installed.B) ? installed.C : installed.B;
    assert(samePathOf(manifest.previousRuntimeDir, other), 'serialized peer becomes the previous runtime');
    assert(fs.existsSync(other), 'no installer may collect the peer runtime it just committed');
    assert(!fs.existsSync(a.runtimeDir), 'only the oldest runtime is collected');
    const hooks = fs.readFileSync(path.join(codexHome, 'hooks.json'), 'utf8').replace(/\\\\/g, '/');
    const runtime = manifest.runtimeDir.replace(/\\/g, '/');
    const referenced = hooks.match(new RegExp(runtime.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/[^"\\s]+\\.js', 'g')) || [];
    assert(referenced.length > 0, 'hooks.json must reference the current runtime');
    for (const file of referenced) assert(fs.existsSync(file), 'configured command must resolve: ' + file);
    assert.strictEqual(compat.status({ codexHome }).healthy, true);
    assert(!fs.existsSync(compat.pathsFor(codexHome).ownerRoot + '.lock'), 'lock must be released');
    compat.uninstall({ codexHome });
  });

  test('stale lock from a dead process is broken; a live lock times out before writes', () => {
    const source = path.join(root, 'cache', 'plugin-lock');
    fs.cpSync(compat.SOURCE_PLUGIN_ROOT, source, { recursive: true });
    const codexHome = path.join(root, 'lock-home');
    const lockDir = compat.pathsFor(codexHome).ownerRoot + '.lock';
    const dead = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' });
    for (const dir of [lockDir, lockDir + '.guard']) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'owner.json'),
        JSON.stringify({ pid: Number(dead.stdout), hostname: os.hostname(), token: 'crashed' }));
    }
    compat.install({ codexHome, sourcePluginRoot: source, lockTimeoutMs: 5000 });
    assert(!fs.existsSync(lockDir), 'stale lock must be replaced and released');
    assert(!fs.existsSync(lockDir + '.guard'), 'guard left by a crashed process must be reclaimed');

    fs.mkdirSync(lockDir);
    fs.writeFileSync(path.join(lockDir, 'owner.json'), JSON.stringify({ pid: process.pid, hostname: os.hostname() }));
    const before = fs.readFileSync(path.join(codexHome, 'hooks.json'));
    fs.writeFileSync(path.join(source, 'revision.txt'), 'locked');
    assert.throws(() => compat.install({ codexHome, sourcePluginRoot: source, lockTimeoutMs: 200 }), /timed out.*lock/i);
    assert.throws(() => compat.uninstall({ codexHome, lockTimeoutMs: 200 }), /timed out.*lock/i);
    assert.deepStrictEqual(fs.readFileSync(path.join(codexHome, 'hooks.json')), before);
    assert.strictEqual(fs.readdirSync(compat.pathsFor(codexHome).runtimeRoot).length, 1, 'no runtime created while locked');
    fs.rmSync(lockDir, { recursive: true });
    compat.uninstall({ codexHome });
    assert(!fs.existsSync(path.join(codexHome, 'harness-everything')), 'uninstall leaves no owner or lock directories');
  });

  test('three-contender stale-lock recovery admits at most one holder', () => {
    const codexHome = path.join(root, 'stale-race-home');
    const base = path.join(root, 'cache', 'plugin-stale-race');
    fs.cpSync(compat.SOURCE_PLUGIN_ROOT, base, { recursive: true });
    compat.install({ codexHome, sourcePluginRoot: base });
    const sources = {};
    for (const id of ['A', 'B', 'C']) {
      sources[id] = path.join(root, 'cache', 'plugin-stale-race-' + id);
      fs.cpSync(base, sources[id], { recursive: true });
      fs.writeFileSync(path.join(sources[id], 'revision.txt'), id);
    }
    // Leave a lock owned by a dead local process.
    const lockDir = compat.pathsFor(codexHome).ownerRoot + '.lock';
    const dead = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' });
    fs.mkdirSync(lockDir);
    fs.writeFileSync(path.join(lockDir, 'owner.json'),
      JSON.stringify({ pid: Number(dead.stdout), hostname: os.hostname(), token: 'dead' }));
    const barrier = path.join(root, 'stale-barrier');
    fs.mkdirSync(barrier);
    // Reviewer interleaving: A and B both observe the stale owner; A reclaims and holds;
    // B then reclaims late and pauses after its rename, so C can take the vacated path.
    // Each holder claims an exclusive marker for 1.5 s inside its critical section.
    const child = path.join(root, 'stale-race-child.js');
    fs.writeFileSync(child, `
      const fs = require('fs');
      const path = require('path');
      const [compatPath, codexHome, source, barrier, id] = process.argv.slice(2);
      const compat = require(compatPath);
      const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
      const waitFor = (names, ms) => {
        const deadline = Date.now() + ms;
        while (!names.every(name => fs.existsSync(path.join(barrier, name))) && Date.now() < deadline) sleep(10);
      };
      if (id === 'C') waitFor(['A-stale', 'B-stale'], 3000);
      let overlap = false;
      const result = compat.install({
        codexHome, sourcePluginRoot: source,
        onLockEvent(event) {
          if (event === 'stale-observed' && id !== 'C') {
            fs.writeFileSync(path.join(barrier, id + '-stale'), '');
            waitFor(['A-stale', 'B-stale'], 1500);
            if (id === 'B') sleep(400);
          }
          if (event === 'reclaim-renamed' && id === 'B') sleep(800);
        },
        onRuntimeReady() {
          const marker = path.join(barrier, 'holder');
          try { fs.writeFileSync(marker, id, { flag: 'wx' }); }
          catch (_) { overlap = true; return; }
          sleep(1500);
          fs.rmSync(marker);
        },
      });
      if (overlap) { process.stderr.write(id + ' entered the critical section concurrently'); process.exit(3); }
      process.stdout.write(JSON.stringify(result));
    `);
    const driver = path.join(root, 'stale-race-driver.js');
    fs.writeFileSync(driver, `
      const { spawn } = require('child_process');
      const [child, compatPath, codexHome, barrier, ...sources] = process.argv.slice(2);
      const runs = ['A', 'B', 'C'].map((id, index) => new Promise(resolve => {
        const proc = spawn(process.execPath, [child, compatPath, codexHome, sources[index], barrier, id]);
        let out = '', err = '';
        proc.stdout.on('data', chunk => { out += chunk; });
        proc.stderr.on('data', chunk => { err += chunk; });
        proc.on('close', code => resolve({ id, code, out, err }));
      }));
      Promise.all(runs).then(results => process.stdout.write(JSON.stringify(results)));
    `);
    const compatPath = path.resolve(__dirname, '../scripts/codex-hooks-manage.js');
    const run = spawnSync(process.execPath,
      [driver, child, compatPath, codexHome, barrier, sources.A, sources.B, sources.C],
      { encoding: 'utf8', timeout: 180000 });
    assert.strictEqual(run.status, 0, run.stderr);
    const failed = JSON.parse(run.stdout).filter(result => result.code !== 0)
      .map(result => result.id + ' exit ' + result.code + ': ' +
        (result.err.split('\n').find(line => /^Error: |concurrently/.test(line)) || result.err.trim()));
    assert.deepStrictEqual(failed, [], 'every contender must succeed exclusively');
    const manifest = JSON.parse(fs.readFileSync(compat.pathsFor(codexHome).manifestFile, 'utf8'));
    assert(fs.existsSync(manifest.runtimeDir), 'final current runtime must exist');
    assert.strictEqual(compat.treeHash(manifest.runtimeDir), manifest.sourcePluginSha256);
    assert(manifest.previousRuntimeDir && fs.existsSync(manifest.previousRuntimeDir), 'previous runtime must exist');
    assert.strictEqual(compat.status({ codexHome }).healthy, true);
    assert(!fs.existsSync(lockDir), 'lock must be released');
    const leftovers = fs.readdirSync(path.dirname(lockDir)).filter(name => name !== 'compat-hooks');
    assert.deepStrictEqual(leftovers, [], 'no stale tombs or guards may remain');
    compat.uninstall({ codexHome });
  });

  const repo = path.join(root, 'repo');
  const source = path.join(repo, 'plugins', 'harness-everything');
  fs.cpSync(compat.SOURCE_PLUGIN_ROOT, source, { recursive: true });
  git(repo, ['init']);
  git(repo, ['add', '.']);
  git(repo, ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-m', 'fixture']);
  test('tracked plugin in ordinary checkout allows unrelated untracked files', () => {
    fs.writeFileSync(path.join(repo, 'unrelated.txt'), 'unrelated');
    compat.install({ codexHome: path.join(root, 'unrelated-home'), sourcePluginRoot: source });
  });
  test('packaged source inside unrelated dirty repository is allowed', () => {
    const packaged = path.join(repo, 'node_modules', 'harness', 'plugins', 'harness-everything');
    fs.cpSync(compat.SOURCE_PLUGIN_ROOT, packaged, { recursive: true });
    compat.install({ codexHome: path.join(root, 'packaged-home'), sourcePluginRoot: packaged });
  });
  test('ignored files inside plugin subtree are excluded from the runtime, not refused', () => {
    fs.writeFileSync(path.join(repo, '.gitignore'), '*.ignored\n.DS_Store\n');
    git(repo, ['add', '.gitignore']);
    git(repo, ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-m', 'ignore']);
    const codexHome = path.join(root, 'ignored-home');
    const baseline = compat.install({ codexHome, sourcePluginRoot: source });
    const ignored = [path.join(source, 'hooks', 'scripts', 'payload.ignored'), path.join(source, '.DS_Store')];
    for (const file of ignored) fs.writeFileSync(file, 'ignored content');
    try {
      const result = compat.install({ codexHome, sourcePluginRoot: source });
      assert.strictEqual(result.runtimeDir, baseline.runtimeDir, 'ignored files must not change the fingerprint');
      assert(!fs.existsSync(path.join(result.runtimeDir, 'hooks', 'scripts', 'payload.ignored')));
      assert(!fs.existsSync(path.join(result.runtimeDir, '.DS_Store')));
      assert.strictEqual(compat.status({ codexHome }).healthy, true);
    } finally {
      for (const file of ignored) fs.rmSync(file);
    }
  });
  test('clean ordinary checkout installs; dirty checkout refuses before writes; explicit opt-in works', () => {
    const codexHome = path.join(root, 'dirty-home');
    compat.install({ codexHome, sourcePluginRoot: source });
    fs.writeFileSync(path.join(source, 'unreleased.txt'), 'dirty');
    const before = fs.readFileSync(path.join(codexHome, 'hooks.json'));
    assert.throws(() => compat.install({ codexHome, sourcePluginRoot: source }), /unreleased|dirty/i);
    assert.deepStrictEqual(fs.readFileSync(path.join(codexHome, 'hooks.json')), before);
    compat.install({ codexHome, sourcePluginRoot: source, allowUnreleasedSource: true });
    fs.rmSync(path.join(source, 'unreleased.txt'));
  });
  test('linked worktree refuses even when clean; explicit opt-in works', () => {
    const linked = path.join(root, 'linked');
    git(repo, ['worktree', 'add', '-b', 'fixture-linked', linked]);
    const codexHome = path.join(root, 'linked-home');
    const sourcePluginRoot = path.join(linked, 'plugins', 'harness-everything');
    assert.throws(() => compat.install({ codexHome, sourcePluginRoot }), /unreleased|worktree/i);
    assert(!fs.existsSync(codexHome), 'source refusal must happen before writes');
    compat.install({ codexHome, sourcePluginRoot, allowUnreleasedSource: true });
    const packaged = path.join(linked, 'cache', 'harness');
    fs.cpSync(compat.SOURCE_PLUGIN_ROOT, packaged, { recursive: true });
    compat.install({ codexHome: path.join(root, 'linked-cache-home'), sourcePluginRoot: packaged });
  });
  test('CLI forwards explicit unreleased-source opt-in', () => {
    const codexHome = path.join(root, 'cli-home');
    const script = path.resolve(__dirname, '../scripts/codex-hooks-manage.js');
    const result = spawnSync(process.execPath, [script, 'install', '--codex-home', codexHome, '--allow-unreleased-source'], { encoding: 'utf8' });
    assert.strictEqual(result.status, 0, result.stderr);
  });
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
process.exitCode = failures ? 1 : 0;

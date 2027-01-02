'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { assertCompleteHostPackage } = require('../scripts/lib/host-package');

const root = path.resolve(__dirname, '..');

function fixture(t, custom = true) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-opencode-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const config = path.join(home, custom ? 'custom config' : '.config');
  const dir = path.join(config, 'opencode');
  const bundle = path.join(dir, 'harness-everything');
  const entry = path.join(dir, 'plugins', 'harness-enforcement.js');
  const env = { ...process.env, HOME: home, USERPROFILE: home, APPDATA: home, HARNESS_STATE_HOME: path.join(home, 'state') };
  delete env.HARNESS_WORKSPACE_ROOT;
  env.CODEX_HOME = path.join(home, '.codex');
  env.CLAUDE_CONFIG_DIR = path.join(home, '.claude');
  env.HARNESS_HOME = path.join(home, '.harness');
  env.HARNESS_STATE_HOME = path.join(home, '.harness', 'state');
  delete env.HARNESS_SYSTEM_ONE_MODE;
  delete env.HARNESS_PREDICTOR_MODE;
  if (custom) env.XDG_CONFIG_HOME = config;
  else delete env.XDG_CONFIG_HOME;
  const run = (verb, args = [], pkg = root) => spawnSync(process.execPath,
    [path.join(pkg, 'bin', 'cli.js'), verb, '--opencode', '--json', ...args], { cwd: home, env, encoding: 'utf8' });
  return { home, dir, bundle, entry, run };
}

function ok(result) {
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout);
}

function backupResidue(root) {
  const found = [];
  const visit = directory => {
    for (const name of fs.readdirSync(directory)) {
      const file = path.join(directory, name);
      if (name === '.harness-opencode-update' || name.endsWith('.bak')) found.push(file);
      if (fs.statSync(file).isDirectory()) visit(file);
    }
  };
  if (fs.existsSync(root)) visit(root);
  return found;
}

test('checkout: preview, install, V2 import and no-op update', async t => {
  const { dir, entry, bundle, run } = fixture(t);
  assert.equal(ok(run('install', ['--dry-run'])).action, 'install');
  assert.equal(fs.existsSync(dir), false);
  fs.mkdirSync(path.dirname(entry), { recursive: true });
  const own = path.join(path.dirname(entry), 'mine.js');
  fs.writeFileSync(own, 'mine');
  assert.equal(ok(run('install')).status, 'current');
  assertCompleteHostPackage(bundle);
  // Node 22.0 needs an explicit ESM package boundary for a .js fixture.
  fs.writeFileSync(path.join(path.dirname(entry), 'package.json'), JSON.stringify({ type: 'module' }));
  const plugin = await import(pathToFileURL(entry).href);
  assert.equal(plugin.default.id, 'harness.enforcement');
  assert.equal(typeof plugin.default.setup, 'function');
  const saved = [entry, bundle, dir].map(file => fs.statSync(file).mtimeMs);
  assert.equal(ok(run('update')).action, 'keep');
  assert.deepEqual([entry, bundle, dir].map(file => fs.statSync(file).mtimeMs), saved);
  assert.equal(fs.readFileSync(own, 'utf8'), 'mine');
  fs.writeFileSync(path.join(bundle, 'mine'), 'custom');
  assert.notEqual(run('update', ['--yes']).status, 0);
  assert.equal(fs.readFileSync(path.join(bundle, 'mine'), 'utf8'), 'custom');
});

test('update recovers each interrupted first-install publish point without leaving residue', t => {
  for (const phase of ['staged', 'bundle', 'marker', 'entry']) {
    const { dir, entry, bundle, run } = fixture(t);
    assert.equal(ok(run('install', ['--yes'])).status, 'current');
    const marker = path.join(dir, '.harness-opencode.json');
    const stage = path.join(path.dirname(dir), '.harness-opencode-update');
    fs.mkdirSync(stage);
    for (const file of [entry, bundle, marker]) {
      const staged = path.join(stage, path.basename(file));
      fs.cpSync(file, staged, { recursive: true });
      fs.rmSync(file, { recursive: true, force: true });
    }
    if (phase !== 'staged') {
      const published = phase === 'bundle' ? [bundle] : phase === 'marker' ? [bundle, marker] : [bundle, marker, entry];
      for (const file of published) {
        fs.renameSync(path.join(stage, path.basename(file)), file);
      }
    }
    const recovered = run('update', ['--yes']);
    assert.equal(recovered.status, 0, `${phase}: ${recovered.stdout}${recovered.stderr}`);
    assert.equal(JSON.parse(recovered.stdout).status, 'current');
    assertCompleteHostPackage(bundle);
    assert.equal(fs.existsSync(entry), true);
    assert.equal(fs.existsSync(marker), true);
    assert.equal(fs.existsSync(stage), false);
  }
});

test('a half-written stage never blocks: a healthy copy stays, and an older first installation is undone', t => {
  const { dir, entry, bundle, run } = fixture(t);
  assert.equal(ok(run('install', ['--yes'])).status, 'current');
  const marker = path.join(dir, '.harness-opencode.json');
  const stage = path.join(path.dirname(dir), '.harness-opencode-update');
  fs.mkdirSync(path.join(stage, path.basename(bundle)), { recursive: true });
  fs.writeFileSync(path.join(stage, path.basename(bundle), 'part'), 'half a copy');
  assert.equal(ok(run('update', ['--yes'])).status, 'current');
  assert.equal(fs.existsSync(stage), false);
  // Stopped after the bundle, by an older version: only its staged marker knows the hash.
  fs.appendFileSync(path.join(bundle, 'hooks', 'hooks.json'), '\n');
  const { treeHash } = require('../scripts/codex-hooks-manage');
  const saved = { ...JSON.parse(fs.readFileSync(marker, 'utf8')), version: '1.0.0', bundle: treeHash(bundle) };
  fs.mkdirSync(stage);
  fs.writeFileSync(path.join(stage, path.basename(marker)), JSON.stringify(saved) + '\n');
  fs.renameSync(entry, path.join(stage, path.basename(entry)));
  fs.rmSync(marker);
  assert.equal(ok(run('update', ['--yes'])).status, 'current');
  assertCompleteHostPackage(bundle);
  assert.equal(fs.existsSync(stage), false);
});

test('OpenCode recovery leaves a modified live file in place and names it exactly', t => {
  const { dir, entry, bundle, run } = fixture(t);
  assert.equal(ok(run('install', ['--yes'])).status, 'current');
  const marker = path.join(dir, '.harness-opencode.json');
  const stage = path.join(path.dirname(dir), '.harness-opencode-update');
  fs.mkdirSync(stage);
  for (const file of [entry, bundle, marker]) {
    fs.cpSync(file, path.join(stage, path.basename(file)), { recursive: true });
    fs.rmSync(file, { recursive: true, force: true });
  }
  fs.renameSync(path.join(stage, path.basename(bundle)), bundle);
  fs.appendFileSync(path.join(bundle, 'hooks', 'hooks.json'), '\n');
  const modified = fs.readFileSync(path.join(bundle, 'hooks', 'hooks.json'));
  const blocked = run('update', ['--yes']);
  assert.notEqual(blocked.status, 0);
  assert.match(blocked.stdout + blocked.stderr, /remove these exact files/i);
  assert.ok(JSON.parse(blocked.stdout).message.includes(bundle), blocked.stdout);
  assert.deepEqual(fs.readFileSync(path.join(bundle, 'hooks', 'hooks.json')), modified);
  assert.equal(fs.existsSync(stage), true);
});

test('npm layout: update requires consent and survives removal of the cache', t => {
  const { home, dir, entry, bundle, run } = fixture(t, false);
  const pkg = path.join(home, '_npx', 'pkg');
  for (const file of ['bin', 'scripts', 'package.json', 'opencode-plugin/index.mjs', 'v2', 'hooks/hooks.json', 'hooks/scripts/lib/command-name.js', 'hooks/scripts/lib/hash.js']) {
    fs.cpSync(path.join(root, file), path.join(pkg, file), { recursive: true });
  }
  const pkgPlugin = path.join(pkg, 'plugins', 'harness-everything');
  fs.mkdirSync(path.dirname(pkgPlugin), { recursive: true });
  require('node:child_process').execFileSync(process.execPath, [path.join(root, 'scripts', 'host-plugin-stage.js'), pkgPlugin]);
  assert.equal(ok(run('install', [], pkg)).action, 'install');
  const source = path.join(pkg, 'opencode-plugin', 'index.mjs');
  fs.appendFileSync(source, '\n// changed\n');
  assert.equal(ok(run('update', ['--dry-run'], pkg)).action, 'update');
  assert.notEqual(run('update', [], pkg).status, 0);
  assert.notDeepEqual(fs.readFileSync(entry), fs.readFileSync(source));
  assert.equal(ok(run('update', ['--yes'], pkg)).action, 'update');
  assert.deepEqual(fs.readFileSync(entry), fs.readFileSync(source));
  assert.deepEqual(backupResidue(dir), []);
  fs.rmSync(pkg, { recursive: true });
  assertCompleteHostPackage(bundle);
  assert.doesNotMatch(fs.readFileSync(entry, 'utf8'), /_npx/);
});

test('update recovers an interrupted legacy backup and leaves no backup residue', t => {
  const { dir, entry, bundle, run } = fixture(t);
  assert.equal(ok(run('install')).action, 'install');
  const marker = path.join(dir, '.harness-opencode.json');
  const saved = JSON.parse(fs.readFileSync(marker, 'utf8'));
  saved.version = '0.0.0';
  fs.appendFileSync(entry, '\n// previous verified version\n');
  saved.entry = require('../scripts/codex-hooks-manage').entryHash(fs.readFileSync(entry, 'base64'));
  saved.bundle = require('../scripts/codex-hooks-manage').treeHash(bundle);
  fs.writeFileSync(marker, JSON.stringify(saved) + '\n');

  const stale = path.join(dir, '.harness-opencode-update');
  fs.mkdirSync(stale);
  for (const file of [entry, bundle, marker]) fs.cpSync(file, path.join(stale, 'old-' + path.basename(file)), { recursive: true });
  fs.rmSync(entry);

  const preview = ok(run('update', ['--dry-run']));
  assert.equal(preview.status, 'preview');
  assert.deepEqual(preview.recovery, [{ path: stale, action: 'recover' }]);
  for (const target of [entry, bundle, marker, stale]) assert.ok(preview.changes.includes(target), target);

  const declined = run('update');
  assert.notEqual(declined.status, 0);
  assert.equal(fs.existsSync(entry), false);
  assert.equal(fs.existsSync(stale), true);

  const updated = ok(run('update', ['--yes']));
  assert.equal(updated.action, 'update');
  assertCompleteHostPackage(bundle);
  assert.equal(fs.existsSync(entry), true);
  assert.deepEqual(backupResidue(dir), []);
});

test('OpenCode refuses to overwrite an intact user-modified live install even with a backup', t => {
  const { dir, entry, bundle, run } = fixture(t);
  assert.equal(ok(run('install')).action, 'install');
  const marker = path.join(dir, '.harness-opencode.json');
  const stale = path.join(dir, '.harness-opencode-update');
  fs.mkdirSync(stale);
  for (const file of [entry, bundle, marker]) fs.cpSync(file, path.join(stale, 'old-' + path.basename(file)), { recursive: true });
  const modified = '/* user edit */\n';
  fs.writeFileSync(entry, modified);

  for (const extra of [['--dry-run'], [], ['--yes']]) {
    const blocked = run('update', extra);
    assert.notEqual(blocked.status, 0);
    assert.match(blocked.stdout + blocked.stderr, /Untracked, incomplete or modified OpenCode files/);
    assert.equal(fs.readFileSync(entry, 'utf8'), modified);
    assert.equal(fs.existsSync(stale), true);
    for (const file of [entry, bundle, marker]) {
      assert.equal(fs.existsSync(path.join(stale, 'old-' + path.basename(file))), true);
    }
  }
});

test('OpenCode refuses to overwrite user-modified live entry when marker is missing even with a valid backup', t => {
  const { dir, entry, bundle, run } = fixture(t);
  assert.equal(ok(run('install')).action, 'install');
  const marker = path.join(dir, '.harness-opencode.json');
  const stale = path.join(dir, '.harness-opencode-update');
  fs.mkdirSync(stale);
  for (const file of [entry, bundle, marker]) fs.cpSync(file, path.join(stale, 'old-' + path.basename(file)), { recursive: true });
  fs.rmSync(marker);
  const modified = '/* user edit without marker */\n';
  fs.writeFileSync(entry, modified);

  for (const extra of [['--dry-run'], [], ['--yes']]) {
    const blocked = run('update', extra);
    assert.notEqual(blocked.status, 0);
    assert.match(blocked.stdout + blocked.stderr, /Untracked, incomplete or modified OpenCode files/);
    assert.equal(fs.readFileSync(entry, 'utf8'), modified);
    assert.equal(fs.existsSync(marker), false);
    assert.equal(fs.existsSync(stale), true);
    for (const file of [entry, bundle, marker]) {
      assert.equal(fs.existsSync(path.join(stale, 'old-' + path.basename(file))), true);
    }
  }
});

test('OpenCode incomplete install with current backup lists all live targets and requires --yes', t => {
  const { dir, entry, bundle, run } = fixture(t);
  assert.equal(ok(run('install')).action, 'install');
  const marker = path.join(dir, '.harness-opencode.json');
  const stale = path.join(dir, '.harness-opencode-update');
  fs.mkdirSync(stale);
  for (const file of [entry, bundle, marker]) fs.cpSync(file, path.join(stale, 'old-' + path.basename(file)), { recursive: true });
  fs.rmSync(entry);

  const preview = ok(run('update', ['--dry-run']));
  assert.equal(preview.status, 'preview');
  assert.deepEqual(preview.recovery, [{ path: stale, action: 'recover' }]);
  for (const target of [entry, bundle, marker, stale]) assert.ok(preview.changes.includes(target), target);

  assert.notEqual(run('update').status, 0);
  assert.equal(fs.existsSync(entry), false);
  assert.equal(fs.existsSync(stale), true);

  const recovered = ok(run('update', ['--yes']));
  assert.equal(recovered.action, 'keep');
  for (const target of [entry, bundle, marker, stale]) assert.ok(recovered.changes.includes(target), target);
  assert.equal(fs.existsSync(entry), true);
  assert.equal(fs.existsSync(stale), false);
});

test('OpenCode healthy install warns and exits 0 when residue cleanup hits EPERM or EBUSY', t => {
  for (const code of ['EPERM', 'EBUSY']) {
    const { home, dir, entry, bundle, run } = fixture(t);
    assert.equal(ok(run('install')).action, 'install');
    const marker = path.join(dir, '.harness-opencode.json');
    const stale = path.join(dir, '.harness-opencode-update');
    fs.mkdirSync(stale);
    for (const file of [entry, bundle, marker]) fs.cpSync(file, path.join(stale, 'old-' + path.basename(file)), { recursive: true });

    const declined = run('update');
    assert.notEqual(declined.status, 0);
    assert.equal(fs.existsSync(stale), true);

    const preload = path.join(home, `lock-${code}.js`);
    fs.writeFileSync(preload, [
      "const fs = require('node:fs');",
      `const target = ${JSON.stringify(stale)};`,
      'const originalRmSync = fs.rmSync;',
      'fs.rmSync = (file, options) => {',
      '  if (file === target) {',
      `    const error = new Error('Simulated ${code}');`,
      `    error.code = '${code}';`,
      '    throw error;',
      '  }',
      '  return originalRmSync(file, options);',
      '};'
    ].join('\n'));
    const env = { ...process.env, HOME: home, USERPROFILE: home, APPDATA: home, HARNESS_STATE_HOME: path.join(home, 'state'),
      XDG_CONFIG_HOME: path.dirname(dir), CODEX_HOME: path.join(home, '.codex'), CLAUDE_CONFIG_DIR: path.join(home, '.claude'),
      HARNESS_HOME: path.join(home, '.harness') };
    delete env.HARNESS_WORKSPACE_ROOT;
    delete env.HARNESS_SYSTEM_ONE_MODE;
    delete env.HARNESS_PREDICTOR_MODE;
    const locked = spawnSync(process.execPath,
      ['--require', preload, path.join(root, 'scripts', 'update.js'), '--opencode', '--json', '--yes'],
      { cwd: home, env, encoding: 'utf8' });
    assert.equal(locked.status, 0, locked.stdout + locked.stderr);
    assert.equal(JSON.parse(locked.stdout).status, 'current');
    assert.ok(locked.stderr.includes('[warning]') && locked.stderr.includes(code), locked.stderr);
    assert.equal(fs.existsSync(stale), true);

    const retried = ok(run('update', ['--yes']));
    assert.equal(retried.action, 'keep');
    assert.equal(fs.existsSync(stale), false);
  }
});

test('OpenCode dry-run reports stale recovery residue without changing the live install', t => {
  const { dir, entry, bundle, run } = fixture(t);
  assert.equal(ok(run('install')).action, 'install');
  const marker = path.join(dir, '.harness-opencode.json');
  const stale = path.join(dir, '.harness-opencode-update');
  const before = {
    entry: fs.readFileSync(entry),
    marker: fs.readFileSync(marker),
    bundle: require('../scripts/codex-hooks-manage').treeHash(bundle)
  };
  fs.mkdirSync(stale);
  const oldEntry = Buffer.concat([before.entry, Buffer.from('\n// stale 1.33.0 entry\n')]);
  const oldMarker = JSON.parse(before.marker);
  oldMarker.version = '1.33.0';
  oldMarker.entry = require('../scripts/codex-hooks-manage').entryHash(oldEntry.toString('base64'));
  for (const [file, content] of [
    [entry, oldEntry],
    [bundle, null],
    [marker, Buffer.from(JSON.stringify(oldMarker) + '\n')]
  ]) {
    const backup = path.join(stale, 'old-' + path.basename(file));
    if (content) fs.writeFileSync(backup, content);
    else fs.cpSync(file, backup, { recursive: true });
  }

  const preview = ok(run('update', ['--dry-run']));
  assert.equal(preview.status, 'preview');
  assert.deepEqual(preview.recovery, [{ path: stale, action: 'cleanup' }]);
  assert.deepEqual(fs.readFileSync(entry), before.entry);
  assert.deepEqual(fs.readFileSync(marker), before.marker);
  assert.equal(require('../scripts/codex-hooks-manage').treeHash(bundle), before.bundle);
  assert.equal(fs.existsSync(stale), true);
});

test('verified OpenCode install only cleans residue, and failed recovery rolls back every restore', t => {
  const { dir, entry, bundle, run } = fixture(t);
  assert.equal(ok(run('install')).action, 'install');
  const marker = path.join(dir, '.harness-opencode.json');
  const stale = path.join(dir, '.harness-opencode-update');
  const previousEntry = fs.readFileSync(entry);
  const previousMarker = fs.readFileSync(marker);
  const { entryHash, treeHash } = require('../scripts/codex-hooks-manage');
  const previousBundle = treeHash(bundle);
  fs.mkdirSync(stale);
  const oldEntry = Buffer.concat([previousEntry, Buffer.from('\n// stale 1.33.0 entry\n')]);
  const oldMarker = JSON.parse(previousMarker);
  oldMarker.version = '1.33.0';
  oldMarker.entry = entryHash(oldEntry.toString('base64'));
  for (const [file, content] of [[entry, oldEntry], [bundle, null], [marker, Buffer.from(JSON.stringify(oldMarker) + '\n')]]) {
    const backup = path.join(stale, 'old-' + path.basename(file));
    if (content) fs.writeFileSync(backup, content);
    else fs.cpSync(file, backup, { recursive: true });
  }

  const cleaned = ok(run('update', ['--yes']));
  assert.equal(cleaned.action, 'keep');
  assert.deepEqual(fs.readFileSync(entry), previousEntry);
  assert.deepEqual(fs.readFileSync(marker), previousMarker);
  assert.equal(treeHash(bundle), previousBundle);
  assert.equal(fs.existsSync(stale), false);

  fs.mkdirSync(stale);
  for (const file of [entry, bundle, marker]) fs.cpSync(file, path.join(stale, 'old-' + path.basename(file)), { recursive: true });
  fs.rmSync(entry);
  const updaterPath = require.resolve('../scripts/lib/update-opencode');
  const priorConfig = process.env.XDG_CONFIG_HOME;
  const originalRenameSync = fs.renameSync;
  process.env.XDG_CONFIG_HOME = path.dirname(dir);
  delete require.cache[updaterPath];
  const updater = require(updaterPath);
  let failedRestore = false;
  fs.renameSync = (source, destination) => {
    if (!failedRestore && source === path.join(stale, 'old-.harness-opencode.json')) {
      failedRestore = true;
      throw new Error('Simulated OpenCode recovery failure');
    }
    return originalRenameSync(source, destination);
  };
  try {
    assert.throws(() => updater.update(['--yes'], {}), /Simulated OpenCode recovery failure/);
  } finally {
    fs.renameSync = originalRenameSync;
    if (priorConfig === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = priorConfig;
    delete require.cache[updaterPath];
  }
  assert.equal(failedRestore, true);
  assert.equal(fs.existsSync(entry), false);
  assert.equal(treeHash(bundle), previousBundle);
  assert.deepEqual(fs.readFileSync(marker), previousMarker);
  assert.equal(fs.existsSync(stale), true);
  for (const file of [entry, bundle, marker]) assert.equal(fs.existsSync(path.join(stale, 'old-' + path.basename(file))), true);
});

test('OpenCode swap failure restores the previous installation', t => {
  const { dir, entry, bundle, run } = fixture(t);
  assert.equal(ok(run('install')).action, 'install');
  const marker = path.join(dir, '.harness-opencode.json');
  const saved = JSON.parse(fs.readFileSync(marker, 'utf8'));
  saved.version = '0.0.0';
  fs.appendFileSync(entry, '\n// previous verified version\n');
  saved.entry = require('../scripts/codex-hooks-manage').entryHash(fs.readFileSync(entry, 'base64'));
  saved.bundle = require('../scripts/codex-hooks-manage').treeHash(bundle);
  fs.writeFileSync(marker, JSON.stringify(saved) + '\n');
  const previousEntry = fs.readFileSync(entry);
  const previousMarker = fs.readFileSync(marker);
  const { treeHash } = require('../scripts/codex-hooks-manage');
  const previousBundle = treeHash(bundle);
  const updaterPath = require.resolve('../scripts/lib/update-opencode');
  const priorConfig = process.env.XDG_CONFIG_HOME;
  const originalRenameSync = fs.renameSync;
  let failedPublish = false;
  process.env.XDG_CONFIG_HOME = path.dirname(dir);
  delete require.cache[updaterPath];
  const updater = require(updaterPath);
  fs.renameSync = (source, destination) => {
    if (!failedPublish && path.basename(source) === path.basename(entry) && destination === entry) {
      failedPublish = true;
      throw new Error('Simulated OpenCode publish failure');
    }
    return originalRenameSync(source, destination);
  };
  try {
    assert.throws(() => updater.update(['--yes'], {}), /Simulated OpenCode publish failure/);
  } finally {
    fs.renameSync = originalRenameSync;
    if (priorConfig === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = priorConfig;
    delete require.cache[updaterPath];
  }
  assert.equal(failedPublish, true);
  assert.deepEqual(fs.readFileSync(entry), previousEntry);
  assert.deepEqual(fs.readFileSync(marker), previousMarker);
  assert.equal(treeHash(bundle), previousBundle);
  assert.deepEqual(backupResidue(dir), []);
});

test('foreign or project plugin blocks installation without changing user files', t => {
  const { home, dir, entry, run } = fixture(t);
  fs.mkdirSync(path.dirname(entry), { recursive: true });
  fs.writeFileSync(entry, 'mine');
  assert.notEqual(run('install', ['--yes']).status, 0);
  assert.equal(fs.readFileSync(entry, 'utf8'), 'mine');
  fs.unlinkSync(entry);
  const local = path.join(home, '.opencode', 'plugins', 'harness-enforcement.js');
  fs.mkdirSync(path.dirname(local), { recursive: true });
  fs.writeFileSync(local, 'project');
  assert.notEqual(run('update', ['--yes']).status, 0);
  assert.equal(fs.readFileSync(local, 'utf8'), 'project');
  assert.equal(fs.existsSync(entry), false);
  assert.deepEqual(fs.readdirSync(dir), ['plugins']);
});

test('a marker that somebody changed is never removed by the recovery', t => {
  const { dir, entry, run } = fixture(t);
  assert.equal(ok(run('install', ['--yes'])).status, 'current');
  const marker = path.join(dir, '.harness-opencode.json');
  const stage = path.join(path.dirname(dir), '.harness-opencode-update');
  fs.mkdirSync(stage);
  fs.renameSync(entry, path.join(stage, path.basename(entry)));
  const mine = JSON.stringify({ ...JSON.parse(fs.readFileSync(marker, 'utf8')), note: 'mine' });
  fs.writeFileSync(marker, mine);
  const blocked = run('update', ['--yes']);
  assert.notEqual(blocked.status, 0);
  assert.ok((blocked.stdout + blocked.stderr).includes(path.basename(marker)));
  assert.equal(fs.readFileSync(marker, 'utf8'), mine);
});

test('a finding that has nothing to do with the update is shown and does not fail it (#833, #835)', t => {
  const { home, run } = fixture(t);
  fs.mkdirSync(path.join(home, '.harness', 'experiences'), { recursive: true });
  fs.writeFileSync(path.join(home, '.harness', 'experiences', 'a.json'), JSON.stringify({ id: 'a', status: 'active' }));
  const result = run('install', ['--yes']);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(JSON.parse(result.stdout).doctor, /^WARN experiences-not-delivered/m);
  // Broken hooks still count.
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'), JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', id: 'stop:verification-remind', command: `node "${path.join(home, 'gone', 'hooks', 'scripts', 'verification-remind.js').replace(/\\/g, '/')}"` }] }] } }));
  const broken = run('update', ['--yes']);
  assert.equal(broken.status, 1, broken.stdout);
  assert.match(JSON.parse(broken.stdout).doctor, /^WARN missing-hook-files/m);
});

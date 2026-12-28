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

test('npm layout: update requires consent and survives removal of the cache', t => {
  const { home, entry, bundle, run } = fixture(t, false);
  const pkg = path.join(home, '_npx', 'pkg');
  for (const file of ['bin', 'scripts', 'package.json', 'opencode-plugin/index.mjs', 'plugins/harness-everything', 'v2', 'hooks/hooks.json', 'hooks/scripts/lib/command-name.js']) {
    fs.cpSync(path.join(root, file), path.join(pkg, file), { recursive: true });
  }
  assert.equal(ok(run('install', [], pkg)).action, 'install');
  const source = path.join(pkg, 'opencode-plugin', 'index.mjs');
  fs.appendFileSync(source, '\n// changed\n');
  assert.equal(ok(run('update', ['--dry-run'], pkg)).action, 'update');
  assert.notEqual(run('update', [], pkg).status, 0);
  assert.notDeepEqual(fs.readFileSync(entry), fs.readFileSync(source));
  assert.equal(ok(run('update', ['--yes'], pkg)).action, 'update');
  assert.deepEqual(fs.readFileSync(entry), fs.readFileSync(source));
  fs.rmSync(pkg, { recursive: true });
  assertCompleteHostPackage(bundle);
  assert.doesNotMatch(fs.readFileSync(entry, 'utf8'), /_npx/);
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

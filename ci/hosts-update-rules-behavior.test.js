'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { version } = require('../package.json');
const cli = path.resolve(__dirname, '../bin/cli.js');

function fixture(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rules-update-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const cwd = path.join(home, 'project');
  fs.mkdirSync(path.join(cwd, '.git'), { recursive: true });
  const env = {
    HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home,
    VSCODE_USER_PROMPTS_FOLDER: path.join(home, 'prompts'),
    HARNESS_WORKSPACE_ROOT: cwd, HARNESS_STATE_HOME: path.join(home, 'state'),
    TMPDIR: home, TEMP: home, TMP: home, PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec
  };
  // Keep git on PATH for source inventory checks, but never probe real host CLIs.
  const windows = process.platform === 'win32';
  for (const name of ['claude', 'codex', 'agy']) {
    fs.writeFileSync(path.join(home, name + (windows ? '.cmd' : '')),
      windows ? '@exit /b 1\r\n' : '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  }
  env.PATH = home + path.delimiter + env.PATH;
  function run(...args) {
    const extra = typeof args.at(-1) === 'object' ? args.pop() : {};
    return spawnSync(process.execPath, [cli, ...args], { cwd, env: { ...env, ...extra }, encoding: 'utf8' });
  }
  function ok(...args) {
    const result = run(...args);
    assert.equal(result.status, 0, result.stderr + result.stdout);
    return result.stdout;
  }
  function update(...args) {
    return JSON.parse(ok('update', '--json', ...args));
  }
  return { home, cwd, run, ok, update };
}

test('discover existing rules and preserve the chosen skill subset on repeat', t => {
  const { home, cwd, ok, update } = fixture(t);
  for (const host of ['codex', 'cursor', 'copilot', 'continue', 'hermes']) {
    for (const scope of host === 'codex' ? ['--local'] : ['--local', '--global']) {
      ok('install', '--' + host, '--copy', '--skill', 'tdd', '-y', ...(scope === '--global' ? [scope] : []));
      const result = update('--' + host, scope);
      assert.equal(result.status, 'current');
      assert.equal(result.changes.length, 0);
    }
  }
  const detected = update('--dry-run');
  assert.deepEqual(detected.installs.map(item => item.host), ['codex', 'cursor', 'copilot', 'continue', 'hermes']);
  assert.deepEqual(update().changes, []);
  const file = path.join(home, '.agents/harness-everything/manifest.json');
  const time = fs.statSync(file).mtimeMs;
  const local = path.join(cwd, '.cursor/harness-everything/manifest.json');
  const data = JSON.parse(fs.readFileSync(local));
  data.version = '1.0.0';
  fs.writeFileSync(local, JSON.stringify(data));
  const before = fs.readFileSync(local);
  assert.equal(update('--cursor', '--dry-run').status, 'preview');
  assert.deepEqual(fs.readFileSync(local), before);
  assert.equal(update('--cursor').status, 'current');
  assert.equal(JSON.parse(fs.readFileSync(local)).version, version);
  assert.equal(fs.statSync(file).mtimeMs, time);
  const updated = fs.statSync(local).mtimeMs;
  assert.deepEqual(update('--cursor').changes, []);
  assert.equal(fs.statSync(local).mtimeMs, updated);
});

test('Codex project guidance updates only a shipped block and reports a changed block', t => {
  const { cwd, ok, run, update } = fixture(t);
  ok('install', '--codex', '--local', '--no-skills', '-y');
  const file = path.join(cwd, 'AGENTS.md');
  const current = fs.readFileSync(file, 'utf8');
  const guidance = require('../scripts/lib/advisory-text').advisoryInstructions.trim();
  const previous = guidance.replace(/^1\. MUST route .*$/m,
    '1. MUST route before broad mutation; run `npx harness-everything next "<Brief summary of user\'s prompt>"` when terminal execution is available and no equivalent routing state was injected.');
  const before = '# Team rules\r\nKeep this line.\r\n';
  const after = '\r\nKeep this too.\r\n';
  fs.writeFileSync(file, before + previous.replace(/\n/g, '\r\n') + after);
  const stale = run('verify-install', '--root', cwd);
  assert.notEqual(stale.status, 0);
  assert.match(stale.stdout + stale.stderr, /STALE guidance: AGENTS\.md/);
  const preview = update('--codex', '--local', '--dry-run');
  assert.equal(preview.status, 'preview');
  assert.deepEqual(preview.changes, [file]);
  ok('update', '--codex', '--local', '--yes');
  const updated = fs.readFileSync(file, 'utf8');
  assert.equal(updated.slice(0, before.length), before);
  assert.equal(updated.slice(-after.length), after);
  assert.ok(updated.includes(guidance.replace(/\n/g, '\r\n')));

  fs.writeFileSync(file, before + previous.replace(/\n/g, '\r\n') + after);
  ok('install', '--codex', '--local', '--no-skills', '-y');
  const reinstalled = fs.readFileSync(file, 'utf8');
  assert.equal(reinstalled.slice(0, before.length), before);
  assert.equal(reinstalled.slice(-after.length), after);
  assert.ok(reinstalled.includes(guidance.replace(/\n/g, '\r\n')));

  fs.writeFileSync(file, reinstalled.replace('MUST route before broad mutation', 'my changed rule'));
  const changed = run('update', '--codex', '--local', '--yes');
  assert.notEqual(changed.status, 0);
  assert.match(changed.stdout + changed.stderr, /Review modified guidance/);
  assert.match(fs.readFileSync(file, 'utf8'), /my changed rule/);
  assert.match(run('verify-install', '--root', cwd).stderr, /NOTE AGENTS\.md/);
  ok('verify-install', '--root', cwd);
});

test('shared skills and unrelated user rules do not identify a host', t => {
  const { home, ok, run } = fixture(t);
  ok('install', '--cursor', '--global', '--skill', 'tdd', '-y');
  assert.notEqual(run('update', '--copilot').status, 0);
  assert.equal(fs.existsSync(path.join(home, 'prompts')), false);
  assert.notEqual(run('update', '--hermes').status, 0);
  assert.equal(fs.existsSync(path.join(home, '.hermes')), false);
});

test('a changed rule blocks the update and missing skills can be repaired', t => {
  const { cwd, run, ok, update } = fixture(t);
  ok('install', '--continue', '--skill', 'tdd', '--copy', '-y');
  const rule = path.join(cwd, '.continue/rules/harness.md');
  const original = fs.readFileSync(rule, 'utf8');
  const changed = original.replace('MUST route', 'my rules');
  fs.writeFileSync(rule, changed);
  const dir = path.join(cwd, '.continue/skills/tdd');
  fs.rmSync(dir, { recursive: true });
  assert.notEqual(run('update', '--continue', '--yes').status, 0);
  assert.equal(fs.readFileSync(rule, 'utf8'), changed);
  assert.equal(fs.existsSync(dir), false);
  fs.writeFileSync(rule, original);
  assert.equal(update('--continue').status, 'current');
  ok('verify-install');
  assert.deepEqual(update('--continue').changes, []);
});

test('changing installed bytes requires consent and keeps the prior tree', t => {
  const { cwd, ok, run, update } = fixture(t);
  ok('install', '--cursor', '--copy', '--skill', 'tdd', '-y');
  const dir = path.join(cwd, '.cursor/skills/tdd');
  const file = path.join(dir, 'SKILL.md');
  fs.appendFileSync(file, '\ncustom\n');
  const before = fs.readFileSync(file);
  assert.notEqual(run('update', '--cursor').status, 0);
  assert.deepEqual(fs.readFileSync(file), before);
  const result = update('--cursor', '--yes');
  assert.equal(result.status, 'current');
  assert.deepEqual(fs.readFileSync(path.join(result.backups[0], 'SKILL.md')), before);
  ok('verify-install');
  assert.deepEqual(update('--cursor').changes, []);
});

test('one update repairs a shared canonical skill once across hosts', t => {
  const { cwd, ok, update } = fixture(t);
  ok('install', '--cursor', '--continue', '--skill', 'tdd', '-y');
  const shared = path.join(cwd, '.agents/skills/tdd/SKILL.md');
  if (!fs.existsSync(shared)) return; // The installer fell back to independent copies.
  fs.appendFileSync(shared, '\ncustom\n');
  const before = fs.readFileSync(shared);
  const result = update('--yes');
  const backups = result.installs.flatMap(item => item.backups);
  assert.equal(backups.length, 1);
  assert.deepEqual(fs.readFileSync(path.join(backups[0], 'SKILL.md')), before);
  ok('verify-install');
  assert.deepEqual(update().changes, []);
});

test('a CLI without plugin queries does not hide installed rules', t => {
  const { home, ok, update } = fixture(t);
  ok('install', '--cursor', '--copy', '--skill', 'tdd', '-y');
  const windows = process.platform === 'win32';
  fs.writeFileSync(path.join(home, windows ? 'codex.cmd' : 'codex'),
    windows ? '@if "%1"=="--version" exit /b 0\r\n@exit /b 1\r\n' :
      '#!/bin/sh\n[ "$1" = --version ]\n', { mode: 0o755 });
  assert.equal(update('--dry-run').host, 'cursor');
  assert.equal(update().status, 'current');
});

test('discovery accepts a home reached through a parent alias', t => {
  const { home, ok, run } = fixture(t);
  ok('install', '--cursor', '--global', '--copy', '--skill', 'tdd', '-y');
  const alias = path.join(home, 'alias');
  try {
    fs.symlinkSync(path.dirname(home), alias, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    if (error.code === 'EPERM') return;
    throw error;
  }
  const viaAlias = path.join(alias, path.basename(home));
  const result = run('update', '--dry-run', '--json', {
    HOME: viaAlias, USERPROFILE: viaAlias, APPDATA: viaAlias, VSCODE_USER_PROMPTS_FOLDER: undefined
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(JSON.parse(result.stdout).host, 'cursor');
});

test('a linked rule directory cannot redirect an update', t => {
  const { cwd, home, ok, run } = fixture(t);
  ok('install', '--continue', '--copy', '--skill', 'tdd', '-y');
  const rules = path.join(cwd, '.continue/rules');
  const outside = path.join(home, 'user-rules');
  fs.renameSync(rules, outside);
  try {
    fs.symlinkSync(outside, rules, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    if (error.code === 'EPERM') return;
    throw error;
  }
  const file = path.join(outside, 'harness.md');
  const before = fs.readFileSync(file);
  const result = run('update', '--continue', '--yes');
  assert.notEqual(result.status, 0);
  assert.match(result.stdout + result.stderr, /linked path/);
  assert.deepEqual(fs.readFileSync(file), before);
});

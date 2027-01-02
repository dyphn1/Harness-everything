'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync, spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const id = 'harness-everything@harness-everything';
const version = require('../package.json').version;
const registration = require('../hooks/hooks.json');
const { referencedScripts } = require('../scripts/lib/host-package');
const legacy = { type: 'command', command: 'node "/old/skills/harness-everything/scripts/tier-router.js"' };
const custom = { type: 'command', command: 'echo mine' };

function fixture(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-update-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const cwd = path.join(home, 'project');
  const bin = path.join(home, 'bin');
  const file = path.join(cwd, '.claude', 'settings.json');
  const installPath = path.join(home, 'plugin');
  const state = path.join(home, 'plugin.json');
  const calls = path.join(home, 'calls');
  for (const dir of [bin, path.dirname(file), path.join(home, '.claude'), path.join(installPath, '.claude-plugin'), path.join(installPath, 'hooks', 'scripts')]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const manifest = { name: 'harness-everything', version };
  const plugin = { id, version, scope: 'user', enabled: true, projectEnabled: false, installPath };
  const scripts = referencedScripts(registration).map(file => path.join(installPath, file));
  fs.writeFileSync(path.join(installPath, '.claude-plugin', 'plugin.json'), JSON.stringify(manifest));
  const hooks = path.join(installPath, 'hooks', 'hooks.json');
  fs.writeFileSync(hooks, JSON.stringify(registration));
  for (const script of scripts) {
    fs.mkdirSync(path.dirname(script), { recursive: true });
    fs.writeFileSync(script, '');
  }
  fs.writeFileSync(calls, '');
  const mock = path.join(bin, 'mock.js');
  fs.writeFileSync(mock, [
    "const fs = require('fs');",
    'const args = process.argv.slice(2).join(" ");',
    'const { CALLS, PLUGIN, FILE, FAIL, CHANGE } = process.env;',
    'const STATE = process.env.STATE + (args.includes(" --marketplace ") || args.startsWith("plugin add ") ? ".codex" : "");',
    'if (args === "--version") console.log("2.1.358");',
    'else if (args.startsWith("plugin list --marketplace")) console.log(JSON.stringify({plugins:JSON.parse(fs.readFileSync(STATE, "utf8"))}));',
    'else if (args === "plugin list --json") console.log(fs.readFileSync(STATE, "utf8"));',
    'else if (args === "plugin marketplace list --json") console.log(JSON.stringify([{name:"harness-everything"}]));',
    'else {',
    '  fs.appendFileSync(CALLS, args + "\\n");',
    '  if (/^plugin marketplace (update|upgrade) /.test(args)) process.exit(0);',
    '  if (args.startsWith("plugin add ")) { fs.writeFileSync(STATE, JSON.stringify([JSON.parse(PLUGIN)])); process.exit(0); }',
    '  if (!/^plugin (install|update) .* --scope user/.test(args) || FAIL) process.exit(1);',
    '  if (CHANGE) fs.appendFileSync(FILE, " ");',
    '  fs.writeFileSync(STATE, JSON.stringify([JSON.parse(PLUGIN)]));',
    '}'
  ].join('\n'));
  const shim = path.join(bin, process.platform === 'win32' ? 'claude.cmd' : 'claude');
  const command = process.platform === 'win32'
    ? '@"' + process.execPath + '" "' + mock + '" %*\r\n'
    : '#!/bin/sh\nexec "' + process.execPath + '" "' + mock + '" "$@"\n';
  fs.writeFileSync(shim, command, { mode: 0o755 });
  for (const host of ['agy', 'codex']) {
    fs.copyFileSync(shim, path.join(bin, path.basename(shim).replace('claude', host)));
  }
  const env = {
    HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, CODEX_HOME: path.join(home, '.codex'),
    CLAUDE_CONFIG_DIR: path.join(home, '.claude'), XDG_CONFIG_HOME: path.join(home, '.config'),
    HARNESS_HOME: path.join(home, '.harness'), HARNESS_STATE_HOME: path.join(home, '.harness', 'state'),
    PATH: bin, SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec,
    CALLS: calls, FILE: file, STATE: state, PLUGIN: JSON.stringify(plugin)
  };
  delete env.HARNESS_SYSTEM_ONE_MODE;
  delete env.HARNESS_PREDICTOR_MODE;
  const run = (args = [], extra = {}, cli = path.join(root, 'bin', 'cli.js'), commandArgs = ['update', '--json']) =>
    spawnSync(process.execPath, [cli, ...commandArgs, ...args], { cwd, env: { ...env, ...extra }, encoding: 'utf8' });
  const set = entries => fs.writeFileSync(state, JSON.stringify(entries));
  set([]);
  fs.writeFileSync(state + '.codex', '[]');
  const settings = { hooks: { UserPromptSubmit: [{ hooks: [legacy] }] } };
  fs.writeFileSync(file, JSON.stringify(settings));
  return { home, file, hooks, script: scripts[0], plugin, set, run, shim, calls: () => fs.readFileSync(calls, 'utf8') };
}

test('preview and declined migration leave both plugin and settings alone', t => {
  const { file, run, calls } = fixture(t);
  const before = fs.readFileSync(file, 'utf8');
  const preview = run(['--dry-run']);
  assert.equal(preview.status, 0, preview.stdout + preview.stderr);
  assert.deepEqual(JSON.parse(preview.stdout).changes[0].commands, [legacy.command]);
  assert.notEqual(run().status, 0);
  assert.equal(calls(), '');
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('migrate only Harness commands after activation, then leave the second run untouched', t => {
  const { home, file, run, calls } = fixture(t);
  const foreignScript = path.join(home, 'harness-everything', 'scripts', 'tier-router.js');
  fs.mkdirSync(path.dirname(foreignScript), { recursive: true });
  fs.writeFileSync(foreignScript, '');
  const foreign = { id: 'foreign', hooks: [{ type: 'command', command: 'node "' + foreignScript + '"' }] };
  const mixed = { matcher: 'mine', hooks: [legacy, custom] };
  const tagged = { id: 'harness:pre:router', hooks: [legacy, custom], matcher: 'Bash' };
  const groups = [mixed, { hooks: [legacy] }, tagged, tagged, foreign];
  const config = { theme: 'dark', hooks: { UserPromptSubmit: groups } };
  fs.writeFileSync(file, JSON.stringify(config, null, 2).replace(/\n/g, '\r\n') + '\r\n');
  const local = path.join(home, '.claude', 'settings.local.json');
  fs.writeFileSync(local, JSON.stringify({ hooks: { UserPromptSubmit: [{ hooks: [legacy] }] } }));
  const result = run(['--yes']);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.equal(JSON.parse(result.stdout).status, 'current');
  const verified = run([], {}, undefined, ['verify-install', '--global']);
  assert.equal(verified.status, 0, verified.stdout + verified.stderr);
  assert.match(verified.stdout, new RegExp(`claude user plugin \\(${version}\\)`, 'i'));
  assert.match(JSON.parse(result.stdout).doctor, /missing-hook-files/);
  assert.match(calls(), /plugin install .* --scope user/);
  const content = fs.readFileSync(file, 'utf8');
  assert.match(content, /\r\n$/);
  assert.deepEqual(JSON.parse(content).hooks.UserPromptSubmit, [
    { matcher: 'mine', hooks: [custom] }, { matcher: 'Bash', hooks: [custom] },
    { matcher: 'Bash', hooks: [custom] }, foreign
  ]);
  assert.deepEqual(JSON.parse(fs.readFileSync(local)), {});
  const before = [calls(), fs.statSync(file).mtimeMs, fs.statSync(local).mtimeMs];
  assert.equal(run().status, 0);
  assert.deepEqual([calls(), fs.statSync(file).mtimeMs, fs.statSync(local).mtimeMs], before);
});

test('failed sync, disabled plugin, missing CLI and changed settings stop cleanup', t => {
  const { file, run, plugin, set, shim, calls } = fixture(t);
  const before = fs.readFileSync(file, 'utf8');
  assert.notEqual(run(['--yes'], { FAIL: '1' }).status, 0);
  set([{ ...plugin, enabled: false }]);
  assert.notEqual(run(['--yes']).status, 0);
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(before), enabledPlugins: { [id]: false } }));
  set([plugin]);
  assert.notEqual(run(['--yes']).status, 0);
  fs.writeFileSync(file, before);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  set([]);
  assert.notEqual(run(['--yes'], { CHANGE: '1' }).status, 0);
  assert.equal(fs.readFileSync(file, 'utf8'), before + ' ');
  fs.unlinkSync(shim);
  const previous = calls();
  assert.notEqual(run(['--yes']).status, 0);
  assert.equal(calls(), previous);
  assert.equal(fs.readFileSync(file, 'utf8'), before + ' ');
});

test('invalid settings and incomplete installations cannot authorize removal', t => {
  const { file, run, set, plugin, script, hooks, calls } = fixture(t);
  for (const invalid of ['{', '{"theme":"dark","the\\u006de":"light"}']) {
    fs.writeFileSync(file, invalid);
    assert.notEqual(run(['--yes']).status, 0);
    assert.equal(fs.readFileSync(file, 'utf8'), invalid);
  }
  assert.equal(calls(), '');
  const before = JSON.stringify({ hooks: { UserPromptSubmit: [{ hooks: [legacy] }] } });
  fs.writeFileSync(file, before);
  fs.linkSync(file, file + '.linked');
  assert.notEqual(run(['--yes']).status, 0);
  assert.equal(calls(), '');
  fs.unlinkSync(file + '.linked');
  set([plugin]);
  const { UserPromptSubmit } = registration.hooks;
  fs.writeFileSync(hooks, JSON.stringify({ hooks: { UserPromptSubmit } }));
  assert.notEqual(run(['--yes']).status, 0);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  fs.writeFileSync(hooks, JSON.stringify(registration));
  fs.unlinkSync(script);
  assert.notEqual(run(['--yes']).status, 0);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('a clean update from an npm cache remains usable after the cache disappears', t => {
  const { home, file, run, calls } = fixture(t);
  fs.unlinkSync(file);
  const cache = path.join(home, '_npx', 'abc', 'node_modules', 'harness-everything');
  fs.mkdirSync(cache, { recursive: true });
  for (const entry of ['package.json', 'bin', 'scripts', 'v2', 'hooks/hooks.json', 'hooks/scripts/lib/command-name.js', 'hooks/scripts/lib/hash.js']) {
    fs.cpSync(path.join(root, entry), path.join(cache, entry), { recursive: true });
  }
  const result = run([], {}, path.join(cache, 'bin', 'cli.js'), ['install', '--claude', '--json']);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(JSON.parse(result.stdout).status, 'current');
  const before = calls();
  assert.match(before, /plugin install .* --scope user/);
  assert.doesNotMatch(before, /_npx/);
  fs.rmSync(cache, { recursive: true });
  assert.equal(run().status, 0);
  assert.equal(calls(), before);
  assert.equal(fs.existsSync(file), false);
});

test('explicit plugin hosts fail closed without the host CLI and do not write project settings', t => {
  const { run, file, calls, shim } = fixture(t);
  const before = fs.readFileSync(file, 'utf8');
  for (const host of ['claude', 'codex', 'agy']) {
    fs.unlinkSync(shim.replace(/claude(?=\.cmd$|$)/, host));
  }
  for (const host of ['claude', 'codex', 'agy']) {
    const result = run(['--' + host], {}, undefined, ['install']);
    assert.notEqual(result.status, 0);
    assert.match(result.stdout + result.stderr, new RegExp(host, 'i'));
  }
  assert.equal(calls(), '');
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('install --codex passes on what Codex said when it cannot list plugins', t => {
  const { run, shim: claude } = fixture(t);
  const shim = path.join(path.dirname(claude), path.basename(claude).replace('claude', 'codex'));
  const mock = path.join(path.dirname(claude), 'broken-codex.js');
  fs.writeFileSync(mock, 'if (process.argv[2] === "--version") console.log("0.180.0"); else { console.error("Error: failed to resolve CODEX_HOME"); process.exit(1); }');
  fs.writeFileSync(shim, process.platform === 'win32' ? '@"' + process.execPath + '" "' + mock + '" %*\r\n'
    : '#!/bin/sh\nexec "' + process.execPath + '" "' + mock + '" "$@"\n', { mode: 0o755 });
  const result = run(['--codex', '--yes'], {}, undefined, ['install']);
  assert.equal(result.status, 1);
  assert.match(result.stdout + result.stderr, /failed to resolve CODEX_HOME.*Start codex once/s);
  // Also when only the plain list works.
  fs.appendFileSync(mock, '\n');
  fs.writeFileSync(mock, fs.readFileSync(mock, 'utf8').replace('else {', 'else if (!process.argv.includes("--json")) console.log("plugins"); else {'));
  const plain = run(['--codex', '--yes'], {}, undefined, ['install']);
  assert.match(plain.stdout + plain.stderr, /failed to resolve CODEX_HOME/);
});

test('mixed preview validates host selection before running any installer', t => {
  const { run, calls } = fixture(t);
  const preview = run(['--claude', '--dry-run'], {}, undefined, ['install']);
  assert.equal(preview.status, 0, preview.stdout + preview.stderr);
  assert.match(preview.stdout, /preview/);
  for (const args of [ ['--claude','--cursor','-y'], ['--claude','--unknown']]) {
    assert.notEqual(run(args, {}, undefined, ['install']).status, 0);
  }
  assert.equal(calls(), '');
});

test('install explains missing host CLIs in plain text, and keeps JSON when requested', t => {
  for (const host of ['claude', 'codex', 'agy']) {
    const { home, run } = fixture(t);
    fs.unlinkSync(path.join(home, 'bin', process.platform === 'win32' ? `${host}.cmd` : host));
    const result = run([`--${host}`, '--yes'], {}, undefined, ['install']);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stderr, /CLI was not found/i);
    assert.match(result.stderr, new RegExp(`${host} --version`));
    assert.doesNotMatch(result.stdout + result.stderr, /^\s*\{/);
    const json = run([`--${host}`, '--yes', '--json'], {}, undefined, ['install']);
    assert.equal(json.status, 1, json.stdout + json.stderr);
    assert.equal(JSON.parse(json.stderr.trim()).host, host);
  }
});

test('Codex uses the reported plugin source and ends with trust guidance', t => {
  const { run, home, plugin, calls, file } = fixture(t);
  fs.unlinkSync(file);
  const source = path.join(home, 'source');
  execFileSync(process.execPath, [path.join(root, 'scripts', 'host-plugin-stage.js'), source]);
  const env = { PLUGIN: JSON.stringify({ ...plugin, source: { source: 'local', path: source } }) };
  const result = run(['--codex'], env, undefined, ['install']);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /\/hooks/);
  const before = calls();
  assert.match(before, /plugin add/);
  const repeat = run(['--host', 'codex'], env);
  assert.equal(repeat.status, 0);
  assert.equal(JSON.parse(repeat.stdout).status, 'current');
  assert.equal(calls(), before);
  const verified = run([], {}, undefined, ['verify-install', '--global']);
  assert.equal(verified.status, 0, verified.stdout + verified.stderr);
  assert.match(verified.stdout, new RegExp(`codex user plugin \\(${version}\\)`, 'i'));
});

test('Antigravity installs a user copy and skips a healthy second run', t => {
  const { run, home, file } = fixture(t);
  fs.unlinkSync(file);
  const target = path.join(home, '.gemini', 'config', 'plugins', 'harness-everything');
  assert.equal(run(['--agy', '--dry-run'], {}, undefined, ['install']).status, 0);
  assert.equal(fs.existsSync(target), false);
  const result = run(['--agy'], {}, undefined, ['install']);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const before = fs.statSync(target).mtimeMs;
  assert.equal(run(['--host', 'agy']).status, 0);
  assert.equal(fs.statSync(target).mtimeMs, before);
  const verified = run([], {}, undefined, ['verify-install', '--global']);
  assert.equal(verified.status, 0, verified.stdout + verified.stderr);
  assert.match(verified.stdout, new RegExp(`agy user plugin \\(${version}\\)`, 'i'));
});

test('Antigravity update removes versioned backups and retries cleanup when already current', t => {
  const { run, home, file } = fixture(t);
  fs.unlinkSync(file);
  const target = path.join(home, '.gemini', 'config', 'plugins', 'harness-everything');
  assert.equal(run(['--agy', '--yes'], {}, undefined, ['install']).status, 0);
  for (const manifest of ['plugin.json', '.codex-plugin/plugin.json', '.antigravity-plugin/plugin.json']) {
    const file = path.join(target, manifest);
    const installed = JSON.parse(fs.readFileSync(file, 'utf8'));
    installed.version = '1.33.0';
    fs.writeFileSync(file, JSON.stringify(installed));
  }
  const staleBackup = `${target}.1.33.0.20261229094810.bak`;
  fs.cpSync(target, staleBackup, { recursive: true });
  const unrelated = `${target}.1.33.0.20261229094811.bak`;
  fs.mkdirSync(unrelated);
  fs.writeFileSync(path.join(unrelated, 'user-data'), 'keep');

  const preview = run(['--host', 'agy', '--dry-run']);
  assert.equal(preview.status, 0, preview.stdout + preview.stderr);
  assert.ok(JSON.parse(preview.stdout).changes.includes(staleBackup));
  assert.ok(!JSON.parse(preview.stdout).changes.includes(unrelated));

  const updated = run(['--host', 'agy', '--yes']);
  assert.equal(updated.status, 0, updated.stdout + updated.stderr);
  assert.equal(JSON.parse(updated.stdout).status, 'current');
  assert.equal(fs.existsSync(staleBackup), false);
  assert.equal(fs.readFileSync(path.join(unrelated, 'user-data'), 'utf8'), 'keep');

  fs.cpSync(target, staleBackup, { recursive: true });
  const retryPreview = run(['--host', 'agy', '--dry-run']);
  assert.equal(retryPreview.status, 0, retryPreview.stdout + retryPreview.stderr);
  assert.equal(JSON.parse(retryPreview.stdout).action, 'keep');
  assert.ok(JSON.parse(retryPreview.stdout).changes.includes(staleBackup));
  const declinedRetry = run(['--host', 'agy']);
  assert.notEqual(declinedRetry.status, 0);
  assert.equal(fs.existsSync(staleBackup), true);
  const retry = run(['--host', 'agy', '--yes']);
  assert.equal(retry.status, 0, retry.stdout + retry.stderr);
  assert.equal(JSON.parse(retry.stdout).status, 'current');
  assert.equal(fs.existsSync(staleBackup), false);
  assert.equal(fs.readFileSync(path.join(unrelated, 'user-data'), 'utf8'), 'keep');
});

test('Antigravity retries partial backup deletion recorded in pending ledger and requires --yes', t => {
  const { run, home, file } = fixture(t);
  fs.unlinkSync(file);
  const target = path.join(home, '.gemini', 'config', 'plugins', 'harness-everything');
  const ledger = path.join(home, '.gemini', 'config', '.harness-agy-cleanup-pending.json');
  assert.equal(run(['--agy', '--yes'], {}, undefined, ['install']).status, 0);

  const partialBackup = `${target}.1.33.0.20261229094820.bak`;
  fs.cpSync(target, partialBackup, { recursive: true });
  const unrelated = `${target}.1.33.0.20261229094821.bak`;
  fs.mkdirSync(unrelated);
  fs.writeFileSync(path.join(unrelated, 'user-data'), 'keep');

  const preload = path.join(home, 'partial-lock.js');
  fs.writeFileSync(preload, [
    "const fs = require('node:fs');",
    "const path = require('node:path');",
    `const target = ${JSON.stringify(partialBackup)};`,
    'const originalRmSync = fs.rmSync;',
    'fs.rmSync = (file, options) => {',
    '  if (file === target) {',
    "    for (const rel of ['plugin.json', '.antigravity-plugin', '.codex-plugin']) {",
    '      originalRmSync(path.join(file, rel), { recursive: true, force: true });',
    '    }',
    "    const error = new Error('Simulated Windows file lock on v2/lib/probes.js');",
    "    error.code = 'EPERM';",
    '    throw error;',
    '  }',
    '  return originalRmSync(file, options);',
    '};'
  ].join('\n'));
  const env = {
    HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, CODEX_HOME: path.join(home, '.codex'),
    CLAUDE_CONFIG_DIR: path.join(home, '.claude'), XDG_CONFIG_HOME: path.join(home, '.config'),
    HARNESS_HOME: path.join(home, '.harness'), HARNESS_STATE_HOME: path.join(home, '.harness', 'state'),
    PATH: path.join(home, 'bin'), SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec
  };
  delete env.HARNESS_SYSTEM_ONE_MODE;
  delete env.HARNESS_PREDICTOR_MODE;
  const first = spawnSync(process.execPath,
    ['--require', preload, path.join(root, 'scripts', 'update.js'), '--json', '--host', 'agy', '--yes'],
    { cwd: home, env, encoding: 'utf8' });
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.match(first.stderr, /EPERM/);
  assert.equal(fs.existsSync(partialBackup), true);
  assert.equal(fs.existsSync(path.join(partialBackup, 'plugin.json')), false);
  assert.equal(fs.existsSync(path.join(partialBackup, 'v2', 'lib', 'probes.js')), true);
  const partialStat = fs.statSync(partialBackup, { bigint: true });
  assert.deepEqual(JSON.parse(fs.readFileSync(ledger, 'utf8')), [
    { path: path.resolve(partialBackup), deviceId: partialStat.dev.toString(), fileId: partialStat.ino.toString() }
  ]);

  const preview = run(['--host', 'agy', '--dry-run']);
  assert.equal(preview.status, 0, preview.stdout + preview.stderr);
  assert.equal(JSON.parse(preview.stdout).action, 'keep');
  assert.ok(JSON.parse(preview.stdout).changes.includes(partialBackup));
  assert.ok(!JSON.parse(preview.stdout).changes.includes(unrelated));

  const declined = run(['--host', 'agy']);
  assert.notEqual(declined.status, 0);
  assert.equal(fs.existsSync(partialBackup), true);
  assert.equal(fs.readFileSync(path.join(unrelated, 'user-data'), 'utf8'), 'keep');

  const retried = run(['--host', 'agy', '--yes']);
  assert.equal(retried.status, 0, retried.stdout + retried.stderr);
  assert.equal(JSON.parse(retried.stdout).status, 'current');
  assert.equal(fs.existsSync(partialBackup), false);
  assert.equal(fs.existsSync(ledger), false);
  assert.equal(fs.readFileSync(path.join(unrelated, 'user-data'), 'utf8'), 'keep');
});

test('automatic update discovers only installed hosts and previews all before any writes', t => {
  const { run, file, calls, home } = fixture(t);
  const before = fs.readFileSync(file);
  const installed = path.join(home, '.gemini', 'config', 'plugins', 'harness-everything');
  fs.mkdirSync(installed, { recursive: true });
  assert.notEqual(run(['--yes']).status, 0);
  assert.deepEqual(fs.readFileSync(file), before);
  assert.equal(calls(), '');
  fs.rmdirSync(installed);
  fs.unlinkSync(file);
  assert.notEqual(run().status, 0);
  assert.equal(calls(), '');
});

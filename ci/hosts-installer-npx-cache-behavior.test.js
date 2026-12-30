'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const repoRoot = path.resolve(__dirname, '..');
const { isNpxCachePath } = require('../scripts/lib/claude-hooks');

const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-npx-cache-')));
test.after(() => fs.rmSync(temp, { recursive: true, force: true }));

function copyPackageSubset(dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of ['package.json', '.claude-plugin', 'bin', 'scripts', 'hooks', 'skills', 'references', 'v2']) {
    const src = path.join(repoRoot, entry);
    if (!fs.existsSync(src)) continue;
    fs.cpSync(src, path.join(dest, entry), {
      recursive: true,
      filter: p => !/[\\/](?:node_modules|__pycache__|\.git)(?:[\\/]|$)/.test(p),
    });
  }
}

function makeEnv(home) {
  return {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    APPDATA: path.join(home, 'AppData', 'Roaming'),
    VSCODE_USER_PROMPTS_FOLDER: path.join(home, 'vscode-prompts'),
  };
}

function runCli(pkgRoot, cwd, home, args) {
  return spawnSync(process.execPath, [path.join(pkgRoot, 'bin', 'cli.js'), ...args], {
    cwd,
    env: makeEnv(home),
    encoding: 'utf8',
  });
}

function extractHookScripts(settings) {
  const scripts = [];
  for (const groups of Object.values(settings.hooks || {})) {
    for (const group of Array.isArray(groups) ? groups : []) {
      for (const hook of group.hooks || []) {
        const match = /^node\s+"([^"]+)"/.exec(hook.command || '');
        if (match) scripts.push(match[1]);
      }
    }
  }
  return scripts;
}

// The advice is the last thing on the screen, and its commands can be copied as they are.
function assertWarnsLast(stdout, projectCommand) {
  const cmd = process.platform === 'win32' ? '.cmd' : '';
  const warning = stdout.slice(stdout.indexOf('\nWARN ')).trim().split('\n').map(line => line.trim());
  assert.match(warning[0], /^WARN Claude Code hooks were NOT installed/);
  assert.ok(warning.includes(`npx${cmd} harness-everything update`), stdout);
  assert.ok(warning.includes(`npm${cmd} install -g harness-everything`), stdout);
  assert.equal(warning.at(-1), projectCommand);
}

const npxPkg = path.join(temp, '_npx', 'abc', 'node_modules', 'harness-everything');
const plainPkg = path.join(temp, 'plain', 'node_modules', 'harness-everything');
copyPackageSubset(npxPkg);
copyPackageSubset(plainPkg);

test('isNpxCachePath matches Windows and POSIX _npx paths and rejects near misses', () => {
  assert.equal(typeof isNpxCachePath, 'function');

  for (const hit of [
    'C:\\Users\\alice\\AppData\\Local\\npm-cache\\_npx\\abc123\\node_modules\\harness-everything',
    'C:\\_npx\\foo.js',
    '_npx\\abc',
    '/home/alice/.npm/_npx/abc123/node_modules/harness-everything',
    '/tmp/_npx/foo.js',
    '_npx/abc',
    '/tmp/_npx',
    'C:\\cache/_npx/abc\\script.js',
  ]) {
    assert.equal(isNpxCachePath(hit), true, `expected match for ${hit}`);
  }

  for (const miss of [
    'C:\\Users\\alice\\my_npx\\abc\\harness-everything',
    'C:\\Users\\alice\\_npx-old\\abc\\harness-everything',
    'C:\\Users\\alice\\_npxx\\abc\\harness-everything',
    '/home/alice/my_npx/abc/harness-everything',
    '/home/alice/_npx-old/abc/harness-everything',
    '/home/alice/_npxx/abc/harness-everything',
    '/home/alice/_npx.js',
    '',
    null,
    undefined,
  ]) {
    assert.equal(isNpxCachePath(miss), false, `expected non-match for ${String(miss)}`);
  }
});

test('install --claude -y from _npx skips hooks in project scope and installs skills', () => {
  const ws = path.join(temp, 'ws-project');
  const home = path.join(temp, 'home-project');
  fs.mkdirSync(path.join(ws, '.git'), { recursive: true });
  fs.mkdirSync(home, { recursive: true });

  const res = runCli(npxPkg, ws, home, ['install', '--claude', '--local', '-y']);
  assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
  assert.equal(fs.existsSync(path.join(ws, '.claude', 'settings.json')), false, 'must not create project settings.json');
  assertWarnsLast(res.stdout, 'harness install --claude --local');
  assert.doesNotMatch(res.stdout, /shows a Harness Status block/);
  assert.equal(fs.existsSync(path.join(ws, '.claude', 'skills', 'harness-everything', 'SKILL.md')), true);
  assert.equal(fs.existsSync(path.join(ws, '.claude', 'skills', 'tdd', 'SKILL.md')), true);
});

test('install --claude --global -y from _npx skips hooks in home scope and installs skills', () => {
  const ws = path.join(temp, 'ws-global');
  const home = path.join(temp, 'home-global');
  fs.mkdirSync(ws, { recursive: true });
  fs.mkdirSync(home, { recursive: true });

  const res = runCli(npxPkg, ws, home, ['install', '--claude', '--global', '-y']);
  assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
  assert.equal(fs.existsSync(path.join(home, '.claude', 'settings.json')), false, 'must not create global settings.json');
  assertWarnsLast(res.stdout, 'harness install --claude --global');
  assert.doesNotMatch(res.stdout, /shows a Harness Status block/);
  assert.equal(fs.existsSync(path.join(home, '.claude', 'skills', 'harness-everything', 'SKILL.md')), true);
  assert.equal(fs.existsSync(path.join(home, '.claude', 'skills', 'tdd', 'SKILL.md')), true);
});

test('install --claude -y from _npx leaves existing settings.json byte-identical in project and global scopes', () => {
  const existingContent =
    '{\r\n' +
    '    "hooks": {\r\n' +
    '        "PreToolUse": [\r\n' +
    '            {\r\n' +
    '                "matcher": "Bash",\r\n' +
    '                "hooks": [{ "type": "command", "command": "node /user/hook.js" }]\r\n' +
    '            },\r\n' +
    '            {\r\n' +
    '                "id": "harness:pre:action-gate",\r\n' +
    '                "hooks": [{ "type": "command", "command": "node \\"/old/_npx/abc/node_modules/harness-everything/hooks/scripts/action-gate.js\\"" }]\r\n' +
    '            }\r\n' +
    '        ]\r\n' +
    '    }\r\n' +
    '}\r\n';

  const ws = path.join(temp, 'ws-existing');
  const home = path.join(temp, 'home-existing');
  fs.mkdirSync(path.join(ws, '.git'), { recursive: true });
  fs.mkdirSync(path.join(ws, '.claude'), { recursive: true });
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });

  const projectSettings = path.join(ws, '.claude', 'settings.json');
  const globalSettings = path.join(home, '.claude', 'settings.json');
  fs.writeFileSync(projectSettings, existingContent, 'utf8');
  fs.writeFileSync(globalSettings, existingContent, 'utf8');

  const localRes = runCli(npxPkg, ws, home, ['install', '--claude', '--local', '-y']);
  assert.equal(localRes.status, 0, `${localRes.stdout}\n${localRes.stderr}`);
  assert.equal(fs.readFileSync(projectSettings, 'utf8'), existingContent, 'project settings.json must stay byte-identical');
  assert.equal(fs.existsSync(path.join(ws, '.claude', 'skills', 'harness-everything', 'SKILL.md')), true);

  const globalRes = runCli(npxPkg, ws, home, ['install', '--claude', '--global', '-y']);
  assert.equal(globalRes.status, 0, `${globalRes.stdout}\n${globalRes.stderr}`);
  assert.equal(fs.readFileSync(globalSettings, 'utf8'), existingContent, 'global settings.json must stay byte-identical');
  assert.equal(fs.existsSync(path.join(home, '.claude', 'skills', 'harness-everything', 'SKILL.md')), true);
});

test('install --claude -y outside _npx writes hooks and every hook script path exists', () => {
  const ws = path.join(temp, 'ws-plain');
  const home = path.join(temp, 'home-plain');
  fs.mkdirSync(path.join(ws, '.git'), { recursive: true });
  fs.mkdirSync(home, { recursive: true });

  const res = runCli(plainPkg, ws, home, ['install', '--claude', '--local', '-y']);
  assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
  const settingsPath = path.join(ws, '.claude', 'settings.json');
  assert.equal(fs.existsSync(settingsPath), true, 'settings.json must be created outside _npx');
  const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
  const scripts = extractHookScripts(settings);
  assert.ok(scripts.length > 0, 'expected Claude hooks to be written');
  for (const script of scripts) {
    assert.equal(fs.existsSync(script), true, `missing hook script: ${script}`);
  }
  assert.match(res.stdout, /shows a Harness Status block/);
  assert.doesNotMatch(res.stdout, /WARN Claude Code hooks/);
});

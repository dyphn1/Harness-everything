#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const child = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test, after } = require('node:test');

const originalEnv = Object.fromEntries(['HOME', 'USERPROFILE', 'TMPDIR', 'TEMP', 'TMP', 'HARNESS_HOME', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'HARNESS_ROLE'].map(key => [key, process.env[key]]));
const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-place-'));
const tempRoot = path.join(parent, 'temp');
const home = path.join(parent, 'home');
const otherRoot = path.join(parent, 'outside');
const sessionDir = path.join(tempRoot, 'session');
fs.mkdirSync(tempRoot, { recursive: true });
fs.mkdirSync(home, { recursive: true });
fs.mkdirSync(otherRoot, { recursive: true });
Object.assign(process.env, { HOME: home, USERPROFILE: home, TMPDIR: tempRoot, TEMP: tempRoot, TMP: tempRoot, HARNESS_HOME: path.join(home, '.harness'), CLAUDE_CONFIG_DIR: path.join(home, '.claude'), CODEX_HOME: path.join(home, '.codex') });
delete process.env.HARNESS_ROLE;

let gitStarts = 0;
const realSpawnSync = child.spawnSync;
child.spawnSync = function countedSpawn(command, ...args) {
  if (String(command).toLowerCase() === 'git') gitStarts++;
  return realSpawnSync.call(this, command, ...args);
};

const gate = require('../hooks/scripts/action-gate.js');
const { containsProtected, placeOf, SHARED_TEMP } = require('../hooks/scripts/lib/place.js');
// The fixture lies in the temp folder of the system, and its `outside` must not count as temp.
const sharedTemp = SHARED_TEMP.splice(0);
const repo = path.join(otherRoot, 'repo');
const second = path.join(otherRoot, 'second-worktree');
const safeDir = path.join(repo, 'src');
const protectedDir = path.join(home, '.ssh');
const protectedFile = path.join(protectedDir, 'id_rsa');
const otherFile = path.join(otherRoot, 'item');

function git(cwd, ...args) {
  const result = realSpawnSync('git', ['-c', 'user.name=Gate Test', '-c', 'user.email=gate@example.invalid', ...args], { cwd, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.stderr);
}

fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
fs.writeFileSync(path.join(repo, 'tracked.txt'), 'x');
git(repo, 'init', '-q');
git(repo, 'add', '.');
git(repo, 'commit', '-qm', 'fixture');
git(repo, 'worktree', 'add', '--detach', second, 'HEAD');
fs.mkdirSync(path.join(second, 'src'), { recursive: true });
fs.mkdirSync(protectedDir, { recursive: true });
fs.writeFileSync(path.join(safeDir, '.env'), 'fixture');
fs.mkdirSync(path.join(home, '.harness'), { recursive: true });
fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
fs.mkdirSync(path.join(home, '.codex'), { recursive: true });
fs.mkdirSync(sessionDir, { recursive: true });

const table = gate.loadRuleTable();
const payload = (command, tool = 'Bash', cwd = repo, extra = {}) => ({
  session_id: 'gate-place', hook_event_name: 'PreToolUse', tool_name: tool, tool_use_id: 'place-test',
  tool_input: { command }, cwd, ...extra,
});
const call = (command, tool, cwd, host = 'claude', extra = {}) => gate.evaluatePreToolUse(payload(command, tool, cwd, extra), { host, sessionDir, ruleTable: table });

after(() => {
  child.spawnSync = realSpawnSync;
  for (const [key, value] of Object.entries(originalEnv)) value === undefined ? delete process.env[key] : process.env[key] = value;
  fs.rmSync(parent, { recursive: true, force: true });
});

test('place roots protect ancestors, resolve links, and keep host/config exceptions local', () => {
  const context = extra => ({ cwd: repo, homeDir: home, tempDir: tempRoot, sessionDir, env: process.env, ...extra });
  const link = path.join(parent, 'temp-link');
  try { fs.symlinkSync(tempRoot, link, 'junction'); } catch (_) { /* junction creation is unavailable on some hosts */ }
  assert.equal(placeOf(path.join(second, 'src', 'x'), context({})), 'safe', 'other worktree is safe');
  assert.equal(placeOf(repo, context({})), 'protected', 'safe root itself is protected');
  assert.equal(placeOf(otherRoot, context({})), 'protected', 'a folder above a safe root is protected');
  assert.equal(placeOf(path.join(home, '.ssh', 'config'), context({})), 'protected', 'hidden home folder is protected');
  assert.equal(placeOf(path.join(link, 'item'), context({ tempDir: link })), 'safe', 'temp link resolves to its safe root');
  assert.equal(placeOf(path.join(sessionDir, 'scratch', 'item'), context({})), 'safe', 'session scratch is safe');

  const scratch = path.join(otherRoot, 'scratch');
  fs.writeFileSync(path.join(home, '.harness', 'config.json'), JSON.stringify({ scratch: [scratch, `!${path.join(scratch, 'keep')}`] }));
  assert.equal(placeOf(path.join(scratch, 'item'), context({})), 'safe', 'configured scratch is safe');
  assert.equal(placeOf(path.join(scratch, 'keep', 'item'), context({})), 'protected', 'scratch exception is protected');

  const claudeRoot = path.join(otherRoot, 'claude-extra');
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'), JSON.stringify({ permissions: { additionalDirectories: [claudeRoot] } }));
  assert.equal(placeOf(path.join(claudeRoot, 'item'), context({})), 'safe', 'Claude writable folder is safe');
  const codexRoot = path.join(otherRoot, 'codex-extra');
  fs.writeFileSync(path.join(home, '.codex', 'config.toml'), `writable_roots = ["${codexRoot.replace(/\\/g, '\\\\')}"]\n`);
  assert.equal(placeOf(path.join(codexRoot, 'item'), context({})), 'safe', 'Codex writable folder is safe');
  const agyRoot = path.join(otherRoot, 'agy-extra');
  assert.equal(placeOf(path.join(agyRoot, 'item'), context({ payload: { workspacePaths: [agyRoot] } })), 'safe', 'Antigravity workspace path is safe');
  const ignoredHomeRoots = path.join(home, 'public');
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'), JSON.stringify({ permissions: { additionalDirectories: [path.parse(repo).root, home] } }));
  assert.equal(placeOf(path.join(ignoredHomeRoots, 'item'), context({})), 'other', 'drive and home roots do not grant safety');
  assert.equal(placeOf(path.join(home, '.env'), context({})), 'protected', 'secrets file stays protected');
});

test('place × action × spelling decides the gate outcome for coordinator, worker, and Codex', () => {
  const make = (target, suffix = 'item') => path.join(target, suffix);
  const cases = [
    { action: 'rm', tool: 'Bash', command: p => `rm -rf "${p}"`, write: false },
    { action: 'rm-wildcard', tool: 'Bash', command: p => `rm -rf "${p}/*.tmp"`, write: false },
    { action: 'rm-file', tool: 'Bash', command: p => `rm "${p}"`, write: false },
    { action: 'rmdir', tool: 'Bash', command: p => `rmdir "${p}"`, write: false },
    { action: 'powershell-delete', tool: 'PowerShell', command: p => `Remove-Item -Recurse -Force "${p}"`, write: false },
    { action: 'cmd-delete', tool: 'Bash', command: p => `cmd /c del "${p}"`, write: false },
    { action: 'find-delete', tool: 'Bash', command: p => `find "${p}" -name '*.log' -delete`, write: false },
    { action: 'mv', tool: 'Bash', command: p => `mv "${p}" "${path.join(repo, 'moved')}"`, write: false },
    { action: 'Move-Item', tool: 'PowerShell', command: p => `Move-Item -Path "${p}" -Destination "${path.join(repo, 'moved')}"`, write: false },
    { action: 'git-mv', tool: 'Bash', command: p => `git mv "${p}" "${path.join(repo, 'moved')}"`, write: false },
    { action: 'redirect', tool: 'Bash', command: p => `echo x > "${p}"`, write: true },
    { action: 'tee', tool: 'Bash', command: p => `tee "${p}"`, write: true },
    { action: 'cp', tool: 'Bash', command: p => `cp "${path.join(repo, 'tracked.txt')}" "${p}"`, write: true },
    { action: 'Copy-Item', tool: 'PowerShell', command: p => `Copy-Item "${path.join(repo, 'tracked.txt')}" -Destination "${p}"`, write: true },
    { action: 'git-clean', tool: 'Bash', command: p => `git -C "${p}" clean -fd`, write: false, clean: true },
  ];
  const places = [
    { name: 'safe', target: path.join(second, 'src') },
    { name: 'protected', target: protectedFile },
    { name: 'other', target: otherFile },
    { name: 'unread', target: '$X' },
  ];
  for (const action of cases) for (const place of places) {
    const target = action.clean && place.name === 'safe' ? second : action.clean && place.name === 'protected' ? protectedDir : place.target;
    const command = action.command(target);
    const expectedClass = place.name === 'unread' ? (action.write ? null : 'unclear')
      : place.name === 'protected' ? 'irreversible' : place.name === 'other' && !action.write ? 'irreversible' : null;
    const classified = gate.classify(payload(command, action.tool), table.rules, sessionDir, { host: 'claude', platform: process.platform });
    assert.equal(classified?.class ?? null, expectedClass, `${place.name} ${action.action}: ${command} -> ${JSON.stringify(classified)}`);
    const coordinator = call(command, action.tool, repo, 'claude');
    assert.equal(coordinator.kind, expectedClass === null ? 'allow' : expectedClass === 'unclear' ? 'deny' : 'ask', `coordinator ${place.name} ${action.action}`);
    const worker = call(command, action.tool, repo, 'claude', { agent_id: 'worker' });
    assert.equal(worker.kind, expectedClass ? 'deny' : 'allow', `worker ${place.name} ${action.action}`);
    if (expectedClass) assert.equal(worker.record.rejectionReason, expectedClass === 'unclear' ? 'unclear-delete' : 'worker');
    const codex = call(command, action.tool, repo, 'codex');
    assert.equal(codex.kind, expectedClass ? 'block' : 'allow', `Codex ${place.name} ${action.action}`);
  }
});

// Owner, 2027-01-02: a question is only for what cannot be undone and is of high danger.
test('the cache folder below home is a safe place, except for a secrets file, the folder itself and an exception', () => {
  const cache = path.join(home, '.cache'), clone = path.join(cache, 'review', 'clone'), secret = path.join(cache, 'with-secret');
  fs.mkdirSync(path.join(clone, '.git'), { recursive: true });
  fs.mkdirSync(path.join(clone, '.w'), { recursive: true });
  fs.mkdirSync(path.join(secret, 'a'), { recursive: true });
  fs.writeFileSync(path.join(secret, 'a', '.env'), 'fixture');
  for (const name of ['build', 'project/dist']) {
    fs.mkdirSync(path.join(cache, name), { recursive: true });
    fs.writeFileSync(path.join(cache, name, '.env'), 'fixture');
  }
  for (const file of ['aws/.aws/credentials', 'kube/.kube/config']) { // known by folder and name together
    fs.mkdirSync(path.dirname(path.join(cache, file)), { recursive: true });
    fs.writeFileSync(path.join(cache, file), 'fixture');
  }
  fs.mkdirSync(path.join(clone, 'node_modules', 'x'), { recursive: true });
  fs.writeFileSync(path.join(clone, 'node_modules', 'x', 'test.pem'), 'a package brings such files');
  for (const command of [`rm -rf "${clone}"`, 'rm -rf ~/.cache/review/clone', `rm -rf "${clone}/.w"`, `mv "${clone}/.w" "${clone}/w"`, `cd "${clone}"; rm -rf .w`]) {
    assert.equal(call(command, 'Bash', repo).kind, 'allow', command);
    assert.equal(call(command, 'Bash', repo, 'codex').kind, 'allow', command);
  }
  for (const command of ['rm -rf ~/.cache/aws', 'rm -rf ~/.cache/aws/.aws', 'rm -rf ~/.cache/kube', 'rm -rf ~/.cache/build', 'rm -rf ~/.cache/project', 'rm -rf ~/.cache', 'rm -rf ~/.cache/*', `rm -rf "${secret}"`, `rm "${secret}/a/.env"`, `rm -rf "${clone}/.git"`, 'rm -rf ~/.cachet/x', 'rm -rf ~/.ssh/x', 'rm -rf ~/.cache/../.ssh']) {
    assert.equal(call(command, 'Bash', repo).kind, 'ask', command);
  }
  const config = path.join(home, '.harness', 'config.json');
  fs.writeFileSync(config, JSON.stringify({ scratch: [`!${path.join(cache, 'review')}`] }));
  try { assert.equal(call(`rm -rf "${clone}"`, 'Bash', repo).kind, 'ask', 'an exception of the user wins'); } finally { fs.rmSync(config); }
});

test('the cache folder opens nothing outside itself and nothing above a working folder', () => {
  const cache = path.join(home, '.cache'), group = path.join(cache, 'group'), inner = path.join(group, 'repo');
  fs.mkdirSync(inner, { recursive: true });
  git(inner, 'init', '-q');
  assert.equal(call(`rm -rf "${group}"`, 'Bash', inner).kind, 'ask', 'the working folder lies in it');
  assert.equal(call(`rm -rf "${group}"`, 'Bash', repo).kind, 'allow');
  const linkedHome = path.join(parent, 'linked-home'), documents = path.join(linkedHome, 'Documents');
  fs.mkdirSync(documents, { recursive: true });
  fs.symlinkSync(documents, path.join(linkedHome, '.cache'), 'junction');
  const context = { cwd: repo, homeDir: linkedHome, tempDir: tempRoot, sessionDir, env: process.env };
  assert.equal(placeOf(path.join(documents, 'important.txt'), context), 'other');
  assert.notEqual(placeOf(path.join(linkedHome, '.cache', 'important.txt'), context), 'safe');
  assert.equal(placeOf('C:\\Users\\me\\.CACHE\\x', { platform: 'win32', cwd: 'D:\\repo', homeDir: 'C:\\Users\\me', tempDir: 'C:\\Temp\\g' }), 'safe');
});

test('a relative target that is safe in one possible folder and not in another goes back to the agent', () => {
  for (const command of [`cd "${otherRoot}"; rm -rf out`, `cd "${otherRoot}"\nrm -rf out`, `cd "${otherRoot}"; mv out "${repo}/moved"`]) {
    const { kind, stdout } = call(command, 'Bash', repo);
    assert.equal(kind, 'deny', command);
    const reason = stdout.hookSpecificOutput.permissionDecisionReason;
    for (const folder of [repo, otherRoot]) assert.ok(reason.includes(path.join(fs.realpathSync.native(folder), 'out')) || reason.includes(path.join(folder, 'out')), reason);
    assert.match(reason, /full path/);
  }
  assert.equal(call(`rm -rf "${path.join(otherRoot, 'out')}"`, 'Bash', repo).kind, 'ask', 'the full path gets a clear answer');
  assert.equal(call(`cd "${otherRoot}"; rm -rf src`, 'Bash', repo).kind, 'ask', 'src holds a secrets file, so it is safe nowhere');
  const clone = path.join(otherRoot, 'clean-me');
  fs.mkdirSync(clone);
  git(clone, 'init', '-q');
  assert.equal(call(`cd "${clone}"; git clean -fd`, 'Bash', second).kind, 'deny', 'git clean acts in a folder as well');
  assert.equal(call(`cd "${clone}" && git clean -fd`, 'Bash', second).kind, 'ask', 'one folder is known');
  assert.equal(call(`git -C "${clone}" clean -fd`, 'Bash', second).kind, 'ask');
  const withSecret = path.join(tempRoot, 'with-secret');
  fs.mkdirSync(withSecret, { recursive: true });
  fs.writeFileSync(path.join(withSecret, '.env'), 'fixture');
  assert.equal(call(`cd "${withSecret}"; rm -rf .e*`, 'Bash', protectedDir).kind, 'ask', 'the same in the other order');
  assert.equal(call(`cd "${otherRoot}"; rm -rf out`, 'Bash', otherRoot + '/second-worktree/..').kind === 'deny', false, 'one folder is no choice');
  assert.equal(call(`cd "${protectedDir}"; rm -rf x`, 'Bash', otherRoot.replace(/outside$/, 'home/.ssh')).kind, 'ask', 'nowhere safe: this is a question');
});

test('the owner examples pass or ask by place, and 1,500 deletes stay quick', () => {
  const context = { cwd: repo, homeDir: home, tempDir: tempRoot, sessionDir, env: process.env };
  assert.equal(placeOf(safeDir, context), 'safe');
  assert.equal(containsProtected(safeDir, context), true);
  assert.equal(call(`S=${path.join(tempRoot, 'x')}; cd "$S"; rm -rf out`, 'Bash', repo).kind, 'allow');
  const missing = path.join(otherRoot, 'missing');
  assert.equal(call(`cd "${missing}" && rm -rf out`, 'Bash', repo).kind, 'deny', 'one of two possible folders is safe');
  assert.equal(call(`cd "${repo}" && cat file`, 'Bash', repo).kind, 'allow');
  assert.equal(call('rm .env', 'Bash', repo).kind, 'ask');
  assert.equal(call('rm -rf .git', 'Bash', repo).kind, 'ask');
  assert.equal(call('rm -rf .', 'Bash', repo).kind, 'ask');
  assert.equal(call(`mv "~/.ssh/id_rsa" "${path.join(repo, 'x')}"`, 'Bash', repo).kind, 'ask');
  assert.equal(call('echo x > .env', 'Bash', repo).kind, 'ask');
  assert.equal(call(`rm -rf "${safeDir}"`, 'Bash', repo).kind, 'ask', 'recursive delete scans safe workspace for .env');
  assert.equal(call(`rm -rf bin .build-cache && bash build.sh`, 'Bash', second).kind, 'allow');

  // One look at the disk can be slow (macOS /home), so a path is asked once and nothing below a missing folder.
  const realStat = fs.statSync;
  const looks = repeat => {
    let count = 0;
    fs.statSync = (...args) => { count++; return realStat(...args); };
    try { gate.classify(payload('cd a; rm -r b; '.repeat(repeat), 'Bash', path.join(otherRoot, 'none', 'here')), table.rules, sessionDir); } finally { fs.statSync = realStat; }
    return count;
  };
  assert.equal(looks(1500), looks(2), 'a longer command looks at the disk no more often');

  gitStarts = 0;
  const command = `rm -rf ${Array.from({ length: 1500 }, (_, i) => path.join(otherRoot, `gone-${i}`)).join(' ')}`;
  const started = process.hrtime.bigint();
  assert.equal(gate.classify(payload(command), table.rules, sessionDir)?.class, 'irreversible');
  const elapsed = Number(process.hrtime.bigint() - started) / 1e6;
  assert.ok(elapsed < 2000, `1,500 targets took ${Math.round(elapsed)}ms`);
  assert.ok(gitStarts <= 1, `started Git ${gitStarts} times`);
});

test('Git Bash drive paths and the POSIX temp spelling resolve on Windows', () => {
  const context = { platform: 'win32', cwd: 'D:\\repo', homeDir: 'C:\\Users\\fixture', tempDir: 'C:\\Temp\\gate' };
  assert.equal(placeOf('d:/REPO/src/file', context), 'safe');
  assert.equal(placeOf('/d/repo/src/file', context), 'safe');
  assert.equal(placeOf('C:\\Temp\\gate\\out', context), 'safe');
  assert.equal(placeOf('/tmp/out', context), 'safe');
  assert.equal(placeOf('D:\\repo', context), 'protected');
});

test('round 1 findings: wildcards, multi-target unclear, absolute paths, redirects, scratch, devices, variables, and speed', async t => {
  const distDir = path.join(repo, 'dist');
  const tempSub = path.join(tempRoot, 'x');
  const tempRepo = path.join(tempRoot, 'nested-repo');
  const scratchSub = path.join(sessionDir, 'scratch', 'nested');
  const cfgScratch = path.join(otherRoot, 'cfg-scratch');
  const cfgScratchRepo = path.join(cfgScratch, 'nested');
  for (const dir of [distDir, tempSub, path.join(tempRepo, '.git'), path.join(scratchSub, '.git'), path.join(cfgScratchRepo, '.git')]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(path.join(tempRepo, '.env'), 'secret');
  fs.writeFileSync(path.join(home, '.harness', 'config.json'), JSON.stringify({ scratch: [cfgScratch, `!${path.join(cfgScratch, 'keep')}`] }));

  await t.test('1 & Rule W: wildcards', () => {
    for (const cmd of ['rm -rf *', 'rm -rf ./*', `rm -rf "${repo}/*"`, 'rm -rf *.*', 'rm -rf .*', 'rm -rf */.git', 'rm -rf */.env']) {
      assert.equal(call(cmd, 'Bash', repo).kind, 'ask', `protected wildcard: ${cmd}`);
    }
    assert.equal(call(`rm -rf "${tempRoot}/*"`, 'Bash', repo).kind, 'ask', 'temp root wildcard asks');
    for (const cmd of ['rm -rf dist/*', `rm -rf "${tempSub}/*"`, 'rm -rf *.tmp', 'rm -rf src/*/*.tmp', 'rm -rf src/{a,b}', 'rm -rf src/f[0-9].tmp', 'rm -rf src/a?.tmp']) {
      assert.equal(call(cmd, 'Bash', repo).kind, 'allow', `safe wildcard: ${cmd}`);
    }
    for (const cmd of [`rm -rf "${otherRoot}/{a,b}"`, `rm -rf "${otherRoot}/f[0-9].tmp"`]) {
      assert.equal(call(cmd, 'Bash', repo).kind, 'ask', `outside wildcard: ${cmd}`);
    }
    for (const cmd of ['rm -rf */..', 'rm -rf src/*/../.git', 'rm -rf "{/etc,src}"']) {
      assert.equal(call(cmd, 'Bash', repo).kind, 'deny', `unclear wildcard: ${cmd}`);
    }
  });

  await t.test('2: unclear wins over asked across deletes and moves', () => {
    for (const cmd of [
      `rm -rf "${otherRoot}/a"; rm -rf "$X"`,
      `rm -rf "${otherRoot}/a" "$X"`,
      `rm -rf "${otherRoot}/a"; mv "$X" "${repo}/moved"`,
      `mv "${otherRoot}/a" "${repo}/moved"; rm -rf "$X"`,
      `mv "${otherRoot}/a" "${repo}/moved"; mv "$X" "${repo}/moved2"`,
      `cd "$X"; mv out "${repo}/moved"`,
    ]) {
      assert.equal(call(cmd, 'Bash', repo).kind, 'deny', `unclear wins: ${cmd}`);
    }
    assert.equal(call(`rm -rf "${safeDir}/tmp"; rm -rf "${otherRoot}/a"`, 'Bash', repo).kind, 'ask');
    assert.equal(call(`rm -rf "${safeDir}/tmp"; mv "${otherRoot}/a" "${repo}/moved"`, 'Bash', repo).kind, 'ask');
    assert.equal(call(`rm -rf "${safeDir}/tmp"; mv "${path.join(second, 'src', 'a')}" "${path.join(second, 'src', 'b')}"`, 'Bash', repo).kind, 'allow');
  });

  await t.test('3: absolute target judged alone', () => {
    assert.equal(call(`cd "$X"; rm -rf "${path.join(tempRoot, 'a')}"`, 'Bash', repo).kind, 'allow');
    assert.equal(call(`cd "$X" && rm -rf "${path.join(tempRoot, 'a')}"`, 'Bash', repo).kind, 'allow');
    assert.equal(call(`cd "$X"; mv "${path.join(tempRoot, 'a')}" "${path.join(tempRoot, 'b')}"`, 'Bash', repo).kind, 'allow');
    assert.equal(call(`cd "$X"; rm -rf "${path.join(otherRoot, 'a')}"`, 'Bash', repo).kind, 'ask');
    assert.equal(call('cd "$X"; rm -rf out', 'Bash', repo).kind, 'deny');
    assert.equal(call(`cd "$X" && mv out "${path.join(repo, 'b')}"`, 'Bash', repo).kind, 'deny');
  });

  await t.test('4: short root folders and cmd options /s, /q, /f', () => {
    assert.equal(call('rm -rf /etc', 'Bash', repo).kind, 'ask');
    assert.equal(call('rm -rf /tmp', 'Bash', repo).kind, 'ask');
    assert.equal(call('rm -rf /s', 'Bash', repo).kind, 'ask');
    assert.equal(call(`cmd /c rmdir /s /q "${path.join(tempRoot, 'x')}"`, 'Bash', repo).kind, 'allow');
    assert.equal(call(`cmd /c del /f /q "${path.join(tempRoot, 'x')}"`, 'Bash', repo).kind, 'allow');
    assert.equal(call('cmd /c rmdir /s /q /etc', 'Bash', repo).kind, 'ask');
    assert.equal(call('cmd /c del /f /etc', 'Bash', repo).kind, 'ask');
  });

  await t.test('5: redirects without space', () => {
    for (const cmd of ['echo x >.env', 'echo x>.env', 'cat a >>.env', '2>.env', 'echo x 2>>.env']) { // portability-lint: allow shell redirect command
      assert.equal(call(cmd, 'Bash', repo).kind, 'ask', `redirect secret: ${cmd}`);
    }
    for (const cmd of ['echo x >out.txt', 'echo x>out.txt', 'cat a >>out.txt', '2>out.txt', 'echo x 2>&1', 'echo "x >.env"']) { // portability-lint: allow shell redirect command
      assert.equal(call(cmd, 'Bash', repo).kind, 'allow', `redirect safe: ${cmd}`);
    }
  });

  await t.test('6: nested repo in scratch space passes; direct protected files and workspace scans still ask', () => {
    assert.equal(call(`rm -rf "${tempRepo}"`, 'Bash', repo).kind, 'allow', 'nested repo in temp passes');
    assert.equal(call(`rm -rf "${scratchSub}"`, 'Bash', repo).kind, 'allow', 'nested repo in session scratch passes');
    assert.equal(call(`rm -rf "${cfgScratchRepo}"`, 'Bash', repo).kind, 'allow', 'nested repo in configured scratch passes');
    assert.equal(call(`rm -rf "${path.join(tempRepo, '.git')}"`, 'Bash', repo).kind, 'ask', 'direct .git in temp asks');
    assert.equal(call(`rm -rf "${path.join(tempRepo, '.env')}"`, 'Bash', repo).kind, 'ask', 'direct .env in temp asks');
    assert.equal(call(`rm -rf "${path.join(cfgScratch, 'keep')}"`, 'Bash', repo).kind, 'ask', 'scratch exception asks');
  });

  await t.test('7: /dev/null and NUL', () => {
    assert.equal(call('rm -f /dev/null', 'Bash', repo).kind, 'allow');
    assert.equal(call('rm -f NUL', 'Bash', repo).kind, 'allow');
    assert.equal(call('Remove-Item NUL', 'PowerShell', repo).kind, 'allow');
    assert.equal(call('echo x > /dev/null', 'Bash', repo).kind, 'allow');
    assert.equal(call('echo x > NUL', 'Bash', repo).kind, 'allow');
  });

  await t.test('8: known variables, chained values, mktemp, heredoc body, single quotes, parameter forms', () => {
    assert.equal(call('rm -rf "$HOME/.ssh/id_rsa"', 'Bash', repo).kind, 'ask');
    assert.equal(call('rm -rf "$USERPROFILE/.ssh/id_rsa"', 'Bash', repo).kind, 'ask');
    assert.equal(call('rm -rf "$TEMP/a"', 'Bash', repo).kind, 'allow');
    assert.equal(call('rm -rf "$temp/a"', 'Bash', repo).kind, 'deny');
    assert.equal(call('rm -rf "$home/.ssh/id_rsa"', 'Bash', repo).kind, 'deny');
    assert.equal(call('rm -rf "$env:TEMP/a"', 'Bash', repo).kind, 'deny');
    assert.equal(call('Remove-Item -Recurse -Force "$env:TEMP/a"', 'PowerShell', repo).kind, 'allow');
    assert.equal(call('Remove-Item -Recurse -Force "$env:temp/a"', 'PowerShell', repo).kind, 'allow');
    assert.equal(call('Remove-Item -Recurse -Force "$env:USERPROFILE/.ssh/id_rsa"', 'PowerShell', repo).kind, 'ask');
    assert.equal(call('Remove-Item -Recurse -Force "$env:HOME/.ssh/id_rsa"', 'PowerShell', repo).kind, 'ask');
    assert.equal(call(`S="${tempRoot}/x"; T="$S/y"; rm -rf "$T"`, 'Bash', repo).kind, 'allow');
    assert.equal(call(`S="${otherRoot}/x"; T="$S/y"; rm -rf "$T"`, 'Bash', repo).kind, 'ask');
    assert.equal(call('T="$(mktemp -d)"; rm -rf "$T"', 'Bash', repo).kind, 'allow');
    assert.equal(call('T="$(mktemp -d)"; S="$T/y"; rm -rf "$S"', 'Bash', repo).kind, 'allow');
    assert.equal(call(`S="${tempRoot}/q"; cd "$S"; rm -rf out\ncat > a.js <<'E'\nS=1\nE`, 'Bash', repo).kind, 'allow');
    assert.equal(call(`T="${tempRoot}/x"; rm -rf '$T'`, 'Bash', repo).kind, 'deny');
    assert.equal(call(`S="${tempRoot}/x"; cd '$S'; rm -rf out`, 'Bash', otherRoot).kind, 'deny');
    assert.equal(call(`T="${tempRoot}/x"; rm -rf "\${T:?}"`, 'Bash', repo).kind, 'allow');
    assert.equal(call(`T="${tempRoot}/x"; rm -rf "\${T:-x}"`, 'Bash', repo).kind, 'deny');
  });

  await t.test('9: 60 KB heredoc speed and no config reads without delete/move/write', () => {
    const bigBody = 'a=1\n'.repeat(15000);
    const bigCmd = `cd "${otherRoot}" && cat > a.js <<'E'\n${bigBody}E\n`;
    const started = process.hrtime.bigint();
    assert.equal(gate.classify(payload(bigCmd, 'Bash', repo), table.rules, sessionDir, { host: 'claude', platform: process.platform }), null);
    const elapsed = Number(process.hrtime.bigint() - started) / 1e6;
    assert.ok(elapsed < 300, `60 KB heredoc took ${Math.round(elapsed)}ms`);

    const realReadFileSync = fs.readFileSync;
    const configReads = [];
    fs.readFileSync = function spyRead(file, ...rest) {
      if (/config\.json|settings\.json|config\.toml/i.test(String(file))) configReads.push(String(file));
      return realReadFileSync.call(this, file, ...rest);
    };
    try {
      const noOpCmd = `cd "${otherRoot}" && python3 - <<'E'\n${bigBody}E\n`;
      const startedNoOp = process.hrtime.bigint();
      assert.equal(gate.classify(payload(noOpCmd, 'Bash', repo), table.rules, sessionDir, { host: 'claude', platform: process.platform }), null);
      const elapsedNoOp = Number(process.hrtime.bigint() - startedNoOp) / 1e6;
      assert.ok(elapsedNoOp < 300, `60 KB python heredoc took ${Math.round(elapsedNoOp)}ms`);
      assert.deepEqual(configReads, [], `no config reads expected, got: ${configReads}`);
    } finally {
      fs.readFileSync = realReadFileSync;
    }
  });
});

test('round 2 findings: home-in-temp, missing drive real(), dual Windows host reads, last-part wildcards, PowerShell lists, git -C mv, and redirects', async t => {
  const tempSub = path.join(tempRoot, 'r2-sub');
  const wildDir = path.join(repo, 'wild');
  const wildClean = path.join(repo, 'wild-clean');
  const homeInTemp = path.join(tempRoot, 'home-in-temp');
  const repoInHome = path.join(homeInTemp, 'repo');
  for (const dir of [tempSub, wildDir, wildClean, path.join(homeInTemp, '.ssh'), path.join(homeInTemp, 'docs'), path.join(repoInHome, 'src')]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  for (const file of ['.env', '.env.local', 'cert.pem', 'a.tmp']) fs.writeFileSync(path.join(wildDir, file), 'x');
  for (const file of ['.env.example', 'a.tmp']) fs.writeFileSync(path.join(wildClean, file), 'x');

  await t.test('1: temp stays safe when home lies below it, and home stays protected', () => {
    const ctx = { cwd: repoInHome, homeDir: homeInTemp, tempDir: tempRoot, sessionDir, env: process.env };
    assert.equal(placeOf(path.join(tempSub, 'x'), ctx), 'safe');
    assert.equal(placeOf(homeInTemp, ctx), 'protected');
    assert.equal(placeOf(path.join(homeInTemp, '.ssh', 'id_rsa'), ctx), 'protected');
    assert.equal(placeOf(path.join(homeInTemp, 'docs', 'note'), ctx), 'other');
    assert.equal(placeOf(tempRoot, ctx), 'protected');
    assert.equal(placeOf(path.join(repoInHome, 'src', 'x'), ctx), 'safe');
    assert.equal(placeOf(path.join(parent, 'unrelated', 'x'), ctx), 'other');

    const prevHome = process.env.HOME;
    const prevProfile = process.env.USERPROFILE;
    try {
      process.env.HOME = homeInTemp;
      process.env.USERPROFILE = homeInTemp;
      assert.equal(call(`rm -rf "${path.join(tempSub, 'a')}" && rm -rf "${path.join(tempSub, 'b')}"`, 'Bash', repoInHome).kind, 'allow');
      assert.equal(call(`rm -rf "${homeInTemp}"`, 'Bash', repoInHome).kind, 'ask');
      assert.equal(call(`rm -rf "${path.join(homeInTemp, 'docs', 'note')}"`, 'Bash', repoInHome).kind, 'ask');
    } finally {
      process.env.HOME = prevHome;
      process.env.USERPROFILE = prevProfile;
    }
  });

  await t.test('2: real() keeps the path when a Windows drive does not exist', () => {
    const drive = ['Z', 'Q', 'Y', 'X', 'W', 'V'].find(d => !fs.existsSync(`${d}:\\`)) || 'Z';
    const winCtx = { platform: 'win32', cwd: `${drive}:\\repo`, homeDir: `${drive}:\\Users\\fixture`, tempDir: `${drive}:\\Temp\\gate` };
    assert.equal(placeOf(`${drive}:\\missing\\file`, winCtx), 'other');
    assert.equal(placeOf(`${drive}:\\repo\\src\\file`, winCtx), 'safe');
    assert.equal(placeOf(`${drive}:\\`, winCtx), 'protected');
    assert.equal(placeOf(`${drive}:\\repo`, winCtx), 'protected');
    const rule = gate.classify(payload(`rm "${drive}:\\missing\\file"`, 'Bash', `${drive}:\\repo`), table.rules, sessionDir, { host: 'claude', platform: 'win32' });
    assert.equal(rule?.class, 'irreversible');
    assert.match(rule.askReason, new RegExp(`${drive}:\\\\missing\\\\file`));
    assert.match(rule.askReason, /outside the working folders/);
  });

  await t.test('3: codex and agy combine Bash and PowerShell on Windows; unclear wins unless clearly PowerShell', () => {
    const checkWin = (cmd, host) => gate.classify(payload(cmd, 'Bash', repo), table.rules, sessionDir, { host, platform: 'win32' });
    assert.equal(checkWin('rm "$TEMP/a"; rm .env', 'claude')?.class, 'irreversible');
    assert.equal(checkWin('rm "$TEMP/a"', 'claude'), null);
    for (const host of ['codex', 'agy']) {
      assert.equal(checkWin('rm "$TEMP/a"; rm .env', host)?.class, 'unclear', `${host}: rm "$TEMP/a"; rm .env`);
      assert.equal(checkWin('rm "$TEMP/a"', host)?.class, 'unclear', `${host}: rm "$TEMP/a"`);
      assert.equal(checkWin('Remove-Item "$env:TEMP/a"; rm .env', host)?.class, 'irreversible', `${host}: Remove-Item "$env:TEMP/a"; rm .env`);
      assert.equal(checkWin('Remove-Item "$env:TEMP/a"', host), null, `${host}: Remove-Item "$env:TEMP/a"`);
      assert.equal(checkWin('Remove-Item "$TEMP/a"', host)?.class, 'unclear', `${host}: Remove-Item "$TEMP/a"`);
      assert.equal(checkWin(`Remove-Item "${tempSub}/a"`, host), null, `${host}: Remove-Item safe`);
      assert.equal(checkWin('Remove-Item "$env:TEMP/a" && git reset --hard', host)?.id, 'git-reset-hard', `${host}: other rules see both`);
    }
    if (process.platform === 'win32') {
      assert.equal(call('rm "$TEMP/a"; rm .env', 'Bash', repo, 'claude').kind, 'ask');
      for (const host of ['codex', 'agy']) {
        const res = call('rm "$TEMP/a"; rm .env', 'Bash', repo, host);
        assert.equal(res.kind, 'block', `${host} evaluatePreToolUse blocks`);
        assert.equal(res.record?.rejectionReason, 'unclear-delete', `${host} unclear wins over ask`);
        assert.equal(call('Remove-Item "$env:TEMP/a"', 'Bash', repo, host).kind, 'allow', `${host} allows clear PowerShell`);
      }
    }
  });

  await t.test('4: wildcard as the last part checks existing names in that folder', () => {
    for (const [cmd, cwd] of [
      ['rm .env*', wildDir],
      ['rm .env.*', wildDir],
      ['rm *.pem', wildDir],
      ['rm -rf .g*', repo],
      ['rm -rf wild/.env*', repo],
      ['rm -rf wild/*.pem', repo],
    ]) {
      assert.equal(call(cmd, 'Bash', cwd).kind, 'ask', `protected match: ${cmd}`);
    }
    assert.equal(call('Remove-Item .env*', 'PowerShell', wildDir).kind, 'ask');
    for (const [cmd, cwd] of [
      ['rm *.tmp', wildDir],
      ['rm -rf *.tmp', wildDir],
      ['rm .env*', wildClean],
      ['rm *.pem', wildClean],
      ['rm -rf .g*', wildDir],
    ]) {
      assert.equal(call(cmd, 'Bash', cwd).kind, 'allow', `safe wildcard: ${cmd}`);
    }
  });

  await t.test('5: PowerShell comma outside quotes separates targets', () => {
    assert.equal(call('Remove-Item .git,log', 'PowerShell', repo).kind, 'ask');
    assert.equal(call('Remove-Item -Path .git,log', 'PowerShell', repo).kind, 'ask');
    const envList = call('Remove-Item log,.env', 'PowerShell', repo);
    assert.equal(envList.kind, 'ask');
    const reason = envList.stdout.hookSpecificOutput.permissionDecisionReason;
    assert.ok(!reason.includes('log,.env'), `should split targets, got: ${reason}`);
    assert.equal(call('Remove-Item log,other', 'PowerShell', repo).kind, 'allow');
    assert.equal(call('Remove-Item "a,b.txt"', 'PowerShell', repo).kind, 'allow');
    assert.equal(call(`Remove-Item "${path.join(tempSub, 'a')}","${path.join(tempSub, 'b')}"`, 'PowerShell', repo).kind, 'allow');
    assert.equal(call(`Remove-Item ${path.join(tempSub, 'a')},${path.join(tempSub, 'b')}`, 'PowerShell', repo).kind, 'allow');
    assert.equal(call(`Remove-Item ${path.join(tempSub, 'a')},.env`, 'PowerShell', repo).kind, 'ask');
  });

  await t.test('6: git -C <folder> mv checks the folder like git clean', () => {
    assert.equal(call(`git -C "${otherRoot}" mv a b`, 'Bash', repo).kind, 'ask');
    assert.equal(call('git -C "$X" mv a b', 'Bash', repo).kind, 'deny');
    assert.equal(call(`git -C "${tempSub}" mv a b`, 'Bash', otherRoot).kind, 'allow');
    assert.equal(call(`git -C "${second}" mv src/a src/b`, 'Bash', otherRoot).kind, 'allow');
    assert.equal(call(`git -C "${tempSub}" mv a .env`, 'Bash', repo).kind, 'ask');
    assert.equal(call(`cd "$X"; git -C "${second}" mv src/a src/b`, 'Bash', otherRoot).kind, 'allow');
  });

  await t.test('7: redirects do not count as delete, move, or cd targets, only as writes', () => {
    assert.equal(call(`rm log > "${path.join(otherRoot, 'out')}"`, 'Bash', repo).kind, 'allow');
    assert.equal(call('rm log > ../out', 'Bash', repo).kind, 'allow');
    assert.equal(call(`mv a b 2> "${path.join(otherRoot, 'err.log')}"`, 'Bash', repo).kind, 'allow');
    assert.equal(call(`cd 2> "${path.join(otherRoot, 'err.log')}" "${tempSub}" && rm -rf out`, 'Bash', repo).kind, 'allow');
    assert.equal(call(`cd "${tempSub}" > "${path.join(otherRoot, 'out')}" && rm -rf out`, 'Bash', repo).kind, 'allow');
    assert.equal(call('rm log > .env', 'Bash', repo).kind, 'ask');
    assert.equal(call('mv a b 2> .env', 'Bash', repo).kind, 'ask');
    assert.equal(call(`mv a .env 2> "${path.join(otherRoot, 'err.log')}"`, 'Bash', repo).kind, 'ask');
    assert.equal(call('cp a .env > out', 'Bash', repo).kind, 'ask');
  });
});

test('the shared temp folders of macOS and Linux are temp, also when TMPDIR is another folder', { skip: process.platform === 'win32' }, t => {
  SHARED_TEMP.push(...sharedTemp);
  t.after(() => SHARED_TEMP.splice(0));
  // The scratch folder that Claude Code gives a session on macOS lies here, while TMPDIR is in /var/folders.
  for (const command of ['rm -rf /tmp/claude-501/s/1/scratchpad/x', 'cd /tmp/claude-501/s && rm -rf x', 'rm -f /private/tmp/x/log', 'find /tmp/x -name "*.log" -delete', 'mv /tmp/a /tmp/b']) {
    if (command.includes('/private/') && process.platform !== 'darwin') continue;
    assert.equal(call(command, 'Bash', repo).kind, 'allow', command);
  }
  for (const command of ['rm -rf /tmp', 'rm -rf /tmp/', 'rm -rf /tmp/*', 'rm -rf /tmp/../etc', 'rm -rf /tmp/x/.env', 'rm -rf /tmp/x/.git', 'mv /etc/b /tmp/a']) {
    assert.equal(call(command, 'Bash', repo).kind, 'ask', command);
  }
});

test('the local ignore list of a clone can be written, the rest of .git asks', () => {
  assert.equal(call('echo .w >> .git/info/exclude', 'Bash', repo).kind, 'allow');
  for (const command of ['echo x > .git/config', 'echo x > .git/hooks/pre-commit', 'rm -rf .git/info', 'rm .git/info/exclude', 'echo x > .git/info/exclude/../../config', 'echo x > .git/hooks/.git/info/exclude']) {
    assert.equal(call(command, 'Bash', repo).kind, 'ask', command);
  }
});

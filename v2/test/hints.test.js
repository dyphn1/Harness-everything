'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '../..');
const STAGE = path.join(ROOT, 'scripts/host-plugin-stage.js');

function isolatedEnv(root) {
  const gitName = process.platform === 'win32' ? 'git.exe' : 'git';
  const gitDir = process.env.PATH.split(path.delimiter).find((dir) => fs.existsSync(path.join(dir, gitName)));
  assert.ok(gitDir, 'git is available to the test runner');
  const env = {
    PATH: [...new Set([path.dirname(process.execPath), gitDir])].join(path.delimiter),
    HOME: path.join(root, 'home'),
    USERPROFILE: path.join(root, 'profile'),
    CODEX_HOME: path.join(root, 'codex'),
    CLAUDE_CONFIG_DIR: path.join(root, 'claude'),
    XDG_CONFIG_HOME: path.join(root, 'xdg'),
    HARNESS_HOME: path.join(root, 'harness'),
    HARNESS_STATE_HOME: path.join(root, 'state'),
    HARNESS_BOARD: path.join(root, 'board'),
    HARNESS_ITEM: 'card-826',
    SYSTEMROOT: process.env.SystemRoot || '',
    ComSpec: process.env.ComSpec || '', // the shell that runs the check of a card on Windows
  };
  for (const key of ['HOME', 'USERPROFILE', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'XDG_CONFIG_HOME', 'HARNESS_HOME', 'HARNESS_STATE_HOME']) fs.mkdirSync(env[key], { recursive: true });
  fs.mkdirSync(path.join(env.HARNESS_BOARD, 'items'), { recursive: true });
  fs.mkdirSync(path.join(env.HARNESS_BOARD, 'witness'), { recursive: true });
  return env;
}

function git(cwd, ...args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, HOME: cwd, USERPROFILE: cwd } });
  assert.equal(result.status, 0, result.stderr);
}

test('staged Codex hook prints and runs its own offline CLI without harness on PATH', (t) => {
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-card-hint-')));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const env = isolatedEnv(temp);
  const repo = path.join(temp, 'repo'); fs.mkdirSync(repo);
  git(repo, 'init', '-q'); git(repo, 'config', 'user.name', 'Test'); git(repo, 'config', 'user.email', 'test@example.invalid');
  fs.writeFileSync(path.join(repo, 'pass.js'), 'process.exit(0);\n');
  git(repo, 'add', '.'); git(repo, 'commit', '-qm', 'fixture');
  const board = require('../lib/board');
  board.addCard(env.HARNESS_BOARD, { id: 'card-826', title: 'Offline command', owner: 'worker', write_set: ['pass.js'], accept: 'node -e "process.exit(0)"' });

  const stageParent = path.join(temp, 'a'.repeat(36), 'b'.repeat(36));
  fs.mkdirSync(stageParent, { recursive: true });
  const staged = path.join(stageParent, 'staged');
  const stage = spawnSync(process.execPath, [STAGE, staged], { cwd: ROOT, encoding: 'utf8', env });
  assert.equal(stage.status, 0, stage.stderr);
  const hook = path.join(staged, 'v2/hooks/codex.js');
  const started = spawnSync(process.execPath, [hook], {
    cwd: repo, encoding: 'utf8', env,
    input: JSON.stringify({ hook_event_name: 'SessionStart', session_id: 's', cwd: repo }),
  });
  assert.equal(started.status, 0, started.stderr);
  const context = JSON.parse(started.stdout).hookSpecificOutput.additionalContext;
  const command = /Run it as `([^`]+)`; only that closes the card on Codex\./.exec(context)?.[1];
  assert.ok(command, context);
  const match = /^node "(.+)" verify --item (\S+)$/.exec(command);
  assert.ok(match, command);
  assert.equal(fs.realpathSync.native(match[1]), fs.realpathSync.native(path.join(staged, 'v2/bin/harness.js')));
  assert.ok(context.length <= 1600);
  assert.ok([...context].reduce((n, ch) => n + (ch.codePointAt(0) <= 0x7f ? 0.25 : 0.7), 0) <= 500);
  const run = spawnSync('node', [match[1], 'verify', '--item', match[2]], { cwd: repo, encoding: 'utf8', env });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  assert.ok(fs.existsSync(path.join(env.HARNESS_BOARD, 'witness/card-826.jsonl')));
});

test('Claude hook only switches an addressed entry off for its own same-line invalid command', (t) => {
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-contradiction-')));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const env = isolatedEnv(temp);
  delete env.HARNESS_BOARD; delete env.HARNESS_ITEM;
  const repo = path.join(temp, 'repo'); fs.mkdirSync(repo);
  git(repo, 'init', '-q'); git(repo, 'config', 'user.name', 'Test'); git(repo, 'config', 'user.email', 'test@example.invalid');
  const entry = { id: 'gh-json', scope: 'repo', status: 'active', address: { phase: ['pre-action'], action: ['Bash'], command: 'gh pr checks' }, text: 'Use `gh pr checks --json name,state`.', witness: '`gh pr checks --json name,state` works.', source: 'fixture' };
  const store = path.join(repo, '.harness/experiences'); fs.mkdirSync(store, { recursive: true });
  fs.writeFileSync(path.join(store, 'gh-json.json'), JSON.stringify(entry));
  git(repo, 'add', '.'); git(repo, 'commit', '-qm', 'fixture');
  assert.deepEqual(require('../lib/experience').load({ cwd: repo, env }).map((one) => one.id), ['gh-json']);
  assert.deepEqual(require('../lib/experience').match([entry], { phase: 'pre-action', action: 'Bash', command: 'gh pr checks 5', fp: {} }).map((one) => one.id), ['gh-json']);
  const hook = path.join(ROOT, 'v2/hooks/claude-code.js');
  const runHook = (event) => spawnSync(process.execPath, [hook], {
    cwd: repo, encoding: 'utf8', env,
    input: JSON.stringify({ session_id: 's', cwd: repo, ...event }),
  });
  runHook({ hook_event_name: 'SessionStart' });
  const failed = (command, output) => runHook({ hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: { command }, error: output });
  const delivered = (command) => runHook({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } });
  assert.match(JSON.parse(delivered('gh pr checks 5').stdout).hookSpecificOutput.additionalContext, /Use `gh pr checks/);
  for (const output of ['3 tests failed', "error: unknown option '--json'", `${JSON.stringify(entry)}\nThe saved example says "command not found".`]) {
    assert.equal(failed('cat saved-output.txt', output).status, 0);
    assert.deepEqual(require('../lib/experience').readStaleOverlay(repo, env), {});
  }
  // In a chain the log may have printed it.
  for (const chain of ['&&', '&', ';', '|']) failed(`gh pr checks 5 ${chain} cat log`, "error: unknown option '--json'");
  assert.deepEqual(require('../lib/experience').readStaleOverlay(repo, env), {});
  assert.equal(failed('cd . && gh pr checks 5 2>&1', "error: unknown option '--json'").status, 0);
  assert.equal(require('../lib/experience').readStaleOverlay(repo, env)['gh-json']?.reason, 'counter-example');

  const codexEntry = { ...entry, id: 'codex-json', text: 'Use `codex cli --old-flag`.', witness: '`codex cli --old-flag` works.', address: { ...entry.address, command: 'codex cli' } };
  fs.writeFileSync(path.join(store, 'codex-json.json'), JSON.stringify(codexEntry));
  const codex = path.join(ROOT, 'v2/hooks/codex.js');
  const codexRun = (payload) => spawnSync(process.execPath, [codex], {
    cwd: repo, encoding: 'utf8', env,
    input: JSON.stringify({ session_id: 'codex-s', cwd: repo, ...payload }),
  });
  codexRun({ hook_event_name: 'SessionStart' });
  codexRun({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'codex cli --old-flag' } });
  codexRun({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'codex cli' }, tool_response: { exitCode: 1, stdout: "error: unknown option '--old-flag'" } });
  assert.equal(require('../lib/experience').readStaleOverlay(repo, env)['codex-json']?.reason, 'counter-example');
});

test('doctor names runtime-switched-off entries and their reason', (t) => {
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-doctor-hint-')));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const env = isolatedEnv(temp);
  const repo = path.join(temp, 'repo'); fs.mkdirSync(repo);
  git(repo, 'init', '-q');
  require('../lib/experience').markRuntimeStale(repo, 'sample-entry', 'counter-example', "unknown option '--old-flag'", env);
  const doctor = spawnSync(process.execPath, [path.join(ROOT, 'v2/bin/harness.js'), 'doctor'], { cwd: repo, encoding: 'utf8', env });
  assert.match(doctor.stdout, /off  experience sample-entry: counter-example/);
  assert.match(doctor.stdout, /unknown option '--old-flag'/);
});

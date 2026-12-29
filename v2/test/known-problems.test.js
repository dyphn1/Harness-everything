'use strict';

// Problems found by the 2026-12-19 rollout discussion and the three-runner A/B (V1-V4, I2/H1).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const core = require('../lib/core');
const { sense, summary } = require('../lib/sense');
const { affected } = require('../lib/affected');
const witness = require('../lib/witness');
const { stateDir } = require('../lib/paths');
const { commandForMatch } = require('../lib/experience');
const { probes } = require('../lib/probes');

const rootDir = path.resolve(__dirname, '../..');
function git(cwd, args) { const r = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }); if (r.status) throw new Error(r.stderr); return r.stdout.trim(); }
function repoFixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-known-'));
  const repo = path.join(temp, 'repo');
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true }); fs.mkdirSync(path.join(repo, 'test'));
  git(repo, ['init', '-q', '-b', 'main']); git(repo, ['config', 'user.email', 't@example.com']); git(repo, ['config', 'user.name', 'T']); git(repo, ['config', 'commit.gpgsign', 'false']);
  fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ scripts: { test: 'node --test' } }));
  fs.writeFileSync(path.join(repo, 'src/chunk.js'), 'module.exports = 1;\n');
  fs.writeFileSync(path.join(repo, 'src/other.js'), 'module.exports = 2;\n');
  fs.writeFileSync(path.join(repo, 'test/chunk.test.js'), "require('node:test')('ok', () => {});\n");
  git(repo, ['add', '-A']); git(repo, ['commit', '-qm', 'init']);
  const env = {
    ...process.env,
    HOME: path.join(temp, 'user'), USERPROFILE: path.join(temp, 'profile'), CODEX_HOME: path.join(temp, 'codex'),
    CLAUDE_CONFIG_DIR: path.join(temp, 'claude'), XDG_CONFIG_HOME: path.join(temp, 'xdg'),
    HARNESS_HOME: path.join(temp, 'home'), HARNESS_STATE_HOME: path.join(temp, 'state'),
  };
  const keys = ['HOME', 'USERPROFILE', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'XDG_CONFIG_HOME', 'HARNESS_HOME', 'HARNESS_STATE_HOME'];
  for (const key of keys) process.env[key] = env[key];
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  return { temp, repo, env };
}

test('V1: with no card, the header and the Stop reminder name the tests that cover the change, not the suite', t => {
  const { repo, env } = repoFixture(t);
  const fp = sense({ cwd: repo, env });
  core.handle({ host: 'claude-code', hook: 'session-start', session: 's1', cwd: repo, env });
  fs.writeFileSync(path.join(repo, 'src/chunk.js'), 'module.exports = 3;\n');
  core.handle({ host: 'claude-code', hook: 'post-action', session: 's1', cwd: repo, env, action: 'Edit', path: path.join(repo, 'src/chunk.js') });
  const found = affected(repo, fp);
  assert.deepEqual(found.files, ['test/chunk.test.js']);
  assert.equal(found.cmd, 'node --test test/chunk.test.js');
  assert.match(summary(fp, [], { found }), /test node --test test\/chunk\.test\.js/);
  const stop = core.handle({ host: 'claude-code', hook: 'stop', session: 's1', cwd: repo, env });
  assert.match(stop.stopReason, /Run node --test test\/chunk\.test\.js, or say why not/);
  assert.doesNotMatch(stop.stopReason, /\(npm test\)/);
  // The focused run is a test run, so it satisfies the witness.
  core.handle({ host: 'claude-code', hook: 'post-action', session: 's1', cwd: repo, env, action: 'Bash', command: 'node --test test/chunk.test.js', exitCode: 0 });
  assert.equal(witness.gap(repo, 's1', fp), null);
  // A change with no matching test gets a hint; the suite is offered, not prescribed.
  fs.writeFileSync(path.join(repo, 'src/other.js'), 'module.exports = 4;\n');
  git(repo, ['checkout', '--', 'src/chunk.js']);
  const hint = affected(repo, fp);
  assert.equal(hint.cmd, null);
  assert.match(summary(fp, [], { found: hint }), /the tests that cover your change \(full suite: npm test\)/);
});

test('V3: OS junk and changes pulled in from elsewhere do not ask for a test', t => {
  const { repo, env } = repoFixture(t);
  const fp = sense({ cwd: repo, env });
  core.handle({ host: 'claude-code', hook: 'session-start', session: 's3', cwd: repo, env });
  fs.writeFileSync(path.join(repo, '.DS_Store'), 'junk');
  fs.writeFileSync(path.join(repo, 'src/Thumbs.db'), 'junk');
  assert.equal(witness.gap(repo, 's3', fp), null, 'untracked OS files are not work');
  // Someone else's commit arrives through a merge: re-baseline, no reminder.
  git(repo, ['checkout', '-q', '-b', 'upstream']);
  fs.writeFileSync(path.join(repo, 'src/other.js'), 'module.exports = 9;\n');
  git(repo, ['commit', '-qam', 'upstream change']);
  git(repo, ['checkout', '-q', 'main']);
  git(repo, ['merge', '-q', 'upstream']);
  core.handle({ host: 'claude-code', hook: 'post-action', session: 's3', cwd: repo, env, action: 'Bash', command: 'git merge upstream', exitCode: 0 });
  assert.equal(witness.gap(repo, 's3', fp), null, 'merged-in changes are not the agent\'s edits');
  // A shell-made change after that still counts.
  fs.writeFileSync(path.join(repo, 'src/chunk.js'), 'module.exports = 5;\n');
  assert.ok(witness.gap(repo, 's3', fp));
  assert.equal(witness.isSyncCommand('git stash pop'), false, 'stash pop restores the agent\'s own edits');
});

test('V4: a command name inside a quoted grep/ps pattern or a heredoc body does not fire the experience', t => {
  assert.equal(commandForMatch('grep -rn "codex exec" docs'), "grep -rn '' docs");
  assert.equal(commandForMatch("ps aux | grep 'agy -p'"), "ps aux | grep ''");
  assert.equal(commandForMatch("cat > a.sh <<'EOF'\ncodex exec --json\nEOF\nbash a.sh"), 'cat > a.sh <<EOF\nbash a.sh');
  assert.equal(commandForMatch('codex exec "fix it"'), 'codex exec "fix it"', 'a real invocation is untouched');
  assert.equal(commandForMatch('grep -P "x" f'), "grep -P '' f", 'flags stay, so an experience about grep -P still matches');
  const { repo, env } = repoFixture(t);
  fs.mkdirSync(path.join(repo, '.harness/experiences'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.harness/experiences/codex-stdin.json'), JSON.stringify({ id: 'codex-stdin', scope: 'repo', status: 'active', address: { phase: ['pre-action'], command: 'codex exec' }, text: 'Close stdin for one-shot codex exec.', witness: 'exec returns', source: 'test' }));
  const pre = command => core.handle({ host: 'claude-code', hook: 'pre-action', session: 's4', cwd: repo, env, action: 'Bash', command }).context || '';
  core.handle({ host: 'claude-code', hook: 'session-start', session: 's4', cwd: repo, env });
  assert.doesNotMatch(pre('grep -rn "codex exec" .'), /Close stdin/);
  assert.match(pre('codex exec "fix the bug" < /dev/null'), /Close stdin/);
});

test('V2: the entry tells a hookless agent what to run before it says done, and the Codex hook witnesses the finish', t => {
  const entry = fs.readFileSync(path.join(__dirname, '..', 'templates', 'ENTRY.md'), 'utf8');
  assert.match(entry, /宣布完成前.*harness verify -- /);
  const { repo, env } = repoFixture(t);
  const hook = path.join(rootDir, 'v2/hooks/codex.js');
  const run = input => spawnSync(process.execPath, [hook], { input: JSON.stringify({ cwd: repo, session_id: 'cx1', ...input }), encoding: 'utf8', env, cwd: rootDir, windowsHide: true });
  assert.equal(run({ hook_event_name: 'SessionStart' }).status, 0);
  fs.writeFileSync(path.join(repo, 'src/chunk.js'), 'module.exports = 6;\n');
  run({ hook_event_name: 'PostToolUse', tool_name: 'apply_patch', tool_input: { input: '*** Begin Patch\n*** Update File: src/chunk.js\n*** End Patch' }, tool_response: 'Success' });
  // A string response carries no exit code: the run is not proof.
  run({ hook_event_name: 'PostToolUse', tool_name: 'exec_command', tool_input: { cmd: ['node', '--test', 'test/chunk.test.js'] }, tool_response: 'ok 1\n# pass 1' });
  const blocked = JSON.parse(run({ hook_event_name: 'Stop', stop_hook_active: false }).stdout);
  assert.equal(blocked.decision, 'block');
  assert.match(blocked.reason, /node --test test\/chunk\.test\.js/);
  // A structured zero exit (or `harness verify`, which records its own) is.
  run({ hook_event_name: 'PostToolUse', tool_name: 'exec_command', tool_input: { cmd: 'node --test test/chunk.test.js' }, tool_response: { exit_code: 0, stdout: '# pass 1' } });
  assert.equal(run({ hook_event_name: 'Stop', stop_hook_active: false }).stdout, '');
  const config = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'hooks', 'codex.hooks.json'), 'utf8'));
  assert.deepEqual(Object.keys(config.hooks).sort(), ['PostToolUse', 'PreToolUse', 'SessionStart', 'Stop', 'UserPromptSubmit']);
});

test('I2/H1: session start reports v1 and v2 both on, a stale v1 cache and dev-checkout hooks; doctor lists every probe', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-probe-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const claude = path.join(temp, '.claude');
  fs.mkdirSync(path.join(claude, 'plugins', 'cache', 'mkt', 'harness-everything', '1.17.0'), { recursive: true });
  fs.writeFileSync(path.join(claude, 'settings.json'), JSON.stringify({
    enabledPlugins: { 'harness-everything@mkt': true },
    hooks: { Stop: [{ hooks: [{ type: 'command', command: 'node "/Users/me/dev/harness/v2/hooks/claude-code.js"' }] }] },
  }));
  const results = probes({ home: temp, packageVersion: '1.18.1' });
  assert.deepEqual(results.filter(r => !r.ok).map(r => r.id), ['v1-v2-both-inject', 'v1-cache-behind', 'v2-hooks-dev-checkout']);
  assert.match(results[1].message, /1\.17\.0 is behind this checkout's 1\.18\.1/);
  assert.ok(probes({ home: path.join(temp, 'nobody'), packageVersion: '1.18.1' }).every(r => r.ok), 'a clean machine reports nothing');
  const doctor = spawnSync(process.execPath, [path.join(rootDir, 'v2/bin/harness.js'), 'doctor'], { encoding: 'utf8', env: { ...process.env, HOME: temp, USERPROFILE: temp }, windowsHide: true });
  assert.equal(doctor.status, 1);
  assert.match(doctor.stdout, /WARN v1-v2-both-inject/);
});

test('F1: segment-run test matching finds repo test files, ranks exact first, skips generic stems, and lists files when runner is unknown', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-f1-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const repo = path.join(temp, 'repo');
  for (const dir of ['scripts', 'hooks/scripts', 'src', 'ci']) {
    fs.mkdirSync(path.join(repo, dir), { recursive: true });
  }
  git(repo, ['init', '-q', '-b', 'main']);
  git(repo, ['config', 'user.email', 't@example.com']);
  git(repo, ['config', 'user.name', 'T']);
  git(repo, ['config', 'commit.gpgsign', 'false']);
  fs.writeFileSync(
    path.join(repo, 'package.json'),
    JSON.stringify({ scripts: { test: 'node skills/learning/experience-review/scripts/self-regression.js --repo-required' } })
  );
  const srcFiles = [
    'scripts/dispatch.js',
    'scripts/patch.js',
    'hooks/scripts/dispatch-reminder.js',
    'hooks/scripts/action-gate.js',
    'src/api.js',
    'src/index.js',
    'src/main.js',
    'src/utils.js',
    'src/lib.js',
  ];
  for (const rel of srcFiles) fs.writeFileSync(path.join(repo, rel), 'module.exports = 1;\n');
  const testFiles = [
    'ci/mechanism-468-dispatch-cli.test.js',
    'ci/mechanism-647-dispatch-reminder.test.js',
    'ci/action-gate.test.js',
    'ci/dispatch.test.js',
    'ci/mechanism-100-api-guard.test.js',
    'ci/mechanism-101-index-loader.test.js',
    'ci/mechanism-102-main-entry.test.js',
    'ci/mechanism-103-utils-helper.test.js',
    'ci/mechanism-104-lib-core.test.js',
  ];
  for (const rel of testFiles) fs.writeFileSync(path.join(repo, rel), "require('node:test')('ok', () => {});\n");
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-qm', 'init']);

  const env = { ...process.env, HARNESS_HOME: path.join(temp, 'home'), HOME: path.join(temp, 'user') };
  const fp = sense({ cwd: repo, env });

  // 1. Segment-run match & exact-stem ranks first.
  fs.writeFileSync(path.join(repo, 'scripts/dispatch.js'), 'module.exports = 2;\n');
  let found = affected(repo, fp);
  assert.deepEqual(found.files, [
    'ci/dispatch.test.js',
    'ci/mechanism-468-dispatch-cli.test.js',
    'ci/mechanism-647-dispatch-reminder.test.js',
  ]);
  assert.equal(found.cmd, null);
  git(repo, ['checkout', '--', 'scripts/dispatch.js']);

  // 2. Partial word does not match (`patch` must not match `dispatch`).
  fs.writeFileSync(path.join(repo, 'scripts/patch.js'), 'module.exports = 2;\n');
  found = affected(repo, fp);
  assert.deepEqual(found.files, []);
  git(repo, ['checkout', '--', 'scripts/patch.js']);

  // 3. Hyphenated stem matches prefixed test file.
  fs.writeFileSync(path.join(repo, 'hooks/scripts/dispatch-reminder.js'), 'module.exports = 2;\n');
  found = affected(repo, fp);
  assert.deepEqual(found.files, ['ci/mechanism-647-dispatch-reminder.test.js']);
  git(repo, ['checkout', '--', 'hooks/scripts/dispatch-reminder.js']);

  // 4. Exact hyphenated match.
  fs.writeFileSync(path.join(repo, 'hooks/scripts/action-gate.js'), 'module.exports = 2;\n');
  found = affected(repo, fp);
  assert.deepEqual(found.files, ['ci/action-gate.test.js']);
  git(repo, ['checkout', '--', 'hooks/scripts/action-gate.js']);

  // 5. Generic stems (< 4 chars, index, main, utils, lib) do not flood matches.
  for (const rel of ['src/api.js', 'src/index.js', 'src/main.js', 'src/utils.js', 'src/lib.js']) {
    fs.writeFileSync(path.join(repo, rel), 'module.exports = 2;\n');
  }
  found = affected(repo, fp);
  assert.deepEqual(found.files, []);
  for (const rel of ['src/api.js', 'src/index.js', 'src/main.js', 'src/utils.js', 'src/lib.js']) {
    git(repo, ['checkout', '--', rel]);
  }

  // 6. Custom scripts.test runner: cmd is null, header and Stop reminder list matched files.
  core.handle({ host: 'claude-code', hook: 'session-start', session: 'sf1', cwd: repo, env });
  fs.writeFileSync(path.join(repo, 'hooks/scripts/dispatch-reminder.js'), 'module.exports = 3;\n');
  fs.writeFileSync(path.join(repo, 'hooks/scripts/action-gate.js'), 'module.exports = 3;\n');
  core.handle({ host: 'claude-code', hook: 'post-action', session: 'sf1', cwd: repo, env, action: 'Edit', path: path.join(repo, 'hooks/scripts/action-gate.js') });
  found = affected(repo, fp);
  assert.deepEqual(found.files, ['ci/action-gate.test.js', 'ci/mechanism-647-dispatch-reminder.test.js']);
  assert.equal(found.cmd, null);
  const expectedLine = 'tests that cover your change: ci/action-gate.test.js, ci/mechanism-647-dispatch-reminder.test.js (full suite: npm test)';
  assert.match(summary(fp, [], { found }), new RegExp(expectedLine.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  const gap = witness.gap(repo, 'sf1', fp);
  assert.ok(gap);
  assert.ok(gap.includes(expectedLine), `expected witness.gap to include "${expectedLine}", got: ${gap}`);
});

test('F2: creating a branch, checking out paths, or restoring does not forgive untested shell edits', t => {
  const { repo, env } = repoFixture(t);
  const fp = sense({ cwd: repo, env });
  core.handle({ host: 'claude-code', hook: 'session-start', session: 'sf2', cwd: repo, env });
  fs.writeFileSync(path.join(repo, 'src/chunk.js'), 'module.exports = 7;\n');
  assert.ok(witness.gap(repo, 'sf2', fp), 'shell edit triggers reminder');
  // Creating a branch must NOT re-baseline.
  git(repo, ['checkout', '-q', '-b', 'fix']);
  core.handle({ host: 'claude-code', hook: 'post-action', session: 'sf2', cwd: repo, env, action: 'Bash', command: 'git checkout -b fix', exitCode: 0 });
  assert.ok(witness.gap(repo, 'sf2', fp), 'git checkout -b must keep the reminder');
  // Unit checks for isSyncCommand.
  assert.equal(witness.isSyncCommand('git pull'), true);
  assert.equal(witness.isSyncCommand('git merge upstream'), true);
  assert.equal(witness.isSyncCommand('git rebase main'), true);
  assert.equal(witness.isSyncCommand('git switch main'), true);
  assert.equal(witness.isSyncCommand('git checkout main'), true);
  assert.equal(witness.isSyncCommand('git -C /tmp/repo checkout main'), true);
  assert.equal(witness.isSyncCommand('git -c core.autocrlf=false -q pull'), true);
  assert.equal(witness.isSyncCommand('npm test && git pull'), true);
  assert.equal(witness.isSyncCommand('git checkout -b fix'), false);
  assert.equal(witness.isSyncCommand('git checkout -B fix'), false);
  assert.equal(witness.isSyncCommand('git switch -c fix'), false);
  assert.equal(witness.isSyncCommand('git switch -C fix'), false);
  assert.equal(witness.isSyncCommand('git switch --create fix'), false);
  assert.equal(witness.isSyncCommand('git switch --force-create fix'), false);
  assert.equal(witness.isSyncCommand('git checkout --orphan empty'), false);
  assert.equal(witness.isSyncCommand('git checkout -- src/chunk.js'), false);
  assert.equal(witness.isSyncCommand('git checkout HEAD -- src/chunk.js'), false);
  assert.equal(witness.isSyncCommand('git restore src/chunk.js'), false);
  assert.equal(witness.isSyncCommand('git -C /tmp/repo checkout -b fix'), false);
  assert.equal(witness.isSyncCommand('git stash pop'), false);
});

test('F3: commandForMatch respects quotes when splitting shell separators so piped patterns stay hidden', t => {
  assert.equal(commandForMatch('grep -n "agy -p|codex exec" a.md'), "grep -n '' a.md");
  assert.equal(commandForMatch('ps aux | grep "codex exec"'), "ps aux | grep ''");
  assert.equal(commandForMatch('rg "codex exec" docs'), "rg '' docs");
  assert.equal(commandForMatch('codex exec "fix it" < /dev/null'), 'codex exec "fix it" < /dev/null');
  const { repo, env } = repoFixture(t);
  fs.mkdirSync(path.join(repo, '.harness/experiences'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.harness/experiences/codex-stdin.json'), JSON.stringify({
    id: 'codex-stdin', scope: 'repo', status: 'active',
    address: { phase: ['pre-action'], command: 'codex exec|agy -p' },
    text: 'Close stdin for one-shot codex exec.', witness: 'exec returns', source: 'test',
  }));
  const pre = command => core.handle({ host: 'claude-code', hook: 'pre-action', session: 'sf3', cwd: repo, env, action: 'Bash', command }).context || '';
  core.handle({ host: 'claude-code', hook: 'session-start', session: 'sf3', cwd: repo, env });
  assert.doesNotMatch(pre('grep -n "agy -p|codex exec" a.md'), /Close stdin/);
  assert.match(pre('codex exec "fix it" < /dev/null'), /Close stdin/);
});

test('F5: session-start only includes Claude probe problem lines on claude-code host', t => {
  const { repo, temp, env: baseEnv } = repoFixture(t);
  const claude = path.join(temp, 'user', '.claude');
  fs.mkdirSync(path.join(claude, 'plugins', 'cache', 'mkt', 'harness-everything', '1.17.0'), { recursive: true });
  fs.writeFileSync(path.join(claude, 'settings.json'), JSON.stringify({
    enabledPlugins: { 'harness-everything@mkt': true },
    hooks: { Stop: [{ hooks: [{ type: 'command', command: 'node "/Users/me/dev/harness/v2/hooks/claude-code.js"' }] }] },
  }));
  const env = { ...baseEnv, USERPROFILE: baseEnv.HOME };
  const codex = core.handle({ host: 'codex', hook: 'session-start', session: 'sf5-codex', cwd: repo, env });
  assert.doesNotMatch(codex.context || '', /v1 plugin and v2 hooks are both on/);
  const cc = core.handle({ host: 'claude-code', hook: 'session-start', session: 'sf5-cc', cwd: repo, env });
  assert.match(cc.context || '', /v1 plugin and v2 hooks are both on/);
  // harness doctor still reports every probe unchanged.
  const doctor = spawnSync(process.execPath, [path.join(rootDir, 'v2/bin/harness.js'), 'doctor'], { encoding: 'utf8', env, windowsHide: true });
  assert.equal(doctor.status, 1);
  assert.match(doctor.stdout, /WARN v1-v2-both-inject/);
});

test('pr701-fix2: baseline moves only when HEAD moves, not on command text', t => {
  const readWitness = (repo, session) => {
    const file = path.join(stateDir(repo), 'witness.jsonl');
    return fs.readFileSync(file, 'utf8').trim().split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l)).filter(r => r.session === session);
  };

  // 1-3: commands that do not move HEAD must NOT forgive an untested shell edit.
  const noMoveCases = [
    ['git checkout src/other.js', (repo) => { fs.writeFileSync(path.join(repo, 'src/other.js'), 'module.exports = 99;\n'); git(repo, ['checkout', 'src/other.js']); }],
    ['git checkout -b fix', (repo) => git(repo, ['checkout', '-q', '-b', 'fix'])],
    ['git switch -c fix2', (repo) => git(repo, ['switch', '-q', '-c', 'fix2'])],
    ['git checkout HEAD -- src/other.js', (repo) => { fs.writeFileSync(path.join(repo, 'src/other.js'), 'module.exports = 99;\n'); git(repo, ['checkout', 'HEAD', '--', 'src/other.js']); }],
    ['git restore src/other.js', (repo) => { fs.writeFileSync(path.join(repo, 'src/other.js'), 'module.exports = 99;\n'); git(repo, ['restore', 'src/other.js']); }],
  ];
  for (let i = 0; i < noMoveCases.length; i++) {
    const [cmd, runGit] = noMoveCases[i];
    const { repo, env } = repoFixture(t);
    const fp = sense({ cwd: repo, env });
    const session = `fix2-nomove-${i}`;
    const initHead = git(repo, ['rev-parse', 'HEAD']);
    core.handle({ host: 'claude-code', hook: 'session-start', session, cwd: repo, env });
    fs.writeFileSync(path.join(repo, 'src/chunk.js'), 'module.exports = 42;\n');
    assert.ok(witness.gap(repo, session, fp), `shell edit triggers reminder before ${cmd}`);
    runGit(repo);
    core.handle({ host: 'claude-code', hook: 'post-action', session, cwd: repo, env, action: 'Bash', command: cmd, exitCode: 0 });
    assert.ok(witness.gap(repo, session, fp), `${cmd} did not move HEAD so Stop reminder must stay`);
    const stop = core.handle({ host: 'claude-code', hook: 'stop', session, cwd: repo, env });
    assert.ok(stop.stopReason, `${cmd} must still produce a Stop reminder`);
    assert.equal(readWitness(repo, session).filter(r => r.kind === 'baseline').length, 0, `${cmd} must not record a baseline`);
    const startRec = readWitness(repo, session).find(r => r.kind === 'session-start');
    assert.equal(startRec.head, initHead, `session-start records head for ${cmd}`);
  }

  // Outside a git repo, headCommit returns null.
  const noRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-norepo-'));
  t.after(() => fs.rmSync(noRepo, { recursive: true, force: true }));
  assert.equal(witness.headCommit(noRepo), null);

  // 4: git pull moving HEAD with no agent edits clears Stop reminder (both exitCode: 0 and Codex exitCode: null).
  for (const exitCode of [0, null]) {
    const { temp, repo, env } = repoFixture(t);
    const fp = sense({ cwd: repo, env });
    const session = `fix2-pull-${String(exitCode)}`;
    const remote = path.join(temp, 'remote.git');
    git(temp, ['clone', '-q', '--bare', repo, remote]);
    git(repo, ['remote', 'add', 'origin', remote]);
    git(repo, ['fetch', '-q', 'origin']);
    git(repo, ['branch', '--set-upstream-to=origin/main', 'main']);
    const other = path.join(temp, 'other');
    git(temp, ['clone', '-q', remote, other]);
    git(other, ['config', 'user.email', 'o@example.com']);
    git(other, ['config', 'user.name', 'O']);
    git(other, ['config', 'commit.gpgsign', 'false']);
    fs.writeFileSync(path.join(other, 'src/other.js'), 'module.exports = 77;\n');
    git(other, ['commit', '-qam', 'remote commit']);
    git(other, ['push', '-q', 'origin', 'main']);

    core.handle({ host: exitCode === null ? 'codex' : 'claude-code', hook: 'session-start', session, cwd: repo, env });
    git(repo, ['pull', '-q']);
    const newHead = git(repo, ['rev-parse', 'HEAD']);
    core.handle({ host: exitCode === null ? 'codex' : 'claude-code', hook: 'post-action', session, cwd: repo, env, action: 'Bash', command: 'git pull', exitCode });
    const baselines = readWitness(repo, session).filter(r => r.kind === 'baseline');
    assert.equal(baselines.length, 1, `git pull with exitCode=${exitCode} records a baseline`);
    assert.equal(baselines[0].head, newHead, `baseline stores new head for exitCode=${exitCode}`);
    assert.equal(witness.gap(repo, session, fp), null, `git pull with exitCode=${exitCode} keeps V3 no-reminder`);
  }

  // 5: git switch other to a branch at a different commit, no agent edits -> Stop reminder NOT shown.
  {
    const { repo, env } = repoFixture(t);
    const fp = sense({ cwd: repo, env });
    const session = 'fix2-switch';
    git(repo, ['checkout', '-q', '-b', 'other']);
    fs.writeFileSync(path.join(repo, 'src/other.js'), 'module.exports = 88;\n');
    git(repo, ['commit', '-qam', 'other commit']);
    const otherHead = git(repo, ['rev-parse', 'HEAD']);
    git(repo, ['checkout', '-q', 'main']);

    core.handle({ host: 'claude-code', hook: 'session-start', session, cwd: repo, env });
    git(repo, ['switch', '-q', 'other']);
    core.handle({ host: 'claude-code', hook: 'post-action', session, cwd: repo, env, action: 'Bash', command: 'git switch other', exitCode: 0 });
    const baselines = readWitness(repo, session).filter(r => r.kind === 'baseline');
    assert.equal(baselines.length, 1);
    assert.equal(baselines[0].head, otherHead);
    assert.equal(witness.gap(repo, session, fp), null, 'switching to another commit without agent edits clears reminder');
  }

  // 6: Agent Edit-tool edit, then git merge moving HEAD -> Stop reminder STILL shown.
  {
    const { repo, env } = repoFixture(t);
    const fp = sense({ cwd: repo, env });
    const session = 'fix2-agent-edit';
    git(repo, ['checkout', '-q', '-b', 'upstream']);
    fs.writeFileSync(path.join(repo, 'src/other.js'), 'module.exports = 123;\n');
    git(repo, ['commit', '-qam', 'upstream change']);
    git(repo, ['checkout', '-q', 'main']);

    core.handle({ host: 'claude-code', hook: 'session-start', session, cwd: repo, env });
    fs.writeFileSync(path.join(repo, 'src/chunk.js'), 'module.exports = 55;\n');
    core.handle({ host: 'claude-code', hook: 'post-action', session, cwd: repo, env, action: 'Edit', path: path.join(repo, 'src/chunk.js') });
    git(repo, ['merge', '-q', 'upstream']);
    core.handle({ host: 'claude-code', hook: 'post-action', session, cwd: repo, env, action: 'Bash', command: 'git merge upstream', exitCode: 0 });
    assert.ok(witness.gap(repo, session, fp), 'agent Edit-tool edit must still require a test after HEAD moves');
    const stop = core.handle({ host: 'claude-code', hook: 'stop', session, cwd: repo, env });
    assert.ok(stop.stopReason, 'Stop reminder must still be shown after agent Edit + merge');
  }
});

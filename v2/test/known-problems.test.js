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
  const env = { ...process.env, HARNESS_HOME: path.join(temp, 'home'), HOME: path.join(temp, 'user') };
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

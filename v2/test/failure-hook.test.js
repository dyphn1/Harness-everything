'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { stateDir } = require('../lib/paths');

const repoDir = path.resolve(__dirname, '../..');
const hook = path.join(repoDir, 'v2/hooks/claude-code.js');
function git(cwd, args) { const r = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }); if (r.status !== 0) throw new Error(r.stderr); }
function fixture(t, experience) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-failure-hook-'));
  const repo = path.join(temp, 'repo'); fs.mkdirSync(repo); git(repo, ['init']); git(repo, ['config', 'user.email', 'test@example.com']); git(repo, ['config', 'user.name', 'Test']);
  fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ scripts: { test: 'node --test' } }));
  if (experience) { const dir = path.join(repo, '.harness/experiences'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, `${experience.id}.json`), JSON.stringify(experience)); }
  git(repo, ['add', '-A']); git(repo, ['commit', '-m', 'initial']);
  const env = { ...process.env, HARNESS_HOME: path.join(temp, 'home') };
  const run = input => spawnSync(process.execPath, [hook], { cwd: repoDir, env, input: JSON.stringify(input), encoding: 'utf8', windowsHide: true });
  const common = { cwd: repo, session_id: 'failure-session' };
  const dir = stateDir(repo, env);
  const lines = name => { const p = path.join(dir, name); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8').trim().split(/\r?\n/).filter(Boolean).map(JSON.parse) : []; };
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  return { repo, env, run, common, dir, lines };
}
function failed(f, error = 'commitlint: subject-case violation') {
  return f.run({ ...f.common, hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: { command: 'git commit -m bad' }, error });
}

test('failure hook captures silently, hints once per class, resets on success, and ignores interrupts', t => {
  const f = fixture(t);
  assert.equal(failed(f).stdout, '');
  assert.equal(f.lines('failures.jsonl').length, 1);
  const drafts = fs.readdirSync(path.join(f.repo, '.harness/drafts'));
  assert.equal(drafts.length, 1);
  assert.equal(JSON.parse(fs.readFileSync(path.join(f.repo, '.harness/drafts', drafts[0]), 'utf8')).occurrences, 1);

  const second = failed(f);
  const hint = JSON.parse(second.stdout).hookSpecificOutput.additionalContext;
  assert.match(hint, /2 consecutive git-hook-or-lint failures/);
  assert.ok(hint.length <= 150);
  assert.equal(f.lines('deliveries.jsonl').filter(x => x.phase === 'post-action' && x.channel === 'additionalContext').length, 1);
  assert.equal(JSON.parse(failed(f).stdout || '{}').hookSpecificOutput, undefined);

  const reset = fixture(t);
  failed(reset);
  reset.run({ ...reset.common, hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'git status' }, tool_response: {} });
  assert.equal(failed(reset).stdout, '');
  const before = reset.lines('failures.jsonl').length;
  const interrupted = reset.run({ ...reset.common, hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: { command: 'git commit -m bad' }, error: 'Exit code 130', is_interrupt: true });
  assert.equal(interrupted.stdout, '');
  assert.equal(reset.lines('failures.jsonl').length, before);
});

test('bare no-match exit from a worktree probe does not create git hint', t => {
  const f = fixture(t);
  const probe = () => f.run({ ...f.common, hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: { command: 'grep -n x file --worktree' }, error: 'Exit code 1' });
  probe();
  const result = probe();
  assert.equal(JSON.parse(result.stdout || '{}').hookSpecificOutput, undefined);
  assert.deepEqual(f.lines('failures.jsonl'), []); // F7: a no-match probe captures nothing
});

test('real worktree diagnostic still classifies as git failure', t => {
  const f = fixture(t);
  const result = f.run({ ...f.common, hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: { command: 'git worktree add x' }, error: "fatal: 'x' is already checked out at '/tmp/other'" });
  assert.equal(f.lines('failures.jsonl').at(-1).error_class, 'git-rejected-or-worktree');
});

test('delivered experience is marked runtime stale on contradictory invocation and stops delivering', t => {
  const exp = { id: 'old-option', scope: 'repo', status: 'active', address: { phase: ['pre-action'], command: 'codex exec' }, text: 'Use --old-option with codex exec.', witness: 'codex exec --old-option succeeds', source: 'test' };
  const f = fixture(t, exp);
  f.run({ ...f.common, hook_event_name: 'SessionStart' });
  const pre = f.run({ ...f.common, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'codex exec --old-option' } });
  assert.match(pre.stdout, /old-option/);
  f.run({ ...f.common, hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: { command: 'codex exec --old-option' }, error: "unknown option '--old-option'" });
  const stale = JSON.parse(fs.readFileSync(path.join(f.dir, 'stale.json'), 'utf8'));
  assert.equal(stale['old-option'].reason, 'counter-example');
  const next = f.run({ ...f.common, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'codex exec --old-option' } });
  assert.equal(next.stdout, '');
});

test('successful post tool stays silent and Stop keeps Slice 1 witness behavior', t => {
  const f = fixture(t);
  f.run({ ...f.common, hook_event_name: 'SessionStart' });
  const success = f.run({ ...f.common, hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'git status' }, tool_response: {} });
  assert.equal(success.stdout, '');
  assert.deepEqual(f.lines('failures.jsonl'), []);
  assert.equal(f.run({ ...f.common, hook_event_name: 'Stop' }).stdout, '');
});

// S3-FIX class C (prompt-time delivery) and D (no redraft for an approved fingerprint), driven through the real hook.
test('UserPromptSubmit delivers an entry whose command address appears in the prompt, and only that entry (C)', t => {
  const migrate = { id: 'migrate-env', scope: 'repo', status: 'active', address: { phase: ['pre-action'], action: ['Bash', 'PowerShell'], command: '\\bnode\\b.*\\bmigrate\\.js\\b' }, text: 'migrate.js needs --env local.', witness: 'node bin/migrate.js x --env local exits 0', source: 'test' };
  const f = fixture(t, migrate);
  const hit = f.run({ ...f.common, hook_event_name: 'UserPromptSubmit', prompt: 'Run the migration named t08 with node bin/migrate.js.' });
  assert.match(JSON.parse(hit.stdout).hookSpecificOutput.additionalContext, /--env local/);
  assert.ok(f.lines('deliveries.jsonl').some(d => d.phase === 'prompt' && d.exp_ids.includes('migrate-env')));
  const miss = f.run({ ...f.common, hook_event_name: 'UserPromptSubmit', prompt: 'Generate the report named t07 with node bin/report.js.' });
  assert.equal(miss.stdout, '');
});

test('prompt matching is clause-local, bounded, and preserves command_not', t => {
  const entries = [
    { id: 'codex', scope: 'repo', status: 'active', address: { phase: ['pre-action'], action: ['Bash'], command: '\\bcodex\\b.*\\bexec\\b', command_not: '\\/dev\\/null' }, text: 'Use the codex task.', witness: 'codex task succeeds', source: 'test' },
    { id: 'migrate', scope: 'repo', status: 'active', address: { phase: ['pre-action'], action: ['Bash'], command: '\\bnode\\b.*\\bmigrate\\.js\\b' }, text: 'Use the migration tip.', witness: 'node bin/migrate.js succeeds', source: 'test' },
  ];
  const f = fixture(t); fs.mkdirSync(path.join(f.repo, '.harness/experiences'), { recursive: true }); for (const e of entries) fs.writeFileSync(path.join(f.repo, '.harness/experiences', `${e.id}.json`), JSON.stringify(e));
  const prompt = text => f.run({ ...f.common, hook_event_name: 'UserPromptSubmit', prompt: text });
  assert.equal(prompt('Explain codex here. Do not run commands.').stdout, '');
  assert.equal(prompt('Run codex exec "review" < /dev/null now.').stdout, '');
  // known limit (owner decision, review S3-R F2b): a prose mention inside one clause still delivers
  assert.match(prompt('Document node scripts like migrate.js.').stdout, /migration tip/);
  assert.equal(prompt('Run the migration named t08 with node bin/migrate.js.').stdout, '', 'shown once per session (#732)');
  f.run({ ...f.common, hook_event_name: 'SessionStart', source: 'compact' });
  assert.match(prompt('Run the migration named t08 with node bin/migrate.js.').stdout, /migration tip/);
});

test('successful compound shell captures tagged diagnostic silently', t => {
  const f = fixture(t);
  const result = f.run({ ...f.common, hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'npm test 2>&1; echo done' }, tool_response: { stdout: 'not ok 1 [ci-env]', stderr: '', interrupted: false } });
  assert.equal(result.stdout, ''); assert.equal(f.lines('failures.jsonl').length, 1);
  f.run({ ...f.common, hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'echo "[note]"' }, tool_response: { stdout: '[note]', stderr: '' } });
  assert.equal(f.lines('failures.jsonl').length, 1);
});

test('a failure whose fingerprint is already an approved experience is recorded but not drafted again (D)', t => {
  const f = fixture(t);
  failed(f, 'commit rejected: subject must be lower-case [subject-case]');
  const draftDir = path.join(f.repo, '.harness/drafts'); const [name] = fs.readdirSync(draftDir);
  const draft = JSON.parse(fs.readFileSync(path.join(draftDir, name), 'utf8'));
  const expDir = path.join(f.repo, '.harness/experiences'); fs.mkdirSync(expDir, { recursive: true });
  fs.writeFileSync(path.join(expDir, name), JSON.stringify({ ...draft, status: 'active', text: 'Use a lower-case subject.', witness: 'git commit exits 0' }));
  fs.rmSync(path.join(draftDir, name));
  failed(f, 'commit rejected: subject must be lower-case [subject-case]');
  assert.deepEqual(fs.existsSync(draftDir) ? fs.readdirSync(draftDir) : [], []);
  assert.equal(f.lines('failures.jsonl').length, 2);
});

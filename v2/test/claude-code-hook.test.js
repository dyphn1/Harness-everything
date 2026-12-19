'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { stateDir } = require('../lib/paths');

const rootDir = path.resolve(__dirname, '../..');
const hook = path.join(rootDir, 'v2/hooks/claude-code.js');
function git(cwd, args) { const r = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }); if (r.status) throw new Error(r.stderr); return r.stdout.trim(); }
function fixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-claude-hook-'));
  const repo = path.join(temp, 'repo'); fs.mkdirSync(repo); git(repo, ['init']); git(repo, ['config', 'user.email', 'test@example.com']); git(repo, ['config', 'user.name', 'Test']);
  fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ scripts: { test: 'node --test' } }));
  fs.mkdirSync(path.join(repo, '.harness/experiences'), { recursive: true }); fs.mkdirSync(path.join(repo, 'src'));
  fs.writeFileSync(path.join(repo, 'src/app.js'), 'initial\n');
  fs.writeFileSync(path.join(repo, '.harness/experiences/npm-tip.json'), JSON.stringify({ id: 'npm-tip', scope: 'repo', status: 'active', address: { phase: ['pre-action'], command: 'npm test' }, text: 'Run the focused checks.', witness: 'test exits 0', source: 'E-0003' }));
  git(repo, ['add', '-A']); git(repo, ['commit', '-m', 'initial']);
  const env = { ...process.env, HARNESS_HOME: path.join(temp, 'harness-home') };
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const run = input => spawnSync(process.execPath, [hook], { input: JSON.stringify(input), encoding: 'utf8', env, cwd: rootDir, windowsHide: true });
  const common = { cwd: repo, session_id: 's1' };
  const read = () => { const file = path.join(stateDir(repo, env), 'witness.jsonl'); return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''; };
  return { temp, repo, env, run, common, read };
}

test('Claude Code hook follows traced event shapes end to end', async t => {
  const f = fixture(t);
  const start = f.run({ ...f.common, hook_event_name: 'SessionStart', source: 'startup', transcript_path: '/tmp/t' });
  assert.equal(start.status, 0); assert.match(JSON.parse(start.stdout).hookSpecificOutput.additionalContext, /test npm test/);
  assert.match(f.read(), /session-start/);
  let files = fs.readdirSync(stateDir(f.repo, f.env));
  assert.ok(files.includes('deliveries.jsonl'));
  const matched = f.run({ ...f.common, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'npm test' } });
  assert.match(JSON.parse(matched.stdout).hookSpecificOutput.additionalContext, /Run the focused checks/);
  assert.match(fs.readFileSync(path.join(stateDir(f.repo, f.env), 'deliveries.jsonl'), 'utf8'), /npm-tip/);
  assert.equal(f.run({ ...f.common, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git status' } }).stdout, '');
  const sub = path.join(f.repo, 'src'); fs.mkdirSync(path.join(sub, 'child'));
  const moved = f.run({ ...f.common, cwd: path.join(sub, 'child'), hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git status' } });
  assert.match(JSON.parse(moved.stdout).hookSpecificOutput.additionalContext, /cwd src\/child/);
  f.run({ ...f.common, hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'npm test' }, tool_response: {} });
  f.run({ ...f.common, hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: { command: 'npm test' }, error: 'Exit code 3' });
  assert.match(f.read(), /"exitCode":3/); assert.match(f.read(), /"exitCode":0/);
  f.run({ ...f.common, hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: 'src/app.js', new_string: 'edited' } });
  const blocked = f.run({ ...f.common, hook_event_name: 'Stop' });
  assert.deepEqual(JSON.parse(blocked.stdout).decision, 'block');
  let state = stateDir(f.repo, f.env);
  assert.match(fs.readFileSync(path.join(state, 'observations.jsonl'), 'utf8'), /"witness_pass":false/);
  const active = f.run({ ...f.common, hook_event_name: 'Stop', stop_hook_active: true }); assert.equal(active.stdout, '');
  f.run({ ...f.common, hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'npm test' }, tool_response: {} });
  const quiet = f.run({ ...f.common, hook_event_name: 'Stop' }); assert.equal(quiet.stdout, '');
  assert.match(fs.readFileSync(path.join(state, 'observations.jsonl'), 'utf8'), /"witness_pass":true/);
  assert.equal(f.run('{bad').stdout, '');
  assert.equal(f.run({ hook_event_name: 'SessionStart' }).stdout, '');
});

test('path-addressed experience fires on an absolute Edit path from the host', t => {
  const f = fixture(t);
  fs.writeFileSync(path.join(f.repo, '.harness/experiences/src-tip.json'), JSON.stringify({ id: 'src-tip', scope: 'repo', status: 'active', address: { phase: ['pre-action'], action: ['Edit'], path: '^src/.*\\.js$' }, text: 'Source edit tip.', witness: 'n/a', source: 'test' }));
  f.run({ ...f.common, hook_event_name: 'SessionStart', source: 'startup' });
  const r = f.run({ ...f.common, hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: path.join(f.repo, 'src', 'app.js'), old_string: 'initial', new_string: 'next' } });
  assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, /Source edit tip/);
  const miss = f.run({ ...f.common, hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: path.join(f.repo, 'README.md'), old_string: 'a', new_string: 'b' } });
  assert.equal(miss.stdout, '');
});

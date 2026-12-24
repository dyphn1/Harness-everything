#!/usr/bin/env node
'use strict';

// A card closes when the session itself runs its accept command, through the shipped hook scripts.

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const ACCEPT = 'node pass.js';
const CARRIER = { 'claude-code': 'experience-deliver.js', codex: 'codex-experience-deliver.js' };

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'board-close-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const repo = path.join(dir, 'repo');
  fs.mkdirSync(repo);
  for (const args of [['init', '-q'], ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'start']]) {
    assert.equal(spawnSync('git', args, { cwd: repo }).status, 0);
  }
  const env = { ...process.env, HOME: dir, USERPROFILE: dir, HARNESS_HOME: path.join(dir, 'home'), HARNESS_BOARD: path.join(dir, 'board'), HARNESS_ITEM: 'one' };
  const cli = (args, input) => spawnSync(process.execPath, [path.join(root, 'bin', 'cli.js'), ...args], { cwd: repo, env, input, encoding: 'utf8' });
  assert.equal(cli(['board', 'init']).status, 0);
  const added = cli(['board', 'add', 'one', '--json', '-'], JSON.stringify({ id: 'one', title: 'One', owner: 'w', write_set: ['a.js'], accept: ACCEPT }));
  assert.equal(added.status, 0, added.stderr);
  const hook = (host, payload) => {
    const result = spawnSync(process.execPath, [path.join(root, 'hooks', 'scripts', CARRIER[host])], {
      cwd: repo, env, encoding: 'utf8',
      input: JSON.stringify({ hook_event_name: 'PostToolUse', session_id: 'real', cwd: repo, tool_name: 'Bash', tool_input: { command: ACCEPT }, ...payload }),
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout ? JSON.parse(result.stdout).hookSpecificOutput.additionalContext : '';
  };
  const rows = () => {
    const file = path.join(env.HARNESS_BOARD, 'witness', 'one.jsonl');
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : [];
  };
  const status = () => /\| one \| (\w+) \|/.exec(cli(['board', 'show']).stdout)[1];
  return { hook, rows, status, home: env.HARNESS_HOME };
}

const ok = { stdout: 'ok', stderr: '', interrupted: false };

test('Claude Code: a passing own run closes the card and names what is next', t => {
  const f = fixture(t);
  assert.match(f.hook('claude-code', { tool_response: ok }), /Next: Nothing\. Card one is closed\./);
  assert.equal(f.status(), 'done');
  assert.deepEqual(f.rows().map(({ kind, session, exitCode }) => ({ kind, session, exitCode })), [{ kind: 'accept', session: 'real', exitCode: 0 }]);
});

test('Claude Code: a failing own run marks the card as failing', t => {
  const f = fixture(t);
  f.hook('claude-code', { hook_event_name: 'PostToolUseFailure', error: 'Exit code 3\nboom' });
  assert.equal(f.status(), 'failing');
  assert.equal(f.rows().at(-1).exitCode, 3);
});

test('Claude Code: a result that is not final records nothing', t => {
  const f = fixture(t);
  f.hook('claude-code', { tool_input: { command: ACCEPT, run_in_background: true }, tool_response: { ...ok, backgroundTaskId: 'b1' } });
  f.hook('claude-code', { tool_response: { ...ok, backgroundTaskId: 'b2' } }); // moved to the background after a while
  f.hook('claude-code', { tool_response: { ...ok, interrupted: true } });
  f.hook('claude-code', { hook_event_name: 'PostToolUseFailure', error: 'stopped', is_interrupt: true });
  assert.deepEqual(f.rows(), []);
  assert.equal(f.status(), 'open');
});

test('Codex: only a real exit code counts', t => {
  const f = fixture(t);
  f.hook('codex', { tool_response: 'ok' });
  assert.deepEqual(f.rows(), [], 'text output says nothing about the exit code');
  assert.match(f.hook('codex', { tool_response: { exit_code: 0, output: 'ok' } }), /Card one is closed/);
  assert.equal(f.status(), 'done');
});

test('any other command records nothing and stays silent', t => {
  const f = fixture(t);
  for (const command of ['node other.js', `echo "${ACCEPT}"`, `${ACCEPT} || true`, `${ACCEPT}; echo done`]) {
    assert.equal(f.hook('claude-code', { tool_input: { command }, tool_response: ok }), '', command);
  }
  assert.deepEqual(f.rows(), []);
  assert.equal(fs.existsSync(path.join(f.home, 'state')), false, 'no other state is written');
});

test('Claude Code calls the script after a shell command', () => {
  const { hooks } = JSON.parse(fs.readFileSync(path.join(root, 'hooks', 'hooks.json'), 'utf8'));
  for (const tool of ['Bash', 'PowerShell']) {
    assert.ok(hooks.PostToolUse.some(group => new RegExp(`^(?:${group.matcher || '.*'})$`).test(tool)
      && group.hooks.some(({ command }) => command.includes('/experience-deliver.js'))), tool);
  }
});

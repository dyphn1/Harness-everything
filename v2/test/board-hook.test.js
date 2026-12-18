'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const board = require('../lib/board');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-board-hook-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const repo = path.join(root, 'repo'); fs.mkdirSync(repo);
  const git = (args) => { const r = spawnSync('git', args, { cwd: repo, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };
  git(['init']); git(['config', 'user.email', 'test@example.com']); git(['config', 'user.name', 'Test']);
  fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ scripts: { test: 'node --test' } }));
  fs.writeFileSync(path.join(repo, 'a.js'), 'base'); git(['add', '.']); git(['commit', '-m', 'base']);
  const home = path.join(root, 'harness-home'); fs.mkdirSync(home);
  const boardDir = path.join(root, 'board'); fs.mkdirSync(path.join(boardDir, 'items'), { recursive: true });
  fs.mkdirSync(path.join(boardDir, 'witness'));
  board.addCard(boardDir, { id: 'card-1', title: 'Do task', owner: 'worker', write_set: ['a.js'], accept: 'node --test v2/test/card.test.js' });
  const env = { ...process.env, HARNESS_HOME: home, HARNESS_BOARD: boardDir, HARNESS_ITEM: 'card-1' };
  const hook = path.resolve(__dirname, '../hooks/claude-code.js');
  const run = (event) => {
    const r = spawnSync(process.execPath, [hook], { cwd: repo, env, input: JSON.stringify({ session_id: 's', cwd: repo, ...event }), encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr); return r.stdout ? JSON.parse(r.stdout) : null;
  };
  return { root, repo, boardDir, run };
}

test('real Claude hook delivers item, warns outside write set, records only accept command, and enforces fresh witness', (t) => {
  const f = fixture(t);
  const start = f.run({ hook_event_name: 'SessionStart' });
  assert.match(start.hookSpecificOutput.additionalContext, /Done when:/);
  const hint = f.run({ hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: 'outside.js' } });
  assert.match(hint.hookSpecificOutput.additionalContext, /outside item card-1/);
  fs.writeFileSync(path.join(f.repo, 'a.js'), 'inside');
  assert.equal(f.run({ hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: 'a.js' } }), null);
  f.run({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'echo "node --test v2/test/card.test.js"' }, tool_response: {} });
  assert.equal(fs.existsSync(path.join(f.boardDir, 'witness/card-1.jsonl')), false);
  f.run({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'node --test v2/test/card.test.js' }, tool_response: {} });
  const accepts = fs.readFileSync(path.join(f.boardDir, 'witness/card-1.jsonl'), 'utf8').trim().split(/\r?\n/);
  assert.equal(accepts.length, 1);
  assert.equal(JSON.parse(accepts[0]).kind, 'accept');
  assert.equal(f.run({ hook_event_name: 'Stop' }), null);
  fs.writeFileSync(path.join(f.repo, 'a.js'), 'later edit');
  assert.match(f.run({ hook_event_name: 'Stop' }).reason, /item card-1 is not done/);
  assert.equal(f.run({ hook_event_name: 'Stop', stop_hook_active: true }), null);
});

test('no board retains solo stop behavior', (t) => {
  const f = fixture(t);
  const noBoard = { ...process.env, HARNESS_HOME: path.join(f.root, 'solo-home') };
  delete noBoard.HARNESS_BOARD; delete noBoard.HARNESS_ITEM;
  const hook = path.resolve(__dirname, '../hooks/claude-code.js');
  const run = (event) => spawnSync(process.execPath, [hook], { cwd: f.repo, env: noBoard, input: JSON.stringify({ session_id: 'solo', cwd: f.repo, ...event }), encoding: 'utf8' }).stdout;
  run({ hook_event_name: 'SessionStart' });
  fs.writeFileSync(path.join(f.repo, 'a.js'), 'changed');
  assert.match(JSON.parse(run({ hook_event_name: 'Stop' })).reason, /no passing test run/);
});

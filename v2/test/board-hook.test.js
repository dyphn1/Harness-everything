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

// Review S2-R class A/B/C regressions (F1 F2 F3 F4 F5 F6).
test('chained, masked or relocated accept commands never forge done (F1)', (t) => {
  for (const command of ['true || node --test v2/test/card.test.js', 'node --test v2/test/card.test.js || true', 'cd /tmp && node --test v2/test/card.test.js']) {
    const f = fixture(t);
    f.run({ hook_event_name: 'SessionStart' });
    f.run({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command }, tool_response: {} });
    assert.notEqual(board.deriveStatus(f.boardDir, 'card-1', f.repo).status, 'done', command);
    assert.match(f.run({ hook_event_name: 'Stop', stop_hook_active: false }).reason, /not done/, command);
  }
  const f = fixture(t);
  f.run({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'CI=1 node --test v2/test/card.test.js' }, tool_response: {} });
  assert.equal(board.deriveStatus(f.boardDir, 'card-1', f.repo).status, 'done');
});

test('a failing accept after a pass is recorded and turns the item failing (F6)', (t) => {
  const f = fixture(t);
  f.run({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'node --test v2/test/card.test.js' }, tool_response: {} });
  f.run({ hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: { command: 'node --test v2/test/card.test.js' }, error: 'Exit code 1' });
  assert.equal(board.deriveStatus(f.boardDir, 'card-1', f.repo).status, 'failing');
});

test('no tree hash (cwd outside git) never counts as done, and a malformed witness line does not crash (F2, F5)', (t) => {
  const f = fixture(t);
  f.run({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'node --test v2/test/card.test.js' }, tool_response: {} });
  fs.appendFileSync(path.join(f.boardDir, 'witness', 'card-1.jsonl'), '{not json\n');
  assert.equal(board.deriveStatus(f.boardDir, 'card-1', f.repo).status, 'done');
  assert.notEqual(board.deriveStatus(f.boardDir, 'card-1', f.root).status, 'done');
});

test('view keeps the Done when footer within budget for CJK-heavy cards (F3)', (t) => {
  const f = fixture(t);
  const long = '測試內容'.repeat(70);
  board.addCard(f.boardDir, { id: 'cjk', title: '中文標題', owner: 'worker', write_set: ['b.js'], accept: 'node accept/cjk.js', slots: [1, 2, 3].map((n) => ({ name: `s${n}`, level: 'L1', value: long.slice(0, 290) })), notes: [long.slice(0, 190), long.slice(0, 190)] });
  for (let i = 0; i < 20; i++) board.addCard(f.boardDir, { id: `n${i}`, title: `鄰居項目${'很長'.repeat(30)}`, owner: 'worker', write_set: [`n${i}.js`], accept: 'node accept/n.js' });
  const out = board.view(f.boardDir, 'cjk', { cwd: f.repo });
  assert.ok(out.length <= 1600); assert.match(out, /Done when:/);
});

test('accept paths inside the write set are rejected after normalization (F4)', () => {
  const base = { id: 'x', title: 't', owner: 'w' };
  for (const [write_set, accept] of [[['src'], 'node src/a.test.js'], [['src/a.js'], 'node ./src/a.js'], [['src/a.js'], 'node src\\a.js'], [['src/'], 'node src/../src/a.js']]) {
    assert.notDeepEqual(board.validateCard({ ...base, write_set, accept }), [], `${write_set} / ${accept}`);
  }
  assert.deepEqual(board.validateCard({ ...base, write_set: ['src/a.js'], accept: 'node accept/a.js' }), []);
});

test('with an active card the environment header names its accept command, not the repo suite', (t) => {
  const f = fixture(t);
  const start = f.run({ hook_event_name: 'SessionStart' }).hookSpecificOutput.additionalContext;
  const header = start.split('\n').find(l => l.startsWith('cwd '));
  assert.match(header, /test node --test v2\/test\/card\.test\.js/);
  assert.doesNotMatch(header, /test node --test$/);
});

test('a card with a check names no test suite, and stop asks for the confirmation', (t) => {
  const f = fixture(t);
  board.addCard(f.boardDir, { id: 'doc', title: 'Doc', owner: 'worker', write_set: ['a.md'], check: 'the page matches the decision' });
  const env = { ...process.env, HARNESS_HOME: path.join(f.root, 'doc-home'), HARNESS_BOARD: f.boardDir, HARNESS_ITEM: 'doc' };
  const run = (event) => spawnSync(process.execPath, [path.resolve(__dirname, '../hooks/claude-code.js')], { cwd: f.repo, env, input: JSON.stringify({ session_id: 'doc', cwd: f.repo, ...event }), encoding: 'utf8' }).stdout;
  const start = JSON.parse(run({ hook_event_name: 'SessionStart' })).hookSpecificOutput.additionalContext;
  assert.match(start, /test none, this card closes with harness board confirm/);
  assert.doesNotMatch(start, /npm test/);
  assert.match(JSON.parse(run({ hook_event_name: 'Stop' })).reason, /Confirm its check/);
  board.confirm(f.boardDir, 'doc', { what: 'read', evidence: 'a.md', by: 'owner' });
  assert.equal(run({ hook_event_name: 'Stop' }), '');
});

test('a record without a usable time is not counted', (t) => {
  const f = fixture(t);
  board.addCard(f.boardDir, { id: 'doc', title: 'Doc', owner: 'worker', write_set: ['a.md'], check: 'x' });
  fs.writeFileSync(path.join(f.boardDir, 'witness', 'doc.jsonl'), '{"kind":"confirm"}\n');
  assert.deepEqual(board.countCompleted(f.boardDir), []);
});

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
  const run = (event, cwd = repo) => {
    const r = spawnSync(process.execPath, [hook], { cwd, env, input: JSON.stringify({ session_id: 's', cwd, ...event }), encoding: 'utf8' });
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

test('cd accept closes only from the folder left by that exact command', (t) => {
  const f = fixture(t);
  const sub = path.join(f.repo, 'sub'); fs.mkdirSync(path.join(sub, 'deep'), { recursive: true });
  const card = { ...board.loadCard(f.boardDir, 'card-1'), accept: 'cd sub && node --test v2/test/card.test.js' };
  fs.writeFileSync(path.join(f.boardDir, 'items/card-1.json'), JSON.stringify(card));
  f.run({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: card.accept }, tool_response: {} }, path.join(sub, 'deep'));
  assert.notEqual(board.deriveStatus(f.boardDir, 'card-1', f.repo).status, 'done', 'a run started in sub leaves at a different folder');
  f.run({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: card.accept }, tool_response: {} }, sub);
  assert.equal(board.deriveStatus(f.boardDir, 'card-1', f.repo).status, 'done');
});

test('the shipped hook closes a cd accept from the root, a folder and a submodule', (t) => {
  const { ownAcceptRun } = require('../lib/core');
  const git = (cwd, ...args) => { const r = spawnSync('git', ['-c', 'protocol.file.allow=always', '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };
  for (const kind of ['root', 'folder', 'submodule', 'elsewhere', 'unclear']) {
    const f = fixture(t);
    if (kind === 'submodule') {
      const source = path.join(f.root, 'source'); fs.mkdirSync(source);
      git(source, 'init', '-q'); git(source, 'commit', '-q', '--allow-empty', '-m', 'init');
      git(f.repo, 'submodule', '--quiet', 'add', source, 'mod/sub');
    } else fs.mkdirSync(path.join(f.repo, 'mod/sub', kind === 'folder' ? '' : 'mod/sub'), { recursive: true });
    const accept = 'cd "mod/sub" && node --test';
    fs.writeFileSync(path.join(f.boardDir, 'items/card-1.json'), JSON.stringify({ ...board.loadCard(f.boardDir, 'card-1'), accept }));
    const cwd = path.join(f.repo, { root: '', folder: 'mod/sub', submodule: 'mod/sub', elsewhere: 'mod/sub/mod/sub', unclear: 'mod/sub' }[kind]);
    ownAcceptRun({ cwd, env: { ...process.env, HARNESS_HOME: path.join(f.root, 'home'), HARNESS_BOARD: f.boardDir, HARNESS_ITEM: 'card-1' }, session: 's', command: accept, exitCode: 0 });
    assert.equal(board.deriveStatus(f.boardDir, 'card-1', f.repo).status === 'done', !['elsewhere', 'unclear'].includes(kind), kind);
    if (kind !== 'submodule') continue;
    // Without variables the card is chosen by its worktree, on the board of the outer repository.
    const env = { HARNESS_HOME: path.join(f.root, 'home2'), PATH: process.env.PATH };
    const dir = board.init(f.repo, { env });
    board.addCard(dir, { id: 'by-tree', title: 't', owner: 'o', worktree: '.', write_set: ['a.js'], accept });
    ownAcceptRun({ cwd, env, session: 's', command: accept, exitCode: 0 });
    assert.equal(board.deriveStatus(dir, 'by-tree', f.repo).status, 'done');
  }
});

test('a growing outside-file list does not repeat the card warning', (t) => {
  const f = fixture(t);
  const first = path.join(f.repo, 'outside-first.txt'); fs.writeFileSync(first, 'first');
  assert.match(f.run({ hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: 'a.js' } }).hookSpecificOutput.additionalContext, /outside item card-1/);
  fs.writeFileSync(path.join(f.repo, 'outside-second.txt'), 'second');
  assert.equal(f.run({ hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: 'a.js' } }), null);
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
  assert.match(start, /test none, this card closes with node ".+v2[\\/]bin[\\/]harness\.js" board confirm/);
  assert.doesNotMatch(start, /npm test/);
  assert.match(JSON.parse(run({ hook_event_name: 'Stop' })).reason, /Confirm its check/);
  board.confirm(f.boardDir, 'doc', { what: 'read', evidence: 'a.md', by: 'owner' });
  assert.equal(run({ hook_event_name: 'Stop' }), '');
});

test('v1 carrier records only a run whose exit code is the command\'s own', (t) => {
  const f = fixture(t);
  const { workContext } = require('../../hooks/scripts/lib/work-context');
  const env = { ...process.env, HOME: f.root, USERPROFILE: f.root, HARNESS_HOME: path.join(f.root, 'harness-home'), HARNESS_BOARD: f.boardDir, HARNESS_ITEM: 'card-1' };
  const payload = (extra) => ({ hook_event_name: 'PostToolUse', session_id: 's', cwd: f.repo, tool_name: 'Bash', tool_input: { command: 'node --test v2/test/card.test.js' }, tool_response: {}, ...extra });
  const witnessFile = path.join(f.boardDir, 'witness/card-1.jsonl');
  // exit 1 that Claude Code reports as a success (grep, diff, test)
  assert.equal(workContext('claude-code', payload({ tool_response: { returnCodeInterpretation: 'No matches found' } }), env), null);
  // a failure that is not an exit code, such as a timeout or a refused call
  assert.equal(workContext('claude-code', payload({ hook_event_name: 'PostToolUseFailure', error: 'Command timed out' }), env), null);
  assert.equal(workContext('codex', payload({ tool_response: { is_error: true } }), env), null);
  assert.equal(fs.existsSync(witnessFile), false);
  assert.match(workContext('claude-code', payload({ tool_name: 'PowerShell' }), env), /^Next: /);
  assert.equal(fs.readFileSync(witnessFile, 'utf8').trim().split('\n').length, 1);
  // a long output must not lose the run
  const adapter = path.resolve(__dirname, '../../hooks/scripts/experience-deliver.js');
  const big = spawnSync(process.execPath, [adapter], { cwd: f.repo, env, input: JSON.stringify(payload({ tool_response: { stdout: 'x'.repeat(200 * 1024) } })), encoding: 'utf8' });
  assert.match(big.stdout, /Next: /);
});

test('a record without a usable time is not counted', (t) => {
  const f = fixture(t);
  board.addCard(f.boardDir, { id: 'doc', title: 'Doc', owner: 'worker', write_set: ['a.md'], check: 'x' });
  fs.writeFileSync(path.join(f.boardDir, 'witness', 'doc.jsonl'), '{"kind":"confirm"}\n');
  assert.deepEqual(board.countCompleted(f.boardDir), []);
});

function nextFixture(t) {
  const f = fixture(t);
  const cli = path.resolve(__dirname, '../../bin/cli.js');
  const env = { ...process.env, HARNESS_HOME: path.join(f.root, 'next-home'), HARNESS_BOARD: path.join(f.root, 'next-board') };
  delete env.HARNESS_ITEM;
  const board2 = (args, { input, item, cwd = f.repo } = {}) => {
    const r = spawnSync(process.execPath, [cli, ...args], { cwd, env: item ? { ...env, HARNESS_ITEM: item } : env, input, encoding: 'utf8' });
    return { status: r.status, text: `${r.stdout}${r.stderr}` };
  };
  const add = (card) => { const r = board2(['board', 'add', card.id, '--json', '-'], { input: JSON.stringify({ title: `Title ${card.id}`, owner: 'w', write_set: ['a.js'], accept: 'node pass.js', ...card }) }); assert.equal(r.status, 0, r.text); };
  const start = (item, source = 'startup', host = 'claude-code', extra = {}) => {
    const r = spawnSync(process.execPath, [path.resolve(__dirname, `../hooks/${host}.js`)], { cwd: f.repo, env: item ? { ...env, HARNESS_ITEM: item } : env, input: JSON.stringify({ hook_event_name: 'SessionStart', source, session_id: 'real', cwd: f.repo, ...extra }), encoding: 'utf8' });
    return JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
  };
  const log = () => { const file = path.join(env.HARNESS_BOARD, 'next.jsonl'); return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []; };
  const result = (code) => fs.writeFileSync(path.join(f.repo, 'pass.js'), `process.exit(${code});\n`);
  assert.equal(board2(['board', 'init']).status, 0);
  result(0);
  return { ...f, run: board2, add, start, log, result };
}
const tdd = { id: 'harness-everything:tdd', first: 'write a failing test' };

test('the next line follows the state of the current card', (t) => {
  const f = nextFixture(t);
  f.add({ id: 'one', skill: tdd });
  f.add({ id: 'two', depends_on: ['one'], skill: { id: 'code-review', first: 'read the diff' } });
  const next = (item) => f.run(['board', 'next'], { item }).text.split('\n')[0];
  assert.equal(next('one'), 'Next: Card one. Load the `harness-everything:tdd` skill, then write a failing test.');
  assert.equal(next('two'), 'Next: Card two. Do not start yet. It waits for one.');
  assert.match(next('typo'), /^Next: HARNESS_ITEM names typo, which is not on this board/, 'never another card');
  f.result(1); assert.equal(f.run(['verify', '--item', 'one']).status, 1);
  assert.match(next('one'), /^Next: Card one\. Fix what its check reports/);
  assert.match(next(), /^Next: Card one\. Fix what its check reports/, 'also when it is offered as the next card');
  f.result(0);
  assert.match(f.run(['verify', '--item', 'one']).text, /Next: Card two\. Load the `code-review` skill, then read the diff\./, 'the coordinator sees the next card on closing');
  assert.match(f.run(['verify', '--item', 'one'], { item: 'one' }).text, /Next: Nothing\. Card one is closed\.\n$/, 'a worker is not sent on');
  fs.writeFileSync(path.join(f.repo, 'a.js'), 'later');
  assert.match(next('one'), /^Next: Card one\. Files changed since it passed/);
  assert.match(next(), /^Next: Card two\./, 'a stale card neither returns nor blocks the next one');
});

test('a start records the commit it began from, so the work can be done again', (t) => {
  const f = nextFixture(t);
  const git = (...args) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: f.repo, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  f.add({ id: 'one' });
  git('add', '-A'); git('commit', '-qm', 'start', '--allow-empty');
  f.start('one');
  fs.writeFileSync(path.join(f.repo, 'untracked.js'), 'x');
  f.start('one');
  assert.deepEqual(f.log().map(({ commit, clean }) => ({ commit, clean })), [{ commit: git('rev-parse', 'HEAD'), clean: true }, { commit: git('rev-parse', 'HEAD'), clean: false }]);
});

test('a renamed skill is shown by its current name', (t) => {
  const f = nextFixture(t);
  const line = (id, skill) => { f.add({ id, skill: { id: skill, first: 'look' } }); return f.run(['board', 'next'], { item: id }).text; };
  assert.match(line('old', 'harness-everything:diagnose'), /Load the `harness-everything:failure-diagnose` skill/);
  assert.match(line('now', 'harness-everything:tdd'), /`harness-everything:tdd`/);
  assert.match(line('other', 'diagnose'), /`diagnose`/, 'without the prefix it may be a skill of someone else');
  assert.match(line('odd', 'harness-everything:constructor'), /`harness-everything:constructor`/);
});

test('ready cards: most awaited first, then by id, without those of another worktree', (t) => {
  const f = nextFixture(t);
  const other = path.join(f.root, 'other');
  assert.equal(spawnSync('git', ['worktree', 'add', '-q', other], { cwd: f.repo }).status, 0);
  f.add({ id: 'a-late' }); f.add({ id: 'm-awaited' }); f.add({ id: 'z-waits', depends_on: ['m-awaited'] });
  f.add({ id: 'a' }); f.add({ id: 'a-b' });
  f.add({ id: 'taken', worktree: other }); f.add({ id: 'gone', worktree: path.join(f.root, 'removed') });
  const ready = JSON.parse(f.run(['board', 'next', '--json']).text).ready.map((c) => c.id);
  assert.deepEqual(ready, ['m-awaited', 'a', 'a-b', 'a-late', 'gone']);
  // A card that passed and then failed again is offered again.
  f.run(['verify', '--item', 'm-awaited']); f.result(1); f.run(['verify', '--item', 'm-awaited']);
  assert.deepEqual(JSON.parse(f.run(['board', 'next', '--json']).text).ready[0].id, 'm-awaited');
});

test('a session start ends with the line and records only what it recommended', (t) => {
  const f = nextFixture(t);
  f.add({ id: 'one', skill: tdd }); f.add({ id: 'two', depends_on: ['one'], skill: tdd });
  assert.match(f.start('one'), /Next: Card one\. Load the `harness-everything:tdd` skill, then write a failing test\.$/);
  f.start('two', 'compact', 'codex', { model: 'some-model' });
  const { version } = require('../../package.json');
  const commit = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: f.repo, encoding: 'utf8' }).stdout.trim();
  assert.deepEqual(f.log().map(({ ts, ...row }) => row), [
    { host: 'claude-code', session: 'real', source: 'startup', model: null, harness: version, card: 'one', status: 'open', skill: 'harness-everything:tdd', ready: 1, commit, clean: false },
    { host: 'codex', session: 'real', source: 'compact', model: 'some-model', harness: version, card: 'two', status: 'blocked', skill: null, ready: 1, commit, clean: false },
  ]);
  assert.doesNotMatch(f.start(), /Next:/, 'silent without a current card');
  f.run(['board', 'next']); f.run(['verify', '--item', 'one']);
  assert.equal(f.log().length, 2, 'the command line has no session id, so it records nothing');
  // A closed card whose line names the next one: the record holds the skill that was shown.
  f.add({ id: 'mine', worktree: '.' }); f.run(['verify', '--item', 'mine']);
  assert.match(f.start(), /Next: Card two\. Load the `harness-everything:tdd` skill/);
  assert.equal(f.log().at(-1).card, 'mine'); assert.equal(f.log().at(-1).skill, 'harness-everything:tdd');
});

test('a long card keeps the next line, and a bad skill is refused', (t) => {
  const f = nextFixture(t);
  f.add({ id: 'long', skill: { id: 'tdd', first: 'x'.repeat(160) }, notes: Array.from({ length: 12 }, () => 'n'.repeat(200)) });
  const text = f.start('long');
  assert.match(text, /x{160}\.$/);
  const board2 = path.join(f.root, 'next-board');
  board.addCard(board2, { id: 'cjk', title: '題'.repeat(60), owner: 'w', write_set: ['a.md'], check: '查'.repeat(216), skill: { id: 'harness-everything:code-review', first: '做'.repeat(145) } });
  const view = board.view(board2, 'cjk', { cwd: f.repo, env: {} });
  assert.ok([...view].reduce((n, ch) => n + (ch.codePointAt(0) <= 0x7f ? 0.25 : 0.7), 0) <= 500, 'within the limit of a card');
  for (const skill of [{ id: 'tdd' }, { id: 'a b', first: 'x' }, { id: 'tdd', first: 'x'.repeat(161) }, { first: 'x' }, { id: null, first: 'x' }, 'tdd', null]) {
    assert.match(f.run(['board', 'add', 'bad', '--json', '-'], { input: JSON.stringify({ id: 'bad', title: 't', owner: 'w', write_set: ['a.js'], accept: 'true', skill }) }).text, /skill needs an id/);
  }
});

test('only a run that equals harness verify closes a card', (t) => {
  const f = nextFixture(t);
  const other = path.join(f.root, 'other');
  assert.equal(spawnSync('git', ['worktree', 'add', '-q', other], { cwd: f.repo }).status, 0);
  fs.mkdirSync(path.join(f.repo, 'sub'));
  f.add({ id: 'one', worktree: '.' });
  const env = { ...process.env, HOME: f.root, USERPROFILE: f.root, HARNESS_HOME: path.join(f.root, 'next-home'), HARNESS_BOARD: path.join(f.root, 'next-board'), HARNESS_ITEM: 'one' };
  const file = path.join(env.HARNESS_BOARD, 'witness', 'one.jsonl');
  const post = (script, payload) => {
    const r = spawnSync(process.execPath, [path.resolve(__dirname, '../../hooks/scripts', script)], { cwd: f.repo, env, encoding: 'utf8', input: JSON.stringify({ hook_event_name: 'PostToolUse', session_id: 's', cwd: f.repo, tool_name: 'Bash', tool_input: { command: 'node pass.js' }, tool_response: { stdout: '', stderr: '', interrupted: false }, ...payload }) });
    assert.equal(r.status, 0, r.stderr);
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').length : 0;
  };
  const claude = (payload) => post('experience-deliver.js', payload);
  const codex = (payload) => post('codex-experience-deliver.js', payload);
  assert.equal(claude({ cwd: path.join(f.repo, 'sub') }), 0, 'a subdirectory');
  assert.equal(claude({ cwd: other }), 0, 'another worktree than the one on the card');
  for (const command of ['A=1;echo node pass.js', 'A=1&&echo node pass.js', 'A=$(false) node pass.js', 'A=\\ node pass.js', 'A="x node pass.js', 'node\npass.js', 'node  pass.js']) assert.equal(claude({ tool_input: { command } }), 0, command);
  assert.equal(claude({ hook_event_name: 'PostToolUseFailure', error: 'Command timed out\nchild log: Exit code 1' }), 0, 'a timeout');
  assert.equal(codex({ tool_input: { command: 'node pass.js', workdir: f.root }, tool_response: { exit_code: 0 } }), 0, 'another folder on Codex');
  for (const extra of [{ is_error: true }, { success: false }, { ok: false }, { interrupted: true }, { backgroundTaskId: 'b' }]) assert.equal(codex({ tool_response: { exit_code: 0, ...extra } }), 0, JSON.stringify(extra));
  const link = path.join(f.root, 'link');
  fs.symlinkSync(f.repo, link, 'junction');
  assert.equal(codex({ tool_input: { command: 'node pass.js', workdir: link }, tool_response: { exit_code: 0 } }), 1, 'the same folder by another path');
  assert.equal(claude({ tool_input: { command: 'CI=1 node pass.js' } }), 2, 'a plain setting is fine');
});

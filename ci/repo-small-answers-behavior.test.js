#!/usr/bin/env node
'use strict';
// Commands say something useful when there is nothing to show, and the router reads "do not".
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const run = (t, script, args, { env = {}, input } = {}) => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-small-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const full = { ...process.env, HOME: dir, USERPROFILE: dir, HARNESS_HOME: path.join(dir, 'home'), HARNESS_STATE_HOME: path.join(dir, 'state') };
  for (const key of Object.keys(full)) if (/^(?:CODEX_|OPENCODE|ANTIGRAVITY|AGY|CLAUDE|HARNESS_(?!HOME$|STATE_HOME$))/.test(key)) delete full[key];
  return { dir, ...spawnSync(process.execPath, [path.join(ROOT, script), ...args], { cwd: dir, env: { ...full, ...env }, encoding: 'utf8', input }) };
};
const CORE = 'v2/bin/harness.js';

test('an empty list of lessons says so on stderr and keeps stdout empty', (t) => {
  const r = run(t, CORE, ['exp', 'list']);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /no active lessons yet/);
});

test('doctor does not claim that Harness is installed', (t) => {
  const r = run(t, CORE, ['doctor']);
  assert.match(r.stdout, /None of the \d+ known problems found\. This does not show whether Harness is installed/);
});

test('an empty board asks for a card and does not call everything closed', (t) => {
  const board = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-board-'));
  t.after(() => fs.rmSync(board, { recursive: true, force: true }));
  fs.mkdirSync(path.join(board, 'items'));
  const r = run(t, CORE, ['board', 'next'], { env: { HARNESS_BOARD: board } });
  assert.match(r.stdout, /has no cards yet/);
  assert.doesNotMatch(r.stdout, /closed/);
});

test('CODEX_HOME alone does not make the host codex', (t) => {
  assert.doesNotMatch(run(t, CORE, ['sense'], { env: { CODEX_HOME: '/x' } }).stdout, /host codex/);
  assert.match(run(t, CORE, ['sense'], { env: { CODEX_THREAD_ID: 'x' } }).stdout, /host codex/);
});

test('codex-hooks keeps JSON on stdout and explains it on stderr', (t) => {
  const r = run(t, 'scripts/codex-hooks-manage.js', ['status']);
  assert.equal(JSON.parse(r.stdout).installed, false);
  assert.match(r.stderr, /not installed.*codex-hooks install/);
});

test('a large activity that is not wanted does not make the work large', (t) => {
  const tier = (prompt) => /RECOMMENDED TIER: (Tier \d|Unclassified)/.exec(run(t, 'skills/workflow/harness-everything/scripts/tier-classify.js', [prompt]).stdout)[1];
  for (const prompt of ['先不開新功能，先整理文件', '不要重構，只修這個 bug', 'Do not start a new feature yet', 'Do not implement a new feature', '不要進行全面重構']) assert.notEqual(tier(prompt), 'Tier 3', prompt);
  for (const prompt of ['開發新功能：匯出 CSV', '不要重構，請重寫解析器', '不只重構，還要新功能', 'Not only refactor, also rename', 'Do not break the tests while you refactor the parser', 'refactor the module, no new feature']) assert.equal(tier(prompt), 'Tier 3', prompt);
});

test('the second prompt of a stage gets a short text that still asks for the label', (t) => {
  const env = { HARNESS_STATE_HOME: fs.mkdtempSync(path.join(os.tmpdir(), 'harness-state-')) };
  t.after(() => fs.rmSync(env.HARNESS_STATE_HOME, { recursive: true, force: true, maxRetries: 5 }));
  const input = JSON.stringify({ session_id: 'short', cwd: ROOT, prompt: 'Refactor the parser module' });
  env.HARNESS_WORKSPACE_ROOT = ROOT;
  const send = () => run(t, 'skills/workflow/harness-everything/scripts/prompt-route.js', [], { env, input }).stdout;
  assert.ok(send().length > 3000);
  const second = send();
  assert.ok(second.length < 800, `${second.length} characters`);
  assert.match(second, /suggested and not started/);
  assert.match(second, /harness-label \{"v":1/);
});

// Checklist of 2026-12-27: what somebody needs to take over a piece of work, and what a broken card does.
function project(t) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-handoff-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const repo = path.join(dir, 'repo');
  fs.mkdirSync(repo);
  spawnSync('git', ['init', '-q', '-b', 'topic/login'], { cwd: repo });
  const env = { ...process.env, HOME: dir, USERPROFILE: dir, HARNESS_HOME: path.join(dir, 'home'), HARNESS_STATE_HOME: path.join(dir, 'state'), HARNESS_BOARD: path.join(dir, 'board') };
  for (const key of ['HARNESS_ITEM', 'CODEX_HOME']) delete env[key];
  const cli = (args, input) => spawnSync(process.execPath, [path.join(ROOT, 'bin/cli.js'), ...args], { cwd: repo, env, encoding: 'utf8', input });
  const card = (id, owner, files) => cli(['board', 'add', id, '--json', '-'], JSON.stringify({ title: `Work ${id}`, owner, write_set: files, accept: 'node --test' }));
  cli(['board', 'init']);
  return { dir, repo, env, cli, card };
}

test('sense names the branch', (t) => {
  const p = project(t);
  assert.match(p.cli(['sense']).stdout, /branch topic\/login; worktree main/);
  assert.equal(JSON.parse(p.cli(['sense', '--json']).stdout).branch, 'topic/login');
});

test('a card leads to the work: how to take it, how to hand it out, who has it and what it shares', (t) => {
  const p = project(t);
  const added = p.card('api', 'Alice', ['src/api/']);
  assert.match(added.stdout, /harness\.js" board view api/);
  assert.match(added.stdout, /(?:harness|harness\.cmd|harness-everything@latest) dispatch --help/);
  p.card('login', 'Bob', ['src/api/login.js']);
  const next = p.cli(['board', 'next']).stdout;
  assert.match(next, /- api: Work api\n  owner Alice; files src\/api\/; may change the same files as login/);
  assert.deepEqual(JSON.parse(p.cli(['board', 'next', '--json']).stdout).ready.map(({ owner, overlaps }) => [owner, overlaps]), [['Alice', ['login']], ['Bob', ['api']]]);
  const start = spawnSync(process.execPath, [path.join(ROOT, 'v2/hooks/claude-code.js')], { cwd: p.repo, env: p.env, encoding: 'utf8', input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', session_id: 's', cwd: p.repo }) });
  assert.match(start.stdout, /2 open cards on the work board, none chosen/);
  // The hooks that are shipped, with no lesson on the machine.
  for (const [file, event] of [['experience-deliver.js', 'SessionStart'], ['codex-experience-deliver.js', 'SessionStart'], ['subagent-context.js', 'SubagentStart'], ['codex-subagent-start.js', 'SubagentStart']]) {
    const shipped = spawnSync(process.execPath, [path.join(ROOT, 'hooks/scripts', file)], { cwd: p.repo, env: p.env, encoding: 'utf8', input: JSON.stringify({ hook_event_name: event, source: 'startup', session_id: `s-${file}`, agent_id: 'a', agent_type: 'x', cwd: p.repo }) });
    assert.match(shipped.stdout, /api \(/, `${file}: ${shipped.stdout}${shipped.stderr}`);
  }
});

test('one broken card is named and hides nothing, and a missing id runs no gate', (t) => {
  const p = project(t);
  p.card('good', 'Alice', ['src/']);
  fs.writeFileSync(path.join(p.dir, 'board', 'items', 'bad.json'), '{');
  for (const args of [['board', 'show'], ['board', 'view', 'good'], ['board', 'next']]) {
    const r = p.cli(args);
    assert.equal(r.status, 0, args.join(' ') + r.stderr);
    assert.match(r.stdout, /good/);
    assert.match(r.stderr, /cannot be read and is left out.*bad\.json/);
  }
  // The broken card is the chosen one: the start text still names it, and the healthy one.
  const start = spawnSync(process.execPath, [path.join(ROOT, 'hooks/scripts/experience-deliver.js')], { cwd: p.repo, env: { ...p.env, HARNESS_ITEM: 'bad' }, encoding: 'utf8', input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', session_id: 'broken', cwd: p.repo }) });
  assert.match(start.stdout, /card bad cannot be read/, start.stderr);
  assert.match(start.stdout, /good \(/);
  const whole = { id: 'bad', title: 'Bad', owner: 'Bob', write_set: ['x/'], accept: 'node --test' };
  for (const wrong of [{ depends_on: {} }, { title: null }, { write_set: 'x/' }, { notes: 'x' }, { slots: [null] }, { slots: [{ name: 'a', level: 'L1' }] }, { skill: { id: 'tdd' } }, { skill: { id: 'tdd', first: '' } }, { slots: [{ name: 'a', value: 'b' }] }, { id: 'good' }]) {
    fs.writeFileSync(path.join(p.dir, 'board', 'items', 'bad.json'), JSON.stringify({ ...whole, ...wrong }));
    for (const args of [['board', 'show'], ['board', 'view', 'good'], ['board', 'next']]) {
      const r = p.cli(args);
      assert.equal(r.status, 0, JSON.stringify(wrong) + r.stderr);
      assert.match(r.stderr, /left out.*bad\.json/);
    }
  }
  const view = p.cli(['board', 'view', 'bad']);
  assert.equal(view.status, 1);
  assert.doesNotMatch(view.stderr, /\n\s+at /, 'no stack');
  const missing = p.cli(['verify', '--item']);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /Usage: harness verify --item/);
});

test('outside a clone the tests of Harness are not started, and the right command is named', (t) => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-packed-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  fs.cpSync(path.join(ROOT, 'bin'), path.join(dir, 'bin'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'scripts', 'lib'), path.join(dir, 'scripts', 'lib'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'v2', 'lib'), path.join(dir, 'v2', 'lib'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(dir, 'package.json'));
  for (const command of ['self-regression', 'test']) {
    const r = spawnSync(process.execPath, [path.join(dir, 'bin', 'cli.js'), command], { encoding: 'utf8', timeout: 30000 });
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.match(r.stderr, /(?:harness|harness\.cmd|harness-everything@latest) verify-install/);
  }
});

test('the start is silent in a folder without Harness, and Claude Code in the VS Code terminal is not Copilot', (t) => {
  const start = 'skills/workflow/harness-everything/scripts/session-bootstrap.js';
  const nowhere = run(t, start, [], { input: '{}' });
  assert.equal(nowhere.stdout + nowhere.stderr, '');
  assert.equal(nowhere.status, 0);
  const repo = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-vscode-')));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true, maxRetries: 5 }));
  assert.equal(spawnSync('git', ['init', '-q', repo]).status, 0);
  fs.mkdirSync(path.join(repo, '.claude'));
  fs.writeFileSync(path.join(repo, '.claude', 'settings.json'), '{"id":"harness:pre:session-bootstrap"}');
  const input = JSON.stringify({ session_id: 's', cwd: repo });
  const inCode = (env) => run(t, start, [], { input, env: { TERM_PROGRAM: 'vscode', ...env } }).stdout;
  assert.match(inCode({}), /Starting Harness[\s\S]*copilot/i, 'control: VS Code alone counts as Copilot');
  assert.match(inCode({ CLAUDECODE: '1' }), /Starting Harness/);
  assert.doesNotMatch(inCode({ CLAUDECODE: '1' }), /copilot/i);
});

test('a missing id is named, with the usage of this command only', (t) => {
  for (const [args, form] of [
    [['board', 'view'], 'board view <id>'], [['board', 'done'], 'board done <id>'], [['board', 'add'], 'board add <id>'],
    [['verify', '--item'], 'verify --item <id>'], [['exp', 'approve'], 'exp approve <id>'], [['exp', 'reject'], 'exp reject <id>'], [['exp', 'stale'], 'exp stale <id>'],
  ]) {
    const r = run(t, CORE, args);
    assert.equal(r.status, 2, form);
    assert.ok(r.stderr.includes('is missing. Usage: harness ' + form), r.stderr);
    assert.equal(r.stderr.trim().split('\n').length, 1);
  }
  assert.match(run(t, CORE, ['board', 'add', 'x']).stderr, /--json is missing/);
});

test('board confirm without an id names it', (t) => {
  const board = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-board-'));
  t.after(() => fs.rmSync(board, { recursive: true, force: true }));
  fs.mkdirSync(path.join(board, 'items'));
  assert.match(run(t, CORE, ['board', 'confirm'], { env: { HARNESS_BOARD: board } }).stderr, /the id of the card is missing/);
});

test('adding a card twice says that it exists and leaves it alone', (t) => {
  const board = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-board-'));
  t.after(() => fs.rmSync(board, { recursive: true, force: true }));
  fs.mkdirSync(path.join(board, 'items'));
  const add = (title) => run(t, CORE, ['board', 'add', 'k', '--json', '-'], { env: { HARNESS_BOARD: board }, input: JSON.stringify({ title, owner: 'o', write_set: ['a'], check: 'c' }) });
  assert.equal(add('first').status, 0);
  const again = add('second');
  assert.equal(again.status, 1);
  assert.match(again.stderr, /card k exists already/);
  assert.doesNotMatch(again.stderr, /EEXIST/);
  assert.match(fs.readFileSync(path.join(board, 'items', 'k.json'), 'utf8'), /first/);
});

test('exp list names an unknown option', (t) => {
  const r = run(t, CORE, ['exp', 'list', '--bogus']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown option --bogus/);
});

test('the report script explains itself with exit 0', (t) => {
  const r = run(t, 'scripts/report-write.js', ['--help']);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /usage: report-write/);
});

test('next answers first and then gives the text for an agent unchanged', (t) => {
  const request = 'Fix this checkout bug and add a regression test.';
  const r = run(t, 'bin/cli.js', ['next', request]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^Tier: Tier 2.*\nWorkflow: solo-iterate\nReason: .+\n\nThe full text for an agent:\n/);
  const agent = run(t, 'skills/workflow/harness-everything/scripts/prompt-route.js', [request]).stdout;
  assert.doesNotMatch(agent, /^Tier: /m);
  assert.match(agent, /RECOMMENDED TIER/);
});

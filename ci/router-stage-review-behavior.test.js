#!/usr/bin/env node
'use strict';
// The router decides once per large stage: a card on the work board, or without cards a request it can place.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const ROUTE = path.join(ROOT, 'skills/workflow/harness-everything/scripts/prompt-route.js');
const CONTROL = path.join(ROOT, 'hooks/scripts/workflow-control.js');
const WRITER = path.join(ROOT, 'skills/learning/experience-review/scripts/persist-memory.js');
const BIG = 'Refactor the whole repository architecture and add a new feature across all modules';
const SMALL = 'Fix the failing unit test in src/date.js';

function setup(t) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-stage-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const repo = path.join(dir, 'repo');
  const board = path.join(dir, 'board');
  fs.mkdirSync(repo);
  fs.mkdirSync(path.join(board, 'items'), { recursive: true });
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: repo }).status, 0);
  const env = { ...process.env, HOME: dir, USERPROFILE: dir, HARNESS_HOME: path.join(dir, 'home'), HARNESS_STATE_HOME: path.join(dir, 'state'), HARNESS_WORKSPACE_ROOT: repo, HARNESS_BOARD: board };
  for (const key of ['HARNESS_ITEM', 'HARNESS_CODEX_COMPACT_ROUTER', 'CLAUDE_PLUGIN_ROOT']) delete env[key];
  const files = () => fs.readdirSync(path.join(dir, 'state'), { recursive: true }).filter((file) => path.basename(file) === 'workflow-run.json');
  return {
    card: (id, title) => {
      fs.rmSync(path.join(board, 'items'), { recursive: true, force: true });
      fs.mkdirSync(path.join(board, 'items'));
      if (id) fs.writeFileSync(path.join(board, 'items', `${id}.json`), JSON.stringify({ id, title, owner: 'test', worktree: '.', write_set: ['src/'], check: 'x' }));
    },
    send: (prompt) => {
      const run = spawnSync(process.execPath, [ROUTE], { cwd: repo, env, encoding: 'utf8', input: JSON.stringify({ session_id: 'stage', cwd: repo, hook_event_name: 'UserPromptSubmit', prompt }) });
      assert.equal(run.status, 0, run.stderr);
      const [file] = files();
      return { ...JSON.parse(fs.readFileSync(path.join(dir, 'state', file), 'utf8')), out: run.stdout, file: path.join(dir, 'state', file) };
    },
    add: (id, title) => fs.writeFileSync(path.join(board, 'items', `${id}.json`), JSON.stringify({ id, title, owner: 'test', worktree: '.', write_set: ['src/'], check: 'x' })),
    close: (id) => { fs.mkdirSync(path.join(board, 'witness'), { recursive: true }); return spawnSync(process.execPath, [path.join(ROOT, 'v2/bin/harness.js'), 'board', 'confirm', id, '--what', 'done', '--evidence', 'done', '--by', 'test'], { cwd: repo, env, encoding: 'utf8' }); },
    quote: (words) => spawnSync(process.execPath, [WRITER, 'authorize', '--request', words], { cwd: repo, env, encoding: 'utf8' }),
    control: (...args) => spawnSync(process.execPath, [CONTROL, ...args, '--session-id', 'stage'], { cwd: repo, env, encoding: 'utf8' }),
  };
}

test('each card gets its own weight, and messages inside one card keep it', (t) => {
  const s = setup(t);
  s.card('design', BIG);
  const first = s.send('start');
  assert.equal(first.tier, 'tier3');
  assert.equal(first.stage, 'design');
  const same = s.send(SMALL);
  assert.equal(same.workflowId, first.workflowId, 'a small request inside the stage does not change its weight');
  s.card('date-fix', SMALL);
  const next = s.send('continue');
  assert.notEqual(next.workflowId, first.workflowId);
  assert.equal(next.stage, 'date-fix');
  assert.equal(next.tier, 'tier2');
});

test('a notification does not decide anything, even when the card has changed', (t) => {
  const s = setup(t);
  s.card('design', BIG);
  const first = s.send('start');
  s.card('date-fix', SMALL);
  assert.equal(s.send('<task-notification>done</task-notification>').workflowId, first.workflowId);
});

test('without cards a clear request is a new stage, and a short reply is not', (t) => {
  const s = setup(t);
  const first = s.send(BIG);
  assert.equal(first.tier, 'tier3');
  assert.equal(s.send('ok').workflowId, first.workflowId);
  const next = s.send(SMALL);
  assert.equal(next.tier, 'tier2');
  assert.notEqual(next.workflowId, first.workflowId);
});

test('a workflow with a recorded plan is kept when the card changes', (t) => {
  const s = setup(t);
  s.card('date-fix', SMALL);
  const first = s.send('start');
  const plan = s.control('plan', '--requirements-json', JSON.stringify([
    { id: 'req-1', stepType: 'behavior-change', summary: 'fix', acceptance: 'test passes' },
    { id: 'req-verify', stepType: 'verification', summary: 'run', acceptance: 'exit 0' },
  ]), '--strategy', first.strategy, '--evidence', 'fits');
  assert.equal(plan.status, 0, plan.stdout + plan.stderr);
  s.card('design', BIG);
  assert.equal(s.send('continue').workflowId, first.workflowId);
  const started = s.control('start');
  assert.equal(started.status, 0, started.stdout + started.stderr);
  s.send('refactor the whole repository architecture');
  const bound = s.control('binding', '--step-id', 'req-1', '--binding-id', 'tdd', '--disposition', 'loaded', '--evidence', 'read');
  assert.equal(bound.status, 0, bound.stdout + bound.stderr);
});

test('a stage without a suggestion says so once in full, then in short', (t) => {
  const s = setup(t);
  s.card('words', 'Talk about names');
  const first = s.send('ok');
  assert.equal(first.state, 'deferred');
  const second = s.send('ok');
  assert.ok(second.out.length < 900, `${second.out.length} characters`);
  assert.match(second.out, /harness-label/);
});

test('an action that needs approval stays visible, in the same stage and in the next one', (t) => {
  const s = setup(t);
  const first = s.send('delete production database and refactor the whole repository');
  assert.equal(first.workflowPlan.actionGate.required, true);
  const next = s.send(SMALL);
  assert.notEqual(next.workflowId, first.workflowId);
  assert.match(next.out, /ACTION GATE REQUIRED/);
  assert.match(s.send('ok').out, /ACTION GATE REQUIRED/);

  const other = setup(t);
  assert.doesNotMatch(other.send(SMALL).out, /ACTION GATE REQUIRED/);
  assert.match(other.send('delete production database').out, /ACTION GATE REQUIRED/);
  assert.match(other.send('ok').out, /ACTION GATE REQUIRED/);
});

test('only words of the user give permission to write memory, once', (t) => {
  const s = setup(t);
  s.card('lesson', 'Persist this lesson as memory');
  s.send('修好登入，然後記住這個教訓。 Thanks!');
  for (const words of ['Persist this lesson as memory', 'remember everything', '', 'x'.repeat(501)]) assert.notEqual(s.quote(words).status, 0, words.slice(0, 40));
  const granted = s.quote('「然後記住這個教訓」');
  assert.equal(granted.status, 0, granted.stderr);
  assert.match(granted.stdout, /Memory capability \(single-use\): \S+/);
  assert.match(s.quote('然後記住這個教訓').stderr, /used already/);
  s.send('然後記住這個教訓');
  assert.equal(s.quote('然後記住這個教訓').status, 0, 'said again, so it counts again');
});

test('permission stays valid over messages that no workflow fits', (t) => {
  const s = setup(t);
  s.card('words', 'Talk about names');
  assert.equal(s.send('ok').state, 'deferred');
  assert.equal(s.quote('ok').status, 0);
  const next = s.send('go on');
  assert.equal(next.memoryAuthorization.workflowId, next.workflowId);
  assert.equal(next.workflowPlan.memory.write, 'persist-via-experience-review');
});

test('the words of the user are not stored in clear', (t) => {
  const s = setup(t);
  const { file } = s.send('the launch code is zebra seven');
  const stored = fs.readFileSync(path.join(path.dirname(file), 'memory-requests.json'), 'utf8');
  assert.doesNotMatch(stored, /zebra|launch/);
});

test('a second open card is no new stage, and a closed card is no stage', (t) => {
  const s = setup(t);
  s.card('design', BIG);
  const first = s.send('start');
  s.add('date-fix', SMALL);
  assert.equal(s.send('ok').workflowId, first.workflowId);
  s.card('design', BIG);
  const closed = s.close('design');
  assert.equal(closed.status, 0, closed.stdout + closed.stderr);
  const next = s.send(SMALL);
  assert.equal(next.tier, 'tier2');
  assert.equal(next.stage, undefined);
});

test('two actions that need approval are both named, also when no workflow was selected', (t) => {
  const s = setup(t);
  assert.match(s.send('delete production database').out, /irreversible-action/);
  assert.match(s.send('ok').out, /ACTION GATE REQUIRED: irreversible-action/);
  const both = s.send('deploy to production');
  for (const out of [both.out, s.send('ok').out]) assert.match(out, /irreversible-action, external-side-effect/);

  const started = setup(t);
  const first = started.send('delete production database and fix the failing unit test in src/date.js');
  const plan = started.control('plan', '--requirements-json', JSON.stringify([
    { id: 'req-1', stepType: 'behavior-change', summary: 'fix', acceptance: 'test passes' },
    { id: 'req-verify', stepType: 'verification', summary: 'run', acceptance: 'exit 0' },
  ]), '--strategy', first.strategy, '--evidence', 'fits');
  assert.equal(plan.status, 0, plan.stdout + plan.stderr);
  for (const prompt of ['deploy to production', 'ok']) assert.match(started.send(prompt).out, /irreversible-action, external-side-effect/, prompt);
});

test('a request to keep a lesson is noticed, a question about it is not', () => {
  const { memoryRequest } = require('../skills/workflow/harness-everything/scripts/lib/memory-request');
  const cases = {
    ask: ['Remember this lesson', 'Please remember these lessons.', 'Can you please remember this lesson?', 'I would like you to remember this lesson.', 'I need you to remember this rule.',
      'Please make sure you remember this lesson.', 'Fix the bug and save the lesson as a rule', 'Do not push yet; persist this lesson as memory', 'run experience-review', "Don't push. Remember this lesson.",
      '記住這個教訓', '請務必記住這次的教訓', '我希望你記住這個經驗', '請把這次的經驗記下來', '修好後把這個教訓記錄成規則', '請幫我記住這個經驗', '可以幫我把這個規則存下來嗎？', '先不要推送。記住這個教訓'],
    refuse: ['Do not remember this lesson', "Fix the bug, but don't save it as a rule", 'I do not want you to remember this lesson', 'Actually, do not remember this lesson.', 'No need to record this lesson',
      '不要記住這個教訓', '我不希望你記住這個教訓', '這個經驗不用記錄，不要保存這個規則',
      'Don’t save it.', "Please don't remember this.", '不用記了', '算了，不要記了'],
    none: ['What does "remember this lesson" mean?', 'How do I save a rule?', "The phrase 'remember this lesson' is an example.", 'Should I remember this lesson?', 'Do you remember this rule?', 'Fix the failing test', 'ok',
      '記住這個教訓是什麼意思？', '我之前有請你記住這個規則嗎？', '「記住這個教訓」只是例句', '怎麼保存規則？',
      '我已經記下這條規則了', 'I already saved the rule.', 'Can you tell me how to save a rule?', 'Please explain how to save a lesson.', '請說明如何保存經驗', '我想知道怎麼記錄經驗'],
  };
  for (const [want, prompts] of Object.entries(cases)) for (const prompt of prompts) assert.equal(memoryRequest(prompt) || 'none', want, prompt);
});

test('a started workflow accepts a request to remember', (t) => {
  const started = setup(t);
  const first = started.send(SMALL);
  assert.equal(started.control('plan', '--requirements-json', JSON.stringify([
    { id: 'req-1', stepType: 'behavior-change', summary: 'fix', acceptance: 'test passes' },
    { id: 'req-verify', stepType: 'verification', summary: 'run', acceptance: 'exit 0' },
  ]), '--strategy', first.strategy, '--evidence', 'fits').status, 0);
  assert.equal(started.control('start').status, 0);
  assert.equal(started.send('Remember this lesson').workflowId, first.workflowId);
  assert.equal(started.quote('Remember this lesson').status, 0);
  assert.equal(started.send('ok').workflowPlan.memory.write, 'persist-via-experience-review');
});

test('permission to write memory that was not used goes along to the next stage', (t) => {
  const s = setup(t);
  s.card('fix', SMALL);
  const { file } = s.send('Persist this lesson as memory after the fix');
  assert.equal(s.quote('Persist this lesson as memory after the fix').status, 0);
  const token = JSON.parse(fs.readFileSync(file, 'utf8')).memoryAuthorization;
  s.card('design', BIG);
  const next = s.send('go on');
  assert.equal(next.stage, 'design');
  assert.equal(next.memoryAuthorization.capabilityHash, token.capabilityHash);
  assert.equal(next.memoryAuthorization.workflowId, next.workflowId);
});

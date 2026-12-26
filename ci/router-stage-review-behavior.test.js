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
      return { ...JSON.parse(fs.readFileSync(path.join(dir, 'state', file), 'utf8')), out: run.stdout };
    },
    add: (id, title) => fs.writeFileSync(path.join(board, 'items', `${id}.json`), JSON.stringify({ id, title, owner: 'test', worktree: '.', write_set: ['src/'], check: 'x' })),
    close: (id) => { fs.mkdirSync(path.join(board, 'witness'), { recursive: true }); return spawnSync(process.execPath, [path.join(ROOT, 'v2/bin/harness.js'), 'board', 'confirm', id, '--what', 'done', '--evidence', 'done', '--by', 'test'], { cwd: repo, env, encoding: 'utf8' }); },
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

test('a card title gives no permission to write memory, and a token stays valid', (t) => {
  const s = setup(t);
  s.card('lesson', 'Persist this lesson as memory');
  const first = s.send('ok');
  assert.equal(first.workflowPlan.memory.write, 'none');
  assert.doesNotMatch(first.out, /Memory capability/);

  const asked = setup(t);
  asked.card('fix', SMALL);
  const token = asked.send('Persist this lesson as memory after the fix');
  assert.match(token.out, /Memory capability/);
  assert.equal(asked.send('ok').memoryAuthorization.capabilityHash, token.memoryAuthorization.capabilityHash);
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

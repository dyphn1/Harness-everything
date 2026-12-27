#!/usr/bin/env node
'use strict';
// The router decides once per large stage: a card on the work board, or without cards a request it can place.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { test } = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const ROUTE = path.join(ROOT, 'skills/workflow/harness-everything/scripts/prompt-route.js');
const CONTROL = path.join(ROOT, 'hooks/scripts/workflow-control.js');
const WRITER = path.join(ROOT, 'skills/learning/experience-review/scripts/persist-memory.js');
const BIG = 'Refactor the whole repository architecture and add a new feature across all modules';
const SMALL = 'Fix the failing unit test in src/date.js';

function setup(t, extra = {}) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-stage-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const repo = path.join(dir, 'repo');
  const board = path.join(dir, 'board');
  fs.mkdirSync(repo);
  fs.mkdirSync(path.join(board, 'items'), { recursive: true });
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: repo }).status, 0);
  const env = { ...process.env, HOME: dir, USERPROFILE: dir, HARNESS_HOME: path.join(dir, 'home'), HARNESS_STATE_HOME: path.join(dir, 'state'), HARNESS_WORKSPACE_ROOT: repo, HARNESS_BOARD: board };
  for (const key of ['HARNESS_ITEM', 'HARNESS_CODEX_COMPACT_ROUTER', 'CLAUDE_PLUGIN_ROOT']) delete env[key];
  Object.assign(env, extra);
  const later = (args, input) => new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd: repo, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { out += chunk; });
    child.on('close', () => resolve(out));
    child.stdin.end(input);
  });
  const event = (prompt, more) => JSON.stringify({ session_id: 'stage', cwd: repo, hook_event_name: 'UserPromptSubmit', prompt, ...more });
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
    raw: (prompt, more) => spawnSync(process.execPath, [ROUTE], { cwd: repo, env, encoding: 'utf8', input: event(prompt, more) }).stdout,
    sendLater: (prompt) => later([ROUTE], event(prompt)),
    saveLater: (words, rule) => later([WRITER, rule, '--authorization', words], ''),
    save: (words, rule = 'Always verify Checkout.test.js before the merge of a discount change') => spawnSync(process.execPath, [WRITER, rule, '--authorization', words], { cwd: repo, env, encoding: 'utf8' }),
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

const RULES = ['Always verify Checkout.test.js before the merge of a discount change', 'Never deploy on Friday without a rollback script in deploy.sh', 'Check the Error log of worker.js after a restart'];
const saved = (r) => { assert.equal(r.status, 0, r.stdout + r.stderr); return /\[Success\]/.test(r.stdout); };

test('only words of the user permit a lasting lesson, and one message gives one', (t) => {
  const s = setup(t);
  s.card('lesson', 'Persist this lesson as memory');
  s.send('修好登入，然後記住這個教訓。 Thanks!');
  for (const words of ['Persist this lesson as memory', 'remember everything', '', 'x'.repeat(501)]) assert.equal(s.save(words).status, 3, words.slice(0, 40));
  assert.ok(saved(s.save('「然後記住這個教訓」', RULES[0])));
  for (const words of ['然後記住這個教訓', '修好登入，然後記住這個教訓。 Thanks!', 'Thanks']) assert.match(s.save(words, RULES[1]).stderr, /used already/, words);
  s.send('然後記住這個教訓');
  assert.ok(saved(s.save('然後記住這個教訓', RULES[1])), 'said again, so it counts again');
});

test('a request waits as long as needed, beside others and over other work', (t) => {
  const s = setup(t);
  s.send('Please save this rule for later.');
  s.send('Please remember this lesson too.');
  s.card('design', BIG);
  s.send('go on');
  assert.ok(saved(s.save('Please remember this lesson too', RULES[0])));
  assert.ok(saved(s.save('Please save this rule for later', RULES[1])));
  // The program does not guess what a sentence means, so a refusal of something else cancels nothing.
  s.send('Please save this new lesson. Do not save the other rule.');
  s.send('Keep this for next time.');
  assert.ok(saved(s.save('Please save this new lesson', RULES[2])));
  assert.ok(saved(s.save('Keep this for next time', 'Avoid Cache.clear() in test/setup.js, because it hides the Error of a stale key')));
});

test('a message and a write at the same time do not undo each other', async (t) => {
  const s = setup(t);
  s.send('Please save lesson zero.');
  const runs = await Promise.all([...RULES.map((rule) => s.saveLater('Please save lesson zero', rule)), ...[1, 2, 3, 4].map((n) => s.sendLater(`Please save lesson ${n}.`))]);
  assert.equal(runs.filter((out) => /\[Success\]/.test(out)).length, 1, runs.join('\n'));
  for (const rule of RULES) assert.match(s.save('Please save lesson zero', rule).stderr, /used already/);
  for (const n of [1, 2, 3, 4]) assert.doesNotMatch(s.save(`Please save lesson ${n}`, 'x').stderr, /did not say/);
});

test('a sentence with a file name, a number or a missing space can be quoted', (t) => {
  for (const [message, words] of [
    ['Please remember the rule for checkout.test.js. Now fix the build.', 'Please remember the rule for checkout.test.js.'],
    ['Fix it, then save the lesson about v1.28.0: keep it short', 'then save the lesson about v1.28.0'],
    ['修好登入,然後記住 src/date.js:12 的教訓。謝謝', '然後記住 src/date.js:12 的教訓'],
    ['Done!Remember this lesson', 'Remember this lesson'],
    ['Please remember to run checkout.test.js.Next, fix the build.', 'Please remember to run checkout.test.js.Next, fix the build.'],
    ['He said "save this lesson." Then he left', 'save this lesson'],
  ]) {
    const s = setup(t);
    s.send(message);
    const r = s.save(words);
    assert.equal(r.status === 0, !message.startsWith('He said'), `${words}: ${r.stdout}${r.stderr}`);
  }
});

test('a message that the host delivers twice gives one write', (t) => {
  for (const key of ['turn_id', 'prompt_id']) {
    const s = setup(t);
    for (const text of ['Please save this lesson.', 'Please save  this lesson. ']) s.raw(text, { [key]: 'one' });
    assert.ok(saved(s.save('Please save this lesson', RULES[0])));
    assert.equal(s.save('Please save this lesson', RULES[1]).status, 3, key);
    s.raw('Please save this lesson.', { [key]: 'two' });
    assert.ok(saved(s.save('Please save this lesson', RULES[1])), 'said again in another turn');
  }
});

test('the compact profile of Codex remembers the words too', (t) => {
  const s = setup(t, { HARNESS_CODEX_COMPACT_ROUTER: '1' });
  assert.match(s.raw('Fix the failing unit test in src/date.js. Keep this for next time.', { turn_id: 'turn-1' }), /compact execution/);
  assert.ok(saved(s.save('Keep this for next time')));
});

test('a plan that may only propose gives a proposal, also for an older request', (t) => {
  const s = setup(t);
  s.send('Please save this lesson for later.');
  s.card('audit', 'Audit the entire repository as a durable multi-session effort with reusable specialists across security and architecture.');
  assert.equal(s.send('start').workflowPlan.memory.write, 'propose');
  const r = s.save('Please save this lesson for later');
  assert.ok(!saved(r));
  assert.match(r.stdout, /\[Candidate\]/);
});

test('a request at the end of a long message is found, and no words are stored in clear', (t) => {
  const s = setup(t);
  const { file } = s.send(`${Array.from({ length: 3000 }, (_, i) => `Case ${i} zebra.`).join(' ')} Please save this lesson for future sessions.`);
  assert.doesNotMatch(fs.readFileSync(path.join(path.dirname(file), 'memory-requests.jsonl'), 'utf8') + fs.readFileSync(file, 'utf8'), /zebra|lesson for future/);
  assert.ok(saved(s.save('Please save this lesson for future sessions')));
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
    none: ['Do not remember this lesson', "Fix the bug, but don't save it as a rule", 'I do not want you to remember this lesson', 'Actually, do not remember this lesson.', 'No need to record this lesson',
      '不要記住這個教訓', '我不希望你記住這個教訓', '這個經驗不用記錄，不要保存這個規則',
      'Don’t save it.', "Please don't remember this.", '不用記了', '算了，不要記了',
      'What does "remember this lesson" mean?', 'How do I save a rule?', "The phrase 'remember this lesson' is an example.", 'Should I remember this lesson?', 'Do you remember this rule?', 'Fix the failing test', 'ok',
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
  assert.ok(saved(started.save('Remember this lesson')));
});

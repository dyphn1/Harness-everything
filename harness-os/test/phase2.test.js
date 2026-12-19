'use strict';

// Phase 2: step cards, host delivery, compiler host targets and the live runtime.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const hos = require('..');
const { loadSpec } = require('../sop');
const { renderStepCard, CARD_BUDGET_CHARS } = require('../sop/cards');
const runtime = require('../runtime');
const { replay } = require('../replay');
const { scoreArm } = require('../lab/compare');
const { tempRepo, GIT_ENV } = require('./helpers');

const SPEC = loadSpec('iterative-single');
const T1 = 'a'.repeat(40);
let clock = 0;
const now = () => `2026-12-17T01:00:${String(clock++ % 60).padStart(2, '0')}.000Z`;

// Folds onHook/CLI results into an event list the way the hook and the CLI write the ledger.
function seq(events, partials) {
  return [...events, ...partials.map((partial, i) => ({ v: 1, run: 'r1', seq: events.length + i, ...partial }))];
}
const write = () => ({ at: now(), kind: 'tool.write', source: 'claude-code', file: '0123456789abcdef' });
const check = ok => ({ at: now(), kind: 'tool.check', source: 'claude-code', ok, tree: T1, check: 'fedcba9876543210' });
const commit = () => ({ at: now(), kind: 'tool.commit', source: 'claude-code', ok: true, tree: T1 });

test('cards: every step and the finish fit the work-turn budget; verification says it cannot be skipped', () => {
  for (const id of hos.sop.listSpecs()) {
    const spec = loadSpec(id);
    for (const step of spec.steps) {
      for (const action of ['enter', 'work']) {
        const card = renderStepCard({ spec, action: { action, step: step.id }, hos: runtime.DEFAULT_HOS });
        assert.ok(card.length <= CARD_BUDGET_CHARS, `${id}/${step.id} ${card.length} chars`);
        if (step.type === 'verification') assert.match(card, /cannot be skipped/);
        else if (step.skippable) assert.match(card, new RegExp(step.skipReasons[0]));
      }
    }
    assert.match(renderStepCard({ spec, action: { action: 'terminal-candidate', terminal: 'accepted' } }), /run end accepted/);
  }
  assert.equal(renderStepCard({ spec: SPEC, action: { action: 'terminal', terminal: 'accepted' } }), null);
});

test('delivery: adapters pass delivery conformance; codex has no Stop channel; git has none at all', () => {
  for (const name of ['claude-code', 'codex', 'git']) {
    const result = hos.hosts.runDeliveryConformance(hos.hosts.getAdapter(name));
    assert.deepEqual(result.failures, [], `${name}: ${JSON.stringify(result.failures)}`);
  }
  assert.equal(hos.hosts.getAdapter('claude-code').channelFor('Stop'), 'stop-block');
  assert.equal(hos.hosts.getAdapter('codex').channelFor('Stop'), null);
  assert.equal(hos.hosts.getAdapter('codex').channelFor('PostToolUse'), null, 'codex cards after a tool call wait for the next prompt');
});

test('compiler: every generated file is checked in unchanged, and none is registered in hooks/hooks.json', () => {
  for (const target of ['claude-code', 'codex', 'cursor', 'agents-md']) {
    const output = hos.sop.compile(SPEC, target);
    for (const file of output.files) {
      const onDisk = fs.readFileSync(path.join(__dirname, '..', '..', file.path), 'utf8');
      assert.equal(onDisk, file.content, `${file.path} drifted; run: node harness-os/bin/hos.js compile iterative-single all --write`);
    }
  }
  const claude = JSON.parse(hos.sop.compile(SPEC, 'claude-code').files[0].content);
  assert.deepEqual(Object.keys(claude.hooks), ['SessionStart', 'UserPromptSubmit', 'PostToolUse', 'PostToolUseFailure', 'Stop']);
  const codex = JSON.parse(hos.sop.compile(SPEC, 'codex').files[0].content);
  assert.deepEqual(Object.keys(codex.hooks), ['SessionStart', 'UserPromptSubmit', 'PostToolUse']);
  const registered = fs.readFileSync(path.join(__dirname, '..', '..', 'hooks', 'hooks.json'), 'utf8');
  assert.doesNotMatch(registered, /runtime-hook\.js/, 'switching hosts to the compiled runtime is a maintainer decision (floor 4)');
});

test('runtime: an unrouted run gets no card (chat turns cost 0 characters) and is only recorded', () => {
  const result = runtime.onHook({ host: 'claude-code', hook: 'UserPromptSubmit', events: [], mode: 'advise', now });
  assert.equal(result.card, null);
  assert.equal(result.deliver, false);
  assert.deepEqual(result.append.map(event => event.kind), ['run.start']);
  const tool = runtime.onHook({ host: 'claude-code', hook: 'PostToolUse', events: seq([], result.append), normalized: [write()], mode: 'advise', now });
  assert.deepEqual(tool.append.map(event => event.kind), ['tool.write'], 'no workflow chosen: the agent works freely');
});

test('runtime: work in a routed run enters the next step itself, so #687 C09 cannot recur', () => {
  let events = seq([], runtime.startRun({ events: [], sop: 'iterative-single', now }).append);
  const prompt = runtime.onHook({ host: 'claude-code', hook: 'UserPromptSubmit', events, mode: 'advise', now });
  assert.match(prompt.card, /next step 1\/4: implement/);
  assert.equal(prompt.deliver, true);
  const tool = runtime.onHook({ host: 'claude-code', hook: 'PostToolUse', events, normalized: [write()], mode: 'advise', now });
  assert.deepEqual(tool.append.map(event => event.kind), ['step.enter', 'tool.write']);
  assert.equal(tool.append[0].reason, 'controller-auto');
  assert.match(tool.card, /current step 1\/4: implement/);
  events = seq(events, tool.append);
  const again = runtime.onHook({ host: 'claude-code', hook: 'PostToolUse', events, normalized: [write()], mode: 'advise', now });
  assert.equal(again.card, null, 'one card per step change, not one per tool call');
  assert.deepEqual(replay(seq(events, again.append), SPEC).divergences, []);
  const shadow = runtime.onHook({ host: 'claude-code', hook: 'UserPromptSubmit', events, mode: 'shadow', now });
  assert.equal(shadow.deliver, false, 'shadow mode shows the model nothing');
});

test('runtime: closed choices are checked against the spec and the facts', () => {
  let events = seq([], runtime.startRun({ events: [], sop: 'iterative-single', now }).append);
  const early = runtime.resolveStep({ events, disposition: 'pass', now });
  assert.equal(early.ok, false, 'a pass with no facts is refused');
  assert.match(early.message, /wrote-files=false/);
  assert.deepEqual(early.append.map(event => event.kind), ['step.enter', 'step.exit'], 'the claim is still recorded');
  events = seq(events, early.append);
  assert.equal(runtime.resolveStep({ events, disposition: 'skipped', skipReason: 'task-too-small', now }).ok, false, 'implement does not list task-too-small');
  events = seq(events, runtime.resolveStep({ events, disposition: 'skipped', skipReason: 'not-applicable', now }).append);
  events = seq(events, runtime.resolveStep({ events, disposition: 'skipped', skipReason: 'not-applicable', now }).append);
  const skipVerify = runtime.resolveStep({ events, disposition: 'skipped', skipReason: 'not-applicable', now });
  assert.equal(skipVerify.ok, false);
  assert.match(skipVerify.message, /cannot be skipped/);
  assert.deepEqual(skipVerify.append, [], 'a refused skip of verification writes nothing');
  assert.equal(runtime.endRun({ events, terminal: 'accepted', now }).ok, false, 'accepted only when the facts say so');
  assert.equal(runtime.endRun({ events, terminal: 'abandoned', now }).ok, true);
});

test('runtime: a full routed run through hooks and closed choices replays clean and scores as a full flow', () => {
  const hook = (events, hookName, normalized = [], extra = {}) => seq(events, runtime.onHook({ host: 'claude-code', hook: hookName, events, normalized, mode: 'enforce', now, ...extra }).append);
  const choose = (events, fn, args) => {
    const result = fn({ events, now, ...args });
    assert.equal(result.ok, true, result.message);
    return seq(events, result.append);
  };
  let events = hook([], 'UserPromptSubmit');
  events = choose(events, runtime.startRun, { sop: 'iterative-single' });
  events = hook(events, 'PostToolUse', [write()]);
  events = hook(events, 'PostToolUse', [check(true)]);
  events = choose(events, runtime.resolveStep, { disposition: 'pass' });
  events = choose(events, runtime.resolveStep, { disposition: 'skipped', skipReason: 'task-too-small' });
  const stop = runtime.onHook({ host: 'claude-code', hook: 'Stop', events, mode: 'enforce', now });
  // Decision 82: the newest check passed on the latest tree, so Stop closes verify from facts and
  // holds the turn only for the step that still needs the model (commit, or a skip with a reason).
  assert.ok(stop.append.some(e => e.kind === 'step.exit' && e.step === 'verify' && e.reason === 'controller-auto'), 'verify closed by facts');
  assert.equal(stop.deliver, true, 'enforce: the turn cannot end with commit open');
  assert.match(stop.card, /commit/);
  assert.equal(runtime.onHook({ host: 'claude-code', hook: 'Stop', events, mode: 'enforce', stopHookActive: true, now }).gate.decision, 'allow', 'never blocks twice in a row');
  assert.equal(runtime.onHook({ host: 'claude-code', hook: 'Stop', events, mode: 'advise', now }).deliver, false, 'advise never blocks a stop');
  events = hook(events, 'Stop');
  events = hook(events, 'PostToolUse', [commit()]);
  const final = runtime.onHook({ host: 'claude-code', hook: 'Stop', events, mode: 'enforce', now });
  assert.equal(final.reason, 'auto-accepted', 'commit closed by facts, run accepted at Stop');
  assert.equal(final.deliver, false);
  events = seq(events, final.append);
  const result = replay(events, SPEC);
  assert.deepEqual(result.divergences, []);
  assert.equal(result.state.terminal, 'accepted');
  assert.equal(scoreArm({ tasks: [], runs: [{ task: 'a', events }] }).metrics['full-flow-rate'], 1);
});

test('runtime hook and CLI end to end: off by default, cards on stdout in advise mode', () => {
  const repo = tempRepo();
  const hookJs = path.join(__dirname, '..', 'hosts', 'runtime-hook.js');
  const hosJs = path.join(__dirname, '..', 'bin', 'hos.js');
  const env = mode => ({ ...process.env, ...GIT_ENV, HARNESS_OS_RUNTIME: mode });
  const runHook = (mode, hook, payload) => spawnSync(process.execPath, [hookJs, '--host', 'claude-code', '--hook', hook], { cwd: repo.work, input: JSON.stringify({ session_id: 'S-1', cwd: repo.work, ...payload }), encoding: 'utf8', env: env(mode) });
  const cli = (...args) => spawnSync(process.execPath, [hosJs, ...args], { cwd: repo.work, encoding: 'utf8', env: env('advise') });
  try {
    const ledger = path.join(repo.work, '.git', 'harness-os', 'ledger');
    assert.equal(runHook('', 'UserPromptSubmit', {}).stdout, '');
    assert.equal(fs.existsSync(ledger), false, 'off by default: nothing written');
    assert.equal(runHook('advise', 'UserPromptSubmit', {}).stdout, '', 'no SOP routed: no card');
    const start = cli('run', 'start', 'iterative-single');
    assert.equal(start.status, 0, start.stderr);
    const prompt = JSON.parse(runHook('advise', 'UserPromptSubmit', {}).stdout);
    assert.equal(prompt.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
    assert.match(prompt.hookSpecificOutput.additionalContext, /implement/);
    repo.write('src/a.js', 'module.exports = 1;\n');
    const post = JSON.parse(runHook('advise', 'PostToolUse', { tool_name: 'Write', tool_input: { file_path: path.join(repo.work, 'src/a.js') } }).stdout);
    assert.match(post.hookSpecificOutput.additionalContext, /current step 1\/4: implement/);
    assert.match(cli('status').stdout, /current step 1\/4: implement/);
    assert.equal(cli('step', 'pass').status, 1, 'no check ran yet');
    const kinds = fs.readFileSync(path.join(ledger, 's-1.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line).kind);
    assert.deepEqual(kinds, ['run.start', 'route', 'delivery', 'step.enter', 'tool.write', 'delivery', 'step.exit']);
  } finally {
    repo.cleanup();
  }
});

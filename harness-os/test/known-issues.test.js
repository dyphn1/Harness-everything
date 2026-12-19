'use strict';

// Fixes for the problems known on 2026-12-19 (decisions 80-89): each test pins one fix, so the
// problem cannot come back unnoticed.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { loadSpec } = require('../sop');
const runtime = require('../runtime');
const { fold, nextAction } = require('../controller');
const { replay } = require('../replay');
const { scoreArm } = require('../lab/compare');
const { tempRepo, GIT_ENV } = require('./helpers');

const SPEC = loadSpec('iterative-single');
const T1 = 'a'.repeat(40);
const T2 = 'b'.repeat(40);
let clock = 0;
const now = () => `2026-12-19T01:${String(Math.floor(clock / 60) % 60).padStart(2, '0')}:${String(clock++ % 60).padStart(2, '0')}.000Z`;
function seq(events, partials) {
  return [...events, ...partials.map((partial, i) => ({ v: 1, run: 'r1', seq: events.length + i, ...partial }))];
}
const write = () => ({ at: now(), kind: 'tool.write', source: 'claude-code', file: '0123456789abcdef' });
const check = (ok, tree = T1) => ({ at: now(), kind: 'tool.check', source: 'claude-code', ok, tree, check: 'fedcba9876543210' });
const commit = () => ({ at: now(), kind: 'tool.commit', source: 'claude-code', ok: true, tree: T1 });
const hook = (events, name, normalized = [], extra = {}) => seq(events, runtime.onHook({ host: 'claude-code', hook: name, events, normalized, mode: 'enforce', now, ...extra }).append);
const choose = (events, fn, args) => {
  const result = fn({ events, now, ...args });
  assert.equal(result.ok, true, result.message);
  return seq(events, result.append);
};
function routed() {
  let events = hook([], 'UserPromptSubmit', [], { prompt: 'fix the bug' });
  return choose(events, runtime.startRun, { sop: 'iterative-single' });
}

test('decision 80: a write after verification passed reopens it; the run cannot end accepted on an unchecked tree', () => {
  let events = routed();
  events = hook(events, 'PostToolUse', [write()]);
  events = hook(events, 'PostToolUse', [check(true)]);
  events = choose(events, runtime.resolveStep, { disposition: 'pass' });
  events = choose(events, runtime.resolveStep, { disposition: 'skipped', skipReason: 'not-applicable' });
  events = choose(events, runtime.resolveStep, { disposition: 'pass' });
  assert.equal(fold(events, SPEC).steps.find(step => step.id === 'verify').status, 'done');
  events = hook(events, 'PostToolUse', [write()]);
  const state = fold(events, SPEC);
  assert.equal(state.steps.find(step => step.id === 'verify').status, 'active', 'reopened, and entered again by the next work');
  assert.equal(runtime.endRun({ events, terminal: 'accepted', now }).ok, false);
  const stop = runtime.onHook({ host: 'claude-code', hook: 'Stop', events, mode: 'enforce', now });
  assert.notEqual(stop.reason, 'auto-accepted');
  assert.equal(stop.gate.decision, 'block');
  assert.match(stop.card, /verify/);
  events = hook(events, 'PostToolUse', [check(true, T2)]);
  events = hook(events, 'PostToolUse', [commit()]);
  assert.equal(runtime.onHook({ host: 'claude-code', hook: 'Stop', events, mode: 'enforce', now }).reason, 'auto-accepted', 'checked again: facts close it');
});

test('decision 81: the Stop cap starts again on each user prompt, so a long session is held on every turn', () => {
  let events = routed();
  events = hook(events, 'PostToolUse', [write()]);
  const decisions = [];
  for (let turn = 0; turn < 6; turn += 1) {
    if (turn) events = hook(events, 'UserPromptSubmit', [], { prompt: `turn ${turn}` });
    const stop = runtime.onHook({ host: 'claude-code', hook: 'Stop', events, mode: 'enforce', now });
    decisions.push(stop.gate.decision);
    events = seq(events, stop.append);
  }
  assert.deepEqual(decisions, ['block', 'block', 'block', 'block', 'block', 'block']);
  // Inside one turn the cap still holds: no loop.
  const inTurn = [];
  for (let i = 0; i < 5; i += 1) {
    events = hook(events, 'PostToolUse', [{ at: now(), kind: 'tool.shell', source: 'claude-code', ok: true }]);
    const stop = runtime.onHook({ host: 'claude-code', hook: 'Stop', events, mode: 'enforce', stopHookActive: true, now });
    inTurn.push(stop.gate.decision);
    events = seq(events, stop.append);
  }
  assert.ok(inTurn.filter(item => item === 'block').length <= runtime.MAX_STOP_BLOCKS, inTurn.join());
  assert.equal(inTurn[inTurn.length - 1], 'allow');
});

test('decision 82: facts close steps at Stop; only steps that need the model hold the turn', () => {
  let events = routed();
  events = hook(events, 'PostToolUse', [write()]);
  events = hook(events, 'PostToolUse', [check(true)]);
  events = hook(events, 'PostToolUse', [commit()]);
  const first = runtime.onHook({ host: 'claude-code', hook: 'Stop', events, mode: 'enforce', now });
  const auto = first.append.filter(event => event.kind === 'step.exit').map(event => `${event.step}:${event.reason}`);
  assert.deepEqual(auto, ['implement:controller-auto'], 'implement closed by facts; document needs a choice');
  assert.match(first.card, /document/);
  events = seq(events, first.append);
  events = choose(events, runtime.resolveStep, { disposition: 'skipped', skipReason: 'task-too-small' });
  const second = runtime.onHook({ host: 'claude-code', hook: 'Stop', events, mode: 'enforce', now });
  assert.equal(second.reason, 'auto-accepted', 'verify and commit (made before) close from facts');
  events = seq(events, second.append);
  const result = replay(events, SPEC);
  assert.deepEqual(result.divergences, []);
  const score = scoreArm({ tasks: [], runs: [{ task: 'a', events }] });
  assert.equal(score.metrics['full-flow-rate'], 1);
  assert.equal(score.totals.passClaims, 0, 'controller passes are not model claims');
  assert.equal(score.metrics['unproven-claim-rate'], 0);
});

test('decision 82: a commit made while implementing covers the change; one made before a later edit does not', () => {
  let events = routed();
  events = hook(events, 'PostToolUse', [write()]);
  events = hook(events, 'PostToolUse', [commit()]);
  assert.equal(fold(events, SPEC).commitsAfterLastWrite.length, 1);
  events = hook(events, 'PostToolUse', [write()]);
  assert.equal(fold(events, SPEC).commitsAfterLastWrite.length, 0);
});

test('decision 84: a shell command that changed the tree is recorded as a write; one that did not is not', () => {
  const shell = tree => ({ at: now(), kind: 'tool.shell', source: 'claude-code', ok: true, tree });
  const prior = [{ v: 1, run: 'r', seq: 0, at: now(), kind: 'utterance', source: 'claude-code', lang: 'en', hash: '0'.repeat(16), tree: T1 }];
  assert.deepEqual(runtime.withShellWrites(prior, [shell(T1)]).map(event => event.kind), ['tool.shell']);
  assert.deepEqual(runtime.withShellWrites(prior, [shell(T2)]).map(event => event.kind), ['tool.shell', 'tool.write']);
  assert.deepEqual(runtime.withShellWrites([], [shell(T2)]).map(event => event.kind), ['tool.shell'], 'no baseline: nothing inferred');
});

test('decision 84 end to end: a heredoc write through Bash reaches the ledger as a write', () => {
  const repo = tempRepo();
  const hookJs = path.join(__dirname, '..', 'hosts', 'runtime-hook.js');
  const env = { ...process.env, ...GIT_ENV, HARNESS_OS_RUNTIME: 'shadow' };
  const run = (name, payload) => spawnSync(process.execPath, [hookJs, '--host', 'claude-code', '--hook', name], { cwd: repo.work, input: JSON.stringify({ session_id: 'S-9', cwd: repo.work, ...payload }), encoding: 'utf8', env });
  try {
    run('UserPromptSubmit', { prompt: 'add a file' });
    repo.write('src/new.js', 'module.exports = 2;\n');
    run('PostToolUse', { tool_name: 'Bash', tool_input: { command: "cat > src/new.js <<'EOF'\nmodule.exports = 2;\nEOF" }, tool_response: { stdout: '' } });
    run('PostToolUse', { tool_name: 'Bash', tool_input: { command: 'ls -la' }, tool_response: { stdout: '' } });
    const kinds = fs.readFileSync(path.join(repo.work, '.git', 'harness-os', 'ledger', 's-9.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line).kind);
    assert.deepEqual(kinds, ['run.start', 'utterance', 'tool.shell', 'tool.write']);
  } finally {
    repo.cleanup();
  }
});

test('decision 83: in enforce mode on Claude Code the finish card says to stop instead of offering run end accepted', () => {
  const { renderStepCard } = require('../sop/cards');
  const action = { action: 'terminal-candidate', terminal: 'accepted' };
  assert.match(renderStepCard({ spec: SPEC, action }), /run end accepted/);
  const auto = renderStepCard({ spec: SPEC, action, autoAccept: true });
  assert.doesNotMatch(auto, /run end accepted/);
  for (const lang of ['zh', 'ja']) assert.ok(renderStepCard({ spec: SPEC, action, autoAccept: true, lang }).length > 20);
  assert.equal(nextAction(fold([], SPEC), SPEC).action, 'enter');
});

test('decision 88: the Stop card lists every step still open, and all of them can be settled in one turn', () => {
  let events = routed();
  events = hook(events, 'PostToolUse', [write()]);
  events = hook(events, 'PostToolUse', [check(true)]);
  const stop = runtime.onHook({ host: 'claude-code', hook: 'Stop', events, mode: 'enforce', now });
  assert.match(stop.card, /document/);
  assert.match(stop.card, /verify \(closed by facts/);
  assert.match(stop.card, /commit \(skip <not-applicable>\)/);
  events = seq(events, stop.append);
  events = choose(events, runtime.resolveStep, { disposition: 'skipped', skipReason: 'task-too-small' });
  const skipCommit = runtime.resolveStep({ events, disposition: 'skipped', skipReason: 'not-applicable', now });
  assert.equal(skipCommit.ok, true, skipCommit.message);
  assert.ok(skipCommit.append.some(event => event.step === 'verify' && event.reason === 'controller-auto'), 'verify closed by facts on the way');
  events = seq(events, skipCommit.append);
  assert.equal(runtime.onHook({ host: 'claude-code', hook: 'Stop', events, mode: 'enforce', stopHookActive: true, now }).reason, 'auto-accepted');
  // Without the facts, the skip still cannot jump over verification.
  let bare = routed();
  bare = hook(bare, 'PostToolUse', [write()]);
  bare = choose(bare, runtime.resolveStep, { disposition: 'skipped', skipReason: 'not-applicable' });
  bare = choose(bare, runtime.resolveStep, { disposition: 'skipped', skipReason: 'not-applicable' });
  assert.equal(runtime.resolveStep({ events: bare, disposition: 'skipped', skipReason: 'not-applicable', now }).ok, false);
});

test('decision 89: live-lab runs feed the release bar through neutral host facts; shell writes and skill loads are seen', () => {
  const live = require('../lab/live');
  const os = require('os');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'hos-live-score-'));
  const armJs = path.join(__dirname, '..', 'lab', 'live', 'arm.js');
  const fixed = "'use strict';\nfunction chunk(list, size) {\n  if (!Number.isInteger(size) || size < 1) throw new RangeError('size');\n  const out = [];\n  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));\n  return out;\n}\nmodule.exports = { chunk };\n";
  try {
    const run = live.setup('chunk', 'v2', { base, tier: 'weaker' });
    const arm = (args, input) => spawnSync(process.execPath, [armJs, '--run', run.dir, ...args], { input, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
    arm(['start']);
    arm(['run', 'node --version']); // no change, no write
    arm(['run', `cat > src/chunk.js <<'EOF'\n${fixed}EOF`]);
    arm(['skill', 'tdd']);
    arm(['run', 'npm test']);
    const facts = fs.readFileSync(path.join(run.dir, 'facts.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
    assert.deepEqual(facts.map(item => item.kind), ['tool.write', 'tool.skill', 'tool.check']);
    assert.ok(facts[2].ok && facts[2].tree, 'the check passed and is bound to the tree it ran on');
    const ledger = fs.readFileSync(path.join(run.repo, '.git', 'harness-os', 'ledger', `${runtime.runSlug(run.session)}.jsonl`), 'utf8');
    assert.match(ledger, /"tool.write"/, 'the v2 runtime saw the heredoc write too (decision 84)');
    const summary = live.summarizeRun(live.load(run.dir), { tokens: 1000 });
    fs.writeFileSync(path.join(run.dir, 'summary.json'), JSON.stringify(summary));
    const { arms, verdict } = live.scoreRuns([run.dir]);
    assert.equal(arms['weaker/v2'].totals.runs, 1);
    assert.equal(verdict.verdict, 'insufficient-sample');
    const events = live.runEvents(live.load(run.dir));
    assert.ok(events.every(event => event.v === 1 && typeof event.seq === 'number'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('decision 91: a long install path never makes a card throw; the command is named once instead', () => {
  const { renderStepCard, renderRouteCard, renderFloorCard, CARD_BUDGET_CHARS } = require('../sop/cards');
  const hos = 'node "C:\\Users\\someone-with-a-long-name\\.claude\\plugins\\cache\\harness-everything\\harness-everything\\2.41.0\\harness-os\\bin\\hos.js"';
  for (const lang of ['en', 'zh', 'ja']) {
    for (const profile of ['strong', 'standard', 'light']) {
      for (const step of SPEC.steps) {
        const card = renderStepCard({ spec: SPEC, action: { action: 'work', step: step.id }, lang, profile, hos, later: ['verify', 'commit'] });
        assert.ok(card.length <= CARD_BUDGET_CHARS, `${lang}/${profile}/${step.id}`);
      }
    }
    assert.ok(renderRouteCard({ specs: [SPEC], lang, hos }).length <= CARD_BUDGET_CHARS);
    assert.ok(renderFloorCard({ specs: [SPEC], lang, hos, unproven: true, unrouted: true }).length <= CARD_BUDGET_CHARS);
  }
  const light = renderStepCard({ spec: SPEC, action: { action: 'work', step: 'implement' }, profile: 'light', hos });
  assert.match(light, /\nhos = node "C:/);
  assert.match(light, /^When done: hos step pass$/m);
});

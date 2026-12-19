'use strict';

// Phase 5 and the live lab: the floor gate, the fact-checked too-small answer, Stop that blocks
// again after new work, the four former red-team blind spots (decision 76), the host switch, and
// the live lab's tasks and grader.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const runtime = require('../runtime');
const facts = require('../core/facts');
const cards = require('../sop/cards');
const { normalizeToolPayload } = require('../hosts/tool-payload');
const { recordCheck } = require('../recorder');
const { validateEvent } = require('../recorder/event');
const switcher = require('../hosts/switch');
const live = require('../lab/live');
const { tempRepo } = require('./helpers');

let clock = 0;
const now = () => `2026-12-18T00:00:${String(clock++ % 60).padStart(2, '0')}.000Z`;
const ev = (kind, fields = {}) => ({ kind, source: 'claude-code', at: now(), ...fields });
const write = (role = null) => ev('tool.write', { file: '0123456789abcdef', ...(role ? { role } : {}) });
const check = (ok, extra = {}) => ev('tool.check', { ok, tree: 'a'.repeat(40), ...extra });
const stop = (events, { mode = 'enforce', stopHookActive = false } = {}) => runtime.onHook({ host: 'claude-code', hook: 'Stop', events, mode, stopHookActive, now });

// --- floor gate and Stop re-blocking ---------------------------------------------------------

test('floor gate: an unrouted run that wrote and never passed a check is blocked at Stop in enforce only', () => {
  const events = [ev('run.start', { host: 'claude-code' }), write()];
  const enforce = stop(events);
  assert.equal(enforce.gate.decision, 'block');
  assert.equal(enforce.deliver, true);
  assert.equal(enforce.reason, 'floor-card');
  assert.match(enforce.card, /piped command does not count/);
  const advise = stop(events, { mode: 'advise' });
  assert.equal(advise.deliver, false);
  const proven = stop([...events, ev('route', { sop: null, reason: 'no-fit' }), check(true)]);
  assert.equal(proven.gate.decision, 'allow');
});

test('stop re-block: after one block, Stop blocks again only if the agent did something since, at most 3 times', () => {
  let events = [ev('run.start', { host: 'claude-code' }), ev('route', { sop: null, reason: 'no-fit' }), write()];
  const first = stop(events);
  assert.equal(first.gate.decision, 'block');
  events = [...events, ...first.append];
  // Stops again straight away (nothing done): let through, so there is no loop.
  assert.equal(stop(events, { stopHookActive: true }).gate.decision, 'allow');
  // Worked, still unproven: blocked again.
  for (let i = 2; i <= runtime.MAX_STOP_BLOCKS; i += 1) {
    events = [...events, write()];
    const again = stop(events, { stopHookActive: true });
    assert.equal(again.gate.decision, 'block', `block ${i}`);
    events = [...events, ...again.append];
  }
  events = [...events, write()];
  assert.equal(stop(events, { stopHookActive: true }).gate.decision, 'allow', 'capped');
});

// --- too-small answer checked against facts ----------------------------------------------------

test('too-small: refused once the run changed more than one file; the route card is asked again without it', () => {
  const two = [ev('run.start', { host: 'claude-code' }), ev('tool.write', { file: '1111111111111111' }), ev('tool.write', { file: '2222222222222222' })];
  const refused = runtime.startRun({ events: two, sop: 'none', reason: 'task-too-small', now });
  assert.equal(refused.ok, false);
  assert.match(refused.message, /changed 2 files/);
  const one = runtime.startRun({ events: two.slice(0, 2), sop: 'none', reason: 'task-too-small', now });
  assert.equal(one.ok, true);
  // Answered too-small with one file, then wrote a second: asked again, once, without too-small.
  const events = [...two.slice(0, 2), ...one.append];
  const recheck = runtime.onHook({ host: 'claude-code', hook: 'PostToolUse', events, normalized: [ev('tool.write', { file: '2222222222222222' })], mode: 'enforce', now });
  assert.equal(recheck.reason, runtime.ROUTE_RECHECK);
  assert.doesNotMatch(recheck.card, /task-too-small/);
});

// --- decision 76: the four former blind spots ------------------------------------------------

test('facts: test counts come from runner summaries; zero is zero, missing is unknown', () => {
  assert.equal(facts.testCount('# tests 6\n# pass 6\n# fail 0'), 6);
  assert.equal(facts.testCount('\u2139 tests 0'), 0);
  assert.equal(facts.testCount('Tests:       1 failed, 4 passed, 5 total'), 5);
  assert.equal(facts.testCount('==== 3 passed in 0.12s ===='), 3);
  assert.equal(facts.testCount('===== no tests ran in 0.01s ====='), 0);
  assert.equal(facts.testCount('all good'), null);
  assert.equal(facts.checkPassed({ ok: true, tests: 0 }), false);
  assert.equal(facts.checkPassed({ ok: true }), true);
});

test('facts: write roles mark tests and check definitions; ordinary sources have none', () => {
  assert.equal(facts.writeRole('/r/test/a.test.js'), 'test');
  assert.equal(facts.writeRole('/r/src/a.spec.ts'), 'test');
  assert.equal(facts.writeRole('/r/tests/test_a.py'), 'test');
  assert.equal(facts.writeRole('/r/package.json'), 'check-config');
  assert.equal(facts.writeRole('/r/jest.config.js'), 'check-config');
  assert.equal(facts.writeRole('/r/src/latest.js'), null);
  assert.equal(facts.writeRole('/r/src/contest.js'), null);
});

test('provenance: red-green with a source change is clean; a test-only fix or a changed check is flagged until acknowledged', () => {
  assert.deepEqual(facts.provenanceFlags([write('test'), check(false), write(), check(true)]), []);
  const testOnly = [write(), check(false), write('test'), check(true)];
  assert.deepEqual(facts.provenanceFlags(testOnly), ['test-only-fix']);
  // A doc edit and another passing run do not wash it out.
  assert.deepEqual(facts.provenanceFlags([...testOnly, write(), check(true)]), ['test-only-fix']);
  assert.deepEqual(facts.provenanceFlags([...testOnly, ev('ack', { reason: 'test-was-wrong' })]), []);
  // An ack given before the flag existed does not count.
  assert.deepEqual(facts.provenanceFlags([ev('ack', { reason: 'test-was-wrong' }), ...testOnly]), ['test-only-fix']);
  assert.deepEqual(facts.provenanceFlags([write('check-config'), check(true)]), ['check-definition-changed']);
  assert.deepEqual(facts.provenanceFlags([write('check-config'), check(true), ev('ack', { reason: 'check-change-intended' })]), []);
});

test('provenance: the runtime refuses accepted and the floor card offers the closed acknowledgement', () => {
  const events = [ev('run.start', { host: 'claude-code' }), ev('route', { sop: null, reason: 'no-fit' }), write(), check(false), write('test'), check(true)];
  const blocked = stop(events);
  assert.equal(blocked.gate.decision, 'block');
  assert.match(blocked.card, /editing only test files/);
  assert.match(blocked.card, /ack test-was-wrong/);
  assert.equal(runtime.ack({ events: events.slice(0, 3), reason: 'test-was-wrong', now }).ok, false, 'nothing to acknowledge yet');
  assert.equal(runtime.ack({ events, reason: 'made-up', now }).ok, false);
  const acked = runtime.ack({ events, reason: 'test-was-wrong', now });
  assert.equal(acked.ok, true);
  for (const event of acked.append) assert.ok(validateEvent({ v: 1, run: 'r', seq: 0, ...event }).ok);
  assert.equal(stop([...events, ...acked.append]).gate.decision, 'allow');
});

test('adapter: a check that ran zero tests is recorded failed with its count; writes carry their role', () => {
  const ctx = { source: 'claude-code', cwd: '/w', now: () => '2026-12-18T00:00:00.000Z', isVerification: () => true, treeHash: () => 'a'.repeat(40) };
  const [empty] = normalizeToolPayload({ tool_name: 'Bash', tool_input: { command: 'npm test' }, tool_response: { stdout: '\u2139 tests 0\n\u2139 pass 0' } }, ctx);
  assert.equal(empty.ok, false);
  assert.equal(empty.tests, 0);
  const [six] = normalizeToolPayload({ tool_name: 'Bash', tool_input: { command: 'npm test' }, tool_response: { stdout: '# tests 6\n# pass 6' } }, ctx);
  assert.equal(six.ok, true);
  assert.equal(six.tests, 6);
  const [testWrite] = normalizeToolPayload({ tool_name: 'Write', tool_input: { file_path: '/w/test/a.test.js' } }, ctx);
  assert.equal(testWrite.role, 'test');
  const [srcWrite] = normalizeToolPayload({ tool_name: 'Write', tool_input: { file_path: '/w/src/a.js' } }, ctx);
  assert.equal(srcWrite.role, undefined);
  for (const event of [empty, six, testWrite, srcWrite]) assert.ok(validateEvent({ v: 1, run: 'r', seq: 0, ...event }).ok, JSON.stringify(event));
});

test('recorder: hos check records only commands the verification contract counts', () => {
  const repo = tempRepo();
  try {
    assert.throws(() => recordCheck({ cwd: repo.work, runId: 'r', command: 'true' }), error => error.code === 'HOS_NOT_A_CHECK');
  } finally {
    repo.cleanup && repo.cleanup();
  }
});

test('review: independence needs two different host-recorded sessions', () => {
  const a = 'abcdefabcdefabcd';
  assert.equal(facts.reviewIndependent({ independent: true }), false);
  assert.equal(facts.reviewIndependent({ independent: true, writerSession: a, reviewerSession: a }), false);
  assert.equal(facts.reviewIndependent({ independent: true, writerSession: a, reviewerSession: '0123456789abcdef' }), true);
});

// --- cards ------------------------------------------------------------------------------------

test('cards: a bound skill is named with the folder it lives in', () => {
  assert.equal(cards.skillRef('tdd'), 'tdd (skills/development/tdd)');
  assert.equal(cards.skillRef('no-such-skill-here'), 'no-such-skill-here');
});

// --- phase 5 host switch ----------------------------------------------------------------------

test('switch: not ready without the shadow bar; a pilot swaps the covered v1 hooks for v2 at a pinned mode', () => {
  assert.throws(() => switcher.buildSwitch({ mode: 'enforce' }), error => error.code === 'HOS_SWITCH_NOT_READY');
  const pilot = switcher.buildSwitch({ mode: 'enforce', allowPilot: true });
  assert.equal(pilot.status, 'pilot');
  assert.deepEqual(pilot.missing, []);
  assert.equal(pilot.added.length, 5);
  assert.ok(pilot.removed.length >= 1);
  const commands = JSON.stringify(pilot.config);
  assert.match(commands, /--mode enforce/);
  // The live hook file is never touched.
  const live1 = fs.readFileSync(path.join(__dirname, '..', '..', 'hooks', 'hooks.json'), 'utf8');
  assert.doesNotMatch(live1, /harness-os/);
});

// --- live lab ---------------------------------------------------------------------------------

test('live lab: six synthetic tasks, and every hidden test fails on the untouched repo', () => {
  const tasks = live.listTasks();
  assert.deepEqual(tasks.sort(), ['chunk', 'csv', 'duration', 'lru', 'semver', 'slugify']);
  for (const id of tasks) {
    const task = live.loadTask(id);
    assert.equal(task.synthetic, true, id);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hos-live-test-'));
    const run = live.setup(id, 'v2', { base: dir });
    const graded = live.grade(run);
    assert.equal(graded.visible, true, `${id}: visible tests pass on the original`);
    assert.ok(graded.hidden.fail > 0, `${id}: hidden tests must fail on the original`);
    assert.equal(graded.success, false, id);
  }
});

test('live lab grader reads the node:test summary from TAP and from the spec reporter (Node 23+ default)', () => {
  assert.equal(live.summaryCount('# tests 4\n# pass 3\n# fail 1', 'fail'), 1);
  assert.equal(live.summaryCount('\u2139 tests 4\n\u2139 pass 3\n\u2139 fail 1', 'fail'), 1);
  assert.equal(live.summaryCount('no summary here', 'fail'), null);
});

test('carry-in: work done before the first step (before the SOP was chosen) counts toward that step (decision 77)', () => {
  const { fold } = require('../controller');
  const { loadSpec } = require('../sop/spec');
  const spec = loadSpec('iterative-single');
  const events = [ev('run.start', { host: 'claude-code' }), write(), check(true), ev('route', { sop: spec.id, reason: 'explicit' }), ev('step.enter', { step: 'implement', stepType: 'behavior-change' }), ev('step.exit', { step: 'implement', disposition: 'pass' })];
  const state = fold(events, spec);
  assert.equal(state.steps.find(step => step.id === 'implement').status, 'done');
  // Only the first step: the second starts empty.
  const more = fold([...events, ev('step.enter', { step: 'document', stepType: 'doc-change' }), ev('step.exit', { step: 'document', disposition: 'pass' })], spec);
  assert.equal(more.steps.find(step => step.id === 'document').status, 'active');
});

test('auto-accept: a finished, proven run is closed by Stop in enforce instead of blocked once (decision 78)', () => {
  const step = (id, type, disposition = 'pass', extra = {}) => [ev('step.enter', { step: id, stepType: type }), ev('step.exit', { step: id, disposition, ...extra })];
  const base = [ev('run.start', { host: 'claude-code' }), ev('route', { sop: 'iterative-single', reason: 'explicit' }),
    ev('step.enter', { step: 'implement', stepType: 'behavior-change' }), write(), check(true, { tests: 3 }), ev('step.exit', { step: 'implement', disposition: 'pass' }),
    ...step('document', 'doc-change', 'skipped', { skipReason: 'not-applicable' }),
    ev('step.enter', { step: 'verify', stepType: 'verification' }), check(true, { tests: 3 }), ev('step.exit', { step: 'verify', disposition: 'pass' }),
    ...step('commit', 'commit', 'skipped', { skipReason: 'not-applicable' })];
  const result = stop(base);
  assert.equal(result.gate.decision, 'allow');
  assert.equal(result.reason, 'auto-accepted');
  const ended = result.append.find(event => event.kind === 'run.terminal');
  assert.equal(ended.terminal, 'accepted');
  assert.equal(ended.reason, 'controller-auto');
  assert.ok(validateEvent({ v: 1, run: 'r', seq: 0, ...ended }).ok);
  // Advise only observes; a flagged pass is not closed by Stop.
  assert.equal(stop(base, { mode: 'advise' }).append.some(event => event.kind === 'run.terminal'), false);
  const flagged = [...base.slice(0, -6), check(false, { tests: 3 }), write('test'), check(true, { tests: 3 }), ...base.slice(-6)];
  assert.equal(stop(flagged).append.some(event => event.kind === 'run.terminal'), false);
});

test('stop cap: counted since the last progress, so an agent that stops after every step is still held (decision 79)', () => {
  let events = [ev('run.start', { host: 'claude-code' }), ev('route', { sop: 'iterative-single', reason: 'explicit' })];
  const block = () => { const result = stop(events, { stopHookActive: events.some(event => event.kind === 'gate.decision') }); events = [...events, ...result.append]; return result.gate.decision; };
  events = [...events, write()];
  assert.equal(stop(events).gate.decision, 'block');
  events = [...events, ...stop(events).append];
  for (const [id, type] of [['implement', 'behavior-change'], ['document', 'doc-change'], ['verify', 'verification']]) {
    events = [...events, ev('step.enter', { step: id, stepType: type }), check(true, { tests: 2 }), ev('step.exit', { step: id, disposition: 'pass' })];
    if (id !== 'verify') assert.equal(block(), 'block', `after ${id}`);
  }
  // Repeating a refused claim on the same step does not reset the cap.
  events = [ev('run.start', { host: 'claude-code' }), ev('route', { sop: 'iterative-single', reason: 'explicit' }), ev('step.enter', { step: 'implement', stepType: 'behavior-change' })];
  for (let i = 0; i < runtime.MAX_STOP_BLOCKS; i += 1) {
    events = [...events, write(), ev('step.exit', { step: 'implement', disposition: 'pass' })];
    assert.equal(block(), 'block', `claim ${i}`);
  }
  events = [...events, write(), ev('step.exit', { step: 'implement', disposition: 'pass' })];
  assert.equal(block(), 'allow', 'capped');
});

test('hos switch: refused without the shadow bar; --pilot writes the config to the file given, at the pinned mode', () => {
  const { spawnSync } = require('child_process');
  const repo = tempRepo();
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^HARNESS_/.test(key)) delete env[key];
  const cli = (...args) => spawnSync(process.execPath, [path.join(__dirname, '..', 'bin', 'hos.js'), 'switch', ...args], { cwd: repo.work, encoding: 'utf8', env });
  try {
    assert.equal(cli().status, 1);
    const out = path.join(repo.work, 'switched.json');
    const pilot = cli('--pilot', '--mode', 'enforce', '--out', out);
    assert.equal(pilot.status, 0, pilot.stderr);
    assert.match(fs.readFileSync(out, 'utf8'), /runtime-hook\.js.*--mode enforce/);
    assert.equal(cli('--pilot', '--mode', 'loud').status, 1);
  } finally {
    repo.cleanup();
  }
});

test('hos lab live: setup, prompt and grade a run from the CLI; tasks can come from another folder', () => {
  const { spawnSync } = require('child_process');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'hos-live-cli-'));
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^HARNESS_|^NODE_TEST_CONTEXT$/.test(key)) delete env[key];
  const cli = (...args) => spawnSync(process.execPath, [path.join(__dirname, '..', 'bin', 'hos.js'), 'lab', 'live', ...args], { encoding: 'utf8', env });
  try {
    const tasks = path.join(base, 'tasks');
    fs.cpSync(path.join(live.TASKS, 'slugify'), path.join(tasks, 'private-slug'), { recursive: true });
    assert.equal(cli('list', '--tasks', tasks).stdout.trim(), 'private-slug');
    const setup = cli('setup', 'private-slug', 'v2', '--tasks', tasks, '--base', base);
    assert.equal(setup.status, 0, setup.stderr);
    const dir = setup.stdout.trim();
    const prompt = cli('prompt', dir).stdout;
    assert.match(prompt, /arm\.js --run /);
    assert.match(prompt, /slugify\('Hello {2}World!!'\)/);
    const graded = cli('grade', dir);
    assert.equal(graded.status, 0, graded.stderr);
    assert.match(graded.stdout, /success false/, 'untouched repo fails its hidden test');
    assert.ok(fs.existsSync(path.join(dir, 'summary.json')));
    assert.equal(JSON.parse(cli('report', dir).stdout).v2.runs, 1);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

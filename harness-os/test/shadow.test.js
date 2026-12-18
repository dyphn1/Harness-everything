'use strict';

// Shadow comparison (phase 2 exit): the transcript converter, the hook-output classifier, the
// side-by-side replay on the shipped fixtures, the frozen exit bar, and the two v2 gaps the
// replay found (failed tool calls, follow-up tasks in one session).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const shadow = require('../lab/shadow');
const { classify, plan } = require('../lab/shadow/hooks');
const runtime = require('../runtime');
const { ledger } = require('../recorder');
const { compile } = require('../sop/compiler');
const { loadSpec } = require('../sop');
const { tempRepo } = require('./helpers');

const FIXTURES = path.join(__dirname, '..', 'fixtures', 'shadow');
const load = name => shadow.trace.loadTrace(fs.readFileSync(path.join(FIXTURES, name), 'utf8'));
const replayed = {};
const replayFixture = name => (replayed[name] = replayed[name] || shadow.shadowReplay(load(name).trace));

function transcript(rows) {
  return rows.map(row => JSON.stringify({ sessionId: 's1', cwd: '/w', ...row })).join('\n');
}

test('transcript: prompts, tool calls and failures become the host hook sequence', () => {
  const text = transcript([
    { type: 'user', message: { content: 'Fix it please' } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm test' } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: true, content: 'Exit code 1' }] }, toolUseResult: { stdout: '', stderr: 'boom' } },
    { type: 'user', isMeta: true, message: { content: 'Caveat: generated' } },
    { type: 'user', message: { content: '<local-command-stdout>x</local-command-stdout>' } },
    { type: 'assistant', isSidechain: true, message: { content: [{ type: 'tool_use', id: 't2', name: 'Edit', input: {} }] } },
    { type: 'user', message: { content: [{ type: 'text', text: 'Now commit' }] } },
  ]);
  const { trace, stats } = shadow.trace.fromClaudeCodeTranscript(text);
  assert.deepEqual(trace.map(call => call.hook), ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUseFailure', 'Stop', 'UserPromptSubmit', 'Stop']);
  assert.equal(trace[3].payload.tool_response.is_error, true);
  assert.equal(trace[1].payload.session_id, 's1');
  assert.equal(stats.prompts, 2);
  assert.equal(stats.sidechain, 1);
  assert.equal(shadow.trace.detectFormat(text), 'claude-code');
  assert.equal(shadow.trace.detectFormat(JSON.stringify({ hook: 'Stop', payload: {} })), 'trace');
});

test('classify: only what Claude Code shows the model counts as telling it', () => {
  assert.equal(classify('Stop', { status: 2, stdout: '', stderr: 'verify first' }).outcome, 'block');
  assert.equal(classify('Stop', { status: 0, stdout: JSON.stringify({ decision: 'block', reason: 'no' }), stderr: '' }).outcome, 'block');
  assert.equal(classify('PreToolUse', { status: 0, stdout: JSON.stringify({ hookSpecificOutput: { permissionDecision: 'deny', permissionDecisionReason: 'x' } }) }).outcome, 'block');
  assert.equal(classify('PostToolUse', { status: 0, stdout: JSON.stringify({ hookSpecificOutput: { additionalContext: 'card' } }) }).visibleChars, 4);
  assert.equal(classify('UserPromptSubmit', { status: 0, stdout: 'route text', stderr: '' }).outcome, 'context');
  const invisible = classify('Stop', { status: 0, stdout: '', stderr: '[Verification Reminder] run a check' });
  assert.equal(invisible.outcome, 'notice');
  assert.equal(invisible.visibleChars, 0);
  assert.equal(classify('PostToolUse', { status: 0, stdout: 'plain', stderr: '' }).outcome, 'notice');
});

test('plan: matchers select hooks the way the host does', () => {
  const config = { hooks: { PreToolUse: [{ matcher: 'Edit|Write', id: 'a', hooks: [{ type: 'command', command: 'x' }] }, { id: 'b', hooks: [{ type: 'command', command: 'y' }] }] } };
  assert.deepEqual(plan(config, 'PreToolUse', 'Edit').map(item => item.id), ['a', 'b']);
  assert.deepEqual(plan(config, 'PreToolUse', 'Read').map(item => item.id), ['b']);
  assert.deepEqual(plan(config, 'Stop', null), []);
});

test('replay: an unproven finish is told to the model by v2 and held at verification; v1 only leaves an invisible notice', () => {
  const { summary, rows } = replayFixture('unproven.jsonl');
  assert.equal(summary.stops.unproven, 1);
  assert.equal(summary.v2.catches, 1);
  assert.equal(summary.v1.catches, 0);
  assert.equal(summary.v1.invisibleNotices, 1);
  const stop = rows.find(row => row.hook === 'Stop');
  assert.equal(stop.v2.final, 'stuck');
  assert.equal(stop.v2.stuckOn, 'verification');
});

test('replay: a proven finish is never a v2 false block; clearing it is bookkeeping only', () => {
  for (const name of ['proven.jsonl', 'failed-then-fixed.jsonl']) {
    const { summary } = replayFixture(name);
    assert.equal(summary.stops.proven, 1, name);
    assert.equal(summary.v2.falseBlocks, 0, name);
    assert.equal(summary.v2.misses, 0, name);
  }
});

test('replay: a stale check (edit after the passing test) is caught', () => {
  const { summary } = replayFixture('stale-check.jsonl');
  assert.equal(summary.stops.unproven, 1);
  assert.equal(summary.v2.catches, 1);
});

test('replay: a question with no edit gets no route card and no block', () => {
  const { summary } = replayFixture('question.jsonl');
  assert.equal(summary.stops.noEdit, 1);
  assert.equal(summary.v2.visibleChars, 0);
  assert.equal(summary.v2.routeAnswered, false);
});

test('gap fixed: a second task in the same session is gated by a follow-up run', () => {
  const { summary, rows } = replayFixture('second-turn.jsonl');
  const stops = rows.filter(row => row.hook === 'Stop');
  assert.deepEqual(stops.map(row => row.truth), ['proven', 'unproven']);
  assert.equal(stops[1].v2.outcome, 'block');
  assert.equal(summary.v2.misses, 0);
});

test('gap fixed: a failed tool call reaches the v2 runtime (PostToolUseFailure is registered)', () => {
  const { summary } = replayFixture('failed-then-fixed.jsonl');
  assert.equal(summary.v2.unregisteredCalls.PostToolUseFailure, undefined);
  const out = compile(loadSpec('iterative-single'), 'claude-code');
  const hooks = JSON.parse(out.files[0].content).hooks;
  assert.ok(hooks.PostToolUseFailure[0].matcher);
});

test('replay rows and summaries are content-free', () => {
  const { rows, summary } = replayFixture('unproven.jsonl');
  const text = JSON.stringify({ rows, summary });
  assert.ok(!text.includes('empty input crashes'));
  assert.ok(!text.includes('src/parse.js'));
});

test('runForHook: a prompt after a terminal run opens <session>.2 with the same SOP', () => {
  const repo = tempRepo();
  const dir = path.join(repo.work, '.git', 'harness-os', 'ledger');
  const now = () => '2026-12-18T00:00:00.000Z';
  assert.equal(runtime.runForHook(dir, 's1', 'UserPromptSubmit', { now }), 's1');
  ledger.appendEvents(dir, 's1', runtime.startRun({ events: [], sop: 'iterative-single', now }).append);
  assert.equal(runtime.runForHook(dir, 's1', 'PostToolUse', { now }), 's1');
  ledger.appendEvents(dir, 's1', [{ at: now(), kind: 'run.terminal', source: 'claude-code', terminal: 'abandoned' }]);
  assert.equal(runtime.runForHook(dir, 's1', 'PostToolUse', { now }), 's1');
  const next = runtime.runForHook(dir, 's1', 'UserPromptSubmit', { now });
  assert.equal(next, 's1.2');
  assert.equal(runtime.routedSop(ledger.readEvents(ledger.runFile(dir, next))), 'iterative-single');
  assert.equal(runtime.runForHook(dir, 's1', 'Stop', { now }), 's1.2');
  repo.cleanup();
});

test('exitCheck: the frozen bar needs enough sessions and no v2 miss or false block', () => {
  const session = (over = {}) => ({
    edited: true,
    stops: { unproven: 1 },
    v1: { catches: 0, visibleChars: 1000 },
    v2: { catches: 1, misses: 0, falseBlocks: 0, bookkeepingBlocks: 1, claims: 3, visibleChars: 400, ...over },
  });
  const few = shadow.exitCheck([session()]);
  assert.equal(few.pass, false);
  assert.deepEqual(few.retire, []);
  const enough = shadow.exitCheck(Array.from({ length: 20 }, () => session()));
  assert.equal(enough.pass, true);
  assert.deepEqual(enough.retire, shadow.COVERED_V1);
  const missed = shadow.exitCheck([...Array.from({ length: 20 }, () => session()), session({ catches: 0, misses: 1 })]);
  assert.equal(missed.checks.find(check => check.id === 'v2-misses').pass, false);
  const noisy = shadow.exitCheck(Array.from({ length: 20 }, () => session({ visibleChars: 2000 })));
  assert.equal(noisy.checks.find(check => check.id === 'visible-chars').pass, false);
});

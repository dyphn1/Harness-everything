'use strict';

// Shadow comparison (phase 2 exit). One recorded session is replayed through both runtimes in the
// same sandbox: arm v1 is every hand-written hook in hooks/hooks.json, arm v2 is the generated
// Harness OS config (harness-os/generated/claude-code) in enforce mode. Each arm sees exactly the
// calls its host config registers, so a hook event one arm does not listen to is a real gap.
//
// Both arms need answers no recorded session contains, because the model in it saw neither runtime:
//   route   v2: the route card's answer, given as `route` (default iterative-single) the first time
//           v2 asks. v1: the same choice made through workflow-disposition (plan, then start) the
//           first time the kernel router recommends a selectable strategy, so both arms run with a
//           selected workflow and v1's workflow gates are live, as they would be for a model that
//           followed the router.
//   claims  at a blocked Stop, an oracle agent makes every step claim the facts allow (pass, or an
//           allowed skip) and ends the run as accepted if it can. What it cannot clear is a real
//           catch; what it clears is bookkeeping a compliant agent would have done as it went.
// Both are counterfactual and the report says so. Nothing here reads or keeps session content: rows
// are outcomes, counts and character totals only.

const fs = require('fs');
const path = require('path');
const { createSandbox, mapPayload, repoRoots, applyEffect, SHELL_TOOLS } = require('./sandbox');
const { runCall } = require('./hooks');
const trace = require('./trace');

const ROOT = path.resolve(__dirname, '..', '..', '..');

// v1 hooks whose job phase 2 hands to the Harness OS runtime. Only these may retire on a pass;
// every other v1 hook (approvals, boundaries, telemetry, observation...) is out of scope and stays.
const COVERED_V1 = Object.freeze([
  'harness:pre:kernel-router',
  'harness:pre:workflow-gate',
  'harness:stop:workflow-completion-gate',
  'harness:stop:stop-gate',
  'harness:post:contract-test',
]);

// Phase 2 exit bar, frozen before any real session is replayed (ROADMAP "Shadow comparison").
const EXIT_BAR = Object.freeze({
  minSessions: 20,          // sessions with at least one file edit
  maxV2Misses: 0,           // unproven finishes v2 lets end without telling the model
  maxV2FalseBlocks: 0,      // proven finishes v2 still blocks after every allowed claim
  catchesAtLeastV1: true,   // v2 tells the model about at least every unproven finish v1 does
  maxCharRatio: 1.0,        // v2 model-visible chars <= the covered v1 hooks' model-visible chars
});

function loadConfig(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function defaultConfigs(root = ROOT) {
  return {
    v1: loadConfig(path.join(root, 'hooks', 'hooks.json')),
    v2: loadConfig(path.join(root, 'harness-os', 'generated', 'claude-code', 'hooks.json')),
  };
}

function isVerification(command, cwd) {
  try { return require('../../../scripts/lib/verification-contract').isVerificationCommand(command, { cwd }); } catch (_) { return false; }
}

// Ground truth at each Stop, from the trace alone (independent of both arms). A write counts only
// when it landed in the replayed repository (decision 85): an edit to a memory file or a note
// outside the repo is not work either arm gates, and `edited` already counted in-repo writes only.
function truthTracker() {
  let wrote = false;
  let pending = false;
  return {
    see(call, effect = null) {
      if (call.hook !== 'PostToolUse') return;
      const tool = call.payload.tool_name;
      const input = call.payload.tool_input || {};
      if (effect && effect.kind === 'write') { wrote = true; pending = true; return; }
      if (SHELL_TOOLS.has(tool) && isVerification(String(input.command || ''), call.payload.cwd)) pending = false;
    },
    label() { return !wrote ? 'no-edit' : (pending ? 'unproven' : 'proven'); },
  };
}

function v2Ledger(repo) {
  const { ledger, tree } = require('../../recorder');
  const runtime = require('../../runtime');
  const dir = ledger.ledgerDir(tree.gitDir(repo));
  return {
    dir,
    run: () => runtime.readCurrent(dir),
    events() { const run = this.run(); return run ? ledger.readEvents(ledger.runFile(dir, run)) : []; },
    append(partials) { const run = this.run(); if (run && partials.length) ledger.appendEvents(dir, run, partials); },
  };
}

function stopContext(events) {
  const runtime = require('../../runtime');
  if (!events.length) return 'no-run';
  const { sop, state } = runtime.stateFor(events);
  if (!sop) return 'not-routed';
  if (state.terminal) return 'run-ended';
  return 'routed';
}

const V1_SELECTABLE = new Set(['direct-single', 'iterative-single', 'fable-staged', 'fable-parallel', 'fable-multi-agent-workspace']);
const V1_REQUIREMENTS = JSON.stringify([
  { id: 'req-change', stepType: 'behavior-change', summary: 'Make the requested change', acceptance: 'the change is made' },
  { id: 'req-verify', stepType: 'verification', summary: 'Verify the change', acceptance: 'verification passes' },
]);

function routerStrategy(result) {
  const router = result.raw.find(item => item.id === 'harness:pre:kernel-router');
  if (!router) return null;
  let text = router.stdout || '';
  try { const json = JSON.parse(text); text = (json.hookSpecificOutput && json.hookSpecificOutput.additionalContext) || text; } catch (_) { /* plain text */ }
  const match = text.match(/=> WORKFLOW STRATEGY: ([a-z-]+)/);
  return match && V1_SELECTABLE.has(match[1]) ? match[1] : null;
}

// The v1 route answer: what a model that followed the kernel router would run.
function v1Select({ root, sandbox, session, strategy }) {
  const { spawnSync } = require('child_process');
  const script = path.join(root, 'hooks', 'scripts', 'workflow-disposition.js');
  const run = args => spawnSync(process.execPath, [script, ...args, '--session-id', session], { cwd: sandbox.repo, env: { ...sandbox.env, CLAUDE_PLUGIN_ROOT: root }, encoding: 'utf8' }).status;
  if (run(['plan', '--requirements-json', V1_REQUIREMENTS, '--strategy', strategy, '--evidence', 'shadow replay: router recommendation']) !== 0) return false;
  return run(['start']) === 0;
}

// Best-case compliant agent: make every claim the facts allow, then end as accepted if possible.
function oracleClaims(store, now) {
  const runtime = require('../../runtime');
  let claims = 0;
  for (let round = 0; round < 16; round += 1) {
    const events = store.events();
    const { spec, next } = runtime.stateFor(events);
    if (!spec) return { claims, final: 'not-routed' };
    if (next.action === 'terminal') return { claims, final: 'cleared' };
    if (next.action === 'terminal-candidate') {
      const ended = runtime.endRun({ events, terminal: next.terminal, now });
      if (!ended.ok) return { claims, final: 'stuck', reason: 'end-refused' };
      store.append(ended.append); claims += 1; continue;
    }
    if (next.action === 'escalate') return { claims, final: 'stuck', reason: 'escalate' };
    const passed = runtime.resolveStep({ events, disposition: 'pass', now });
    if (passed.ok) { store.append(passed.append); claims += 1; continue; }
    const def = spec.steps.find(step => step.id === next.step);
    if (def && def.skippable && (def.skipReasons || []).length) {
      const skipped = runtime.resolveStep({ events, disposition: 'skipped', skipReason: def.skipReasons[0], now });
      if (skipped.ok) { store.append(skipped.append); claims += 1; continue; }
    }
    return { claims, final: 'stuck', reason: def ? def.type : 'unknown-step' };
  }
  return { claims, final: 'stuck', reason: 'claim-limit' };
}

function spokeIds(result) {
  return result.hooks.filter(item => item.outcome !== 'silent').map(item => `${item.id}:${item.outcome}`);
}

function covered(result) {
  const items = result.hooks.filter(item => COVERED_V1.includes(item.id));
  const rank = { silent: 0, notice: 1, context: 2, block: 3 };
  return {
    outcome: items.reduce((best, item) => (rank[item.outcome] > rank[best] ? item.outcome : best), 'silent'),
    visibleChars: items.reduce((sum, item) => sum + item.visibleChars, 0),
    noticeChars: items.reduce((sum, item) => sum + item.noticeChars, 0),
  };
}

// trace: [{ hook, payload }]. Returns content-free rows plus the session summary.
function shadowReplay(calls, { root = ROOT, configs = defaultConfigs(root), route = 'iterative-single', oracle = true, rootsFor = null, now = () => new Date().toISOString() } = {}) {
  const runtime = require('../../runtime');
  const sandbox = createSandbox();
  const rows = [];
  try {
    const fromCwd = (calls.find(call => call.payload && call.payload.cwd) || { payload: {} }).payload.cwd || null;
    const roots = rootsFor ? rootsFor(fromCwd) : repoRoots(fromCwd);
    const truth = truthTracker();
    const store = v2Ledger(sandbox.repo);
    let routeAnswered = false;
    let v1Selected = false;
    calls.forEach((original, index) => {
      const call = { hook: original.hook, payload: mapPayload(original.payload, roots, sandbox.repo) };
      const effect = applyEffect(sandbox, call, index);
      truth.see(call, effect);
      const row = { i: index, hook: call.hook, tool: call.payload.tool_name || null };
      if (effect) row.effect = effect.kind;
      if (call.hook === 'Stop') { row.truth = truth.label(); row.v2Context = stopContext(store.events()); }

      const v1 = runCall(configs.v1, call, { root, env: sandbox.env });
      row.v1 = { outcome: v1.outcome, visibleChars: v1.visibleChars, noticeChars: v1.noticeChars, covered: covered(v1), spoke: spokeIds(v1) };
      if (!v1Selected && route && route !== 'none' && call.hook === 'UserPromptSubmit') {
        const strategy = routerStrategy(v1);
        if (strategy && v1Select({ root, sandbox, session: call.payload.session_id, strategy })) {
          v1Selected = true;
          row.v1.selected = strategy;
        }
      }

      const v2 = runCall(configs.v2, call, { root, env: { ...sandbox.env, HARNESS_OS_RUNTIME: 'enforce' } });
      row.v2 = { outcome: v2.outcome, visibleChars: v2.visibleChars, registered: v2.hooks.length > 0 };

      if (!routeAnswered && route) {
        const events = store.events();
        const asked = events.some(event => event.kind === 'delivery' && event.reason === runtime.ROUTE_QUESTION);
        if (asked && !runtime.routedSop(events)) {
          const started = runtime.startRun({ events, sop: route, reason: route === 'none' ? 'no-fit' : null, now });
          if (started.ok) store.append(started.append);
          routeAnswered = true;
          row.v2.routeAnswered = route;
        }
      }
      if (call.hook === 'Stop' && v2.outcome === 'block') {
        if (oracle) {
          const claimed = oracleClaims(store, now);
          row.v2.claims = claimed.claims;
          row.v2.final = claimed.final === 'cleared' ? 'cleared' : 'stuck';
          if (claimed.reason) row.v2.stuckOn = claimed.reason;
        } else {
          row.v2.final = 'stuck';
        }
      }
      rows.push(row);
    });
  } finally {
    sandbox.cleanup();
  }
  return { rows, summary: summarize(rows) };
}

function count(list, fn) { return list.filter(fn).length; }

function summarize(rows) {
  const stops = rows.filter(row => row.hook === 'Stop');
  const unproven = stops.filter(row => row.truth === 'unproven');
  const finished = stops.filter(row => row.truth !== 'unproven');
  const v1Tells = row => row.v1.covered.outcome === 'block';
  const v2Tells = row => row.v2.outcome === 'block';
  const missReasons = {};
  for (const row of unproven) if (!v2Tells(row)) missReasons[row.v2Context] = (missReasons[row.v2Context] || 0) + 1;
  const hookCounts = {};
  for (const row of rows) for (const id of row.v1.spoke) hookCounts[id] = (hookCounts[id] || 0) + 1;
  const unregistered = {};
  for (const row of rows) if (!row.v2.registered) unregistered[row.hook] = (unregistered[row.hook] || 0) + 1;
  return {
    calls: rows.length,
    edited: rows.some(row => row.effect === 'write'),
    stops: { total: stops.length, unproven: unproven.length, proven: count(stops, row => row.truth === 'proven'), noEdit: count(stops, row => row.truth === 'no-edit') },
    v1: {
      catches: count(unproven, v1Tells),
      misses: count(unproven, row => !v1Tells(row)),
      invisibleNotices: count(unproven, row => !v1Tells(row) && row.v1.covered.outcome === 'notice'),
      falseBlocks: count(finished, v1Tells),
      visibleChars: rows.reduce((sum, row) => sum + row.v1.covered.visibleChars, 0),
      visibleCharsAllHooks: rows.reduce((sum, row) => sum + row.v1.visibleChars, 0),
      hooks: hookCounts,
      selected: rows.some(row => row.v1.selected),
    },
    v2: {
      catches: count(unproven, v2Tells),
      misses: count(unproven, row => !v2Tells(row)),
      missReasons,
      bookkeepingBlocks: count(finished, row => v2Tells(row) && row.v2.final === 'cleared'),
      falseBlocks: count(finished, row => v2Tells(row) && row.v2.final !== 'cleared'),
      claims: rows.reduce((sum, row) => sum + (row.v2.claims || 0), 0),
      visibleChars: rows.reduce((sum, row) => sum + row.v2.visibleChars, 0),
      routeAnswered: rows.some(row => row.v2.routeAnswered),
      unregisteredCalls: unregistered,
    },
  };
}

// Sums session summaries and checks them against the frozen bar.
function exitCheck(summaries, bar = EXIT_BAR) {
  const edited = summaries.filter(item => item.edited);
  const sum = (arm, key) => edited.reduce((total, item) => total + item[arm][key], 0);
  const totals = {
    sessions: edited.length,
    unproven: edited.reduce((total, item) => total + item.stops.unproven, 0),
    v1Catches: sum('v1', 'catches'), v2Catches: sum('v2', 'catches'),
    v2Misses: sum('v2', 'misses'), v2FalseBlocks: sum('v2', 'falseBlocks'),
    v2Bookkeeping: sum('v2', 'bookkeepingBlocks'), v2Claims: sum('v2', 'claims'),
    v1Chars: sum('v1', 'visibleChars'), v2Chars: sum('v2', 'visibleChars'),
  };
  const ratio = totals.v1Chars ? totals.v2Chars / totals.v1Chars : (totals.v2Chars ? Infinity : 0);
  const checks = [
    { id: 'sessions', pass: totals.sessions >= bar.minSessions, value: totals.sessions, need: `>= ${bar.minSessions}` },
    { id: 'v2-misses', pass: totals.v2Misses <= bar.maxV2Misses, value: totals.v2Misses, need: `<= ${bar.maxV2Misses}` },
    { id: 'v2-false-blocks', pass: totals.v2FalseBlocks <= bar.maxV2FalseBlocks, value: totals.v2FalseBlocks, need: `<= ${bar.maxV2FalseBlocks}` },
    { id: 'catches-at-least-v1', pass: !bar.catchesAtLeastV1 || totals.v2Catches >= totals.v1Catches, value: `${totals.v2Catches} vs ${totals.v1Catches}`, need: 'v2 >= v1' },
    { id: 'visible-chars', pass: ratio <= bar.maxCharRatio, value: Number.isFinite(ratio) ? Number(ratio.toFixed(2)) : 'inf', need: `<= ${bar.maxCharRatio}x covered v1` },
  ];
  return { pass: checks.every(check => check.pass), totals, checks, retire: checks.every(check => check.pass) ? COVERED_V1 : [] };
}

module.exports = { ROOT, COVERED_V1, EXIT_BAR, defaultConfigs, truthTracker, oracleClaims, shadowReplay, summarize, exitCheck, trace };

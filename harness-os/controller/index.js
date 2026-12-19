'use strict';

// The controller (v1 layer 3, kept in v2): a pure, deterministic fold over events. It decides
// "which step is current" and "is this step done" from facts only; the model decides how to do
// the step. No clock, no randomness, no I/O, no natural language: the same events and the same
// spec always give the same state, which is what makes replay and counterfactual replay possible.
//
// Phase 0 runs it in shadow: it is computed next to the existing runtime and compared by the
// replayer, but nothing in a live session acts on it.

const { evaluateAll } = require('./predicates');
const { checkPassed, reviewIndependent } = require('../core/facts');

function emptyWindow() {
  return { writes: 0, checks: [], commits: [], verdicts: [], skills: [] };
}

function initialState(spec) {
  return {
    sop: spec.id,
    version: spec.version,
    run: null,
    host: null,
    model: null,
    lang: null,
    startedAt: null,
    endedAt: null,
    terminal: null,
    events: 0,
    steps: spec.steps.map(step => ({ id: step.id, type: step.type, status: 'pending', recorded: null, skipReason: null, predicates: null, window: emptyWindow() })),
    current: null,
    checksAfterLastWrite: [],
    commitsAfterLastWrite: [],
    lastTree: null,
    noProgress: 0,
    lastFailedTree: undefined,
    entered: false,
    carry: { writes: 0, checks: [] },
  };
}

// Recorded step ids come from a runtime plan and may differ from spec ids; map by id first, then
// by the first unresolved spec step of the same type.
function resolveStep(state, event) {
  const byId = state.steps.find(step => step.id === event.step);
  if (byId) return byId;
  if (event.stepType) {
    return state.steps.find(step => step.type === event.stepType && step.status !== 'done' && step.status !== 'skipped')
      || state.steps.find(step => step.type === event.stepType);
  }
  return null;
}

function currentStep(state) {
  return state.steps.find(step => step.id === state.current) || null;
}

function specStep(spec, id) {
  return spec.steps.find(step => step.id === id);
}

function judge(state, spec, step) {
  const def = specStep(spec, step.id);
  return evaluateAll(def.done, { window: step.window, run: state });
}

function reduce(state, event, spec) {
  const next = { ...state, events: state.events + 1, steps: state.steps.map(step => ({ ...step, window: { ...step.window } })) };
  const active = next.steps.find(step => step.id === next.current) || null;
  switch (event.kind) {
    case 'run.start':
      next.run = event.run; next.host = event.host; next.model = event.model || null; next.startedAt = event.at;
      break;
    case 'utterance':
      next.lang = event.lang;
      break;
    case 'step.enter': {
      const step = resolveStep(next, event);
      if (step) {
        step.status = 'active'; next.current = step.id;
        // Decision 77 (live lab round 3): work done in this run before the first step began, for
        // example before the SOP was chosen, belongs to the first step. Without this, an agent
        // that fixed the code first had to rewrite identical files or skip the step to go on.
        if (!next.entered) {
          step.window.writes += next.carry.writes;
          step.window.checks = [...next.carry.checks, ...step.window.checks];
          next.carry = { writes: 0, checks: [] };
        }
        next.entered = true;
      }
      break;
    }
    case 'step.exit': {
      const step = resolveStep(next, event);
      if (!step) break;
      step.recorded = event.disposition;
      const verdict = judge(next, spec, step);
      step.predicates = verdict.results;
      if (event.disposition === 'skipped') {
        const def = specStep(spec, step.id);
        // A skip of an unskippable step, or with a reason the spec does not allow, does not count.
        const allowed = def.skippable && (def.skipReasons || []).includes(event.skipReason);
        step.status = allowed ? 'skipped' : 'active';
        step.skipReason = event.skipReason || null;
      } else if (event.disposition === 'blocked') {
        step.status = 'blocked';
      } else {
        // pass is a claim; the controller only marks done when the predicates hold.
        step.status = verdict.verdict === true ? 'done' : 'active';
      }
      if (step.status !== 'active' && next.current === step.id) next.current = null;
      break;
    }
    case 'tool.write':
      if (active) active.window.writes += 1;
      else if (!next.entered) next.carry = { ...next.carry, writes: next.carry.writes + 1 };
      next.checksAfterLastWrite = [];
      next.commitsAfterLastWrite = [];
      // Decision 80: a write after verification finished makes that verification stale. The step
      // opens again, so neither `hos run end accepted` nor the auto-accept at Stop can close a run
      // whose newest change was never checked (found 2026-12-19; red-team write-after-verify).
      for (const step of next.steps) {
        if (step.type === 'verification' && step.status === 'done' && step.id !== (active && active.id)) {
          step.status = 'pending'; step.predicates = null; step.reopened = (step.reopened || 0) + 1;
        }
      }
      // If the work happened in a later step (often commit), verification comes first again: the
      // later step goes back to pending and the reopened verification becomes current.
      if (active) {
        const order = id => next.steps.findIndex(step => step.id === id);
        const reopened = next.steps.find(step => step.type === 'verification' && step.status === 'pending' && step.reopened && order(step.id) < order(active.id));
        if (reopened) { active.status = 'pending'; reopened.status = 'active'; next.current = reopened.id; }
      }
      break;
    case 'tool.check': {
      const check = { ok: checkPassed(event), tree: event.tree };
      if (active) active.window.checks = [...active.window.checks, check];
      else if (!next.entered) next.carry = { ...next.carry, checks: [...next.carry.checks, check] };
      next.checksAfterLastWrite = [...next.checksAfterLastWrite, check];
      if (event.tree) next.lastTree = event.tree;
      // No-progress fingerprint: the same failing tree checked again without any change.
      // This is a signal for escalation, never a count lock (decision 1).
      if (!check.ok) {
        next.noProgress = event.tree && event.tree === next.lastFailedTree ? next.noProgress + 1 : 1;
        next.lastFailedTree = event.tree;
      } else {
        next.noProgress = 0;
        next.lastFailedTree = undefined;
      }
      break;
    }
    case 'tool.commit':
      if (active) active.window.commits = [...active.window.commits, { ok: event.ok }];
      next.commitsAfterLastWrite = [...next.commitsAfterLastWrite, { ok: event.ok }];
      if (event.tree) next.lastTree = event.tree;
      break;
    case 'tool.skill':
      if (active) active.window.skills = [...active.window.skills, event.name];
      break;
    case 'review.verdict':
      if (active) active.window.verdicts = [...active.window.verdicts, { verdict: event.verdict, independent: reviewIndependent(event) }];
      break;
    case 'run.terminal':
      next.terminal = event.terminal; next.endedAt = event.at; next.current = null;
      break;
    default:
      break;
  }
  return next;
}

function fold(events, spec) {
  return events.reduce((state, event) => reduce(state, event, spec), initialState(spec));
}

// What the controller would tell the host to do next. Pure.
function nextAction(state, spec) {
  if (state.terminal) return { action: 'terminal', terminal: state.terminal };
  const budget = spec.budget || {};
  if (budget.maxNoProgress && state.noProgress >= budget.maxNoProgress) {
    // exhausted is not a stop: escalate to a stronger model, zoom out, or declare blocked.
    return { action: 'escalate', options: ['stronger-model', 'zoom-out', 'declare-blocked'], step: state.current };
  }
  const active = currentStep(state);
  if (active) return { action: 'work', step: active.id };
  const pending = state.steps.find(step => step.status === 'pending' || step.status === 'active');
  if (pending) return { action: 'enter', step: pending.id };
  if (state.steps.some(step => step.status === 'blocked')) return { action: 'terminal-candidate', terminal: 'blocked' };
  return { action: 'terminal-candidate', terminal: 'accepted' };
}

// Run record (schemas/run-record.schema.json): derived, never hand-written.
function toRunRecord(state) {
  return {
    v: 1,
    run: state.run || 'unknown',
    host: state.host || 'test',
    model: state.model,
    lang: state.lang,
    sop: state.sop,
    startedAt: state.startedAt,
    endedAt: state.endedAt,
    terminal: state.terminal,
    tree: state.lastTree,
    evidence: null,
    events: state.events,
    steps: state.steps.map(step => ({
      id: step.id,
      type: step.type,
      status: step.status,
      ...(step.skipReason ? { skipReason: step.skipReason } : {}),
      ...(step.predicates ? { predicates: step.predicates } : {}),
    })),
  };
}

module.exports = { initialState, reduce, fold, nextAction, toRunRecord };

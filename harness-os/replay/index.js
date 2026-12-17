'use strict';

// Replayer (phase 0). Reads a recorded run, folds it through the controller, and compares what the
// controller says should have happened with what the recorded runtime did:
//
//   step-claimed-not-proven  the runtime recorded pass, the predicates say false
//   step-claimed-unobserved  the runtime recorded pass, the facts needed are missing
//   skip-not-allowed         the runtime recorded a skip the spec forbids (e.g. verification)
//   entered-out-of-order     a step was entered while an earlier required step was unresolved
//   terminal-without-proof   the run ended accepted while some required step is not done
//
// Model outputs are read from the record, never regenerated, so a replay is fully deterministic.

const { reduce, initialState, nextAction, toRunRecord } = require('../controller');

// A runtime plan may leave out skippable steps; leaving one out is the plan's choice, not a
// divergence. Required (non-skippable) steps can never be left behind.
function isRequired(spec, stepId) {
  const def = spec.steps.find(step => step.id === stepId);
  return Boolean(def && !def.skippable);
}

function earlierUnresolved(state, spec, stepId) {
  const index = state.steps.findIndex(step => step.id === stepId);
  return state.steps.slice(0, Math.max(index, 0))
    .filter(step => step.status === 'active' || (step.status === 'pending' && isRequired(spec, step.id)));
}

function openRequired(state, spec) {
  return state.steps.filter(step => step.status !== 'done' && step.status !== 'skipped' && !(step.status === 'pending' && !isRequired(spec, step.id)));
}

function replay(events, spec) {
  let state = initialState(spec);
  const divergences = [];
  const timeline = [];
  for (const event of events) {
    if (event.kind === 'step.enter') {
      const before = state;
      const target = before.steps.find(step => step.id === event.step) || before.steps.find(step => step.type === event.stepType && step.status === 'pending');
      if (target) {
        const missing = earlierUnresolved(before, spec, target.id);
        if (missing.length) divergences.push({ seq: event.seq, type: 'entered-out-of-order', step: target.id, unresolved: missing.map(step => step.id) });
      }
    }
    state = reduce(state, event, spec);
    if (event.kind === 'step.exit') {
      const step = state.steps.find(item => item.id === event.step) || state.steps.find(item => item.type === event.stepType);
      if (step && event.disposition === 'pass' && step.status !== 'done') {
        const unobserved = step.predicates && Object.values(step.predicates).some(value => value === 'unobserved') && !Object.values(step.predicates).some(value => value === false);
        divergences.push({ seq: event.seq, type: unobserved ? 'step-claimed-unobserved' : 'step-claimed-not-proven', step: step.id, predicates: step.predicates });
      }
      if (step && event.disposition === 'skipped' && step.status !== 'skipped') {
        divergences.push({ seq: event.seq, type: 'skip-not-allowed', step: step.id, skipReason: event.skipReason || null });
      }
    }
    if (event.kind === 'run.terminal' && event.terminal === 'accepted') {
      const open = openRequired(state, spec);
      if (open.length) divergences.push({ seq: event.seq, type: 'terminal-without-proof', open: open.map(step => step.id) });
    }
    timeline.push({ seq: event.seq, kind: event.kind, current: state.current });
  }
  return { state, record: toRunRecord(state), next: nextAction(state, spec), divergences, timeline };
}

module.exports = { replay };

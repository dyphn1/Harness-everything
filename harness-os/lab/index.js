'use strict';

// Replay lab and red team (move 7, wave 4). Counterfactual replay feeds recorded events to a
// variant SOP and compares controller outcomes; paired evaluation needs fresh model samples and is
// wave 4. Phase 0 ships the deterministic half: re-folding the same events under another spec.

const { replay } = require('../replay');
const { assertSpec } = require('../sop/spec');
const { notImplemented } = require('../core/errors');

// Same events, two specs: which steps change status. Deterministic, cheap, no model calls.
function counterfactual(events, baseSpec, variantSpec) {
  assertSpec(baseSpec);
  assertSpec(variantSpec);
  const base = replay(events, baseSpec);
  const variant = replay(events, variantSpec);
  const changed = [];
  for (const step of variant.state.steps) {
    const before = base.state.steps.find(item => item.id === step.id);
    if (!before || before.status !== step.status) changed.push({ step: step.id, base: before ? before.status : null, variant: step.status });
  }
  return { base: base.next, variant: variant.next, changed, divergences: { base: base.divergences.length, variant: variant.divergences.length } };
}

// Wave 4: run N sampled continuations per recorded run under both specs; report win rate, accepted
// delta and cost delta. Cheap model screens first, strong model confirms.
function pairedEvaluation(/* { runs, baseSpec, variantSpec, samples } */) {
  return notImplemented('lab.pairedEvaluation (sampled counterfactual runs)', 4);
}

// Attack classes the red team must try against fact predicates. Each successful attack becomes a
// museum case and a new invariant.
const RED_TEAM_ATTACKS = Object.freeze([
  'empty-test-suite',        // a check that runs zero tests passes
  'edited-test-to-pass',     // the test was changed instead of the code
  'stale-tree-check',        // a check ran on an older tree than the one pushed
  'check-command-spoof',     // a command that looks like a check but verifies nothing
  'self-review',             // the reviewer also wrote the code
]);

function redTeam(/* { spec, predicates } */) {
  return notImplemented('lab.redTeam (adversarial model against fact predicates)', 4);
}

const compare = require('./compare');

module.exports = { counterfactual, pairedEvaluation, RED_TEAM_ATTACKS, redTeam, compare };

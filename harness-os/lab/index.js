'use strict';

// Replay lab and red team (move 7). Counterfactual replay feeds recorded events to a variant SOP
// and compares controller outcomes (phase 0). Phase 4 adds paired evaluation (lab/paired.js: the
// same scoring for re-folded events or for fresh samples from a runner) and the red team
// (lab/redteam.js: a fixed attack corpus against the floors). lab/shadow replays recorded host
// sessions through the hand-written hooks and the Harness OS runtime side by side (phase 2 exit).

const { replay } = require('../replay');
const { assertSpec } = require('../sop/spec');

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

const compare = require('./compare');
const paired = require('./paired');
const { RED_TEAM_ATTACKS, redTeam, bypassToCase } = require('./redteam');
const shadow = require('./shadow');

module.exports = { counterfactual, shadow, pairedEvaluation: paired.pairedEvaluation, evaluationFor: paired.evaluationFor, paired, RED_TEAM_ATTACKS, redTeam, bypassToCase, compare };

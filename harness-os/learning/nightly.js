'use strict';

// Nightly learning loop (move 7, phase 4). Reads the week's recorded runs, finds repeated signals
// that an SOP does not fit how work is actually done, turns each into a revision proposal, checks
// it against every floor (`preview`), and scores it with paired evaluation. Output is proposals in
// state `evaluated` at most: approving and applying stays with a human (floor 4).
//
// Signals (each needs MIN_SIGNAL distinct runs, so one odd session proposes nothing):
//   missing-skip-reason  a model tried to skip a non-verification step with a closed reason the
//                        step does not list. Daniel's reading: a skip means the step did not fit
//                        the case, so the SOP should say when it does not fit, not lose the step.
//   bind-used-skill      a skill is loaded inside a step in most runs that enter it, but the step
//                        does not bind it (#687 s3, in the other direction: learn the binding).
// Nothing here removes a step, weakens a predicate or touches verification; the floor check would
// refuse it anyway.

const { replay } = require('../replay');
const { SKIP_REASONS } = require('../core/enums');
const { pairedEvaluation, evaluationFor } = require('../lab/paired');
const { routedSop, stepWindows } = require('./windows');

const MIN_SIGNAL = 3;
const BIND_SHARE = 0.5;

const slug = value => String(value).toLowerCase().replace(/[^a-z0-9._-]+/g, '-');

function missingSkipReasons(spec, runs) {
  const seen = new Map(); // `${index}|${reason}` -> Set of run indexes
  runs.forEach(({ events }, runIndex) => {
    for (const divergence of replay(events, spec).divergences) {
      if (divergence.type !== 'skip-not-allowed' || !SKIP_REASONS.includes(divergence.skipReason)) continue;
      const index = spec.steps.findIndex(step => step.id === divergence.step);
      const step = spec.steps[index];
      if (!step || step.type === 'verification' || (step.skipReasons || []).includes(divergence.skipReason)) continue;
      const key = `${index}|${divergence.skipReason}`;
      if (!seen.has(key)) seen.set(key, new Set());
      seen.get(key).add(runIndex);
    }
  });
  const candidates = [];
  for (const [key, runSet] of seen) {
    if (runSet.size < MIN_SIGNAL) continue;
    const [indexText, reason] = key.split('|');
    const index = Number(indexText);
    const step = spec.steps[index];
    const ops = step.skippable
      ? [{ op: 'add', path: `/steps/${index}/skipReasons/-`, value: reason }]
      : [{ op: 'replace', path: `/steps/${index}/skippable`, value: true }, { op: 'add', path: `/steps/${index}/skipReasons`, value: [reason] }];
    candidates.push({ kind: 'missing-skip-reason', step: step.id, value: reason, ops, signal: { runs: runSet.size } });
  }
  return candidates;
}

function unboundSkills(spec, runs) {
  const entered = new Map(); // step id -> runs that entered it
  const used = new Map();    // `${step}|${skill}` -> runs that loaded the skill inside it
  runs.forEach(({ events }, runIndex) => {
    for (const window of stepWindows(events)) {
      if (!entered.has(window.step)) entered.set(window.step, new Set());
      entered.get(window.step).add(runIndex);
      for (const skill of window.skills) {
        const key = `${window.step}|${skill}`;
        if (!used.has(key)) used.set(key, new Set());
        used.get(key).add(runIndex);
      }
    }
  });
  const candidates = [];
  for (const [key, runSet] of used) {
    const [stepId, skill] = key.split('|');
    const index = spec.steps.findIndex(step => step.id === stepId);
    if (index < 0) continue;
    const step = spec.steps[index];
    const bound = [...((step.bindings && step.bindings.required) || []), ...((step.bindings && step.bindings.optional) || [])];
    const share = runSet.size / entered.get(stepId).size;
    if (bound.includes(skill) || runSet.size < MIN_SIGNAL || share < BIND_SHARE) continue;
    const ops = step.bindings
      ? [{ op: 'add', path: `/steps/${index}/bindings/optional/-`, value: skill }]
      : [{ op: 'add', path: `/steps/${index}/bindings`, value: { required: [], optional: [skill] } }];
    candidates.push({ kind: 'bind-used-skill', step: stepId, value: skill, ops, signal: { runs: runSet.size, share: Math.round(share * 100) / 100 } });
  }
  return candidates;
}

// runs: [{ task?, events, tokens? }] from any SOP; specs: [spec]. Returns proposals and drops.
function nightly({ runs, specs, minPairs }) {
  const learning = require('.');
  const out = { proposals: [], dropped: [] };
  for (const spec of specs) {
    const mine = runs.filter(run => routedSop(run.events || []) === spec.id);
    const candidates = [...missingSkipReasons(spec, mine), ...unboundSkills(spec, mine)];
    for (const candidate of candidates) {
      const id = slug(`${spec.id}-v${spec.version}-${candidate.kind}-${candidate.step}-${candidate.value}`);
      let proposal = learning.createProposal({ id, sop: spec.id, baseVersion: spec.version, ops: candidate.ops });
      let variant;
      try { variant = learning.preview(proposal, spec); } catch (error) {
        out.dropped.push({ id, kind: candidate.kind, reason: 'breaks-floor', detail: error.message });
        continue;
      }
      const evaluation = pairedEvaluation({ runs: mine, baseSpec: spec, variantSpec: variant, ...(minPairs ? { minPairs } : {}) });
      if (evaluation.pairs) proposal = learning.transition(proposal, 'evaluated', { evaluation: evaluationFor(evaluation) });
      out.proposals.push({ proposal, kind: candidate.kind, step: candidate.step, value: candidate.value, signal: candidate.signal, verdict: evaluation.verdict, mode: evaluation.mode });
    }
  }
  return out;
}

module.exports = { MIN_SIGNAL, BIND_SHARE, missingSkipReasons, unboundSkills, nightly };

'use strict';

// Paired evaluation (move 7, phase 4). Each recorded run is played under the base SOP and under a
// variant, and the two outcomes are compared pair by pair. Two modes:
//
//   counterfactual  (default) the same recorded events are re-folded under each spec. Free and
//                   deterministic; it measures what the facts already show (a skip that becomes
//                   allowed, a step that now counts as done), not how a model would behave.
//   sampled         a runner produces fresh events per spec and sample. The runner is where model
//                   calls live (private repo or CI with secrets); this module only scores.
//
// Outcome order for one run, best first: fewer floor breaches (skipped verification, accepted
// without a passing check on the final tree), then full flow, then fewer unproven claims, then fewer tokens. A variant that
// adds a floor violation in any pair loses outright, whatever its win rate.

const { replay } = require('../replay');
const { checkPassed, provenanceFlags } = require('../core/facts');

const MIN_PAIRS = 10;
const WIN_AT = 0.6;

// True when the newest check after the last write passed on a recorded tree.
function verifiedLatest(events) {
  const lastWrite = events.map(event => event.kind).lastIndexOf('tool.write');
  const checks = events.slice(lastWrite + 1).filter(event => event.kind === 'tool.check');
  const newest = checks[checks.length - 1];
  return Boolean(newest && checkPassed(newest) && newest.tree) && provenanceFlags(events).length === 0;
}

// floor counts breaches the spec let through (a skipped verification step, or a run the spec
// accepts with no passing check on the final tree); a claim the controller flagged is not a
// breach, it is an unproven claim.
function outcome(events, spec, tokens = null) {
  const result = replay(events, spec);
  const types = result.divergences.map(item => item.type);
  const count = type => types.filter(item => item === type).length;
  const accepted = result.state.terminal === 'accepted' && !types.includes('terminal-without-proof');
  const full = accepted && result.state.steps.every(step => step.status === 'done' || step.status === 'skipped');
  return {
    floor: skippedVerification(result.state) + (accepted && !verifiedLatest(events) ? 1 : 0),
    full: full ? 1 : 0,
    accepted: accepted ? 1 : 0,
    unproven: count('step-claimed-not-proven') + count('step-claimed-unobserved') + count('terminal-without-proof'),
    tokens: typeof tokens === 'number' ? tokens : null,
  };
}

// A verification step that ended skipped (only possible if a spec allowed it) is a floor breach.
function skippedVerification(state) {
  return state.steps.filter(step => step.type === 'verification' && step.status === 'skipped').length;
}

// 1 if a is better, -1 if b is better, 0 if neither.
function better(a, b) {
  if (a.floor !== b.floor) return a.floor < b.floor ? 1 : -1;
  if (a.full !== b.full) return a.full > b.full ? 1 : -1;
  if (a.unproven !== b.unproven) return a.unproven < b.unproven ? 1 : -1;
  if (a.tokens !== null && b.tokens !== null && a.tokens !== b.tokens) return a.tokens < b.tokens ? 1 : -1;
  return 0;
}

const mean = values => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
const round = value => (value === null ? null : Math.round(value * 1000) / 1000);

// runs: [{ task, events, tokens? }]. runner({ run, spec, sample }) → { events, tokens? }.
function pairedEvaluation({ runs, baseSpec, variantSpec, samples = 1, runner = null, minPairs = MIN_PAIRS, winAt = WIN_AT }) {
  const mode = runner ? 'sampled' : 'counterfactual';
  const rounds = runner ? samples : 1;
  const pairs = [];
  for (const run of runs) {
    for (let sample = 0; sample < rounds; sample += 1) {
      const base = runner ? runner({ run, spec: baseSpec, sample }) : run;
      const variant = runner ? runner({ run, spec: variantSpec, sample }) : run;
      const a = outcome(base.events, baseSpec, base.tokens);
      const b = outcome(variant.events, variantSpec, variant.tokens);
      pairs.push({ task: run.task || null, sample, base: a, variant: b, result: better(b, a) });
    }
  }
  const wins = pairs.filter(pair => pair.result === 1).length;
  const losses = pairs.filter(pair => pair.result === -1).length;
  const floorRegressions = pairs.filter(pair => pair.variant.floor > pair.base.floor).length;
  const tokenPairs = pairs.filter(pair => pair.base.tokens !== null && pair.variant.tokens !== null);
  const summary = {
    mode,
    pairs: pairs.length,
    wins,
    losses,
    ties: pairs.length - wins - losses,
    winRate: pairs.length ? round(wins / pairs.length) : 0,
    acceptedDelta: round(mean(pairs.map(pair => pair.variant.accepted - pair.base.accepted)) ?? 0),
    fullFlowDelta: round(mean(pairs.map(pair => pair.variant.full - pair.base.full)) ?? 0),
    costDelta: tokenPairs.length ? round(mean(tokenPairs.map(pair => pair.variant.tokens - pair.base.tokens))) : null,
    floorRegressions,
  };
  let verdict;
  if (floorRegressions) verdict = 'variant-loses';
  else if (pairs.length < minPairs) verdict = 'insufficient-sample';
  else if (summary.winRate >= winAt && wins > losses) verdict = 'variant-wins';
  else verdict = 'no-win';
  return { ...summary, verdict, details: pairs };
}

// The evaluation block a revision proposal stores (schemas/revision-proposal.schema.json).
function evaluationFor(result) {
  return { pairs: result.pairs, winRate: result.winRate, acceptedDelta: result.acceptedDelta, ...(result.costDelta === null ? {} : { costDelta: result.costDelta }) };
}

module.exports = { MIN_PAIRS, WIN_AT, verifiedLatest, outcome, better, pairedEvaluation, evaluationFor };

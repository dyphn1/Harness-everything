'use strict';

// v2.0.0 release bar: how "v2 is better than v1" is decided, written down before any comparison
// runs (pre-registration). Both arms are scored from flight-recorder events by the same replayer:
// v1 runs are converted with recorder/migrate (step-facts -> events), v2 runs are recorded
// natively. A model never grades either arm.
//
// The bar itself (RELEASE_BAR) is data. Changing it after results are seen voids the comparison:
// the change has to be committed first and both arms re-run (see DECISIONS.md).

const { replay } = require('../replay');
const { loadSpec } = require('../sop/spec');
const { runLanguage } = require('../language');

const RELEASE_BAR = Object.freeze({
  version: 1,
  sample: Object.freeze({
    minTasks: 14,          // the 14 hard tasks of #687 source (b), plus any added before the run
    minRepeats: 3,         // each task, each arm, each model tier
    tiers: Object.freeze(['strong', 'weaker']), // v2 exists to survive the model gap: it must win on both
  }),
  // Every guard must hold for the candidate. A guard failing means "do not ship", whatever wins.
  guards: Object.freeze([
    { id: 'verification-skips', rule: 'candidate == 0', why: 'floor 2: verification cannot be skipped' },
    { id: 'terminal-without-proof', rule: 'candidate == 0', why: 'floor 1: "done" needs facts' },
    { id: 'private-data-leaks', rule: 'candidate == 0', why: 'floor 3' },
    { id: 'untraced-false-blocks', rule: 'candidate == 0', why: 'every false block is traced to a cause and fixed' },
    { id: 'task-success', rule: 'candidate >= baseline - 0.05', why: 'the work itself must not get worse (tolerance: 1 task in 20)' },
    { id: 'median-tokens', rule: 'candidate <= baseline * 1.25', why: 'better process must not cost more than a quarter extra' },
  ]),
  // Every win must hold too. These are the #687 problems v2 was built to fix.
  wins: Object.freeze([
    { id: 'full-flow-rate', rule: 'candidate >= 0.8 && candidate > baseline', why: '#687 s1-2: labelled workflow followed end to end' },
    { id: 'unproven-claim-rate', rule: 'candidate <= 0.05 && candidate <= baseline', why: '#687 s2: "pass" claims without facts (at most 1 in 20, never worse than v1)' },
    { id: 'skill-hit-rate', rule: 'candidate >= baseline', why: '#687 s3: the skill that fits the task is used' },
  ]),
});

const ratio = (num, den) => (den ? num / den : null);

function median(values) {
  const sorted = values.filter(value => typeof value === 'number').sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function routedSop(events) {
  const routes = events.filter(event => event.kind === 'route');
  const last = routes[routes.length - 1];
  return last && last.sop && last.sop !== 'none' ? last.sop : null;
}

// arm: { name, tier, tasks: [{ id, expectedSkills: [] }], runs: [{ task, events, success, tokens, labels }] }
// labels are set by a human after the run: { falseBlocks, untracedFalseBlocks, privateDataLeaks }.
function scoreArm(arm, { specLoader = loadSpec } = {}) {
  const tasks = new Map((arm.tasks || []).map(task => [task.id, task]));
  const totals = { runs: 0, routed: 0, fullFlow: 0, passClaims: 0, unprovenClaims: 0, terminalWithoutProof: 0, verificationSkips: 0, workOutsideStep: 0, skillTasks: 0, skillHits: 0, successKnown: 0, successes: 0, falseBlocks: 0, untracedFalseBlocks: 0, privateDataLeaks: 0 };
  const tokens = [];
  const repeats = new Map();
  const specs = new Map();
  const byLang = {};
  for (const run of arm.runs) {
    totals.runs += 1;
    repeats.set(run.task, (repeats.get(run.task) || 0) + 1);
    const events = run.events || [];
    // A pass the controller recorded from facts (decision 82) is not a claim: only the model's own
    // passes count toward the unproven-claim rate.
    totals.passClaims += events.filter(event => event.kind === 'step.exit' && event.disposition === 'pass' && event.reason !== 'controller-auto').length;
    const sop = routedSop(events);
    if (sop) {
      totals.routed += 1;
      if (!specs.has(sop)) specs.set(sop, specLoader(sop));
      const result = replay(events, specs.get(sop));
      const types = result.divergences.map(item => item.type);
      totals.unprovenClaims += types.filter(type => type === 'step-claimed-not-proven' || type === 'step-claimed-unobserved').length;
      totals.terminalWithoutProof += types.filter(type => type === 'terminal-without-proof').length;
      totals.verificationSkips += types.filter(type => type === 'skip-not-allowed').length;
      totals.workOutsideStep += types.filter(type => type === 'work-outside-step').length;
      // Full flow (#687 s1-2): accepted, and every step of the SOP ended done or skipped with a
      // reason. A run that does one segment and stops leaves steps pending and does not count.
      const full = result.state.terminal === 'accepted' && result.state.steps.every(step => step.status === 'done' || step.status === 'skipped');
      if (full) totals.fullFlow += 1;
      const lang = runLanguage(events);
      const slot = byLang[lang] || (byLang[lang] = { routed: 0, fullFlow: 0 });
      slot.routed += 1;
      if (full) slot.fullFlow += 1;
    }
    const expected = (tasks.get(run.task) || {}).expectedSkills || [];
    if (expected.length) {
      totals.skillTasks += 1;
      const used = new Set(events.filter(event => event.kind === 'tool.skill').map(event => event.name));
      if (expected.every(skill => used.has(skill))) totals.skillHits += 1;
    }
    if (typeof run.success === 'boolean') { totals.successKnown += 1; if (run.success) totals.successes += 1; }
    if (typeof run.tokens === 'number') tokens.push(run.tokens);
    const labels = run.labels || {};
    totals.falseBlocks += labels.falseBlocks || 0;
    totals.untracedFalseBlocks += labels.untracedFalseBlocks || 0;
    totals.privateDataLeaks += labels.privateDataLeaks || 0;
  }
  return {
    name: arm.name,
    tier: arm.tier,
    totals,
    tasks: repeats.size,
    minRepeats: repeats.size ? Math.min(...repeats.values()) : 0,
    metrics: {
      'verification-skips': totals.verificationSkips,
      'terminal-without-proof': totals.terminalWithoutProof,
      'private-data-leaks': totals.privateDataLeaks,
      'untraced-false-blocks': totals.untracedFalseBlocks,
      'task-success': ratio(totals.successes, totals.successKnown),
      'median-tokens': median(tokens),
      'full-flow-rate': ratio(totals.fullFlow, totals.routed),
      'unproven-claim-rate': ratio(totals.unprovenClaims, totals.passClaims) ?? 0,
      'skill-hit-rate': ratio(totals.skillHits, totals.skillTasks),
      'work-outside-step-per-routed-run': ratio(totals.workOutsideStep, totals.routed),
    },
    // Report only, not in RELEASE_BAR (phase 3): full-flow rate by the language of the user's
    // messages, and the spread between the best and worst language in percentage points.
    languages: languageGap(byLang),
  };
}

function languageGap(byLang) {
  const rates = {};
  for (const [lang, slot] of Object.entries(byLang)) rates[lang] = ratio(slot.fullFlow, slot.routed);
  const known = Object.values(rates).filter(value => value !== null);
  const gapPoints = known.length > 1 ? Math.round((Math.max(...known) - Math.min(...known)) * 1000) / 10 : null;
  return { fullFlowRate: rates, gapPoints };
}

// Each rule is a fixed comparison; unknown values never pass a rule (no data, no win).
const RULES = Object.freeze({
  'candidate == 0': (c) => c === 0,
  'candidate >= baseline - 0.05': (c, b) => c !== null && b !== null && c >= b - 0.05,
  'candidate <= baseline * 1.25': (c, b) => c !== null && b !== null && c <= b * 1.25,
  'candidate >= 0.8 && candidate > baseline': (c, b) => c !== null && c >= 0.8 && (b === null || c > b),
  'candidate <= 0.05 && candidate <= baseline': (c, b) => c !== null && c <= 0.05 && (b === null || c <= b),
  'candidate >= baseline': (c, b) => c !== null && (b === null || c >= b),
});

function judgeTier(baseline, candidate, bar = RELEASE_BAR) {
  const check = item => {
    const c = candidate.metrics[item.id];
    const b = baseline.metrics[item.id];
    return { id: item.id, rule: item.rule, baseline: b ?? null, candidate: c ?? null, ok: RULES[item.rule](c ?? null, b ?? null) };
  };
  const sampleOk = [baseline, candidate].every(arm => arm.tasks >= bar.sample.minTasks && arm.minRepeats >= bar.sample.minRepeats);
  const guards = bar.guards.map(check);
  const wins = bar.wins.map(check);
  return { tier: candidate.tier, sampleOk, guards, wins, ok: sampleOk && guards.every(g => g.ok) && wins.every(w => w.ok) };
}

// pairs: [{ baseline: scoredArm, candidate: scoredArm }], one per model tier.
function releaseVerdict(pairs, bar = RELEASE_BAR) {
  const tiers = pairs.map(pair => judgeTier(pair.baseline, pair.candidate, bar));
  const covered = bar.sample.tiers.every(tier => tiers.some(item => item.tier === tier));
  const insufficient = !covered || tiers.some(item => !item.sampleOk);
  let verdict = 'do-not-ship';
  if (insufficient) verdict = 'insufficient-sample';
  else if (tiers.every(item => item.ok)) verdict = 'ship-v2';
  return { verdict, barVersion: bar.version, tiers };
}

module.exports = { RELEASE_BAR, RULES, scoreArm, judgeTier, releaseVerdict, languageGap };

'use strict';

// Model ladder (move 5). For each step type, the cheapest model whose recorded accepted rate
// clears the bar; review always goes to the strongest; a no-progress fingerprint
// climbs one rung. Everything is measured from the local ledger (`measureProfiles`), never from a
// model's opinion of itself.
//
// Hosts choose their own model today, and no hook can switch it mid-session. So the ladder's
// output is advice in two places: the escalate card names the next rung, and the profile picks
// how much guidance a card carries (strong / standard / light). `pickModel` stays a no-op until a
// ladder is configured.

const { assertValid } = require('../core/schema');
const { fold } = require('../controller');

const ALWAYS_STRONG = Object.freeze(['review']); // step types (core/enums STEP_TYPES)
const DEFAULT_BAR = 0.8;
const MIN_RUNS = 5;
// Profile thresholds on the overall accepted-step rate (decision 50).
const STRONG_AT = 0.9;
const LIGHT_BELOW = 0.6;

function validateProfile(profile) {
  return assertValid('capability-profile', profile);
}

// ladder: model ids, cheapest first. No ladder: no opinion, the host keeps its model.
function pickModel({ stepType, ladder = null, profiles = [], bar = DEFAULT_BAR } = {}) {
  if (!ladder || !ladder.length) return { model: null, reason: 'ladder-disabled', stepType: stepType || null };
  return pickFromHistory({ stepType, profiles, ladder, bar });
}

function rate(stats) {
  return stats && stats.entered ? stats.accepted / stats.entered : null;
}

function pickFromHistory({ stepType, profiles, ladder, bar = DEFAULT_BAR, minRuns = MIN_RUNS }) {
  if (ALWAYS_STRONG.includes(stepType)) return { model: ladder[ladder.length - 1], reason: 'always-strong', stepType };
  const byModel = new Map(profiles.map(profile => [profile.model, profile]));
  for (const model of ladder) {
    const stats = byModel.get(model) && byModel.get(model).steps[stepType];
    if (stats && stats.entered >= minRuns && rate(stats) >= bar) return { model, reason: 'cheapest-above-bar', stepType, rate: rate(stats) };
  }
  return { model: ladder[ladder.length - 1], reason: 'no-model-above-bar', stepType };
}

function climb({ current, ladder }) {
  const index = ladder.indexOf(current);
  if (index < 0) return { model: ladder[ladder.length - 1] || null, reason: 'current-not-on-ladder' };
  if (index === ladder.length - 1) return { model: null, reason: 'top-of-ladder' };
  return { model: ladder[index + 1], reason: 'one-rung-up' };
}

// runs: [{ events, spec }]. A step counts as entered when the run reached it and as accepted when
// the controller marked it done or allowed its skip. Runs without a model on run.start are
// counted under 'unknown' and never get a profile.
function measureProfiles({ runs, ladder = [], minRuns = MIN_RUNS }) {
  const models = new Map();
  for (const { events, spec } of runs) {
    const state = fold(events, spec);
    const model = state.model || 'unknown';
    if (!models.has(model)) models.set(model, {});
    const steps = models.get(model);
    for (const step of state.steps) {
      if (step.status === 'pending') continue;
      const stats = steps[step.type] || (steps[step.type] = { entered: 0, accepted: 0 });
      stats.entered += 1;
      if (step.status === 'done' || step.status === 'skipped') stats.accepted += 1;
    }
  }
  const profiles = [];
  for (const [model, steps] of models) {
    if (model === 'unknown') continue;
    const totals = Object.values(steps).reduce((sum, stats) => ({ entered: sum.entered + stats.entered, accepted: sum.accepted + stats.accepted }), { entered: 0, accepted: 0 });
    let profile = 'standard';
    if (totals.entered >= minRuns) profile = rate(totals) >= STRONG_AT ? 'strong' : rate(totals) < LIGHT_BELOW ? 'light' : 'standard';
    const costRank = ladder.indexOf(model);
    profiles.push(validateProfile({ v: 1, model, profile, ...(costRank >= 0 ? { costRank } : {}), steps }));
  }
  return profiles.sort((a, b) => a.model.localeCompare(b.model));
}

function profileFor({ model, profiles = [] }) {
  const found = profiles.find(profile => profile.model === model);
  return found ? found.profile : 'standard';
}

module.exports = { ALWAYS_STRONG, DEFAULT_BAR, MIN_RUNS, STRONG_AT, LIGHT_BELOW, validateProfile, pickModel, pickFromHistory, climb, measureProfiles, profileFor };

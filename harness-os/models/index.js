'use strict';

// Model ladder (move 5, wave 3): for each step type, the cheapest model whose recorded accepted
// rate clears the bar; planning and review always go to a strong model; a stuck no-progress
// fingerprint climbs one rung. Phase 0 ships the data contract and a no-op that defers to the
// host's own model choice, so nothing changes until profiles are measured.

const { assertValid } = require('../core/schema');
const { notImplemented } = require('../core/errors');

const ALWAYS_STRONG = Object.freeze(['planning', 'review']);

function validateProfile(profile) {
  return assertValid('capability-profile', profile);
}

// No-op default: no opinion, host keeps its model. Explicitly says why.
function pickModel({ stepType } = {}) {
  return { model: null, reason: 'ladder-disabled', stepType: stepType || null };
}

function climb(/* { current, ladder } */) {
  return notImplemented('models.climb (escalate one rung on no-progress)', 3);
}

function pickFromHistory(/* { stepType, profiles, bar } */) {
  return notImplemented('models.pickFromHistory (cheapest model above accepted-rate bar)', 3);
}

module.exports = { ALWAYS_STRONG, validateProfile, pickModel, climb, pickFromHistory };

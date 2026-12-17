'use strict';

// Step cards (moves 2 and 6, wave 3): the model sees only the current step, rendered from a
// template per language and capability profile, never translated by a prompt. Budget: 0 characters
// on chat turns, at most 600 on work turns.

const { notImplemented } = require('../core/errors');

const CARD_BUDGET_CHARS = 600;

function renderStepCard(/* { spec, stepId, lang, profile, level } */) {
  return notImplemented('sop.renderStepCard (language templates per capability profile)', 3);
}

module.exports = { CARD_BUDGET_CHARS, renderStepCard };

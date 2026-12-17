'use strict';

// Step cards (moves 2 and 6). The model sees only the current step, rendered from a fixed
// template, never written by a prompt. Budget: 0 characters on chat turns (no card at all), at
// most 600 on work turns.
//
// Phase 2 builds the English template for the `standard` capability profile: what the step is,
// the facts that finish it, and the closed choices the model has (pass, skip with a listed
// reason, blocked). Other languages and the `strong`/`light` profiles are phase 3 (language edge
// and model ladder); asking for one is a loud stub, never a silent fallback to English.

const { notImplemented } = require('../core/errors');
const { PREDICATES } = require('../core/enums');

const CARD_BUDGET_CHARS = 600;

const PREDICATE_TEXT = Object.freeze({
  'wrote-files': 'you changed files in this step',
  'check-ran': 'a test or check ran in this step',
  'check-passed-on-latest-tree': 'the newest test run after your last edit passed',
  'commit-made': 'a commit succeeded in this step',
  'no-writes': 'no files changed in this step',
  'independent-review': 'a reviewer who wrote no code here returned a verdict',
});

// action: the controller's nextAction ({ action: work|enter|terminal-candidate|escalate|terminal, step? })
// hos: the command prefix the model runs (an absolute `node .../hos.js` the host can execute).
function renderStepCard({ spec, action, lang = 'en', profile = 'standard', hos = 'hos', budget = CARD_BUDGET_CHARS }) {
  if (lang !== 'en') return notImplemented(`sop.renderStepCard lang=${lang} (language templates)`, 3);
  if (profile !== 'standard') return notImplemented(`sop.renderStepCard profile=${profile} (capability profiles)`, 3);
  if (!action || action.action === 'terminal') return null;
  const head = `[harness-os] ${spec.id} v${spec.version}`;
  let lines;
  if (action.action === 'terminal-candidate') {
    lines = action.terminal === 'accepted'
      ? [`${head}: every step is resolved by facts.`, `Finish the run: ${hos} run end accepted`]
      : [`${head}: a step is blocked.`, `End the run: ${hos} run end blocked`];
  } else if (action.action === 'escalate') {
    lines = [
      `${head}: the same check keeps failing on an unchanged tree (no progress).`,
      'Change approach: zoom out, ask for a stronger model, or stop.',
      `To stop: ${hos} step blocked`,
    ];
  } else {
    const index = spec.steps.findIndex(step => step.id === action.step);
    const def = spec.steps[index];
    if (!def) throw new Error(`renderStepCard: ${spec.id} has no step ${action.step}`);
    const verb = action.action === 'work' ? 'current step' : 'next step';
    const done = def.done.map(id => PREDICATE_TEXT[id] || (PREDICATES[id] && PREDICATES[id].description) || id).join('; ');
    lines = [
      `${head}, ${verb} ${index + 1}/${spec.steps.length}: ${def.id} (${def.type})`,
      `Done when: ${done}.`,
      `When done: ${hos} step pass`,
      def.skippable
        ? `If it does not fit: ${hos} step skip <${def.skipReasons.join('|')}>`
        : 'This step cannot be skipped.',
      `If you cannot finish it: ${hos} step blocked`,
    ];
  }
  const card = lines.join('\n');
  if (card.length > budget) throw new Error(`step card for ${spec.id}/${action.step || action.action} is ${card.length} chars, over the ${budget} budget`);
  return card;
}

module.exports = { CARD_BUDGET_CHARS, PREDICATE_TEXT, renderStepCard };

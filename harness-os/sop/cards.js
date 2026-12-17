'use strict';

// Step cards (moves 2, 5 and 6). The model sees only the current step, rendered from a template
// per language (language/templates.js) and capability profile, never written by a prompt.
// Budget: 0 characters on chat turns (no card at all), at most 600 on work turns.
//
//   strong    what finishes the step and the closed choices, nothing else
//   standard  plus the skill the step binds (#687: fitting skills not chosen)
//   light     plus one line on how to do the step, for models whose record says they need it
//
// The route card (phase 3) is the one card shown before an SOP is chosen: once per run, at the
// first change to files, as a closed multiple-choice question.

const { TEMPLATES } = require('../language/templates');
const { assertValid } = require('../core/schema');
const { CAPABILITY_PROFILES, LANGUAGES, SKIP_REASONS } = require('../core/enums');

const CARD_BUDGET_CHARS = 600;
const ROUTE_NONE_REASONS = Object.freeze(['no-fit', 'task-too-small']);

function template(lang) {
  if (!LANGUAGES.includes(lang)) throw new Error(`no card template for language ${lang}; known: ${LANGUAGES.join(', ')}`);
  return TEMPLATES[lang];
}

function checkProfile(profile) {
  if (!CAPABILITY_PROFILES.includes(profile)) throw new Error(`unknown capability profile ${profile}; known: ${CAPABILITY_PROFILES.join(', ')}`);
}

function within(card, budget, label) {
  if (card.length > budget) throw new Error(`card ${label} is ${card.length} chars, over the ${budget} budget`);
  return card;
}

// action: the controller's nextAction ({ action: work|enter|terminal-candidate|escalate|terminal, step? })
// hos: the command prefix the model runs (an absolute `node .../hos.js` the host can execute).
// climbTo: the next model on the ladder, named on an escalate card when one is configured.
function renderStepCard({ spec, action, lang = 'en', profile = 'standard', hos = 'hos', climbTo = null, budget = CARD_BUDGET_CHARS }) {
  const t = template(lang);
  checkProfile(profile);
  if (!action || action.action === 'terminal') return null;
  const head = `[harness-os] ${spec.id} v${spec.version}`;
  let lines;
  if (action.action === 'terminal-candidate') {
    lines = action.terminal === 'accepted'
      ? [`${head}: ${t.allResolved}`, `${t.finish}: ${hos} run end accepted`]
      : [`${head}: ${t.aStepBlocked}`, `${t.endRun}: ${hos} run end blocked`];
  } else if (action.action === 'escalate') {
    lines = [`${head}: ${t.noProgress}`, t.changeApproach];
    if (climbTo) lines.push(`${t.climbTo}: ${climbTo}`);
    lines.push(`${t.toStop}: ${hos} step blocked`);
  } else {
    const index = spec.steps.findIndex(step => step.id === action.step);
    const def = spec.steps[index];
    if (!def) throw new Error(`renderStepCard: ${spec.id} has no step ${action.step}`);
    const where = action.action === 'work' ? t.current : t.next;
    const done = def.done.map(id => t.predicates[id] || id).join(t.listSep);
    const skills = (def.bindings && def.bindings.required) || [];
    lines = [`${head}, ${where} ${index + 1}/${spec.steps.length}: ${def.id} (${def.type})`, `${t.doneWhen}: ${done}${t.stop}`];
    if (profile !== 'strong' && skills.length) lines.push(`${t.skill}: ${skills.join(', ')}`);
    if (profile === 'light' && t.hints[def.type]) lines.push(`${t.howTo}: ${t.hints[def.type]}`);
    lines.push(`${t.whenDone}: ${hos} step pass`);
    lines.push(def.skippable ? `${t.ifNotFit}: ${hos} step skip <${def.skipReasons.join('|')}>` : t.noSkip);
    lines.push(`${t.ifStuck}: ${hos} step blocked`);
  }
  return within(lines.join('\n'), budget, `${spec.id}/${action.step || action.action}/${lang}/${profile}`);
}

// The closed question asked once per run when files change and no SOP is chosen. The answer is a
// command, so it lands in the ledger as a `route` event with a closed reason (decision 47).
function renderRouteCard({ specs, lang = 'en', hos = 'hos', budget = CARD_BUDGET_CHARS }) {
  const t = template(lang);
  const lines = [`[harness-os] ${t.routeHead}`];
  for (const spec of specs) lines.push(`- ${spec.title}: ${hos} run start ${spec.id}`);
  lines.push(`- ${t.routeNone}: ${hos} run none no-fit`);
  lines.push(`- ${t.routeSmall}: ${hos} run none task-too-small`);
  return within(lines.join('\n'), budget, `route/${lang}`);
}

// Schema-valid record of a card (schemas/step-card.schema.json), for ledgers and replay cases.
function buildStepCard({ spec, action, lang = 'en', profile = 'standard', hos = 'hos', climbTo = null }) {
  const text = renderStepCard({ spec, action, lang, profile, hos, climbTo });
  if (!text) return null;
  return assertValid('step-card', { v: 1, sop: spec.id, step: action.step || action.action, lang, profile, text });
}

module.exports = { CARD_BUDGET_CHARS, ROUTE_NONE_REASONS, SKIP_REASONS, renderStepCard, renderRouteCard, buildStepCard };

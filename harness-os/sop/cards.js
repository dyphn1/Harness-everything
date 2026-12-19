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

// Where a bound skill lives, so a model that is pointed at it can open it (live lab round 2: an
// agent looked for skills/tdd/ and found nothing). Relative to the plugin root; the bare name when
// the skill is not found.
const PLUGIN_ROOT = require('path').resolve(__dirname, '..', '..');
const skillPaths = new Map();
function skillRef(name) {
  if (!skillPaths.has(name)) {
    const fs = require('fs');
    const path = require('path');
    let found = null;
    try {
      for (const group of fs.readdirSync(path.join(PLUGIN_ROOT, 'skills')).sort()) {
        const rel = path.posix.join('skills', group, name);
        if (fs.existsSync(path.join(PLUGIN_ROOT, rel, 'SKILL.md'))) { found = rel; break; }
      }
    } catch (_) { found = null; }
    skillPaths.set(name, found ? `${name} (${found})` : name);
  }
  return skillPaths.get(name);
}

function within(card, budget, label) {
  if (card.length > budget) throw new Error(`card ${label} is ${card.length} chars, over the ${budget} budget`);
  return card;
}

// Decision 91: the command prefix is an absolute path (a plugin cache path can be 90+ characters)
// repeated on every line. When the card does not fit with it, the card names it once at the end
// (`hos = node ".../hos.js"`) and uses `hos` on each line. Before this, a long install path made
// the light implement card throw, and the fail-open hook then showed no card at all.
function fit(lines, hos, budget) {
  const full = lines.join('\n');
  if (full.length <= budget) return full;
  if (!hos || hos === 'hos') return null;
  const short = [...lines.map(line => line.split(`${hos} `).join('hos ').split(`${hos}`).join('hos')), `hos = ${hos}`].join('\n');
  return short.length <= budget ? short : null;
}

function fitted(lines, hos, budget, label) {
  const card = fit(lines, hos, budget);
  if (card === null) return within(lines.join('\n'), budget, label);
  return card;
}

// action: the controller's nextAction ({ action: work|enter|terminal-candidate|escalate|terminal, step? })
// hos: the command prefix the model runs (an absolute `node .../hos.js` the host can execute).
// climbTo: the next model on the ladder, named on an escalate card when one is configured.
// autoAccept: the host closes the run itself at Stop (enforce on a stop-block host, decision 78),
// so the card says to stop instead of offering `run end accepted` (decision 83).
// later: step ids still open after this one (Stop only, decision 88). Listing them lets the model
// settle every remaining choice in one turn instead of being held once per step.
function renderStepCard({ spec, action, lang = 'en', profile = 'standard', hos = 'hos', climbTo = null, autoAccept = false, later = [], budget = CARD_BUDGET_CHARS }) {
  const t = template(lang);
  checkProfile(profile);
  if (!action || action.action === 'terminal') return null;
  const head = `[harness-os] ${spec.id} v${spec.version}`;
  let lines;
  if (action.action === 'terminal-candidate') {
    lines = action.terminal === 'accepted'
      ? [`${head}: ${t.allResolved}`, autoAccept ? t.finishAuto : `${t.finish}: ${hos} run end accepted`]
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
    if (profile !== 'strong' && skills.length) lines.push(`${t.skill}: ${skills.map(skillRef).join(', ')}`);
    if (profile === 'light' && t.hints[def.type]) lines.push(`${t.howTo}: ${t.hints[def.type]}`);
    lines.push(`${t.whenDone}: ${hos} step pass`);
    lines.push(def.skippable ? `${t.ifNotFit}: ${hos} step skip <${def.skipReasons.join('|')}>` : t.noSkip);
    lines.push(`${t.ifStuck}: ${hos} step blocked`);
    const rest = later.map(id => spec.steps.find(step => step.id === id)).filter(Boolean)
      .map(step => `${step.id} (${step.type === 'verification' || !step.skippable ? t.byFacts : `skip <${step.skipReasons.join('|')}>`})`);
    if (rest.length) {
      const extra = `${t.stillOpen}: ${rest.join(', ')}`;
      if (fit([...lines, extra], hos, budget)) lines.push(extra);
    }
  }
  return fitted(lines, hos, budget, `${spec.id}/${action.step || action.action}/${lang}/${profile}`);
}

// The closed question asked once per run when files change and no SOP is chosen. The answer is a
// command, so it lands in the ledger as a `route` event with a closed reason (decision 47).
// recheck: the number of files changed, when an earlier task-too-small answer no longer fits; the
// too-small choice is then left out (decision 73).
function renderRouteCard({ specs, lang = 'en', hos = 'hos', recheck = 0, budget = CARD_BUDGET_CHARS }) {
  const t = template(lang);
  const lines = [`[harness-os] ${recheck ? t.routeRecheck.replace('{n}', String(recheck)) : t.routeHead}`];
  for (const spec of specs) lines.push(`- ${spec.title}: ${hos} run start ${spec.id}`);
  lines.push(`- ${t.routeNone}: ${hos} run none no-fit`);
  if (!recheck) lines.push(`- ${t.routeSmall}: ${hos} run none task-too-small`);
  return fitted(lines, hos, budget, `route/${lang}`);
}

// The floor card: shown at Stop (enforce only) when no SOP gate applies (unrouted, `none`, or a run
// already ended) but files changed after the last passing check. Floor 1 holds with or without an
// SOP; the route question is repeated here if it was never answered.
const ACK_FOR = Object.freeze({ 'test-only-fix': 'test-was-wrong', 'check-definition-changed': 'check-change-intended' });

function renderFloorCard({ specs = [], lang = 'en', hos = 'hos', unproven = true, unrouted = false, flags = [], budget = CARD_BUDGET_CHARS }) {
  const t = template(lang);
  const lines = [];
  const lead = text => lines.push(lines.length ? text : `[harness-os] ${text}`);
  if (unproven) lead(t.floorUnproven);
  else for (const flag of flags) lead(`${t.floorFlags[flag]} ${t.ifIntended}: ${hos} ack ${ACK_FOR[flag]}`);
  if (unrouted) {
    lead(t.floorUnrouted);
    for (const spec of specs) lines.push(`- ${spec.title}: ${hos} run start ${spec.id}`);
    lines.push(`- ${t.routeNone}: ${hos} run none no-fit`);
  }
  return fitted(lines, hos, budget, `floor/${lang}`);
}

// Schema-valid record of a card (schemas/step-card.schema.json), for ledgers and replay cases.
function buildStepCard({ spec, action, lang = 'en', profile = 'standard', hos = 'hos', climbTo = null }) {
  const text = renderStepCard({ spec, action, lang, profile, hos, climbTo });
  if (!text) return null;
  return assertValid('step-card', { v: 1, sop: spec.id, step: action.step || action.action, lang, profile, text });
}

module.exports = { skillRef, CARD_BUDGET_CHARS, ROUTE_NONE_REASONS, SKIP_REASONS, renderStepCard, renderRouteCard, renderFloorCard, buildStepCard };

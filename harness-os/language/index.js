'use strict';

// Language edge (move 6). Natural language exists only at two edges: the user's message coming in
// and the card going out. Inside, every state is a closed enum.
//
// In: `detectLanguage` tags each prompt with a script (en/zh/ja) and `utteranceEvent` records it
// as lang + hash, never the text. The language picks the card template.
// Routing: no substring matching in any language. The session's own model is the multilingual
// model: at the first change to files in an unrouted run it gets one closed multiple-choice card
// (sop/cards.js renderRouteCard) and answers with a command. `routeUtterance` validates that
// answer into a `route` event. "None" carries a closed reason, so "no SOP fits" and "the task is
// too small" are counted separately (#687 section 4).
// Out: language/templates.js.

const { sha16 } = require('../core/hash');
const { ROUTE_NONE_REASONS } = require('../sop/cards');

const KANA = /[\u3040-\u30ff]/;
const HAN = /[\u3400-\u4dbf\u4e00-\u9fff]/;

// Returns 'ja' if any kana, 'zh' if Han without kana, else 'en'. Deterministic, no model.
// Deliberately coarse: it only picks a template and tags events for parity metrics; it never routes.
function detectLanguage(text) {
  const value = String(text || '');
  if (KANA.test(value)) return 'ja';
  if (HAN.test(value)) return 'zh';
  return 'en';
}

function utteranceEvent({ text, at, source }) {
  return { at, kind: 'utterance', source, lang: detectLanguage(text), hash: sha16(String(text || '')) };
}

// choice: an SOP id from `sops`, or 'none' with a reason from ROUTE_NONE_REASONS.
function routeUtterance({ choice, reason = null, sops, at, source }) {
  if (choice === 'none') {
    if (!ROUTE_NONE_REASONS.includes(reason)) return { ok: false, message: `route none needs a reason: ${ROUTE_NONE_REASONS.join(', ')}` };
    return { ok: true, event: { at, kind: 'route', source, sop: 'none', reason } };
  }
  if (!sops.includes(choice)) return { ok: false, message: `unknown SOP ${choice}; known: ${sops.join(', ')}, or none` };
  return { ok: true, event: { at, kind: 'route', source, sop: choice, reason: 'explicit' } };
}

// The language of the newest utterance in a run, for picking card templates.
function runLanguage(events) {
  for (let i = events.length - 1; i >= 0; i -= 1) if (events[i].kind === 'utterance') return events[i].lang;
  return 'en';
}

module.exports = { detectLanguage, utteranceEvent, routeUtterance, runLanguage, ROUTE_NONE_REASONS };

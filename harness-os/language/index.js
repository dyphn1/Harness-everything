'use strict';

// Language edge (move 6). Natural language exists only at two edges: the user's message coming in
// and the step card going out. Inside, every state is a closed enum. Phase 0 ships a deterministic
// script detector (useful for tagging utterance events with `lang`); routing by a multilingual
// model as a multiple-choice question and template rendering are wave 3.

const { notImplemented } = require('../core/errors');

const KANA = /[\u3040-\u30ff]/;
const HAN = /[\u3400-\u4dbf\u4e00-\u9fff]/;

// Returns 'ja' if any kana, 'zh' if Han without kana, else 'en'. Deterministic, no model.
// Deliberately coarse: it only tags events for parity metrics, it never routes.
function detectLanguage(text) {
  const value = String(text || '');
  if (KANA.test(value)) return 'ja';
  if (HAN.test(value)) return 'zh';
  return 'en';
}

// Wave 3: ask a multilingual model a closed multiple-choice question (which SOP, or none), and
// record its answer as a `route` event. No substring matching, in any language.
function routeUtterance(/* { text, sops } */) {
  return notImplemented('language.routeUtterance (multiple-choice routing at first mutation)', 3);
}

module.exports = { detectLanguage, routeUtterance };

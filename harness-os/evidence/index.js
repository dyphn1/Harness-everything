'use strict';

// Evidence packs (move 4): "done" is a pack bound to a tree hash, not a sentence. Phase 0 can
// build and validate a pack from ledger events; storing it in git notes and re-verifying it in CI
// is phase 1. A pack holds hashes, check ids and verdicts only, so it is safe to travel with a
// commit to a public remote.

const { assertValid } = require('../core/schema');
const { notImplemented } = require('../core/errors');

const NOTES_REF = 'refs/notes/harness-os';

function buildPack({ tree, commit = null, run = null, events, now = () => new Date().toISOString() }) {
  const checks = events
    .filter(event => event.kind === 'tool.check' && event.tree === tree && event.check)
    .map(event => ({ check: event.check, ok: event.ok, tree: event.tree, at: event.at }));
  const verdicts = events.filter(event => event.kind === 'review.verdict');
  const last = verdicts[verdicts.length - 1];
  const pack = {
    v: 1,
    tree,
    commit,
    run,
    createdAt: now(),
    checks,
    review: last ? { verdict: last.verdict, reviewer: last.reviewer, independent: last.independent } : null,
    metrics: { events: events.length, checks: checks.length },
  };
  return assertValid('evidence-pack', pack);
}

// A pack proves completion only when every check bound to the tree passed and at least one exists.
// Review is not required in phase 0 (solo runs disclose that no independent review happened).
function packSatisfies(pack, { requireReview = false } = {}) {
  if (!pack.checks.length || !pack.checks.every(check => check.ok && check.tree === pack.tree)) return false;
  if (requireReview) return Boolean(pack.review && pack.review.independent && pack.review.verdict === 'approve');
  return true;
}

function writeNote(/* { cwd, commit, pack } */) {
  return notImplemented(`evidence.writeNote (${NOTES_REF})`, 1);
}

function readNote(/* { cwd, commit } */) {
  return notImplemented(`evidence.readNote (${NOTES_REF})`, 1);
}

module.exports = { NOTES_REF, buildPack, packSatisfies, writeNote, readNote };

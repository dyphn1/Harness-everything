'use strict';

// Evidence packs (move 4): "done" is a pack bound to a tree hash, not a sentence.
//
// Phase 0 built and validated packs from ledger events. Phase 1 stores a pack as a git note on the
// commit (ref refs/notes/harness-os) so it travels with the commit, and CI re-reads it (see
// gates/ci-evidence.js). A pack holds hashes, check ids and verdicts only, never commands, paths,
// output or data, so it is safe on a public remote (floor 3).

const { spawnSync } = require('child_process');
const { assertValid, validate } = require('../core/schema');
const { git, gitDir, commitTreeHash } = require('../recorder/tree');
const ledger = require('../recorder/ledger');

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
// The newest result per check id decides, so a check that failed and was fixed on the same tree
// (flaky test, re-run) counts by its last run, never by an older one.
// Review is not required yet (solo runs disclose that no independent review happened).
function latestPerCheck(checks) {
  const latest = new Map();
  for (const check of checks) latest.set(check.check, check);
  return [...latest.values()];
}

function packSatisfies(pack, { requireReview = false } = {}) {
  const latest = latestPerCheck(pack.checks);
  if (!latest.length || !latest.every(check => check.ok && check.tree === pack.tree)) return false;
  if (requireReview) return Boolean(pack.review && pack.review.independent && pack.review.verdict === 'approve');
  return true;
}

// Every ledger event that can back a pack for this tree, across runs: a check recorded in one run
// still proves the tree if a later run commits it.
function ledgerEventsFor(cwd) {
  const dir = ledger.ledgerDir(gitDir(cwd));
  const events = [];
  for (const run of ledger.listRuns(dir)) events.push(...ledger.readEvents(ledger.runFile(dir, run)));
  return events.sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

function packForCommit({ cwd, commit = 'HEAD', run = null, now }) {
  const sha = git(cwd, ['rev-parse', '--verify', `${commit}^{commit}`]);
  const tree = commitTreeHash(cwd, sha);
  return buildPack({ tree, commit: sha, run, events: ledgerEventsFor(cwd), now });
}

function notes(cwd, args, input) {
  return spawnSync('git', ['notes', `--ref=${NOTES_REF}`, ...args], { cwd, input, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
}

// The note is keyed by commit, the pack is bound to its tree: a pack written for another tree is
// refused here and rejected again by CI.
function writeNote({ cwd, commit = 'HEAD', pack }) {
  assertValid('evidence-pack', pack);
  const sha = git(cwd, ['rev-parse', '--verify', `${commit}^{commit}`]);
  const tree = commitTreeHash(cwd, sha);
  if (pack.tree !== tree) {
    const error = new Error(`evidence pack is bound to tree ${pack.tree.slice(0, 12)}, but ${sha.slice(0, 12)} has tree ${tree.slice(0, 12)}`);
    error.code = 'HOS_PACK_TREE_MISMATCH';
    throw error;
  }
  const result = notes(cwd, ['add', '-f', '-F', '-', sha], `${JSON.stringify(pack)}\n`);
  if (result.status !== 0) throw new Error(`git notes add failed: ${(result.stderr || '').trim()}`);
  return { commit: sha, tree, ref: NOTES_REF };
}

// Returns { pack } for a valid note, { pack: null } when there is none, and { pack: null, error }
// when a note exists but is not a valid pack. Never throws for a missing note.
function readNote({ cwd, commit = 'HEAD' }) {
  const sha = git(cwd, ['rev-parse', '--verify', `${commit}^{commit}`]);
  const result = notes(cwd, ['show', sha]);
  if (result.status !== 0) return { commit: sha, pack: null };
  let parsed;
  try { parsed = JSON.parse(result.stdout); } catch (_) { return { commit: sha, pack: null, error: 'note-not-json' }; }
  const verdict = validate('evidence-pack', parsed);
  if (!verdict.ok) return { commit: sha, pack: null, error: 'note-not-a-pack', details: verdict.errors };
  return { commit: sha, pack: parsed };
}

module.exports = { NOTES_REF, buildPack, packSatisfies, latestPerCheck, ledgerEventsFor, packForCommit, writeNote, readNote };

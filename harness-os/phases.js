'use strict';

// Machine-readable roadmap. ROADMAP.md is the prose; this is what tests hold the tree to:
// every module directory belongs to a phase, every phase names modules that exist, and every
// stub's NotImplementedError names a phase listed here.

const PHASES = Object.freeze([
  {
    id: 0,
    name: 'Flight recorder v0 + git floor',
    moves: [1, 3],
    modules: ['core', 'schemas', 'recorder', 'controller', 'replay', 'gates', 'sop', 'museum'],
    status: 'built',
    entry: ['reference branch step-facts.jsonl exists for iterative-single'],
    exit: [
      'pre-push check installed on your own repo for 2 weeks with 0 false blocks, or every false block traced to a cause and fixed',
      'replayer reproduces the controller state of every recorded iterative-single run',
    ],
    metrics: ['false-block count', 'pushes with code changes and a matching tree-bound check (%)', 'replay divergences per run by type'],
  },
  {
    id: 1,
    name: 'Evidence packs + replay of #687 cases',
    moves: [4, 8],
    modules: ['evidence', 'museum', 'gates'],
    status: 'built',
    entry: ['phase 0 exit met (started early on the owner\'s go, 2026-12-17; the CI gate runs in report mode until then)'],
    exit: ['every replayable #687 case reproduces as a museum replay', 'CI rejects a merge whose head tree has no valid evidence pack (HARNESS_OS_CI_GATE=block)'],
    metrics: ['merges with evidence pack (%)', 'museum cases', 'CI evidence-gate false rejects'],
  },
  {
    id: 2,
    name: 'SOP compiler',
    moves: [2],
    modules: ['sop', 'hosts', 'runtime', 'runtime'],
    status: 'built',
    entry: ['phase 1 built', 'iterative-single spec frozen at v1', 'started early on the owner\'s go; everything new off unless HARNESS_OS_RUNTIME is set'],
    exit: ['iterative-single compiles to claude-code, codex and git', 'conformance passes on all three targets', 'behaviour matches the hand-written hooks it retires'],
    metrics: ['hand-written hook scripts retired', 'conformance pass rate per host', 'injected characters per work turn'],
  },
  {
    id: 3,
    name: 'Model ladder + language edge',
    moves: [5, 6],
    modules: ['models', 'language', 'sop'],
    status: 'built',
    entry: ['phase 2 exit met', 'capability profiles measured from ledger runs'],
    exit: ['zh/en/ja eval gap narrowing release over release', 'accepted rate not below the old system'],
    metrics: ['accepted rate per model per step type', 'language gap (percentage points)', 'cost per accepted run'],
  },
  {
    id: 4,
    name: 'Replay lab + red team + learning loop',
    moves: [7],
    modules: ['lab', 'learning'],
    status: 'built',
    entry: ['phase 3 exit met', 'enough recorded runs in the private data repo'],
    exit: ['one auto-generated revision wins paired evaluation and is approved by a human', 'every red-team bypass becomes an invariant and a museum case'],
    metrics: ['revisions proposed / won / approved', 'red-team bypasses found / closed', 'false accept and false reject rates'],
  },
  {
    id: 5,
    name: 'Self-hosting',
    moves: [9],
    modules: ['learning', 'hosts', 'lab'],
    status: 'built',
    entry: ['phase 4 exit met (started early on the owner\'s go, 2026-12-18; the switch refuses without the shadow bar unless --pilot)'],
    exit: ['old MUST text, hand-written status block and keyword router retired', 'phase 1-4 metrics hold for one release cycle'],
    metrics: ['rules a model must remember', 'harness prompt characters', 'weekly winning revisions'],
  },
]);

// The nine moves of the v2 design, for cross-reference.
const MOVES = Object.freeze({
  1: 'Every run is a replayable program (flight recorder)',
  2: 'SOP compiler: write once, run on every host, model and language',
  3: 'git is the floor every host shares',
  4: 'Evidence packs replace declarations',
  5: 'Model ladder: cheapest model that passes each step',
  6: 'Language only at the edges',
  7: 'Replay lab and red team',
  8: 'Pitfall museum',
  9: 'Self-hosting',
});

const FLOORS = Object.freeze([
  'Compliance rests only on facts or formal contracts, never on a model\'s word.',
  'Required gates are 100%: block rather than let through; verification cannot be skipped.',
  'Company data never enters a public repo (zh-routing-eval, ledgers, eval data).',
  'Behaviour changes are approved by a human; the controller is deterministic.',
]);

const MODULE_DIRS = Object.freeze(['core', 'schemas', 'recorder', 'controller', 'replay', 'gates', 'evidence', 'sop', 'hosts', 'runtime', 'models', 'language', 'lab', 'museum', 'learning']);

module.exports = { PHASES, MOVES, FLOORS, MODULE_DIRS };

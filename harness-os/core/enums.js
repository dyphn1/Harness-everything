'use strict';

// Closed enumerations. Floor 1 says compliance rests on facts or formal contracts, and move 6 says
// no internal decision is made on natural language, so every value the controller branches on is
// one of these. Adding a value is a schema change (bump SCHEMA_VERSION and the JSON schemas).

const SCHEMA_VERSION = 1;

const freeze = values => Object.freeze([...values]);

// Event kinds in the flight recorder. Content-free: no prompt text, paths, commands or output.
const EVENT_KINDS = freeze([
  'run.start',      // a run begins; carries host, model, lang, sop id
  'utterance',      // a user message arrived; lang + content hash only
  'route',          // an SOP (or none) was chosen; closed choice + reason code
  'step.enter',     // controller activated a step
  'step.exit',      // step resolved; disposition + closed skip reason
  'tool.write',     // a file was written (hashed key)
  'tool.check',     // a verification check ran (ok + tree)
  'tool.commit',    // a commit was made (ok + tree)
  'tool.shell',     // other mutating shell work
  'tool.skill',     // a skill was actually loaded
  'review.verdict', // an independent reviewer returned a closed verdict
  'delivery',       // a message to the model was or was not delivered by the host
  'gate.decision',  // a gate allowed or blocked
  'run.terminal',   // the run ended in a terminal state
  'ack',            // the model acknowledged a provenance flag with a closed reason (decision 76)
]);

// v1 open question "does exhausted become Rule-of-3" was decided: no count lock. A terminal is
// reached by facts (accepted), an explicit blocked, a budget in the run contract, or abandonment.
const TERMINALS = freeze(['accepted', 'blocked', 'exhausted', 'abandoned']);

const DISPOSITIONS = freeze(['pass', 'blocked', 'skipped']);

// Same closed set as the reference branch (hooks/scripts/lib/step-signals.js). No free-text "other".
const SKIP_REASONS = freeze(['step-insufficient', 'not-applicable', 'covered-by-other-step', 'task-too-small']);

// Mirrors hooks/scripts/lib/step-types.json so the two cannot drift silently (contract-tested).
const STEP_TYPES = freeze(['behavior-change', 'commit', 'doc-change', 'review', 'verification']);

// Floor 2: verification can never be skipped.
const UNSKIPPABLE_STEP_TYPES = freeze(['verification']);

// Closed predicate vocabulary. A step's completion condition is a conjunction of these.
// "observable: false" predicates cannot be decided from phase-0 facts; the controller reports
// them as `unobserved` instead of guessing.
const PREDICATES = Object.freeze({
  'wrote-files': { observable: true, description: 'At least one file write in the step window.' },
  'check-ran': { observable: true, description: 'At least one verification check ran in the step window.' },
  'check-passed-on-latest-tree': { observable: true, description: 'The newest check after the last write passed and is bound to the current tree hash.' },
  'commit-made': { observable: true, description: 'A successful commit in the step window.' },
  'no-writes': { observable: true, description: 'No file written in the step window.' },
  'independent-review': { observable: true, description: 'A review.verdict from a reviewer that did not write code in this run.' },
});

const REVIEW_VERDICTS = freeze(['approve', 'request-changes', 'inconclusive']);

const GATE_DECISIONS = freeze(['allow', 'block']);

// Capability profiles for step cards (move 5, phase 3): how much guidance a model gets.
const CAPABILITY_PROFILES = freeze(['strong', 'standard', 'light']);

// Languages at the edge (move 6). Internal state never carries natural language.
const LANGUAGES = freeze(['en', 'zh', 'ja']);

// Topologies kept from routing.md as SOP templates (v1 "保留的概念").
const TOPOLOGIES = freeze(['direct', 'iterative', 'staged', 'parallel', 'workspace']);

const HOSTS = freeze(['claude-code', 'codex', 'cursor', 'opencode', 'git', 'agents-md']);

const PROPOSAL_STATES = freeze(['draft', 'evaluated', 'approved', 'rejected', 'applied']);

module.exports = {
  SCHEMA_VERSION,
  EVENT_KINDS,
  TERMINALS,
  DISPOSITIONS,
  SKIP_REASONS,
  STEP_TYPES,
  UNSKIPPABLE_STEP_TYPES,
  PREDICATES,
  REVIEW_VERDICTS,
  GATE_DECISIONS,
  CAPABILITY_PROFILES,
  LANGUAGES,
  TOPOLOGIES,
  HOSTS,
  PROPOSAL_STATES,
};

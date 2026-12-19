'use strict';

// Phase 0: turn the reference branch's step-facts.jsonl (plus the workflow's requirement steps,
// when available) into replayable events. The old facts carry no tree hash, so migrated checks get
// `tree: null`. The git floor never accepts a null-tree check: an old fact can inform a replay but
// can never satisfy a gate. That keeps the migration honest instead of guessing.

const { STEP_TYPES } = require('../core/enums');
const { validateEvent } = require('./event');
const { ContractError } = require('../core/errors');

const FACT_KIND_TO_EVENT = Object.freeze({
  write: 'tool.write',
  check: 'tool.check',
  commit: 'tool.commit',
  shell: 'tool.shell',
  skill: 'tool.skill',
});

function slug(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'step';
}

function parseFactLines(text) {
  return String(text || '').split('\n').filter(line => line.trim()).map((line, index) => {
    try { return JSON.parse(line); } catch (_) { throw new ContractError(`step-facts line ${index + 1} is not JSON`); }
  });
}

function factToPartial(fact) {
  const kind = FACT_KIND_TO_EVENT[fact.kind];
  if (!kind) return null;
  const event = { at: fact.at, kind, source: 'migration' };
  if (kind === 'tool.write') event.file = fact.file;
  if (kind === 'tool.check') { event.ok = Boolean(fact.ok); event.tree = null; }
  if (kind === 'tool.commit' || kind === 'tool.shell') event.ok = Boolean(fact.ok);
  if (kind === 'tool.skill') event.name = slug(fact.name);
  return event;
}

function stepPartials(requirements) {
  const out = [];
  for (const step of requirements || []) {
    if (!step || !STEP_TYPES.includes(step.stepType)) continue;
    const id = slug(step.id);
    if (step.activatedAt) out.push({ at: step.activatedAt, kind: 'step.enter', source: 'migration', step: id, stepType: step.stepType });
    if (['pass', 'blocked', 'skipped'].includes(step.status) && step.updatedAt) {
      const exit = { at: step.updatedAt, kind: 'step.exit', source: 'migration', step: id, stepType: step.stepType, disposition: step.status };
      if (step.status === 'skipped' && step.skipReason) exit.skipReason = step.skipReason;
      out.push(exit);
    }
  }
  return out;
}

// Returns events with run/seq assigned, ordered by time (stable for equal timestamps:
// step.enter before tools before step.exit).
function migrateStepFacts({ runId, factsText, requirements = [], host = 'claude-code', sop = 'iterative-single', startedAt }) {
  const facts = parseFactLines(factsText).map(factToPartial).filter(Boolean);
  const steps = stepPartials(requirements);
  const rank = { 'step.enter': 0, 'step.exit': 2 };
  const body = [...steps, ...facts]
    .map((event, index) => ({ event, index }))
    .sort((a, b) => (a.event.at < b.event.at ? -1 : a.event.at > b.event.at ? 1 : (rank[a.event.kind] ?? 1) - (rank[b.event.kind] ?? 1) || a.index - b.index))
    .map(item => item.event);
  const first = startedAt || (body[0] && body[0].at) || new Date(0).toISOString();
  const partials = [
    { at: first, kind: 'run.start', source: 'migration', host },
    { at: first, kind: 'route', source: 'migration', sop, reason: 'migrated' },
    ...body,
  ];
  return partials.map((partial, seq) => {
    const event = { v: 1, run: runId, seq, ...partial };
    const result = validateEvent(event);
    if (!result.ok) throw new ContractError(`migrated event ${seq} invalid`, result.errors);
    return event;
  });
}

module.exports = { migrateStepFacts, parseFactLines, stepPartials, FACT_KIND_TO_EVENT };

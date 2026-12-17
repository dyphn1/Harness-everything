'use strict';

// Shared PostToolUse normalisation for hosts that speak the Claude Code / Codex hook payload.
// Reuses the reference branch's content-free classifier (hooks/scripts/lib/step-signals.js) so the
// two recorders can never disagree on what a write, check or commit is.

const { classifyTool } = require('../../hooks/scripts/lib/step-signals');
const { FACT_KIND_TO_EVENT } = require('../recorder/migrate');

function slug(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'skill';
}

// ctx: { source, cwd, now, isVerification(command, cwd) -> bool, treeHash(cwd) -> string|null }
function normalizeToolPayload(payload, ctx) {
  const facts = classifyTool(payload, { root: ctx.cwd, now: ctx.now ? ctx.now() : undefined, isVerification: ctx.isVerification });
  return facts.map(fact => {
    const event = { at: fact.at, kind: FACT_KIND_TO_EVENT[fact.kind], source: ctx.source };
    if (fact.kind === 'write') event.file = fact.file;
    if (fact.kind === 'check') { event.ok = fact.ok; event.tree = ctx.treeHash ? ctx.treeHash(ctx.cwd) : null; }
    if (fact.kind === 'commit' || fact.kind === 'shell') event.ok = fact.ok;
    if (fact.kind === 'skill') event.name = slug(fact.name);
    return event;
  });
}

module.exports = { normalizeToolPayload };

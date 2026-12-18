'use strict';

// Shared PostToolUse normalisation for hosts that speak the Claude Code / Codex hook payload.
// Reuses the reference branch's content-free classifier (hooks/scripts/lib/step-signals.js) so the
// two recorders can never disagree on what a write, check or commit is.

const { classifyTool } = require('../../hooks/scripts/lib/step-signals');
const path = require('path');
const { FACT_KIND_TO_EVENT } = require('../recorder/migrate');
const { sha16 } = require('../core/hash');
const { testCount, writeRole } = require('../core/facts');

// Paths a write payload names, so each hashed write can carry its role (decision 76). The paths
// themselves are never stored.
function writtenPaths(payload, cwd) {
  const input = payload.tool_input || payload.toolInput || {};
  const out = [];
  const add = file => { if (file) out.push(path.isAbsolute(file) ? file : path.resolve(cwd, file)); };
  add(input.file_path || input.notebook_path || input.path);
  const text = typeof input === 'string' ? input : String(input.command || input.input || input.patch || input.cmd || '');
  for (const match of text.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm)) add(match[1].trim());
  return out;
}

function responseText(payload) {
  const response = payload.tool_response || payload.toolResponse;
  if (!response) return '';
  if (typeof response === 'string') return response;
  return [response.stdout, response.stderr, response.output, response.content].filter(value => typeof value === 'string').join('\n');
}

function slug(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'skill';
}

// ctx: { source, cwd, now, isVerification(command, cwd) -> bool, treeHash(cwd) -> string|null }
function normalizeToolPayload(payload, ctx) {
  const facts = classifyTool(payload, { root: ctx.cwd, now: ctx.now ? ctx.now() : undefined, isVerification: ctx.isVerification });
  const cwd = payload.cwd || ctx.cwd || process.cwd();
  const roles = new Map(writtenPaths(payload, cwd).map(file => [sha16(file), writeRole(file)]));
  return facts.map(fact => {
    const event = { at: fact.at, kind: FACT_KIND_TO_EVENT[fact.kind], source: ctx.source };
    if (fact.kind === 'write') { event.file = fact.file; if (roles.get(fact.file)) event.role = roles.get(fact.file); }
    if (fact.kind === 'check') {
      const tests = testCount(responseText(payload));
      // Zero tests is a check that passed nothing (decision 76); an unknown count stays unknown.
      event.ok = fact.ok && tests !== 0;
      event.tree = ctx.treeHash ? ctx.treeHash(ctx.cwd) : null;
      if (tests !== null) event.tests = tests;
    }
    if (fact.kind === 'commit' || fact.kind === 'shell') event.ok = fact.ok;
    if (fact.kind === 'skill') event.name = slug(fact.name);
    return event;
  });
}

module.exports = { normalizeToolPayload };

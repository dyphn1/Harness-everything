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
// The shared classifier treats `cat`, `echo` and `printf` as read-only, so `cat > file <<EOF` left no
// fact at all (live lab: heredoc writes never counted). A command that redirects output into a
// file, or pipes into tee, is treated as a shell command that may change files; the tree after it
// decides whether it did (decision 84).
const SHELL_TOOLS = new Set(['Bash', 'PowerShell', 'shell', 'exec_command', 'local_shell']);
const WRITES_OUTPUT = /(^|[^0-9&>])>>?\s*(?!&|\/dev\/null\b)[^\s|;&]|\|\s*tee\b|\bsed\s+(-[a-zA-Z]*\s+)*-i/;

function shellCommand(payload) {
  const input = payload.tool_input || payload.toolInput || {};
  const raw = typeof input === 'string' ? input : (input.command || input.cmd || '');
  return Array.isArray(raw) ? raw.join(' ') : String(raw || '');
}

function failedPayload(payload) {
  const response = payload.tool_response || payload.toolResponse || {};
  return Boolean(payload.error || (response && (response.is_error || response.error)));
}

function normalizeToolPayload(payload, ctx) {
  const facts = classifyTool(payload, { root: ctx.cwd, now: ctx.now ? ctx.now() : undefined, isVerification: ctx.isVerification });
  const tool = String(payload.tool_name || payload.toolName || '');
  if (SHELL_TOOLS.has(tool) && !facts.length && WRITES_OUTPUT.test(shellCommand(payload))) {
    facts.push({ at: ctx.now ? ctx.now() : new Date().toISOString(), kind: 'shell', ok: !failedPayload(payload) });
  }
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
    // Decision 84: a shell command that is not a check or a commit may still change files (a
    // heredoc, a script, sed -i). The tree after it lets the runtime see that it did.
    if (fact.kind === 'shell' && ctx.treeHash) event.tree = ctx.treeHash(ctx.cwd);
    if (fact.kind === 'skill') event.name = slug(fact.name);
    return event;
  });
}

module.exports = { normalizeToolPayload, WRITES_OUTPUT };

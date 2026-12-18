'use strict';

// A shadow trace is the sequence of host hook calls a session made: [{ hook, payload }], in the
// Claude Code hook payload shape. Traces hold session content (prompts, commands, tool output), so
// they are built in memory from the host's own local transcript and never written anywhere by this
// module. Only the content-free comparison that lab/shadow/index.js derives from them is kept.

const HOOKS = Object.freeze(['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'Stop']);

function parseJsonl(text) {
  const rows = [];
  let bad = 0;
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) continue;
    try { rows.push(JSON.parse(line)); } catch (_) { bad += 1; }
  }
  return { rows, bad };
}

// A trace file: one { hook, payload } per line (the format of harness-os/fixtures/shadow/*.jsonl).
function parseTrace(text) {
  const { rows, bad } = parseJsonl(text);
  const trace = rows.filter(row => row && HOOKS.includes(row.hook) && row.payload && typeof row.payload === 'object');
  return { trace, stats: { format: 'trace', calls: trace.length, skipped: rows.length - trace.length + bad } };
}

function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return null;
  if (content.some(block => block && block.type === 'tool_result')) return null;
  const parts = content.filter(block => block && block.type === 'text').map(block => block.text || '');
  return parts.length ? parts.join('\n') : null;
}

// Messages Claude Code writes into the user role that the user did not type.
function isSyntheticPrompt(row, text) {
  if (row.isMeta || row.isCompactSummary || row.isVisibleInTranscriptOnly) return true;
  return /^\s*(<local-command-stdout>|<local-command-stderr>|Caveat: The messages below|\[Request interrupted)/.test(text);
}

// Claude Code session transcript (~/.claude/projects/<project>/<session>.jsonl) -> trace.
// Subagent (sidechain) turns are left out: their hooks fire in the subagent, not the session.
function fromClaudeCodeTranscript(text) {
  const { rows, bad } = parseJsonl(text);
  const stats = { format: 'claude-code', lines: rows.length + bad, skipped: bad, prompts: 0, tools: 0, failures: 0, unmatched: 0, sidechain: 0 };
  const trace = [];
  const pending = new Map();
  let session = null;
  let cwd = null;
  let open = false;
  const base = () => ({ session_id: session, cwd, transcript_path: null });
  const push = (hook, extra) => trace.push({ hook, payload: { ...base(), hook_event_name: hook, ...extra } });
  const stop = () => { if (open) { push('Stop', { stop_hook_active: false }); open = false; } };

  for (const row of rows) {
    if (!row || typeof row !== 'object') { stats.skipped += 1; continue; }
    if (row.isSidechain) { stats.sidechain += 1; continue; }
    if (row.type !== 'user' && row.type !== 'assistant') continue;
    if (!session && row.sessionId) session = row.sessionId;
    if (!cwd && row.cwd) cwd = row.cwd;
    if (!trace.length && session) push('SessionStart', { source: 'startup' });
    const content = row.message && row.message.content;
    if (row.type === 'assistant') {
      for (const block of Array.isArray(content) ? content : []) {
        if (!block || block.type !== 'tool_use') continue;
        pending.set(block.id, { name: block.name, input: block.input || {} });
        push('PreToolUse', { tool_name: block.name, tool_input: block.input || {}, tool_use_id: block.id });
      }
      continue;
    }
    const prompt = textOf(content);
    if (prompt !== null) {
      if (isSyntheticPrompt(row, prompt)) continue;
      stop();
      push('UserPromptSubmit', { prompt });
      stats.prompts += 1;
      open = true;
      continue;
    }
    for (const block of Array.isArray(content) ? content : []) {
      if (!block || block.type !== 'tool_result') continue;
      const call = pending.get(block.tool_use_id);
      if (!call) { stats.unmatched += 1; continue; }
      pending.delete(block.tool_use_id);
      const failed = block.is_error === true;
      const response = row.toolUseResult && typeof row.toolUseResult === 'object'
        ? row.toolUseResult
        : { content: typeof block.content === 'string' ? block.content : '' };
      const hook = failed ? 'PostToolUseFailure' : 'PostToolUse';
      push(hook, { tool_name: call.name, tool_input: call.input, tool_use_id: block.tool_use_id, ...(failed ? { error: true, tool_response: { ...response, is_error: true } } : { tool_response: response }) });
      stats.tools += 1;
      if (failed) stats.failures += 1;
    }
  }
  stop();
  stats.calls = trace.length;
  stats.session = session;
  return { trace, stats };
}

function detectFormat(text) {
  const first = String(text || '').split('\n').find(line => line.trim());
  if (!first) return 'trace';
  try {
    const row = JSON.parse(first);
    return row && HOOKS.includes(row.hook) && row.payload ? 'trace' : 'claude-code';
  } catch (_) { return 'trace'; }
}

function loadTrace(text, format = 'auto') {
  const kind = format === 'auto' ? detectFormat(text) : format;
  if (kind === 'claude-code') return fromClaudeCodeTranscript(text);
  if (kind === 'trace') return parseTrace(text);
  throw new Error(`unknown trace format ${format}`);
}

module.exports = { HOOKS, parseTrace, fromClaudeCodeTranscript, detectFormat, loadTrace };

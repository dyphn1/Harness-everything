#!/usr/bin/env node
'use strict';

const path = require('node:path');

const MAX_INPUT_BYTES = 64 * 1024;
// A post-command payload carries the command output; past the bound above it only records the accept run.
const MAX_POST_INPUT_BYTES = 1024 * 1024;
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);
let state;
let matcher;
try {
  state = require('./lib/harness-state');
  matcher = require('./lib/experience-match');
} catch (_) {
  // Missing runtime pieces leave the host hook fail-open and silent.
}
let localErrorSource;
try {
  localErrorSource = require('./lib/experience-draft-source');
} catch (_) {
  // Missing provisional source leaves the host hook fail-open.
}
let localErrors;
try {
  localErrors = require('./lib/experience-store');
} catch (_) {
  // Missing local error store leaves capture fail-open and silent.
}

let workContext = () => null;
try {
  ({ workContext } = require('./lib/work-context'));
  require('../../v2/lib/paths').rememberRepoRoots();
} catch (_) {
  // Missing shared runtime leaves ledger delivery working.
}

let takeScopeNotes = () => '';
try {
  ({ takeScopeNotes } = require('./lib/claude-reminder'));
} catch (_) {
  // Missing shared runtime leaves the other texts working.
}

function scopeNote(payload) {
  // A subagent has its own agent_id; the note is for the session that started it.
  if (!state || !payload || payload.agent_id || !['UserPromptSubmit', 'PreToolUse'].includes(payload.hook_event_name)) return '';
  try { return takeScopeNotes(state.getSessionDir(state.getWorkspaceRoot(payload), state.getSessionId(payload), payload)); }
  catch (_) { return ''; }
}

let pending = null;
function releasePending() {
  if (!pending) return;
  try { matcher?.releaseLedgerMatch(pending); } catch (_) { /* fail open */ }
  pending = null;
}

process.stdout.on('error', releasePending);

function structuredExitCode(payload) {
  const response = payload.tool_response && typeof payload.tool_response === 'object' && !Array.isArray(payload.tool_response)
    ? payload.tool_response : null;
  for (const candidate of [payload.exit_code, payload.exitCode, response?.exit_code, response?.exitCode]) {
    if (Number.isInteger(candidate)) return candidate;
  }
  return null;
}

function captureFailure(payload, workspace, sessionIdentity, command, event) {
  if (!localErrors || typeof localErrors.appendOccurrence !== 'function') return;
  try {
    const matchedLedgerIds = typeof matcher?.peekRepoMatches === 'function'
      ? matcher.peekRepoMatches({ workspaceRoot: workspace.workspaceRoot, event })
      : [];
    localErrors.appendOccurrence({
      workspaceRoot: workspace.workspaceRoot,
      host: 'claude',
      sessionKey: sessionIdentity,
      ...(typeof payload.tool_use_id === 'string' && payload.tool_use_id.trim()
        ? { toolUseId: payload.tool_use_id }
        : {}),
      command,
      exitCode: structuredExitCode(payload),
      output: typeof payload.error === 'string' ? payload.error : '',
      matchedLedgerIds,
      destination: 'unknown'
    }, { env: process.env });
  } catch (_) {
    // Capture is write-only, silent, and fail-open.
  }
}

function emit(hookEventName, parts, done) {
  const additionalContext = parts.filter(Boolean).join('\n\n');
  if (additionalContext) process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName, additionalContext } })}\n`, done);
}

function handle(payload) {
  const work = [scopeNote(payload), workContext('claude-code', payload)].filter(Boolean).join('\n\n');
  let emitted = false;
  try {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || !state || !matcher) return;
    const hookEventName = payload.hook_event_name;
    const phase = hookEventName === 'PreToolUse' ? 'action'
      : hookEventName === 'PostToolUseFailure' ? 'failure' : null;
    // Claude Code on Windows runs shell commands through its PowerShell tool (#690).
    if (!phase || !SHELL_TOOLS.has(payload.tool_name)) return;
    if (typeof payload.cwd !== 'string' || !path.isAbsolute(payload.cwd)) return;

    const sessionIdentity = state.getSessionId(payload);
    const command = typeof payload.tool_input_command === 'string' ? payload.tool_input_command
      : typeof payload.tool_input?.command === 'string' ? payload.tool_input.command : null;
    if (!sessionIdentity || !command) return;

    const workspace = state.resolveWorkspaceIdentity(payload);
    if (!workspace.workspaceRoot || !workspace.workspaceKey) return;

    const event = {
      phase,
      tool: 'shell',
      command,
      outcome: phase === 'failure'
        ? { failed: true, ...(typeof payload.error === 'string' ? { output: payload.error } : {}) }
        : { failed: 'unknown' }
    };

    let provisionalSource;
    if (localErrorSource && typeof localErrorSource.createProvisionalSource === 'function') {
      try {
        provisionalSource = localErrorSource.createProvisionalSource({
          env: process.env,
          workspaceRoot: workspace.workspaceRoot
        });
      } catch (_) {
        provisionalSource = undefined;
      }
    }

    let result = null;
    try {
      const sessionDir = state.getSessionDir(workspace.workspaceRoot, sessionIdentity, payload);
      result = matcher.matchLedgerLessons({
        workspaceRoot: workspace.workspaceRoot,
        workspaceIdentity: workspace.workspaceKey,
        sessionIdentity,
        stateDir: path.join(sessionDir, 'ledger-lessons'),
        event,
        ...(provisionalSource ? { provisionalSource } : {})
      });
    } catch (_) {
      result = null;
    }

    if (result) pending = result;
    emitted = true;
    emit(hookEventName, [result?.text, work], error => {
      if (error) releasePending();
      else pending = null;
    });

    if (phase === 'failure') {
      captureFailure(payload, workspace, sessionIdentity, command, event);
    }
  } catch (_) {
    releasePending();
  } finally {
    if (!emitted) emit(payload?.hook_event_name, [work]);
  }
}

let input = '';
let inputBytes = 0;
let oversized = false;
let finished = false;

function handleSized(payload, bytes) {
  if (bytes > MAX_POST_INPUT_BYTES) return;
  if (bytes <= MAX_INPUT_BYTES) handle(payload);
  else if (/^PostToolUse/.test(payload.hook_event_name)) emit(payload.hook_event_name, [workContext('claude-code', payload)]);
}

function finish() {
  if (finished) return;
  finished = true;
  if (oversized) return;
  try { handleSized(JSON.parse(input), inputBytes); } catch (_) { /* malformed payloads are silent */ }
}

module.exports = { handle: handleSized };

if (require.main === module) {
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => {
    if (oversized) return;
    inputBytes += Buffer.byteLength(chunk, 'utf8');
    if (inputBytes > MAX_POST_INPUT_BYTES) {
      oversized = true;
      input = '';
      return;
    }
    input += chunk;
  });
  process.stdin.on('end', finish);
  process.stdin.on('error', finish);
}

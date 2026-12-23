'use strict';

// V2 (A/B 2026-12-19): on hosts without hooks the v2 arm read the entry, ran `harness sense`, then
// said "I did not run tests" and declared done; nothing checked. This adapter gives Codex the same
// witness the Claude Code hook gives: session start, edits, shell runs, and a Stop reminder.
//
// Codex sends Claude Code-shaped hook payloads, with two differences handled here:
//   - shell tools are `Bash`, `PowerShell`, `exec_command`, `shell` or `local_shell`, and edits come
//     through `apply_patch` (paths read from the patch headers);
//   - PostToolUse runs for zero and nonzero exits alike, and the response is often a bare string.
//     A run with no structured exit code is recorded with exitCode null, which never counts as a
//     passing test, so the Stop reminder asks for `harness verify -- <tests>`, which records the
//     exit code itself (docs/hosts/platform-capabilities.md, "Codex post-tool and subagent-stop hooks").
// Not live-verified on a Codex host yet; hook failures stay silent like the Claude Code hook.

const fs = require('node:fs');
const path = require('node:path');
const core = require('../lib/core');

const SHELL = new Set(['Bash', 'PowerShell', 'exec_command', 'shell', 'local_shell']);

function outcome(input) {
  const raw = input.tool_response ?? input.toolResponse;
  const response = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const codes = [response.exitCode, response.exit_code, input.exitCode, input.exit_code].filter(Number.isInteger);
  const exitCode = codes.find(code => code !== 0) ?? codes[0];
  const failed = (exitCode !== undefined && exitCode !== 0) || response.is_error === true || response.isError === true || input.hook_event_name === 'PostToolUseFailure';
  return {
    exitCode: failed && exitCode === undefined ? 1 : exitCode === undefined ? null : exitCode,
    failed,
    stdout: typeof raw === 'string' ? raw : String(response.stdout || ''),
    stderr: String(response.stderr || ''),
  };
}

function commandOf(toolInput) {
  const raw = typeof toolInput === 'string' ? toolInput : (toolInput.command ?? toolInput.cmd ?? '');
  return Array.isArray(raw) ? raw.join(' ') : String(raw || '');
}

function patchPaths(toolInput) {
  const text = typeof toolInput === 'string' ? toolInput : String(toolInput.input || toolInput.patch || toolInput.command || '');
  return [...text.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm)].map(m => m[1].trim());
}

function main() {
  try {
    const input = JSON.parse(fs.readFileSync(0, 'utf8'));
    const name = input.hook_event_name;
    const tool = input.tool_name;
    const toolInput = input.tool_input || {};
    const base = { host: 'codex', session: input.session_id, cwd: input.cwd, env: process.env, stopActive: input.stop_hook_active === true };
    const results = [];
    if (name === 'SessionStart') results.push(core.handle({ ...base, hook: 'session-start' }));
    else if (name === 'UserPromptSubmit') results.push(core.handle({ ...base, hook: 'prompt', command: input.prompt }));
    else if (name === 'Stop') results.push(core.handle({ ...base, hook: 'stop' }));
    else if (name === 'PreToolUse' || name === 'PostToolUse' || name === 'PostToolUseFailure') {
      const hook = name === 'PreToolUse' ? 'pre-action' : 'post-action';
      if (SHELL.has(tool)) {
        const out = hook === 'post-action' ? outcome(input) : {};
        results.push(core.handle({ ...base, hook, action: 'Bash', command: commandOf(toolInput), failed: out.failed, exitCode: out.exitCode, stdout: out.stdout, stderr: out.stderr, error: out.failed ? `${out.stderr}\n${out.stdout}` : '' }));
      } else if (tool === 'apply_patch') {
        for (const file of patchPaths(toolInput)) results.push(core.handle({ ...base, hook, action: 'Edit', path: path.resolve(input.cwd || '.', file) }));
      }
    }
    const context = results.map(r => r && r.context).filter(Boolean).join('\n');
    const stopReason = results.map(r => r && r.stopReason).find(Boolean);
    if (stopReason) process.stdout.write(JSON.stringify({ decision: 'block', reason: stopReason }));
    else if (context) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: name, additionalContext: context } }));
  } catch { /* Hook failures are intentionally silent. */ }
}

main();

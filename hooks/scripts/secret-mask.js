#!/usr/bin/env node
'use strict';
// Replaces secrets in tool output before the model reads them, and stops the placeholder from being
// written over the real value. Limits: Claude Code cannot replace the output of a failed command, and
// the original output still reaches the screen and host telemetry.

const fs = require('node:fs');
const path = require('node:path');
const { findSecrets, hide } = require('./lib/secret-mask');

const plural = n => `${n} secret value${n === 1 ? '' : 's'}`;

// Refuses a write that takes a secret out of the file and leaves its placeholder there.
function guardWrite(payload, env) {
  const input = payload.tool_input || {};
  const edits = Array.isArray(input.edits) ? input.edits : [input];
  const added = [input.content, ...edits.map(e => e?.new_string)].filter(text => typeof text === 'string').join('\n');
  if (!input.file_path || !added.includes('[harness-hidden:')) return null;
  let before;
  try { before = fs.readFileSync(path.resolve(payload.cwd || '.', input.file_path), 'utf8'); } catch { return null; }
  let after = before;
  if (typeof input.content === 'string') after = input.content;
  else for (const e of edits) if (e?.old_string) after = after.split(e.old_string).join(e.new_string || '');
  // Any placeholder counts: its name can differ between a partial and a full read of the file.
  const lost = [...findSecrets(before, env).keys()].some(value => !after.includes(value));
  if (!lost) return null;
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny',
    permissionDecisionReason: 'This write would replace a real secret in the file with its [harness-hidden:…] placeholder. Edit only the other lines.' } };
}

function handle(payload, { codex = false, env = process.env } = {}) {
  const event = payload?.hook_event_name;
  if (event === 'PreToolUse') return guardWrite(payload, env);
  if (event === 'PostToolUseFailure') {
    const shown = findSecrets(payload.error, env).size;
    if (!shown) return null;
    return { hookSpecificOutput: { hookEventName: event,
      additionalContext: `${plural(shown)} was shown in the output of this failed command. Do not repeat it anywhere. Tell the user which key was shown, so that they can replace it.` } };
  }
  if (event !== 'PostToolUse' || payload.tool_response === undefined) return null;
  const secrets = findSecrets(payload.tool_response, env);
  if (!secrets.size) return null;
  const cleaned = hide(payload.tool_response, secrets);
  const note = `Harness hid ${plural(secrets.size)} in this output as [harness-hidden:NAME]. The command itself ran normally. Use the variable name instead of the value, and never write the placeholder into a file.`;
  if (codex) return { decision: 'block', reason: `${note}\n\n${typeof cleaned === 'string' ? cleaned : JSON.stringify(cleaned)}` };
  return { hookSpecificOutput: { hookEventName: event, updatedToolOutput: cleaned, additionalContext: note } };
}

function main() {
  try {
    const result = handle(JSON.parse(fs.readFileSync(0, 'utf8')), { codex: process.argv.includes('--codex') });
    if (result) process.stdout.write(JSON.stringify(result));
  } catch { /* A broken payload leaves the host's own output as it is. */ }
}

if (require.main === module) main();

// The same for a patch of Codex. It shows no whole new file, so a placeholder that is added to a file with a
// real secret is enough.
function patchHidesSecret(patch, cwd, env = process.env) {
  return String(patch || '').split(/^\*\*\* (?:Update|Add) File: /m).slice(1).some(part => {
    if (!/^\+.*\[harness-hidden:/m.test(part)) return false;
    // A patch can also move its result over another file.
    return [part.slice(0, part.search(/\r?\n/)), /^\*\*\* Move to: (.*)$/m.exec(part)?.[1]].filter(Boolean).some(file => {
      try { return findSecrets(fs.readFileSync(path.resolve(cwd || '.', file.trim()), 'utf8'), env).size > 0; } catch { return false; }
    });
  });
}

module.exports = { handle, patchHidesSecret };

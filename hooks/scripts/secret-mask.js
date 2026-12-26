#!/usr/bin/env node
'use strict';
// Replaces secrets in tool output before the model reads them, and stops the placeholder from being
// written over the real value. Limits: Claude Code cannot replace the output of a failed command, and
// the original output still reaches the screen and host telemetry.

const fs = require('node:fs');
const path = require('node:path');
const { createMasker, PLACEHOLDER } = require('./lib/secret-mask');

const plural = n => `${n} secret value${n === 1 ? '' : 's'}`;

// Refuses a new line with a placeholder when the file holds a secret that the model saw as one.
function guardWrite(payload, env) {
  const input = payload.tool_input || {};
  const added = [input.content, input.new_string, ...(Array.isArray(input.edits) ? input.edits.map(e => e?.new_string) : [])]
    .filter(text => typeof text === 'string').flatMap(text => text.split(/\r?\n/)).filter(line => PLACEHOLDER.test(line));
  if (!input.file_path || !added.length) return null;
  let current = '';
  try { current = fs.readFileSync(path.resolve(payload.cwd || '.', input.file_path), 'utf8'); } catch { return null; }
  const masker = createMasker(env);
  masker.value(current);
  if (!masker.count() || added.every(line => current.includes(line))) return null;
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny',
    permissionDecisionReason: 'This text holds a [harness-hidden:…] placeholder. Writing it would replace the real secret in the file. Edit only the other lines.' } };
}

function handle(payload, { codex = false, env = process.env } = {}) {
  const event = payload?.hook_event_name;
  if (event === 'PreToolUse') return guardWrite(payload, env);
  const masker = createMasker(env);
  if (event === 'PostToolUseFailure') {
    masker.value(payload.error);
    if (!masker.count()) return null;
    return { hookSpecificOutput: { hookEventName: event,
      additionalContext: `${plural(masker.count())} was shown in the output of this failed command. Do not repeat it anywhere. Tell the user which key was shown, so that they can replace it.` } };
  }
  if (event !== 'PostToolUse' || payload.tool_response === undefined) return null;
  const cleaned = masker.value(payload.tool_response);
  if (!masker.count()) return null;
  const note = `Harness hid ${plural(masker.count())} in this output as [harness-hidden:NAME]. The command itself ran normally. Use the variable name instead of the value, and never write the placeholder into a file.`;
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

module.exports = { handle };

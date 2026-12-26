'use strict';

const fs = require('node:fs');
const path = require('node:path');
const core = require('../lib/core');

// One host payload -> the events core.handle takes. The shipped v1 hooks use this too.
function events(input) {
  const name = input.hook_event_name;
  const tool = input.tool_name;
  const toolInput = input.tool_input || {};
  let hook;
  let action;
  if (name === 'SessionStart') hook = 'session-start';
  else if (name === 'SubagentStart') hook = 'subagent-start';
  else if (name === 'UserPromptSubmit') hook = 'prompt';
  else if (name === 'PreToolUse') hook = 'pre-action';
  else if (name === 'PostToolUse' || name === 'PostToolUseFailure') hook = 'post-action';
  else if (name === 'Stop') hook = 'stop';
  if (!hook) return [];
  if (hook === 'pre-action' || hook === 'post-action') {
    action = tool === 'MultiEdit' ? 'Edit' : tool;
    if (!['Bash', 'PowerShell', 'Edit', 'Write'].includes(action)) return [];
  }
  const edits = Array.isArray(toolInput.edits) ? toolInput.edits.map(e => e.new_string || '').join('\n') : undefined;
  return [{
    host: 'claude-code', hook, session: input.session_id, agent: input.agent_id, source: input.source, model: input.model, cwd: input.cwd, action,
    command: hook === 'prompt' ? input.prompt : toolInput.command,
    path: toolInput.file_path ? path.resolve(input.cwd, toolInput.file_path) : undefined,
    content: toolInput.new_string ?? toolInput.content ?? edits,
    failed: name === 'PostToolUseFailure',
    error: input.error || '',
    stdout: input.tool_response?.stdout || '',
    stderr: input.tool_response?.stderr || '',
    interrupted: input.is_interrupt === true || input.tool_response?.interrupted === true,
    exitCode: name === 'PostToolUseFailure' ? (Number((input.error || '').match(/Exit code (\d+)/)?.[1]) || 1) : (input.tool_response?.interrupted ? 130 : 0),
    stopActive: input.stop_hook_active === true,
  }];
}

function main() {
  try {
    const input = JSON.parse(fs.readFileSync(0, 'utf8'));
    const name = input.hook_event_name;
    const [event] = events(input);
    if (!event) return;
    const result = core.handle(event);
    if (result.context) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: name, additionalContext: result.context } }));
    else if (result.stopReason) process.stdout.write(JSON.stringify({ decision: 'block', reason: result.stopReason }));
  } catch { /* Hook failures are intentionally silent. */ }
}

if (require.main === module) main();

module.exports = { events };

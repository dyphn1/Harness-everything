#!/usr/bin/env node
'use strict';
// Runs the reminders and records of one Claude Code event in one process instead of one for each: a Bash call
// started eleven, which cost more memory and processor time than their work.
// action-gate.js and secret-mask.js are never in this list: a fault here must not reach them.
// change-size-remind.js is not either: the others would wait for its git status.

const { EventEmitter } = require('node:events');
const { readInput } = require('./lib/hook-input');

// The id and the tools are those of the registration that each script had of its own.
const SHELL = ['Bash', 'PowerShell'], EDIT = ['Edit', 'Write'];
const BUNDLES = {
  PreToolUse: [
    { id: 'harness:pre:workflow-remind', script: 'workflow-remind', tools: [...SHELL, ...EDIT, 'apply_patch'] },
    { id: 'harness:pre:experience-deliver', script: 'experience-deliver', tools: [...SHELL, ...EDIT] },
    { id: 'harness:pre:dispatch-remind', script: 'dispatch-remind', tools: ['Bash'] },
  ],
  PostToolUse: [
    { id: 'harness:post:session-state-save', script: 'session-state-save', tools: [...SHELL, ...EDIT, 'apply_patch'] },
    { id: 'harness:post:board-accept-run', script: 'experience-deliver', tools: SHELL },
    { id: 'harness:post:stage-contract-check', script: 'stage-contract-check', tools: SHELL },
    { id: 'harness:obs:observation-posttooluse', script: 'observation-record' },
  ],
  PostToolUseFailure: [
    { id: 'harness:post-failure:session-state-save', script: 'session-state-save', tools: [...SHELL, 'apply_patch'] },
    { id: 'harness:post-failure:experience-deliver', script: 'experience-deliver', tools: SHELL },
    { id: 'harness:obs:observation-posttoolusefailure', script: 'observation-record' },
  ],
};

// Runs each script with its output caught, so that one that fails or talks nonsense takes nothing from the others.
function runBundle(payload, bytes) {
  const texts = [], written = [];
  const { exit } = process;
  // The scripts write to this object. Not to a changed process.stdout: opening that one loads Node's streams, and most events say nothing.
  const own = Object.getOwnPropertyDescriptor(process, 'stdout');
  const caught = new EventEmitter();
  Object.defineProperty(process, 'stdout', { value: caught, configurable: true, enumerable: true });
  for (const { script, tools } of BUNDLES[payload?.hook_event_name] || []) {
    if (tools && !tools.includes(payload.tool_name)) continue;
    let output = '';
    caught.write = (text, encoding, done) => {
      output += text;
      // A script keeps its claim on a lesson until the host has the text.
      const told = typeof encoding === 'function' ? encoding : done;
      if (told) written.push(told);
      return true;
    };
    // The scripts return; this is for one that still ends the process, or a library that does.
    process.exit = code => { throw new Error(`it ended the process with ${code}`); };
    try {
      require(`./${script}`).handle(payload, bytes);
      if (output.trim()) texts.push(JSON.parse(output).hookSpecificOutput.additionalContext);
    } catch (error) {
      console.error(`[Harness] ${script} was skipped: ${error.message}`);
    } finally {
      process.exit = exit;
    }
  }
  Object.defineProperty(process, 'stdout', own);
  return { texts: texts.filter(Boolean), written };
}

module.exports = { BUNDLES };

if (require.main === module) {
  require('./lib/harness-state').rememberState();
  readInput((failed, input) => {
    if (failed) process.exit(0);
    let payload = null;
    try { payload = JSON.parse(input.toString('utf8')); } catch { /* malformed payloads are silent */ }
    const { texts, written } = runBundle(payload, input.length);
    if (!texts.length) process.exit(0);
    process.stdout.on('error', () => process.exit(0));
    process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: payload.hook_event_name, additionalContext: texts.join('\n\n') } })}\n`, error => {
      for (const told of written) told(error);
      process.exit(0);
    });
  });
}

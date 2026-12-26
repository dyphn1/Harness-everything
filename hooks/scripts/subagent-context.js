#!/usr/bin/env node
'use strict';
// Tells a new subagent where it is, which files its card allows and which files belong to others.

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { if (input.length < 64 * 1024) input += chunk; });
process.stdin.on('end', () => {
  try {
    const context = require('./lib/work-context').workContext('claude-code', JSON.parse(input));
    if (context) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SubagentStart', additionalContext: context } }));
  } catch { /* A missing text never stops a subagent. */ }
});

#!/usr/bin/env node
'use strict';

// OpenAI's SubagentStart event has no Claude Task tool name. The shared guard
// records the baseline, while this adapter adds the subagent's scope reminder
// through the OpenAI hook output contract.
let input = '';
process.stdin.on('data', chunk => { if (input.length < 64 * 1024) input += chunk; });
process.on('exit', () => {
  let place = null;
  try { place = require('./lib/work-context').workContext('codex', JSON.parse(input)); } catch { /* The reminder below still goes out. */ }
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'SubagentStart',
      additionalContext: [
        'Harness subagent scope guard is active.',
        'Keep this worker within the requested scope and report every changed path before handoff.',
        ...(place ? [place] : [])
      ].join('\n')
    }
  }) + '\n');
});

require('./subagent-scope-check').run();

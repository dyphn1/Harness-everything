'use strict';

// Host output shapes for the two delivery channels. Kept in one place so the conformance kit can
// check every adapter against the same expectations.

function contextOutput(hookEventName, text) {
  return JSON.stringify({ hookSpecificOutput: { hookEventName, additionalContext: text } });
}

function stopBlockOutput(reason) {
  return JSON.stringify({ decision: 'block', reason });
}

module.exports = { contextOutput, stopBlockOutput };

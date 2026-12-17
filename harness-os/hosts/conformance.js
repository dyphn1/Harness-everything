'use strict';

// Conformance kit (target: "a new host in a day"). A host adapter passes when every case's payload
// normalises to exactly the expected event kinds and every produced event is schema-valid. The
// same cases run against every adapter that claims `post-tool-events`.

const { validateEvent } = require('../recorder/event');

const BASE_CASES = Object.freeze(require('./conformance-cases.json'));

function runConformance(adapter, { cases = BASE_CASES.cases, ctx = {} } = {}) {
  const failures = [];
  if (!adapter.capabilities.includes('post-tool-events')) return { adapter: adapter.name, skipped: true, failures };
  for (const testCase of cases) {
    let events;
    try {
      events = adapter.normalize(testCase.payload, { cwd: '/repo', now: () => '2026-12-17T00:00:00.000Z', isVerification: command => /\b(npm test|node --test|pytest)\b/.test(command), treeHash: () => 'a'.repeat(40), ...ctx });
    } catch (error) {
      failures.push({ case: testCase.name, error: error.message });
      continue;
    }
    const kinds = events.map(event => event.kind);
    if (JSON.stringify(kinds) !== JSON.stringify(testCase.expectKinds)) failures.push({ case: testCase.name, expected: testCase.expectKinds, actual: kinds });
    events.forEach((event, seq) => {
      const result = validateEvent({ v: 1, run: 'conformance', seq, ...event });
      if (!result.ok) failures.push({ case: testCase.name, invalid: result.errors });
    });
  }
  return { adapter: adapter.name, skipped: false, failures };
}

// Delivery conformance (phase 2): every hook an adapter claims a channel for must produce output in
// that channel's exact shape carrying the card unchanged; every other hook must say delivered:false
// and print nothing. Shapes are the documented host contracts, not this repo's guesses.
const DELIVERY_HOOKS = Object.freeze(['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop', 'SubagentStop']);

function runDeliveryConformance(adapter, { card = '[harness-os] conformance card' } = {}) {
  const failures = [];
  for (const hook of DELIVERY_HOOKS) {
    const channel = adapter.channelFor(hook);
    const result = adapter.deliver(card, { hook, channel });
    if (!channel) {
      if (result.delivered !== false || result.stdout) failures.push({ hook, error: 'no channel, but delivered or printed' });
      continue;
    }
    if (result.delivered !== true) { failures.push({ hook, error: 'channel claimed, not delivered' }); continue; }
    let output;
    try { output = JSON.parse(result.stdout); } catch (_) { failures.push({ hook, error: 'stdout is not JSON' }); continue; }
    if (channel === 'context') {
      const ok = output.hookSpecificOutput && output.hookSpecificOutput.hookEventName === hook && output.hookSpecificOutput.additionalContext === card;
      if (!ok) failures.push({ hook, error: 'context output shape' });
    } else if (channel === 'stop-block') {
      if (!(output.decision === 'block' && output.reason === card)) failures.push({ hook, error: 'stop-block output shape' });
      if (!adapter.capabilities.includes('stop-block')) failures.push({ hook, error: 'stop-block channel without stop-block capability' });
    } else {
      failures.push({ hook, error: `unknown channel ${channel}` });
    }
  }
  const noCard = adapter.deliver(null, { hook: 'UserPromptSubmit' });
  if (noCard.delivered !== false) failures.push({ hook: 'UserPromptSubmit', error: 'delivered an empty card' });
  return { adapter: adapter.name, failures };
}

module.exports = { runConformance, runDeliveryConformance, DELIVERY_HOOKS, BASE_CASES };

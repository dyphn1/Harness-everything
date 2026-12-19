'use strict';

const { defineAdapter } = require('./adapter');
const { normalizeToolPayload } = require('./tool-payload');
const { contextOutput, stopBlockOutput } = require('./delivery');

// Claude Code reads `hookSpecificOutput.additionalContext` on SessionStart, UserPromptSubmit and
// PostToolUse, and `{ decision: "block", reason }` on Stop (the reason is shown to the model).
const CHANNELS = Object.freeze({ SessionStart: 'context', UserPromptSubmit: 'context', PostToolUse: 'context', Stop: 'stop-block' });

module.exports = defineAdapter({
  name: 'claude-code',
  capabilities: ['post-tool-events', 'pre-tool-block', 'turn-context', 'stop-block', 'git'],
  channels: CHANNELS,
  channelFor(hook) {
    return CHANNELS[hook] || null;
  },
  normalize(payload, ctx = {}) {
    return normalizeToolPayload(payload, { ...ctx, source: 'claude-code' });
  },
  deliver(card, { hook } = {}) {
    const channel = CHANNELS[hook];
    if (!card || !channel) return { delivered: false, reason: 'no-channel', stdout: '' };
    return { delivered: true, stdout: channel === 'stop-block' ? stopBlockOutput(card) : contextOutput(hook, card) };
  },
});

'use strict';

const { defineAdapter } = require('./adapter');
const { normalizeToolPayload } = require('./tool-payload');
const { contextOutput } = require('./delivery');

// Codex: only SessionStart and UserPromptSubmit carry additionalContext to the model here (the same
// JSON shape hooks/scripts/codex-user-prompt.js already relies on). Its Stop-hook contract and
// CLAUDE_PLUGIN_ROOT handling are known gaps (P7, P8), so there is no stop-block channel and
// required gates never live here: the git floor carries them. A card made after a tool call waits
// for the next prompt instead of being written where the model would not see it.
const CHANNELS = Object.freeze({ SessionStart: 'context', UserPromptSubmit: 'context' });

module.exports = defineAdapter({
  name: 'codex',
  capabilities: ['post-tool-events', 'pre-tool-block', 'turn-context', 'git'],
  channels: CHANNELS,
  channelFor(hook) {
    return CHANNELS[hook] || null;
  },
  normalize(payload, ctx = {}) {
    return normalizeToolPayload(payload, { ...ctx, source: 'codex' });
  },
  deliver(card, { hook } = {}) {
    const channel = CHANNELS[hook];
    if (!card || !channel) return { delivered: false, reason: 'no-channel', stdout: '' };
    return { delivered: true, stdout: contextOutput(hook, card) };
  },
});

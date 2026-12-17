'use strict';

const { defineAdapter } = require('./adapter');
const { normalizeToolPayload } = require('./tool-payload');
const { notImplemented } = require('../core/errors');

module.exports = defineAdapter({
  name: 'claude-code',
  capabilities: ['post-tool-events', 'pre-tool-block', 'turn-context', 'stop-block', 'git'],
  normalize(payload, ctx = {}) {
    return normalizeToolPayload(payload, { ...ctx, source: 'claude-code' });
  },
  deliver() {
    return notImplemented('hosts.claude-code.deliver (step card via UserPromptSubmit additionalContext)', 2);
  },
});

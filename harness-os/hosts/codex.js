'use strict';

const { defineAdapter } = require('./adapter');
const { normalizeToolPayload } = require('./tool-payload');
const { notImplemented } = require('../core/errors');

// Codex: Stop-hook contract and CLAUDE_PLUGIN_ROOT handling are known gaps (P7, P8), which is why
// required gates never live here — the git floor carries them.
module.exports = defineAdapter({
  name: 'codex',
  capabilities: ['post-tool-events', 'pre-tool-block', 'turn-context', 'git'],
  normalize(payload, ctx = {}) {
    return normalizeToolPayload(payload, { ...ctx, source: 'codex' });
  },
  deliver() {
    return notImplemented('hosts.codex.deliver (step card via user-prompt hook)', 2);
  },
});

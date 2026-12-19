'use strict';

const { defineAdapter } = require('./adapter');

// The universal floor. It has no model turn to talk to: normalize yields nothing and delivery is
// always honestly false. Its enforcement lives in gates/git-floor.js.
module.exports = defineAdapter({
  name: 'git',
  capabilities: ['git'],
  channelFor() { return null; },
  normalize() { return []; },
  deliver() { return { delivered: false, reason: 'git-has-no-model-channel' }; },
});

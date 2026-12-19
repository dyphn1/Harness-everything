'use strict';

const adapters = {
  'claude-code': require('./claude-code'),
  codex: require('./codex'),
  git: require('./git'),
};

function getAdapter(name) {
  const adapter = adapters[name];
  if (!adapter) throw new Error(`no adapter for host ${name}; known: ${Object.keys(adapters).join(', ')}`);
  return adapter;
}

module.exports = { adapters, getAdapter, switch: require('./switch'), ...require('./adapter'), ...require('./conformance') };

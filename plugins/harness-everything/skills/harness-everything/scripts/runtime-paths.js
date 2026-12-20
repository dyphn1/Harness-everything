'use strict';

const fs = require('fs');
const path = require('path');
const { resolveSkillRoot } = require('./lib/skill-root');

function getHarnessRoot() {
  const location = resolveSkillRoot(__filename);
  if (location.kind !== 'source' && location.kind !== 'flat') {
    throw new Error(`Harness runtime root not found: ${location.reason || `no packaged runtime for ${location.kind}`}`);
  }
  if (!fs.existsSync(path.join(location.root, 'scripts/lib/workspace.js'))) {
    throw new Error(`Harness runtime root not found from ${location.root}`);
  }
  return location.root;
}

function requireWorkspace() {
  return require(path.join(getHarnessRoot(), 'scripts', 'lib', 'workspace.js'));
}

function requireHarnessState() {
  return require(path.join(getHarnessRoot(), 'hooks', 'scripts', 'lib', 'harness-state.js'));
}

module.exports = {
  getHarnessRoot,
  requireWorkspace,
  requireHarnessState,
};

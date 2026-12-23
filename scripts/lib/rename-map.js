'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

// The entry skill ships the map in every layout. Without it, nothing counts as renamed.
function loadRenameMap(root = ROOT) {
  for (const dir of ['skills/workflow/harness-everything', 'skills/harness-everything']) {
    const file = path.join(root, dir, 'rename-map.json');
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  }
  return { skills: {}, agents: {}, hooks: {}, coreScripts: {}, variables: {}, variablePrefixes: {} };
}

// harness:<phase>:<old name> -> harness:<phase>:<new name>, or null when the id was not renamed.
function renamedHookId(id, map) {
  const match = /^(harness:[^:]+:)(.+)$/.exec(String(id || ''));
  const names = { ...map.hooks, ...map.coreScripts };
  return match && Object.hasOwn(names, match[2]) ? match[1] + names[match[2]] : null;
}

module.exports = { loadRenameMap, renamedHookId };

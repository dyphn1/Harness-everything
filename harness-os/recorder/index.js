'use strict';

// Flight recorder (move 1, phase 0). Every run is a sequence of content-free events; the
// controller is a pure fold over them, so any run can be rewound, replayed against another SOP
// version, or frozen into a museum test.

const { spawnSync } = require('child_process');
const { makeEvent, validateEvent, KIND_FIELDS } = require('./event');
const ledger = require('./ledger');
const tree = require('./tree');
const { migrateStepFacts } = require('./migrate');
const { sha16 } = require('../core/hash');

// Runs a verification command and records a tool.check bound to the tree it ran against.
// If the command changed the tree (a formatter, a generator), the check is recorded with
// tree: null, because it no longer proves anything about the final content.
function recordCheck({ cwd, runId, command, args = [], now = () => new Date().toISOString(), source = 'git' }) {
  const before = tree.workingTreeHash(cwd);
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', shell: false });
  const after = tree.workingTreeHash(cwd);
  const ok = result.status === 0;
  const dir = ledger.ledgerDir(tree.gitDir(cwd));
  ledger.appendEvents(dir, runId, [{
    at: now(), kind: 'tool.check', source, ok, tree: before === after ? after : null, check: sha16([command, ...args].join(' ')),
  }]);
  return { ok, status: result.status, tree: before === after ? after : null };
}

module.exports = {
  makeEvent,
  validateEvent,
  KIND_FIELDS,
  ledger,
  tree,
  migrateStepFacts,
  recordCheck,
};

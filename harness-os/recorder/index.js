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
const { testCount } = require('../core/facts');

// Runs a verification command and records a tool.check bound to the tree it ran against.
// If the command changed the tree (a formatter, a generator), the check is recorded with
// tree: null, because it no longer proves anything about the final content.
//
// Only commands the verification contract classifies are recorded (decision 76, check-command-
// spoof: `hos check -- true` used to record a passing check). The runner's own summary gives the
// test count; zero tests is recorded as a failed check.
function checkAllowed(command, args = [], cwd = process.cwd()) {
  try {
    const { isVerificationCommand } = require('../../scripts/lib/verification-contract');
    return Boolean(isVerificationCommand([command, ...args].join(' '), { cwd }));
  } catch (_) {
    return false;
  }
}

function recordCheck({ cwd, runId, command, args = [], now = () => new Date().toISOString(), source = 'git', allow = checkAllowed }) {
  if (!allow(command, args, cwd)) {
    const error = new Error(`not a verification command: ${[command, ...args].join(' ')} (the verification contract does not count it, so it cannot be recorded as a check)`);
    error.code = 'HOS_NOT_A_CHECK';
    throw error;
  }
  const before = tree.workingTreeHash(cwd);
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', shell: false, maxBuffer: 64 * 1024 * 1024 });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  const after = tree.workingTreeHash(cwd);
  const tests = testCount(`${result.stdout || ''}\n${result.stderr || ''}`);
  const ok = result.status === 0 && tests !== 0;
  const dir = ledger.ledgerDir(tree.gitDir(cwd));
  ledger.appendEvents(dir, runId, [{
    at: now(), kind: 'tool.check', source, ok, tree: before === after ? after : null, check: sha16([command, ...args].join(' ')), ...(tests !== null ? { tests } : {}),
  }]);
  return { ok, status: result.status, tree: before === after ? after : null, tests };
}

module.exports = {
  makeEvent,
  validateEvent,
  KIND_FIELDS,
  ledger,
  tree,
  migrateStepFacts,
  recordCheck,
  checkAllowed,
};

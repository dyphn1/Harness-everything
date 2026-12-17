'use strict';

// Gates (floor 2: required conditions are 100%). Phase 0 ships the pre-push floor; phase 1 adds the
// CI re-verification that makes `git push --no-verify` pointless, because branch protection then
// requires a valid evidence pack for the merged tree.

const gitFloor = require('./git-floor');
const policy = require('./policy');
const { notImplemented } = require('../core/errors');

// Phase 1: CI job that re-reads the evidence pack from git notes for the PR head tree and
// re-runs (or re-verifies) the recorded checks. Must fail the build when the pack is missing.
function ciEvidenceGate(/* { cwd, headSha } */) {
  return notImplemented('gates.ciEvidenceGate (CI re-verification of evidence packs)', 1);
}

module.exports = { gitFloor, policy, ciEvidenceGate };

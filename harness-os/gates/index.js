'use strict';

// Gates (floor 2: required conditions are 100%). Phase 0 ships the pre-push floor; phase 1 adds the
// CI re-verification that makes `git push --no-verify` pointless once a human turns on block mode.

const gitFloor = require('./git-floor');
const ciEvidence = require('./ci-evidence');
const policy = require('./policy');

function ciEvidenceGate(options) {
  return ciEvidence.runCiGate(options);
}

module.exports = { gitFloor, ciEvidence, policy, ciEvidenceGate };

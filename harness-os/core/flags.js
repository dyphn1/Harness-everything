'use strict';

// Every Harness OS behaviour that could touch a user's session is off by default. The existing
// runtime (hooks/, skills/) keeps working unchanged until a wave passes its shadow-mode bar and a
// human flips the flag. Flags are read from the environment only, never from a model.

const FLAGS = Object.freeze({
  RECORDER: 'HARNESS_OS_RECORDER',   // phase 0: host adapters append flight-recorder events
  GIT_FLOOR: 'HARNESS_OS_GIT_FLOOR', // phase 0: "report" turns an installed pre-push check into report-only
  SHADOW: 'HARNESS_OS_SHADOW',       // waves 1-4: compute decisions next to the old system, act on none
  RUNTIME: 'HARNESS_OS_RUNTIME',     // phase 2: off | shadow | advise | enforce (runtime/index.js)
  PROFILE: 'HARNESS_OS_PROFILE',     // phase 3: force strong | standard | light cards (runtime/index.js)
});

function isEnabled(flag, env = process.env) {
  const name = FLAGS[flag] || flag;
  return env[name] === '1' || env[name] === 'true';
}

// The pre-push check only runs where someone installed it, so once installed it blocks by default
// (floor 2: required gates are 100%). Report mode exists for the phase-0 shadow fortnight.
function gitFloorMode(env = process.env) {
  return env[FLAGS.GIT_FLOOR] === 'report' ? 'report' : 'block';
}

module.exports = { FLAGS, isEnabled, gitFloorMode };

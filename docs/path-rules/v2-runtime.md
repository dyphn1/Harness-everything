---
name: harness-v2-runtime
description: Rules for editing the v2 runtime (v2/ lib, hooks, tests).
globs:
  - "v2/**"
---
- v2 is opt-in and must leave v1 behaviour unchanged.
- Facts are written by tools (witness, observation log), never declared by the model.
- A behaviour change ships with a test that drives the real hook adapter or CLI at least once, not only hand-written state.
- Run `node --test v2/test/*.test.js` and `node ci/repo-v2-suite-behavior.test.js` for v2 changes; repo experiences must keep the replay corpus precision gate green.

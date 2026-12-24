---
id: DIST-003
status: accepted
---

# DIST-003 — OpenCode support is V2 only

> Retrospective record of a decision that already shipped (2026-11-24). The owner accepted it on 2026-12-24.

## Decision

- Harness supports the V2 plugin interface of OpenCode. OpenCode 1.x is unsupported.
- No V1 entry point, event fallback or compatibility mode may be added. Bringing V1 back needs a new decision by the owner.
- Old V1 evidence is kept as history and never supports a claim about V2.
- Tested versions are listed one by one. No minimum patch version is claimed.

## Why

OpenCode changed its plugin interface. Supporting both meant two event shapes and two sets of tests. As long as tests and documents still required V1, a later agent could correctly add it back, so code, tests and documents changed together ([#453](https://github.com/dyphn1/Harness-everything/issues/453)).

## Rejected alternatives

- **Remove only the entry point.** The remaining tests would have asked for it again.
- **Rewrite the shared core.** V2 uses the same internal logic, so it stayed and became private.

## Evidence

- Current claims: [platform-capabilities.md](../hosts/platform-capabilities.md), [opencode.md](../hosts/opencode.md).
- Tests: [hosts-opencode-entrypoint-behavior.test.js](../../ci/hosts-opencode-entrypoint-behavior.test.js), [hosts-opencode-event-shapes-behavior.test.js](../../ci/hosts-opencode-event-shapes-behavior.test.js).

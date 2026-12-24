---
id: DIST-002
status: proposed
---

# DIST-002 — One source, and host packages are generated

> Retrospective record of a decision that already shipped (2026-12-20).

## Decision

- Skills and hooks are edited in one place. The package for each host is generated from it.
- Git tracks only the manifests, the hook registrations and three protected scripts of the host package. The rest is built with `npm run plugin:sync`.
- The finished package is published to the `host-plugin` branch at release. The Codex marketplace installs from there.
- A package must work without the rest of the repository.

## Why

Hosts need a complete package, so copies of the source were committed. An inventory found 520 redundant copies. They filled diffs and search results, could drift from the source, and could make an agent read the same text twice ([#706](https://github.com/dyphn1/Harness-everything/issues/706)).

## Rejected alternatives

- **Keep the copies and check them for drift.** The check worked, but the noise stayed.
- **Point hosts at the source tree.** Some imports are rewritten for the package, so the source does not run in its place.

## Consequences

- After cloning or merging, run `npm run plugin:sync` before testing the package.
- Generated files must never be added with `git add -f`.
- The effect on token use has not been measured.

## Evidence

- Process: [openai-plugin.md](../hosts/openai-plugin.md), [RELEASING.md](../../RELEASING.md).
- Tests: [host-distribution-tracked-boundary.test.js](../../ci/host-distribution-tracked-boundary.test.js), [host-distribution-parity.test.js](../../ci/host-distribution-parity.test.js), [hosts-plugin-sync-behavior.test.js](../../ci/hosts-plugin-sync-behavior.test.js).

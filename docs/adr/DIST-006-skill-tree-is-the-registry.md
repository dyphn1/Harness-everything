---
id: DIST-006
status: accepted
---

# DIST-006 — The skill folder tree is the registry

> Retrospective record of a decision that already shipped (2026-12-05). The owner accepted it on 2026-12-24.

## Decision

- Skills live in `skills/<family>/<id>/`, in eight families. A skill that is in this reviewed tree is registered; no second list exists.
- A skill is added or removed as one change: its folder, its routing evaluation and any rows it owns in `providers.json`. The tree is validated before packages are generated. Removing something the core requires is rejected.
- The core skill, `harness-everything`, lists shared scripts in `providers.json`. The core defines which slots exist and who may fill them.
- A packaged skill or reference loaded for a step is recorded with its place, release and content hash. If that file is replaced or removed, the credit is void, and a file with the same name elsewhere does not count. A binding that names a file in the workspace is checked by its path only.
- Installed skills stay flat on every host. Each published skill must work when it is copied alone.

## Why

The list of published skills was maintained in several places, and a skill was found by its path alone. The owner wanted folders by topic, one required entry point, and a simple way to add and remove skills ([#590](https://github.com/dyphn1/Harness-everything/issues/590)).

## Rejected alternatives

- **Keep the old layout and translate names to paths.** The owner judged that this would create more problems, so the new layout became the source of truth at once.
- **Wait for the general registry of [#320](https://github.com/dyphn1/Harness-everything/issues/320).** The layout did not need it.
- **Fall back to another copy when a skill is missing.** The agent might then follow an old or foreign text.

## Limits

- Independent versions, automatic replacement and a general registry are not decided; [#590](https://github.com/dyphn1/Harness-everything/issues/590) is still open.

## Evidence

- Registry of shared scripts: [providers.json](../../skills/workflow/harness-everything/providers.json).
- Tests: [skills-inventory-consistency.test.js](../../ci/skills-inventory-consistency.test.js), [skills-provider-admission-packaging.test.js](../../ci/skills-provider-admission-packaging.test.js), [routing-bundled-binding-packaging.test.js](../../ci/routing-bundled-binding-packaging.test.js), [routing-binding-upgrade-behavior.test.js](../../ci/routing-binding-upgrade-behavior.test.js), [skills-core-standalone-packaging.test.js](../../ci/skills-core-standalone-packaging.test.js).

---
id: DIST-005
status: accepted
---

# DIST-005 — A rename keeps the old name working

> Retrospective record of a decision that already shipped (2026-12-23). The owner accepted it on 2026-12-24.

## Decision

- V1 and V2 share one naming table. A name is a noun followed by an action, such as `claim-verify`. Names that everyone knows, such as `tdd`, stay.
- A renamed skill keeps its old name as an `alias`, and the router still finds it.
- `harness doctor` reports old names and changes nothing. `plugin-sync` and the installer do the upgrade.
- Historical records keep the names they were written with.

## Why

Names had followed several grammars, and some used model names or metaphors that said nothing about the purpose ([#480](https://github.com/dyphn1/Harness-everything/issues/480)). Installed users have settings, hooks and habits that depend on the old names, so a plain rename would have broken them silently.

## Rejected alternatives

- **Leave existing names and apply the rule to new ones only.** Two naming systems would remain, and V2 would inherit both.
- **Rename without an alias.** Rules and settings that name a skill would stop matching without an error.
- **Let `doctor` repair what it finds.** A command that checks should not change a user's files.

## Limits

- An alias helps Harness find a skill. It does not make a host accept the old name as a typed command.
- An upgrade on a real Windows machine has not been tested.
- The effect on how often a skill is chosen has not been measured with a real model.

## Evidence

- Rules: [naming-table.md](../skills/naming-table.md), [naming-rollout-plan.md](../skills/naming-rollout-plan.md).
- Tests: [skills-alias-behavior.test.js](../../ci/skills-alias-behavior.test.js), [repo-rename-map-consistency.test.js](../../ci/repo-rename-map-consistency.test.js), [hosts-rename-upgrade-behavior.test.js](../../ci/hosts-rename-upgrade-behavior.test.js).

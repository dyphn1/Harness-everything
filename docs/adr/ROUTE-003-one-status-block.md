---
id: ROUTE-003
status: accepted
---

# ROUTE-003 — One Status block for every workflow

> Retrospective record of a decision that already shipped (2026-09-21). The owner accepted it on 2026-12-24.

## Decision

- All non-trivial work reports progress in one format, **Harness Status**: `Current`, `Read / Evidence`, `Next`, and `Risk / Blocked` when it applies.
- It appears before the work starts, after a major phase, when the direction changes, at phase boundaries of long work, and before the end.
- It is a `MUST` without a lock ([GATE-002](GATE-002-contract-strength.md)).
- Skills do not invent their own progress format. The hidden turn label is a separate record for machines.

## Why

Progress reporting was only advice, so agents left it out, and each workflow looked different. The user could not tell what was being done, on what evidence, and what came next ([#215](https://github.com/dyphn1/Harness-everything/issues/215)).

## Rejected alternatives

- **A template per skill.** The reader would have to learn each one.
- **A TODO list as the main record.** This reason was written down later, as an observation by the author: a list must be kept up to date and goes stale, while a Status block stays true for its moment ([state-loop](../state-loop/README.md)).

## Limits

- Codex shows the block on almost every reply ([#672](https://github.com/dyphn1/Harness-everything/issues/672)).
- Counting blocks does not count phases.

## Evidence

- Contract: [workflow-runtime.md](../routing-workflow/workflow-runtime.md), [state-loop](../state-loop/README.md).
- Test: [invariant-routing.test.js](../../ci/invariant-routing.test.js).

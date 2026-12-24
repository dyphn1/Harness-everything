---
id: DOCS-004
status: accepted
---

# DOCS-004 — `doc-change` step type

## Decision

- `doc-change` is an explicit documentation-edit step type.
- It has no implicit TDD binding. Step types are declared in a registry, not inferred.

## Context

| Issue | Subject |
| --- | --- |
| [#326](https://github.com/dyphn1/Harness-everything/issues/326) | Extract step-type registry and add doc-change step (split from #320 for #325) |
| [#328](https://github.com/dyphn1/Harness-everything/issues/328) | Declarative step-type registry with declared-only doc-change (#326) |

## Why

Work on documents had no step type of its own. It was planned as `behavior-change` and so had to load the testing skill, which does not fit an edit without testable logic ([#326](https://github.com/dyphn1/Harness-everything/issues/326)).

## Rejected alternatives

- **Let the router add the step from keywords.** The owner chose explicit declaration, as a small experiment before any general router change.
- **One step for work that changes documents and code.** Two steps keep the checks of each kind apart; one verification step may cover both.
- **Forbid TDD in this step.** An author may still bind it on purpose.

## Evidence

- Implementation: [step-types.json](../../hooks/scripts/lib/step-types.json) (`"id": "doc-change"`), [workflow-obligations.js](../../hooks/scripts/lib/workflow-obligations.js).
- Test: [routing-step-type-registry-behavior.test.js](../../ci/routing-step-type-registry-behavior.test.js).

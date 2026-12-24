---
id: ROUTE-002
status: accepted
---

# ROUTE-002 — The active step loads its skills, keywords do not

> Retrospective record of a decision that already shipped (2026-10-13). The owner accepted it on 2026-12-24.

## Decision

- The router chooses a tier and a workflow. It does not hand out documents.
- Each step declares the skills and references it needs, as required or optional. They load when that step becomes active.
- A required one must be loaded and followed before the step passes. One that cannot be found stays visible as unresolved and does not lock anything.
- Keywords are a signal for planning the steps. They never select a document.

## Why

Before this, a matched keyword or a chosen workflow pushed skills and guides into the context, and every suggested skill had to be read before it could be skipped. A request to review a pull request "without testing" still received the testing skill and about twenty guides ([#297](https://github.com/dyphn1/Harness-everything/issues/297)).

## Rejected alternatives

- **Improve the keyword filter.** Several fixes had already gone into deciding when not to push. A step that needs nothing declares nothing.
- **Make every skill optional.** Earlier, suggestions that were only advice were ignored. The duty to read moved to the active step; it did not disappear.

## Consequences

- Safety rules belong to the workflow and do not depend on a skill being loaded.
- The result depends on good steps. In the sessions examined, plans were left empty ([#665](https://github.com/dyphn1/Harness-everything/issues/665)) and the skill that fits was rarely picked ([#687](https://github.com/dyphn1/Harness-everything/issues/687)).
- A saving in tokens is not claimed here; that needs paired evidence ([EVID-002](EVID-002-evidence-layers.md)).

## Evidence

- Contract: [workflow-runtime.md](../routing-workflow/workflow-runtime.md), [step-types.json](../../hooks/scripts/lib/step-types.json).
- Tests: [routing-binding-resolution-behavior.test.js](../../ci/routing-binding-resolution-behavior.test.js), [routing-workflow-obligations-behavior.test.js](../../ci/routing-workflow-obligations-behavior.test.js).

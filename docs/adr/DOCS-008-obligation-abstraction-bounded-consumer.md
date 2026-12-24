---
id: DOCS-008
status: accepted
---

# DOCS-008 — #320 obligation abstraction as a bounded doc consumer

## Decision

- In the previous release, the doc workflow reconciliation consumed the workflow obligation abstraction in a bounded way: the documentation path only, under the [DOCS-006](DOCS-006-reconciliation-pilot.md) gate. That E1 reconciliation pilot has since been retired ([#553](https://github.com/dyphn1/Harness-everything/issues/553); see the historical note in [DOCS-006](DOCS-006-reconciliation-pilot.md)).
- Broad promotion of the abstraction to generic workflow use is not approved. It is gated on the Phase 3c H1–H4 paired-task evidence and owner sign-off.

## Context

| Issue | Subject |
| --- | --- |
| [#320](https://github.com/dyphn1/Harness-everything/issues/320) | Compile workflow/skill metadata into a dynamic decision graph |

- Phase 3c is planned, not shipped: [document-lifecycle.md § Phase 3c](../doc-governance/document-lifecycle.md#phase-3c--architecture-promotion-gate-for-320-planned-not-shipped).

## Why

The owner chose a small experiment with documents, to test the reusable parts before approving a wider migration ([#320](https://github.com/dyphn1/Harness-everything/issues/320)).

## Rejected alternatives

- **Build the general registry and graph first.** The owner deferred it until the small experiment has evidence that was reviewed independently.
- **Build a second router for documents.** Documents use the existing workflow ([#325](https://github.com/dyphn1/Harness-everything/issues/325)).
- **Treat green tests as enough to promote it.** Tests show that the mechanism works, not that real tasks improve.

## Evidence

- Historical implementation at the retired pilot's recorded revision: [doc-reconciliation-core.js](https://github.com/dyphn1/Harness-everything/blob/fa73c41aa6a611ff1f7eea573c80e87d23f756fe/hooks/scripts/lib/doc-reconciliation-core.js) and [doc-obligations.js](https://github.com/dyphn1/Harness-everything/blob/fa73c41aa6a611ff1f7eea573c80e87d23f756fe/skills/workflow/harness-everything/scripts/doc-obligations.js) (the obligation table consumed by the doc path). The current editorial checker and obligation tools are owned by `spec-write`; the E1 reconciliation consumer and its credit path were retired under #553.
- Consumer tests (exercise `doc-reconciliation-core.js` consuming `deriveDocObligations`): [mechanism-325-3b-s2a-core.test.js](https://github.com/dyphn1/Harness-everything/blob/fa73c41aa6a611ff1f7eea573c80e87d23f756fe/ci/mechanism-325-3b-s2a-core.test.js), [mechanism-325-3b-s2b-wiring.test.js](https://github.com/dyphn1/Harness-everything/blob/fa73c41aa6a611ff1f7eea573c80e87d23f756fe/ci/mechanism-325-3b-s2b-wiring.test.js).
- Fail-closed controls (not evidence of the consumer): [docs-reconciliation-controls-behavior.test.js](../../ci/docs-reconciliation-controls-behavior.test.js), [docs-reconciliation-index-consistency.test.js](../../ci/docs-reconciliation-index-consistency.test.js), [hosts-opencode-workflow-stop-behavior.test.js](../../ci/hosts-opencode-workflow-stop-behavior.test.js).

## Open gates

- #320 OPEN. Its own promotion gate is unmet: H1–H4 paired-task evidence has not been collected.
- Historical pilot gate (#341 E1) was retired under #553; see DOCS-006 for its recorded design and evidence.

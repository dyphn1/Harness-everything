---
id: ROUTE-004
status: proposed
---

# ROUTE-004 — Lessons arrive at the action, and drafts stay local until approved

> Retrospective record of a decision that already shipped (2026-11-21).

## Decision

- A lesson from the error ledger is shown when an agent is about to do, or has just failed at, the thing it describes. Claude Code, Codex and OpenCode share one matcher.
- Failures and draft lessons are first kept in a private store on the machine. A draft lesson works there at once.
- Moving a local draft into the ledger of the repository needs approval by the owner, item by item.
- Only the text of a lesson is shown. Counts of past failures are never put into the context and trigger nothing.

```mermaid
flowchart LR
  F["Failure"] --> L["Private local store"]
  L -->|"owner approves"| R["Repository ledger"]
  L --> M["Matcher"]
  R --> M
  M --> A["Lesson shown at the<br/>matching action or failure"]
```

## Why

This records the design that replaced [ROUTE-001](ROUTE-001-error-lesson-delivery.md), where someone had to type a marker to receive a lesson. A lesson is needed at the moment of the mistake, and by then nobody remembers to ask for it. Before the local store, an error had no effect until it was written into the ledger ([#496](https://github.com/dyphn1/Harness-everything/issues/496)).

## Rejected alternatives

- **A failure counter with forced reflection**; see [GATE-001](GATE-001-remind-not-lock.md).
- **Automatic promotion into the ledger.** The ledger is public and shared, so a person decides.

## Limits

- Most ledger records have no matching rule and cannot fire ([#690](https://github.com/dyphn1/Harness-everything/issues/690)).
- Codex does not report the outcome of shell commands clearly enough to record failures ([#538](https://github.com/dyphn1/Harness-everything/issues/538)).
- Showing a lesson does not prove that it was used.

## Evidence

- Live delivery was observed on Claude Code, Codex and OpenCode; the runs are listed in [#394](https://github.com/dyphn1/Harness-everything/issues/394).
- Tests: [experience-match-behavior.test.js](../../ci/experience-match-behavior.test.js), [experience-store-behavior.test.js](../../ci/experience-store-behavior.test.js), [experience-store-redaction-security.test.js](../../ci/experience-store-redaction-security.test.js).

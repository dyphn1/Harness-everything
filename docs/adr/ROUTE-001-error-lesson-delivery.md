---
id: ROUTE-001
status: superseded
---

# ROUTE-001 — Error lesson delivery into active-step context

> **Superseded by an owner decision, not by another ADR.** On 2026-11-21 the owner replaced this design in [#394](https://github.com/dyphn1/Harness-everything/issues/394#issuecomment-7062351415). This design was never built. The [full record](https://github.com/dyphn1/Harness-everything/blob/3b8f1a4c4ff80578ae14bfca85fca703aa95f7bf/docs/adr/ROUTE-001-error-lesson-delivery.md), with its reading list, stays in Git.

## Decision

- Deliver one ledger lesson, `E-0002` (reports without a final `STATUS:` line), when the prompt contained the literal marker `report-status:E-0002`.
- Use the existing `UserPromptSubmit` context on Claude Code and Codex. Add no second router.
- The hook carries context and never decides: no counter, no lock, no forced reflection.

## Why it was replaced

- For managed reports, a report writer now adds and checks the final line ([#462](https://github.com/dyphn1/Harness-everything/pull/462)). Reports written by hand are not covered, and rejected raw outputs are still being observed.
- Lessons are matched to the action or failure at hand, on Claude Code, Codex and OpenCode, instead of to a marker someone must remember to type.
- The Rule-of-3 breaker that this design worked around was retired ([#494](https://github.com/dyphn1/Harness-everything/pull/494)).

## What still applies

- A hook that delivers a lesson stays a context carrier. It does not block, count or force a report.
- The ledger record is the content authority. The index only locates it.
- A report **file** ends with its `STATUS:` line and carries no hidden label; the turn's final message ends with the label ([routing.md](../routing-workflow/routing.md#turn-label-line)).
- Delivered, considered and used are separate observations. Delivery proves neither that a lesson was used nor that behavior improved; that needs paired evidence.

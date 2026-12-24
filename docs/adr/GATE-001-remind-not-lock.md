---
id: GATE-001
status: accepted
---

# GATE-001 — Harness reminds, it does not lock

> Retrospective record of a decision that already shipped (2026-09-20, extended 2026-11-21). The owner accepted it on 2026-12-24.

## Decision

- Workflow state, planning numbers and missing evidence never stop an agent. Harness reminds instead.
- Limits on iterations, revisions, replans and workers are planning hints. No counter blocks a tool call or needs a reset command.
- No count of failures forces a reflection. The agent decides when to reassess, from the first failure on.
- Permission and safety boundaries are separate and stay; see [GATE-003](GATE-003-host-decides-permission.md).
- One bounded exception exists at the Stop step. Antigravity, and Codex in its opt-in compact profile, may keep a turn open once to ask for missing evidence. A turn that is already a continuation is not held again.

## Why

Hard limits shipped in [#133](https://github.com/dyphn1/Harness-everything/issues/133) on 2026-09-18 and were removed two days later. Each limit needed a classifier, then exceptions, shared state, a lock, recovery of stale locks and a reset command. That chain caused more defects than the behavior it was meant to prevent, and one unknown tool name could trap a session ([#190](https://github.com/dyphn1/Harness-everything/issues/190)).

The three-failure breaker survived that change. It was retired on 2026-11-21, when the owner chose error handling as its replacement ([#394](https://github.com/dyphn1/Harness-everything/issues/394), [#494](https://github.com/dyphn1/Harness-everything/pull/494)).

## Rejected alternatives

- **A more correct lock**, with leases, heartbeats or idempotent events. It keeps the same chain. [#190](https://github.com/dyphn1/Harness-everything/issues/190) rules it out by name.
- **Keep the breaker only.** A count cannot tell whether a problem is being solved.

## Consequences

- An agent can ignore a reminder. Skipped steps show up as missing evidence, not as a stopped session.
- A new rule that would need a lock, a lease or a counter to observe becomes a reminder.

## Evidence

- Inventory: [enforcement-locks.md](../hooks-safety/enforcement-locks.md).
- Tests: [hooks-rule-of-3-retirement-behavior.test.js](../../ci/hooks-rule-of-3-retirement-behavior.test.js), [hooks-workflow-stop-gate-behavior.test.js](../../ci/hooks-workflow-stop-gate-behavior.test.js), [hosts-antigravity-stop-gate-behavior.test.js](../../ci/hosts-antigravity-stop-gate-behavior.test.js).

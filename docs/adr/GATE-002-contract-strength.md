---
id: GATE-002
status: accepted
---

# GATE-002 — How strong a rule is does not depend on what can enforce it

> Retrospective record of a decision that already shipped (2026-09-21). The owner accepted it on 2026-12-24.

## Decision

- Every rule is a `MUST`, a `SHOULD` or a `MAY`. [philosophy.md](../overview/philosophy.md#contract-strength-must--should--may) holds the only definition.
- Three things are kept apart: the strength of the rule, how a host observes it, and whether anything blocks.
- A `MUST` stays a `MUST` on a host that can only remind, or only show instructions.
- Words such as "recommend" or "advisory" do not weaken a `MUST`.

## Why

[GATE-001](GATE-001-remind-not-lock.md) removed the locks. Without them, important rules written as advice were skipped again and again. The text had to carry the strength that the locks no longer did ([#217](https://github.com/dyphn1/Harness-everything/issues/217)).

## Rejected alternatives

- **Make every recommendation mandatory.** Real options would look like obligations, and the word would lose its meaning.
- **Tie strength to enforcement.** The same rule would then be optional on one host and mandatory on another.

## Consequences

- Skills written earlier conflicted with this and were settled one by one, for example [#273](https://github.com/dyphn1/Harness-everything/issues/273) and [#275](https://github.com/dyphn1/Harness-everything/issues/275).
- Claims about a host must state strength and enforcement separately.

## Evidence

- Tests: [prompt-contract-regressions.test.js](../../ci/prompt-contract-regressions.test.js), [invariant-routing.test.js](../../ci/invariant-routing.test.js).

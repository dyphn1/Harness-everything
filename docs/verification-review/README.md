# Verification and Review

Work is done when it meets a target that can be checked again: a file in a known state, or a behavior someone can observe. One lucky pass is not enough.

Each role checks what it can see. A worker runs the tests for its own change; the coordinator runs the full suites. A reviewer on a different model may catch what the author's model overlooks; see the [sources on self-review](../overview/sources.md#evidence-and-review).

## How it works today

| Document | Read it for |
| --- | --- |
| [VERIFICATION.md](../../VERIFICATION.md) | How to check each claim, by evidence layer |
| [EVID-001](../adr/EVID-001-local-gate-evidence.md) | What a local gate run proves |
| [contract-integrity.md](contract-integrity.md), [ADAPTERS.md](../../contract-integrity/ADAPTERS.md) | Scoring how well tests protect a contract |
| [verifier-boundaries.md](verifier-boundaries.md), [security-audit.md](security-audit.md) | Path limits, exact command evidence, and their threats |
| [definition-of-done.md](../../references/definition-of-done.md) | Checklist before a task is closed |

- Evidence has layers: package, mechanism, live host and behavior. A pass in one layer says nothing about the next.
- A review finding names the rule it violates and gives a witness.
- One person working alone may accept their own work on objective evidence only where the contract allows it and no independent review is available, and must say so. Missing mandatory evidence stays unresolved ([#439](https://github.com/dyphn1/Harness-everything/issues/439)). Work shared between agents, and a workflow that asks for a cold verifier, still need an independent review.

## Known limits

- **Accepted:** Where a rule asks for an independent reviewer, it does not ask for a different model.
- **Accepted:** Hosts record evidence in different ways, so a check passed on one host does not carry over to another.

What was tried before is in [history.md](history.md).

## Open work

| Issue | Subject |
| --- | --- |
| [#538](https://github.com/dyphn1/Harness-everything/issues/538) | discussion(verification): cross-host evidence and handoff convergence before fallback implementation |
| [#329](https://github.com/dyphn1/Harness-everything/issues/329) | feat(review): evidence-driven independent code review with real-PR dogfooding |

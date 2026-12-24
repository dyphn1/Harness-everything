---
id: EVID-002
status: accepted
---

# EVID-002 — Each kind of claim needs its own kind of evidence

> Retrospective record of a decision that already shipped (2026-08-31, extended 2026-09-17). The owner accepted it on 2026-12-24.

## Decision

| Claim | Evidence it needs |
| --- | --- |
| The package contains it | Package test |
| The mechanism keeps its contract | Repeatable mechanism test |
| A real host loaded and ran it | Preserved session from that host |
| Agents behave better because of it | Paired runs, with and without it |

- A pass in one layer says nothing about the next one.
- In a paired run the task, model, settings and grading are the same in both arms, and the treatment must be shown to have loaded.
- A broken tool, a denied permission or a missing trace is reported as inconclusive, never as a behavior failure.
- Unclear and negative results are kept.

## Why

The first A/B results could not support any claim. Harness was installed in the control runs too, and no record named the skill that had been active ([#21](https://github.com/dyphn1/Harness-everything/issues/21)). Separately, a plugin that looked correct in its package was never loaded by the host ([#127](https://github.com/dyphn1/Harness-everything/issues/127)).

## Rejected alternatives

- **Count passing cases across all runs.** It mixes the skill, the plugin, the tools and the model.
- **Aim for a fixed number of cases.** [#71](https://github.com/dyphn1/Harness-everything/issues/71) asks first which decision the numbers should support.

## Limits

- Few paired results exist, and [#71](https://github.com/dyphn1/Harness-everything/issues/71) is still open.
- The owner now wants a monthly comparison of real work as the main signal. The [runbook](../evaluation/monthly-comparison.md) exists, and the first comparison has not been made yet.

## Evidence

- Rules: [VERIFICATION.md](../../VERIFICATION.md), [BENCHMARK_SOP.md](../../BENCHMARK_SOP.md). Local gates: [EVID-001](EVID-001-local-gate-evidence.md).
- Test: [eval-paired-benchmark-behavior.test.js](../../ci/eval-paired-benchmark-behavior.test.js).

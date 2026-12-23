---
name: failure-diagnose
description: "Diagnose a failure, flaky test, or unexplained behavior by reproducing it, isolating the cause, and confirming the root cause with evidence. USE FOR: \"debug why this test is flaky\", \"diagnose why the nightly job times out\", \"find the root cause of this crash\". DO NOT USE FOR: \"writing a known fix test-first\" (tdd), \"reassessing stalled work with no failure\" (approach-reassess), \"brainstorming ideas\"."
license: Apache-2.0
metadata:
  alias: diagnose
  author: Miya Daniel
  version: 1.11.0
---

# Diagnose

**ROUTER:** Reproduce before theorising. A cause counts only once a repro command shows it.

## Skill Contract

| Component | Specification |
| :--- | :--- |
| **Trigger / Input** | A failure or unexplained behavior whose cause is unknown. |
| **Expected Output** | Repro command, root-cause statement with evidence, verification result. |
| **State Mutations** | None by default; temporary probes are removed. |
| **Enforcement Gate** | Informational; the caller's verification judges the evidence. |

## Loop

1. **Reproduce.** Smallest command that shows the failure. For flaky cases, record pass/fail counts over repeated runs.
2. **Isolate.** Change one factor at a time until one flips the result.
3. **Hypothesise.** State one cause and the result that would disprove it.
4. **Confirm.** A control change removes the symptom and the disproving result is absent.
5. **Hand off.** A code fix goes to `tdd` (failing test first); proof of the fix goes to `change-verify`.

When probes stop giving new evidence, or the problem's boundary is unknown, invoke `approach-reassess`. The agent chooses; no count forces it.

Deep dive: `<this-skill-dir>/references/diagnosis-detail.md`

## USE FOR:
- Failing or flaky tests with an unknown cause
- Non-code failures (CI jobs, scripts) that need a root cause
- Unexplained behavior that needs reproduction before any change

## DO NOT USE FOR:
- A known fix written test-first (`tdd`)
- Stalled work with no concrete failure (`approach-reassess`)
- Ideation or brainstorming

---
name: plan-implement
description: "Execute an already-approved plan in working end-to-end slices, one dependency-ordered slice at a time, verifying each before advancing. USE FOR: \"implement this approved plan one working slice at a time\", \"execute these approved tickets in dependency order and verify each slice\". DO NOT USE FOR: \"tracking a multi-file refactor as todos\" (todo-track), \"fixing one typo\", \"turning an approved spec into tickets\" (ticket-split)."
license: Apache-2.0
metadata:
  alias: implement-plan
  author: Miya Daniel
  version: 1.15.0
---

# Plan Implement

**ROUTER:** Build the smallest working path first. A slice is done only when its verification has run.

## Skill Contract

| Component | Specification |
| :--- | :--- |
| **Trigger / Input** | An approved plan or approved tickets. |
| **Expected Output** | A connected end-to-end path, a baseline, and each slice verified in order. |
| **State Mutations** | Code and test changes inside the approved scope. |
| **Enforcement Gate** | Informational; the caller's verification judges the evidence. |

## Loop

1. **Start.** Take the approved `ticket-split` output or another approved plan as the source; do not re-scope it.
2. **Thread the path.** Connect the smallest end-to-end version and record a baseline on it.
3. **Slice.** Implement one slice at a time in dependency order; start a slice only after its dependencies pass.
4. **Prove.** Use `tdd` for behavior changes and `change-verify` for proof before advancing.
5. **Recover.** If progress stalls with no new evidence, invoke `approach-reassess`.
6. **Track.** Use `todo-track` for milestones; `fable-mode` when staged orchestration applies.

Deep dive: `<this-skill-dir>/references/slice-detail.md`

## USE FOR:
- An approved plan or approved tickets to execute slice by slice
- Dependency-ordered delivery where each slice needs its own verification

## DO NOT USE FOR:
- Tracking a multi-file refactor as todos (`todo-track`)
- A one-line change with no slices
- Turning an approved spec into tickets (`ticket-split`)

---
description: Reference design for iterative-single step signals — which step signals a script observes, which the model answers as a closed choice, and how the two are cross-checked for System One / Harness² training data.
---

# iterative-single step signals (reference, #687)

Status: **reference branch for discussion.** Scope is the `iterative-single` workflow only. Router, gates, turn label and the other strategies are unchanged.

## Why

#687 found that a labelled workflow is often not followed and that the signals left behind are filled in by the model as free text. Free text is hard to train on and cannot be checked. The direction here:

- A signal does not need an explanation, but it must exist.
- Whatever a hook can see is **observed by a script**; the model fills none of it.
- Whatever a hook cannot see becomes a **closed choice** (multiple choice instead of fill-in).
- The two are **cross-checked**; disagreement marks the step `suspect` so training can drop or down-weight it.
- Signals are data. They never block a tool, a step disposition or Stop.

Skipping a step is treated like deviating from an SOP: the step may not fit the situation. It does not mean the SOP is unnecessary, so a skip must say which kind of deviation it was.

## Flow

```mermaid
flowchart LR
  T["Tool call (PostToolUse)"] --> H["observation-hook.js"]
  H --> F["step-facts.jsonl<br/>(session dir, content-free)"]
  M["Model: step disposition<br/>pass | blocked | skipped + choice"] --> C["workflow-disposition.js step"]
  C --> S["lib/step-signals.js<br/>window = activatedAt..disposition"]
  F --> S
  S --> R["step.signals<br/>observed · choice · consistency · suspect"]
  R --> X["workflowSignalSummary()<br/>one row per step, reached or not"]
  X -.-> TR["System One / Harness² training"]
```

## Signal sources

| Signal | Source | Stored as |
|---|---|---|
| Files written (count, hashed keys) | Edit / Write / apply_patch, success only | `write` fact |
| Verification check ran, passed or failed | shell command the verification contract recognises | `check` fact |
| Commit made | shell segment `git … commit` | `commit` fact |
| Skill actually loaded | `Skill` tool, or `Read` of a `SKILL.md` | `skill` fact |
| Other non-read-only shell work | any other mutating shell command | `shell` fact |
| When a step became active / resolved | controller stamps `activatedAt`, `updatedAt` | step fields |
| Step type | already a closed choice (`step-types.json`) | unchanged |
| **Why a step was skipped** | **model, closed choice** | `skipReason` |

Facts carry no paths, commands, output or messages. Controller calls (`workflow-disposition.js`) are bookkeeping and are not facts. The ledger is capped at 2 MiB per session.

## The one choice: `skipped`

`step --disposition skipped --skip-reason <reason>` — `--evidence` is optional.

| Choice | Meaning | Cross-check |
|---|---|---|
| `step-insufficient` | The step as written does not fit; something else was done instead | flag if no alternative action (write, check, commit, shell) in the step window |
| `not-applicable` | Nothing to act on in this task | flag if the step type's own work happened in its window |
| `covered-by-other-step` | Another step already produced this step's result | flag if the step type's own work never happened in the run |
| `task-too-small` | Too small for this step to change the result | flag if the step's own work happened, or the run wrote more than 3 files (heuristic) |

Rules:

- No default and no free-text `other`.
- `verification` steps cannot be skipped (same as the existing rule that the verify obligation cannot be escaped). They can still be `blocked`.
- Only `iterative-single` accepts `skipped`; other strategies keep `pass | blocked`.
- A skipped step resolves like a pass for progress, and stays visible in the aggregate evidence, e.g. `req-doc(skipped:not-applicable)`.

## Cross-checks on `pass`

| Step type | Flag | When |
|---|---|---|
| `behavior-change`, `doc-change` | `pass-without-writes` | no file written in the step window |
| `behavior-change` | `behavior-change-without-check` | no check ran in the step window |
| `commit` | `pass-without-commit` | no successful commit in the step window |
| `review` | `review-with-writes` | files written while reviewing (weak signal) |
| `verification` | `verification-pass-without-fresh-check` | no check after the last write of the run |
| `verification` | `verification-pass-after-failed-check` | the newest check after the last write failed |
| any | `binding-loaded-not-observed:<id>` | binding recorded `loaded`, but no load of that skill was seen in the run |

`consistency` is `consistent`, `suspect` or `unobserved`. **`unobserved` means no ledger exists** (host did not run the hook). Training must read it as unknown, never as consistent.

## What a script cannot observe

These stay with the model, or stay unmeasured:

- **Why** a step was skipped → the closed choice above.
- Whether a loaded skill was **followed**, not just loaded. Only the load is observed.
- What a review covered and what it found. `review` skips are not cross-checked.
- Whether the change meets the step's acceptance text. Checks show a command passed, not that it tests the right thing.
- Whether `task-too-small` is true. The 3-file threshold is a heuristic flag only.

## Bias controls for the choice

| Risk | Control in this branch | Still open |
|---|---|---|
| Always picking the first or safest option | No default; every option has a cross-check that can disagree | Rotate option order, compare choice distribution by position |
| Overusing an escape option | No `other`; verification cannot be skipped | Per-option rates in the export |
| Choice not matching behaviour | Cross-check marks `suspect` | Owner review of a sample of `suspect` rows |
| Model gaming the checker | Cross-check results are written to state but not echoed in controller output | Watch for check runs that only exist to clear a flag |

## Files

| File | Change |
|---|---|
| `hooks/scripts/lib/step-signals.js` | New: fact classification, ledger, signals, cross-check, export summary |
| `hooks/scripts/lib/workflow-obligations.js` | `skipped` disposition, `activatedAt`, signals stored on each step |
| `hooks/scripts/workflow-disposition.js` | `--skip-reason`, help text, `skipStep` command hint |
| `hooks/scripts/observation-hook.js` | Records step facts (independent of `HARNESS_OBSERVATIONS`) |
| `hooks/scripts/state-persist.js` | A skip command counts as metadata, not an edit |
| `ci/mechanism-687-iterative-step-signals.test.js` | Mechanism test |

Evidence layer: **deterministic mechanism** only. No live-host run yet. OpenCode uses its own plugin and does not write the ledger, so its steps come out `unobserved`.

## Questions for discussion

1. Should `--evidence` also become optional on `pass` once observed facts cover the step type?
2. Should the turn label's `workflow` and `skills` fields be cross-checked against the workflow state and the `skill` facts the same way?
3. Skills as workflow extensions: if most skills load only through step bindings, `binding-loaded-not-observed` becomes the main signal that a binding was really used. Is that the signal Harness² should learn from?
4. Same split for Fable stages next, or first collect real `iterative-single` data?

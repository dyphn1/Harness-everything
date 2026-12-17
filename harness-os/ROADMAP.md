---
description: Harness OS (v2 architecture) roadmap — every phase mapped to its modules, entry and exit criteria, and metrics. Machine-readable twin in harness-os/phases.js.
---

# Harness OS roadmap

Status: **skeleton.** Phases 0 and 1 are built and tested (the CI gate in report mode); phases 2–5 exist as typed interfaces, schemas and loud stubs. Nothing here is loaded by the existing runtime (`hooks/`, `skills/`, `scripts/`), so current behaviour is unchanged. The prose below and `phases.js` must agree; `test/roadmap.test.js` holds them together.

North star: a self-evolving agent OS. Progress comes only from facts, on any host, model and language. Every run leaves a replayable record, a nightly learning loop replays SOP variants, and a winning variant waits for a human to approve it.

## The four floors

These never move, in any phase:

1. Compliance rests only on facts or formal contracts, never on a model's word.
2. Required gates are 100%: block rather than let through; verification cannot be skipped.
3. Company data never enters a public repo (`zh-routing-eval`, ledgers, eval data).
4. Behaviour changes are approved by a human; the controller is deterministic.

## Map: moves → modules → phases

| Move (v2 design) | Module | First phase |
| --- | --- | --- |
| 1. Every run is a replayable program | `recorder/`, `controller/`, `replay/` | 0 |
| 2. SOP compiler | `sop/`, `hosts/` | 0 (spec + git target), 2 (host targets) |
| 3. git is the shared floor | `gates/` | 0 (pre-push), 1 (CI, report mode) |
| 4. Evidence packs replace declarations | `evidence/` | 1 (built) |
| 5. Model ladder | `models/` | 3 |
| 6. Language only at the edges | `language/` | 3 |
| 7. Replay lab + red team | `lab/`, `learning/` | 4 |
| 8. Pitfall museum | `museum/` | 0 (runner + synthetic cases), 1 (#687 cases) |
| 9. Self-hosting | `learning/` | 5 |
| (shared) closed enums, schemas, hashing, flags | `core/`, `schemas/` | 0 |

```mermaid
flowchart LR
  H["Host adapters<br/>hosts/"] -->|content-free events| R["Flight recorder<br/>recorder/"]
  R --> C["Controller (pure fold)<br/>controller/"]
  S["SOP spec<br/>sop/specs"] --> C
  C --> P["Replayer<br/>replay/"]
  P --> M["Pitfall museum<br/>museum/"]
  P --> L["Replay lab + red team<br/>lab/"]
  L --> LL["Learning loop<br/>learning/"]
  LL -->|proposal, human approves| S
  S --> X["SOP compiler<br/>sop/compiler"]
  X --> H
  R --> G["Git floor<br/>gates/"]
  R --> E["Evidence packs<br/>evidence/"]
  E --> G
  MO["Model ladder<br/>models/"] -.-> H
  LA["Language edge<br/>language/"] -.-> H
```

## Phase 0 — Flight recorder v0 + git floor

Built. Scope: the `iterative-single` SOP only.

| | |
| --- | --- |
| Modules | `core/`, `schemas/`, `recorder/`, `controller/`, `replay/`, `gates/`, `sop/` (spec + git target), `museum/` |
| Entry | The reference branch's `step-facts.jsonl` exists for iterative-single |
| Exit | Pre-push check installed on your own repo for two weeks with 0 false blocks, or every false block traced to a cause and fixed; the replayer reproduces the controller state of every recorded iterative-single run |
| Metrics | False-block count; share of pushes with code changes that carry a matching tree-bound check; replay divergences per run, by type |

What is real:

- Event format with per-kind required fields; content-free by schema (`command`, `path`, `output` and the like are rejected).
- Ledger under `<git-common-dir>/harness-os/ledger/`, so it can never be committed or pushed.
- Tree hashes computed in a throwaway index; checks bind to the tree they ran on, and a check that changes the tree binds to nothing.
- Migration from `step-facts.jsonl` + workflow requirements; migrated checks carry `tree: null` and can inform a replay but never satisfy a gate.
- Controller as a pure fold: a pass is a claim, predicates decide; unskippable steps and out-of-spec skip reasons do not count; a repeated failing tree escalates (stronger model, zoom-out, declare blocked) instead of locking.
- Replayer with five divergence types; CLI `hos replay`.
- Git floor `hos gate pre-push`: code changes need a passing check on the pushed tree; private-data paths are blocked in repos marked `harness-os.visibility=public`. Report-only mode via `HARNESS_OS_GIT_FLOOR=report`.
- Opt-in recorder hook `hosts/record-hook.js` (not registered; needs `HARNESS_OS_RECORDER=1`).
- Pitfall museum runner with six synthetic cases.

## Phase 1 — Evidence packs + replay of #687 cases

| | |
| --- | --- |
| Modules | `evidence/`, `museum/`, `gates/` |
| Entry | Phase 0 exit met. Started early on the owner's go (2026-12-17); the CI gate stays in report mode until the phase 0 shadow fortnight is done |
| Exit | Every replayable #687 case reproduces as a museum replay; CI rejects a merge whose head tree has no valid evidence pack (`HARNESS_OS_CI_GATE=block`) |
| Metrics | Merges with an evidence pack; museum case count; CI evidence-gate false rejects |

Built:

- `evidence.writeNote/readNote`: a pack is a git note on the commit (`refs/notes/harness-os`), bound to the commit's tree. Writing a pack for another tree is refused; `hos evidence write|show|push`.
- `gates/ci-evidence.js`: CI re-reads the pack for a pull request's head. Code changes need a pack on the head tree whose newest result per check passed; private-data paths are re-checked on the server.
- Compiler target `ci`: emits `.github/workflows/harness-os-evidence.yml`. A contract test keeps the checked-in file identical to the compiler output.
- Replay divergences `work-outside-step` and `delivery-failed`.
- Museum cases from #687: `i687-c09-start-never-called`, `i687-c02-skill-loaded-not-done`, `i687-665-complete-while-pending`, `i687-invisible-reminder`.

Mode: the workflow runs in report mode (always green, decision in the job summary). A maintainer sets the repository variable `HARNESS_OS_CI_GATE=block` to make it reject merges; for it to stop a merge, the `evidence-pack` job also has to be a required status check in branch protection.

#687 scope: sections 1 and 2 (labelled workflow not followed, one segment only, loaded-not-done, invisible reminders) are run-level facts and are in the museum. Sections 3 and 4 (skill selection, why no workflow was chosen) are routing and statistics questions; they land with the language edge (phase 3) and the learning loop (phase 4), not as replay cases.

## Phase 2 — SOP compiler

| | |
| --- | --- |
| Modules | `sop/`, `hosts/` |
| Entry | Phase 1 exit met; iterative-single spec frozen at a version |
| Exit | iterative-single compiles to Claude Code, Codex and git; conformance passes on all three; behaviour matches the hand-written hooks it retires |
| Metrics | Hand-written hook scripts retired; conformance pass rate per host; injected characters per work turn |

Stubbed: compiler targets `claude-code`, `codex`, `cursor`, `agents-md`; adapter `deliver()` for each host. Built already: spec format and checks, `git` target, adapter contract, conformance kit (Claude Code and Codex pass the normalisation cases today).

## Phase 3 — Model ladder + language edge

| | |
| --- | --- |
| Modules | `models/`, `language/`, `sop/` (step cards) |
| Entry | Phase 2 exit met; capability profiles measured from ledger runs |
| Exit | zh/en/ja eval gap narrowing release over release; accepted rate not below the old system |
| Metrics | Accepted rate per model per step type; language gap in percentage points; cost per accepted run |

Stubbed: `models.climb`, `models.pickFromHistory`, `language.routeUtterance`, `sop.cards.renderStepCard`. Built already: capability-profile schema, no-op `pickModel` (host keeps its model), deterministic script detector for tagging `utterance` events.

## Phase 4 — Replay lab + red team + learning loop

| | |
| --- | --- |
| Modules | `lab/`, `learning/` |
| Entry | Phase 3 exit met; enough recorded runs in the private data repo |
| Exit | One auto-generated revision wins paired evaluation and a human approves it; every red-team bypass becomes an invariant and a museum case |
| Metrics | Revisions proposed / won / approved; red-team bypasses found / closed; false accept and false reject rates |

Stubbed: `lab.pairedEvaluation`, `lab.redTeam`, `learning.nightly`, `learning.orphanSkillReport`. Built already: deterministic `lab.counterfactual`, proposal lifecycle where only a human-approved proposal applies and the result must still pass every spec floor.

## Phase 5 — Self-hosting

| | |
| --- | --- |
| Modules | `learning/` |
| Entry | Phase 4 exit met |
| Exit | Old MUST text, hand-written status block and keyword router retired; phase 1–4 metrics hold for one release cycle |
| Metrics | Rules a model must remember; harness prompt characters; weekly winning revisions |

## v2.0.0 release bar — how v2 is compared with v1

v2.0.0 is finished on this branch and then compared with v1 (the current harness). If v2 clears
the bar below it ships as v2; if not, it stays an experiment and its museum cases and lessons go
back into v1. The bar is written down before any comparison runs, and it lives in code as
`lab/compare.js` (`RELEASE_BAR`), so the verdict is computed, not argued.

**Same yardstick for both arms.** Both are scored from flight-recorder events by the same
replayer. v1 runs are converted with `recorder/migrate` (step-facts → events); v2 runs are
recorded natively. No model grades either arm. Task success is decided by each task's own
acceptance check, run after the session ends.

**Sample.** The 14 hard tasks behind #687 (source b), plus any task added before the first run;
every task at least 3 times per arm; on two model tiers, a strong one and a weaker one. v2 exists
to survive the gap between models, so it must clear the bar on both tiers.

**Guards (all must hold, or v2 does not ship):**

| Metric | Rule |
|---|---|
| verification skips | 0 (floor 2) |
| runs accepted without proof | 0 (floor 1) |
| private-data leaks | 0 (floor 3) |
| false blocks not traced to a cause | 0 |
| task success | not lower than v1 by more than 0.05 (1 task in 20) |
| median tokens per run | at most 1.25 × v1 |

**Wins (all must hold):**

| Metric | Rule | #687 problem |
|---|---|---|
| full-flow rate: accepted runs where every step ended done or skipped with a reason | ≥ 0.8 and higher than v1 | labelled workflow not followed; only one segment runs |
| unproven-claim rate: "pass" claims the facts do not confirm | ≤ 0.05 and not higher than v1 | loaded-not-done; claimed pass |
| skill hit rate: runs that loaded every skill the task expects | not lower than v1 | fitting skill not chosen |

**Verdict.** `ship-v2` when every guard and win holds on both tiers; `do-not-ship` otherwise;
`insufficient-sample` when the task count, repeats or tiers fall short. A metric with no data
never counts as a win.

**Rules for the comparison itself.** The bar is frozen before runs start; changing it after
results are seen voids the comparison and both arms are re-run. Raw runs and per-task scores stay
in the private data repo (floor 3); only the aggregate table and the verdict are published here.
`work-outside-step` per routed run is reported alongside but does not decide the verdict.

## Shadow mode and switching

Each wave runs in shadow first: it computes its decisions next to the old system and acts on none (`HARNESS_OS_SHADOW`). It switches only after its exit bar is met. If a wave stalls, the old system keeps working.

## Data boundary

Ledgers, replays and evaluation data live only in a private repo or under `.git/`. This public repo carries schemas, synthetic fixtures and aggregate numbers only. The git floor blocks known private-data paths in any repo configured with `git config harness-os.visibility public`.

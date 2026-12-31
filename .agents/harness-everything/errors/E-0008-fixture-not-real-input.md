---
id: E-0008
signature: deterministic-fixture-not-real-input
class: test-coupling
title: "Deterministic tests for live-path features used hand-built inputs and missed real-host defects"
sites:
  - ci/mechanism-e1-derived-regenerate.test.js
  - ci/mechanism-e1-dependency-artifact-scope.test.js
  - scripts/system-one-fit-layer.py
  - ci/system-one-fit-layer-test.py
violates: "Advisor answer 14 section 2: \"Assert that outcome, not only helper output or overall PASS.\""
scope: in
status: lesson
mechanism_ref: null
episodes:
  - episode: 341-e1-live-path-fixtures
    feature: "#341 E1 stage 1-2 repairs"
    date: 2026-10-29
    closed: true
    rounds:
      - round: 0
        change: null
        review: independent
        result: "Derived-regenerate test stopped at provider acceptance; review asked for the reconciliation assertion"
      - round: 1
        change: "Whole-seam test through pilot.assess"
        review: independent
        result: "Closed for derived; the dependency-scope consumer test then used a hand-built task pin, passed review, and missed the live `task-input-overlap` defect twice"
      - round: 2
        change: "Dependency-scope test copies installed artifacts from the host checkout as its witness"
        review: full-gate
        result: "Passed in the developer checkout and in the fast gate; failed every case with ENOENT in a clean verify root because `.husky/_` exists only where husky was installed locally"
      - round: 3
        change: "D8 fix, commit `3732b134`: the fixture generates its own `.husky/_` by running the copied Husky package in its own repository. Clean-checkout acceptance recorded at `59037db8` (coordinator-reported, normal and `HUSKY=0 CI=true`, checkout `.husky/_` absent)."
        review: "review-6, review-7"
        result: "Review-7 reports no D8 finding under the adjudicated scope. Its deferred list has only D7 (a selector item, recorded on E-0007) and D8, so no other fixture subissue remains open; episode closed. The package-copy prerequisite is an out-of-scope known limit, not an open defect."
  - episode: w3-heartbeat-sampling-oracle
    feature: unknown
    date: unknown
    closed: false
    rounds:
      - round: 0
        change: null
        review: "W3 RED run on correct code"
        result: "A cancellation test sampled heartbeat output after a fixed sleep and reported processStopped:false on correct code: a false RED from a timing-sampled proxy signal."
      - round: 1
        change: "Commit a8ef3d49 (test-only): prove cancellation via process exit instead of heartbeat sampling"
        review: unknown
        result: "Fixed on the branch. The false RED cost one diagnose round."
  - episode: 468-c8-runner-self-test-not-real-path
    feature: "#468 C8 one-shot runner template"
    date: 2026-11-18
    closed: false
    rounds:
      - round: 0
        change: null
        review: "first real dispatch"
        result: "The template's `--self-test` passed, but the first real dispatch exited 1 silently: `validate_inputs` ended in `is_inside_repo … && fail 11`, which returns 1 under `set -e` for a compliant scratch dir; the self-test never calls `validate_inputs`. Slice parked for the owner (#468)."
  - episode: 471-c7-worker-claim-not-reproducible
    feature: "PR #471 C7"
    date: 2026-11-18
    closed: true
    rounds:
      - round: 0
        change: null
        review: "coordinator re-run from the C2 worktree"
        result: "The C7 report said the pinned real-slice check passed; the coordinator re-ran it from the C2 worktree and got exit 1, because the checker inspected its own repository (`__dirname`) and that worktree's untracked files."
      - round: 1
        change: "C7b repair (bcf3c577): the check no longer depends on the checker's own repository or untracked files"
        review: "RC7"
        result: "RC7 found no blocker; episode closed 2026-11-18."
  - episode: 497-dispatch-readiness-live-shapes
    feature: "#497 dispatch CLI first real use (PR #499)"
    date: 2026-11-21
    closed: true
    rounds:
      - round: 0
        change: null
        review: "live OpenCode dispatch"
        result: "readiness reply READY. (with period) returned 12 NOT_READY; fixtures only had READY."
      - round: 1
        change: "6e3bcc2f: accept READY or READY."
        review: "live OpenCode dispatch"
        result: "the reply also ended with a harness-label line (Harness turn-label rule) → NOT_READY again"
      - round: 2
        change: "b41a9662: drop one terminal label line; accept a blank line before the label in dispatch and the report writer"
        review: "live dispatch on OpenCode and Codex"
        result: "both runners 0 DONE; the codex -o output had a blank line before the label, also absent from fixtures"
      - round: 3
        change: "d0e91ef9: label object kept opaque in readiness (advisor answer 3)"
        review: "review RV + hosted CI"
        result: "merged as PR #499; episode closed"
  - episode: 544-466-agy-quota-regex-not-live-trace
    feature: "#466 / PR #547 and PR #551 (#544)"
    date: 2026-11-26
    closed: true
    rounds:
      - round: 0
        change: null
        review: "review R-466 F2 (P2) and the live owner-capture probe on PR #547"
        result: "The D-agy quota matcher was built from the remembered fixture-only shape (`429 RESOURCE_EXHAUSTED … Resets in`) rather than a live trace. Real agy 1.5.18 quota lines (exit 0, then a separated-stream exit-3 capture) did not match it: readiness returned 12 NOT_READY and execution 15 RUN_FAILED instead of 13."
      - round: 1
        change: "af1b5104: one anchored two-line recognizer shared by readiness and execution; sanitized live captures committed as fixtures with provenance; the fixture-only single-line matcher retired to a rejection control"
        review: "independent review R544 (50/50 executed probes, no findings) and hosted CI; coordinator re-run 202/202 rows"
        result: "Live quota pair maps to 13 RUNNER_QUOTA at both phases; merged as PR #551, #544 reduced to the deferred exit-0 attribution slice. Episode closed."
  - episode: 552-ledger-pairs-dry-run-only-harness
    feature: "#552 paired-experiment harness first live preflight (PR #559)"
    date: 2026-11-28
    closed: true
    rounds:
      - round: 0
        change: null
        review: "first live preflight"
        result: 'The F1/F2 paired-experiment harness had been verified only by `--dry-run` and canned-log mechanism tests. The first live preflight found 13 launcher defects: missing `spawnSync` import, inherited coordinator env, OpenCode version regex, OpenCode auth path, `copyFileSync` mode arg, Codex effort value sent with literal quotes, OpenCode plugin files written as `.mjs` which OpenCode ignores (#127), OpenCode nested usage shape, linked-worktree compat-hook refusal, commitlint diagnostics subset, protocol file breaking tree-clean, two cap sites, and Codex sandbox cannot write `.git`. Fixes landed in PR #559 (`f4df4d66`, `07b55c44`); episode closed.'
  - episode: 569-fit-layer-trainer-gold-fixture
    feature: "#567/#569 H-layer fitter validity gold mapping (PR #569)"
    date: 2026-11-30
    closed: true
    rounds:
      - round: 0
        change: null
        review: "real validity run"
        result: "`scripts/system-one-fit-layer.py` read `row['gold']` directly instead of the trainer's `target_gold` mapping (`tier1`/`tier2`/`tier3` to `actionable`), and `ci/system-one-fit-layer-test.py` used synthetic rows matching `row['gold']` directly. Deterministic tests passed, while the real validity run hit a base NLL mismatch (4.8097303 vs trainer 0.1287275) and failed calibration with `invalid-gold`."
      - round: 1
        change: "Commit `46a1fce5` (merged at `a1a43c81`): shared `trainer_targets` helper via `trainer.build_targets` and `trainer.target_gold`, base NLL parity guard (`assert_base_nll_matches`), and trainer-shaped validity/intent/tier fixtures."
        review: "14 fitter unit tests + real validity run"
        result: "Fitter base NLL matched trainer NLL within 1e-6, all layered rows carried trainer gold, calibrator succeeded, and PR #569 merged (`64412f6d`); episode closed."
  - episode: filtered-check-address
    feature: "shared lesson `filtered-check-hides-result`"
    date: 2026-12-25
    closed: true
    rounds:
      - round: 0
        change: null
        review: "report from real work in another repository"
        result: "The lesson never arrived: its address was written from an imagined command. Every real one contained `2>&1`, and the pattern stopped at `&`."
      - round: 1
        change: "the address accepts redirections"
        review: "the three reported commands, tested again on 2026-12-26"
        result: "All three match now."
  - episode: 866-folder-after-cd
    feature: "#866 and #867 a check after cd"
    date: 2026-12-31
    closed: true
    rounds:
      - round: 0
        change: null
        review: coordinator+independent
        result: "The tests gave the hook the folder before the command. Claude Code reports the folder after it, so the repair of #866 had no effect on the host that the issue names."
      - round: 1
        change: "The tests drive the recording hook with both folders"
        review: coordinator
        result: "all four spellings count with both folders, `git status` does not"
---

## Cue

A guard or producer for a live path passes its deterministic tests and an independent review, then fails on the first real host run.

## Lesson

The deterministic positive for a live-path feature loads a real artifact from the shipped path: a task pin from `workflow-disposition.js plan/start`, a real `workflow-obligations.json`, real checker stdout. Reviewers should ask which inputs are real. Hand-built objects omit fields (absolute roots, binding paths) that the real host always carries.

Episode 3 adds: a self-test is not evidence for the real path unless it calls the same entry point the dispatch uses. A self-test that skips `validate_inputs` passes while the first real dispatch exits 1 silently under `set -e`.

Episode 4 adds: a worker's "the real-slice check passed" claim is not reproducible from a different worktree if the checker inspects its own repository (`__dirname`) and untracked files. The coordinator re-run from the C2 worktree is the check that counts, not the reporter's local success.

Episode 552 adds: a harness that launches real hosts needs one cheap live smoke per runner in its own verification, not only `--dry-run` and canned-log mechanism tests. The first live preflight of the F1/F2 paired harness found 13 launcher defects that deterministic tests could not see.

## Evidence

- #341, PR #393 review findings; live runs 12-13 of the row-17 kit.
- #396 reviews review-6 and review-7; D8 fix `3732b134`; clean-checkout acceptance `59037db8` (coordinator-reported, not rerun by the reviewer).

A second shape of the same class: a fixture that borrows real artifacts from the developer's own checkout is not self-contained. It passes where those artifacts happen to exist and fails in a clean root or CI. Generate incidental install outputs inside the fixture; declared, installed devDependency code may be an explicit fixture input.

## Episode 2 (W3 cancellation test)

A third shape: the oracle sampled a proxy signal — heartbeat output after a fixed sleep — and the sample disagreed with the real outcome, so correct code reported a false RED (`processStopped:false`). Assert the outcome itself: prove cancellation via process exit (fix `a8ef3d49`, test-only), not via a timing-dependent proxy. Cost: one diagnose round.

## Known limit (out of scope)

- The fixture still copies package files from the declared, installed `husky` devDependency (`node_modules/husky`). Review-7 records that the additional package-isolation demand was adjudicated out of scope. The error class stays `scope: in`.

## Episode 3 (2026-11-18, #468)

A one-shot runner template's `--self-test` passed while the first real dispatch exited 1 silently. `validate_inputs` ended in `is_inside_repo … && fail 11`, which returns 1 under `set -e` for a compliant scratch directory, and the self-test never called `validate_inputs`. Same class as the earlier fixture episodes: the deterministic check did not traverse the real path. The slice is parked for the owner in #468.

## Episode 4 (2026-11-18, PR #471 C7)

The C7 report said the pinned real-slice check passed. The coordinator re-ran it from the C2 worktree and got exit 1, because the checker inspected its own repository (`__dirname`) and that worktree's untracked files — a claim that held only in the reporter's own checkout. The C7b repair (`bcf3c577`) removed that dependence and RC7 found no blocker. This also touches E-0005 (a review claim that could not be reproduced from the evidence).
- PR #499: commits `6e3bcc2f`, `b41a9662`, `d0e91ef9`; three real host shapes found only by live runs.
- PR #547 / #544 (2026-11-26): the D-agy quota matcher came from the remembered fixture-only shape, not a live trace; real agy 1.5.18 output missed it in both phases.
- PR #551 / #544: `af1b5104` replaced it with the live two-line pair and committed sanitized live fixtures with provenance (`ci/fixtures/468-dispatch/agy-quota-*`, `ci/fixtures/468-dispatch/agy-quota-PROVENANCE.md`); independent review R544 found no findings.
- #552 / PR #559 (2026-11-28): the F1/F2 paired harness was dry-run-only until its first live preflight found 13 launcher defects; fixes `f4df4d66`, `07b55c44`.
- #567 / PR #569 (2026-11-30): `scripts/system-one-fit-layer.py` read raw `row['gold']` while `ci/system-one-fit-layer-test.py` used matching synthetic labels; caught on the real validity run (base NLL mismatch and `invalid-gold`) and fixed via `trainer_targets` + parity guard in `46a1fce5` (`a1a43c81`).

## Episode 2026-12-25 (address of a shared lesson)

Same class in a pattern: take the examples for an address from the history of real commands, not from memory.

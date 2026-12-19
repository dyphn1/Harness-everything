---
id: E-0011
signature: windows-short-path-test-oracle
class: test-coupling
title: "Tests built a temp path with fs.realpathSync and compared it with the product's canonical root, so Windows 8.3 short temp roots failed"
sites:
  - ci/mechanism-e1-dependency-artifact-scope.test.js
  - ci/mechanism-prb-outline-review.test.js
  - ci/fixtures/doc-obligations/reconciliation-s2a/harness.js
  - ci/mechanism-553-stop.test.js
violates: 'AGENTS.md: "CI runs Node.js 24 on Ubuntu/Windows/macOS"'
scope: in
status: lesson
mechanism_ref: null
episodes:
  - episode: 341-outline-windows-short-path
    feature: "#341 outline review roots"
    date: 2026-10-28
    closed: true
    rounds:
      - round: 0
        change: null
        review: unknown
        result: "Windows CI failure"
      - round: 1
        change: "Commit `c508e431`: outline roots built with `workflow-isolation` `canonical()`"
        review: "hosted CI at `c508e431`"
        result: "Windows self-regression and consistency still failed (cause not re-read)"
      - round: 2
        change: "Commit `f39f5333`: legacy session-dir keying on the raw workspace root"
        review: "hosted Windows CI green at `f39f5333` (#387 head, merged 2026-10-27)"
        result: "episode closed"
  - episode: 341-dependency-scope-windows-short-path
    feature: "#396 dependency-artifact inventory scope"
    date: 2026-11-07
    closed: true
    rounds:
      - round: 0
        change: null
        review: unknown
        result: "Windows self-regression: 12 assertion legs, expected `RUNNER~1` 8.3 short temp root vs the producer's canonical long root"
      - round: 1
        change: "Commit `8e597549`: fixture root via `canonical()`"
        review: "hosted Windows self-regression green at `2514056f`"
        result: "episode closed"
  - episode: 493-dispatch-cwd-short-path
    feature: "#468 dispatch CLI (PR #493)"
    date: 2026-11-20
    closed: true
    rounds:
      - round: 0
        change: null
        review: "hosted Windows self-regression"
        result: "The dispatch test compared cwd strings and saw `RUNNER~1` vs `runneradmin`. The packet named E-0011, but the P2 fixture still compared raw strings."
      - round: 1
        change: "`3fbff51f` canonicalized Windows paths in the tests"
        review: "hosted Windows self-regression green"
        result: "episode closed"
  - episode: 553-stop-stderr-normaliser-windows
    feature: "#553 E1 runtime retirement (PR #556)"
    date: 2026-11-28
    closed: true
    rounds:
      - round: 0
        change: null
        review: "hosted Windows CI on PR #556"
        result: "Packet T2-S's new stderr normaliser in `ci/mechanism-553-stop.test.js` used `/` separators and no 8.3 canonicalisation, so Windows hosted CI went red."
      - round: 1
        change: "WINfix packet, commit `a658af63`: normalise Windows session paths in the write-failure assertion"
        review: "hosted CI"
        result: "Windows green on hosted CI"
  - episode: 590-macos-tmp-alias
    feature: "#590 topic layout round 2 (PR #617)"
    date: 2026-12-05
    closed: true
    rounds:
      - round: 0
        change: null
        review: "hosted macOS self-regression, run 47513272201 at `07859710`"
        result: "Five suites (2al, 590-bundled-binding, 590-provider-admission, 590-skill-location, 590-snapshot-root) compared `/var/...` with `/private/var/...` lexically. Local gates had passed because the coordinator TMPDIR was already a canonical path, and Codex worker sandboxes cannot use the alias either. The alias also exposed a warm-process provider admission that accepted a deleted validator from `require.cache`."
      - round: 1
        change: "r3b + coordinator `samePath` fix (`e092ed03`): physical-identity path assertions, `identity.artifactRoot` stays canonical, candidate-scoped fresh validator load"
        review: "coordinator suites under `TMPDIR=$(getconf DARWIN_USER_TEMP_DIR)…` and canonical; fresh-clone verify:all --node22 15/0; rv-r3 review with a revert mutant"
        result: "Local alias legs green; closing review = hosted macOS CI on `e092ed03`."
      - round: 2
        change: "r4c + `124475de`: Windows 8.3 variant in 2az, 590-bindings, 590-bundled-binding"
        review: "hosted Windows self-regression green on `124475de` (PR #617, merged as `a718670e`)"
        result: "Episode closed. Different loaders print different spellings of the same file, so a diagnostic oracle accepts any full spelling of the file, not one canonical form."
  - episode: 662-link-scan-read-counter
    feature: "#662 runtime link scan (PR #670)"
    date: 2026-12-13
    closed: true
    rounds:
      - round: 0
        change: null
        review: "coordinator re-ran the touched suites with `TMPDIR=$(getconf DARWIN_USER_TEMP_DIR)…`"
        result: "`mechanism-662-opencode-artifact-root` passed for the worker (canonical TMPDIR) but failed under the macOS `/var` alias: the test counted scanner reads by the fixture's non-canonical path while the scanner reports canonical paths. The product scan was correct (executed diagnosis)."
      - round: 1
        change: "f662u, `013066a6`: compare read counts by canonical path; add a symlinked-ancestor row created by the test itself (Windows junction variant) so the case runs on every OS"
        review: "coordinator alias + canonical legs green for all 13 OpenCode suites; cold review r662"
        result: "Closed by hosted CI run 49014688219 on PR #670 (macOS/Windows/Ubuntu green, merged)."
  - episode: 688-v2-slice1-2-alias-tmpdir
    feature: "#688 v2 Slices 1-2 (PRs #691, #692)"
    date: 2026-12-19
    closed: true
    rounds:
      - round: 0
        change: null
        review: "coordinator re-ran the v2 suite with `TMPDIR=$(getconf DARWIN_USER_TEMP_DIR)` after each sandboxed worker (canonical TMPDIR) reported green"
        result: "Three worker-written tests compared a git-derived canonical path with the fixture's `/var` alias path (sense repoRoot, hook state-dir hash, board findBoard), and one product bug of the same class surfaced: sense resolved a relative --git-common-dir against the alias cwd, so a normal repo looked like a linked worktree. Hosted CI then showed the separator variant on Windows (`cwd_rel` printed `src\\child`)."
      - round: 1
        change: "tests compare with fs.realpathSync.native; sense canonicalizes cwd and git dirs and prints cwd_rel with '/'; the shared packet rules now require the alias TMPDIR rerun"
        review: "coordinator alias + canonical legs green (64/64); hosted CI on #691 rerun after 3f90c483"
        result: "Closed locally; hosted confirmation on PR #691."
---

## Cue

A test compares a path built from `os.tmpdir()` or `fs.realpathSync` with a path the product canonicalized.

## What happened

Two episodes hit the same mismatch on Windows CI. The product canonicalized its roots with `workflow-isolation` `canonical()`, but the test fixtures built their roots with `fs.realpathSync`, which does not expand Windows 8.3 short names such as `RUNNER~1`. The first fix (`c508e431`) covered the outline roots. The #396 self-regression (12 assertion legs) was fixed in `8e597549`.

## Lesson

Build fixture roots with the same canonicalizer the product uses (`workflow-isolation` `canonical()`). `fs.realpathSync` does not expand Windows 8.3 names; `fs.realpathSync.native` does.

The shared `makeRepo` in `ci/fixtures/doc-obligations/reconciliation-s2a/harness.js` still uses `fs.realpathSync`. It was not changed because the other suites pass.

## Evidence

- `341-outline-windows-short-path` (2026-10-28): fix `c508e431`.
- #396: fix `8e597549`; hosted Windows self-regression green at `2514056f`.
- PR #493 (2026-11-20): raw cwd comparison despite the packet naming E-0011; fixed in `3fbff51f`.
- #553 (2026-11-28, PR #556): the T2-S stderr normaliser in `ci/mechanism-553-stop.test.js` used `/` separators and no 8.3 canonicalisation; Windows hosted CI went red. Fixed in `a658af63` (WINfix); Windows green on hosted CI. Re-violation of this record's canonicaliser lesson.
- #590 (2026-12-05, PR #617): macOS `/var` ↔ `/private/var` alias, same class. Local gates never saw it because they ran with a canonical TMPDIR; rerun path-touching suites with `TMPDIR=$(getconf DARWIN_USER_TEMP_DIR)<dir>` before pushing. Fixed in `e092ed03`.

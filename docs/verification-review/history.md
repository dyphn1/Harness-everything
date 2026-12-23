# Verification and Review: History

What was tried, why it changed and what was removed. For the current behavior, see [README.md](README.md).

## Scoring the tests

A test suite can pass and protect nothing. These changes measure whether tests cover the contract, are repeatable, and agree with their source.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#58](https://github.com/dyphn1/Harness-everything/issues/58) | [TDD] Quantify test completeness, determinism, and source-of-truth conformance | 2026-09-05 |
| [#84](https://github.com/dyphn1/Harness-everything/issues/84) | feat(contract-integrity): score test-suite protection and reconcile ADR/spec/ticket drift | 2026-09-21 |

## Recognising a real check

The stop reminder had to learn what counts as verification on each host, shell and project type. Most fixes removed false alarms.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#153](https://github.com/dyphn1/Harness-everything/issues/153) | fix(workflow): stop-gate verification check can never resolve without a host-reported exit code | 2026-09-18 |
| [#193](https://github.com/dyphn1/Harness-everything/issues/193) | fix(workflow): exec_command verification events never satisfy the completion gate | 2026-09-20 |
| [#242](https://github.com/dyphn1/Harness-everything/issues/242) | fix(verify): verification status misjudged as UNCHECKED when project gates live outside package.json scripts | 2026-09-24 |
| [#306](https://github.com/dyphn1/Harness-everything/issues/306) | fix(verify): recognize safe Windows Bash cwd wrappers without losing verification evidence | 2026-10-13 |
| [#365](https://github.com/dyphn1/Harness-everything/issues/365) | Recording a workflow step after verification counts as an edit, so both Stop gates remind falsely | 2026-10-23 |
| [#429](https://github.com/dyphn1/Harness-everything/issues/429) | docs(agents): AGENTS.md overstates verify:all coverage against hosted CI | 2026-11-18 |
| [#604](https://github.com/dyphn1/Harness-everything/issues/604) | fix(harness-everything): skills-only copy cannot run verify-gate.js (verification-contract runtime missing) | 2026-12-04 |
| [#703](https://github.com/dyphn1/Harness-everything/issues/703) | verify:all summary hides which row failed when only the output tail is kept | 2026-12-20 |

## Reviews with a structure

Findings gained a fixed format, a list of changed files produced by a script, and a sweep for other cases of the same class.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#413](https://github.com/dyphn1/Harness-everything/issues/413) | feat(code-review): require a class-sweep table in review findings (E-0007 mechanism) | 2026-11-20 |
| [#632](https://github.com/dyphn1/Harness-everything/issues/632) | feat(review): script-derived changed-file and hunk view for code review | 2026-12-06 |
| [#648](https://github.com/dyphn1/Harness-everything/issues/648) | feat(review): define a machine-checkable structure for review output | 2026-12-08 |

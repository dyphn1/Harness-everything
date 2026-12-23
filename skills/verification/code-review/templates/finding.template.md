# Code Review — <PR or change>

## Optional structured findings

Use this only when the review packet names `.w/review-findings.json` and pins the reviewed base and head. Keep the human review summary in this Markdown report, including its terminal `STATUS` line. Reviews without that opt-in keep the ordinary Markdown format.

Write a standalone JSON sidecar with `schemaVersion: 1`, the pinned `reviewedDiff` pair, and a `findings` array. A clean review writes the explicit `findings: []`; a missing sidecar is not zero-findings evidence. Follow the [v1 contract](../references/review-findings.md), including `suggestion`, `boundary`, `minimalChange`, and `acceptance` for each actionable finding. Do not include `insideDiff`; the checker derives it.

Run `node ../scripts/review-findings.js check --file .w/review-findings.json --base <base> --head <head> --repo <repository> --json` when the checker and pinned Git objects are available. Otherwise, leave the Markdown report's terminal status intact and state `UNCHECKED` with the missing checker or Git capability. A checked sidecar does not replace the Markdown review.

## Scope and evidence

- Repository / PR:
- Base SHA → reviewed HEAD SHA:
- Requirement / PRD / ADR:
- Scope anchor (acceptance clauses and owner bounds, verbatim, with source):
- Prior rounds (findings per decision class, for re-review):
- Changed files and relevant callers/consumers:
- CI state and commands observed:
- Risks not examined / evidence limits:

### Counterexample categories covered

Derive the families from the scope anchor and the implementation's supported syntax. Include equivalent spellings or transformations and unknown syntax that could affect the scoped decision. Keep unverified families visible as `UNCHECKED`.

| family | representative / equivalent spelling | expected | actual per implementation | evidence tier or UNCHECKED |
| --- | --- | --- | --- | --- |
| <family from scope> | <representative inputs> | <expected decision> | <observed or source-traced decision, or blank> | <tier and evidence reference, or UNCHECKED> |

<!--
Illustrative example for a scope that treats inputs as literal strings (fictional contract and implementation):

| family | representative / equivalent spelling | expected | actual per implementation | evidence tier or UNCHECKED |
| --- | --- | --- | --- | --- |
| Repeated literal | `abc` compared with `abc` | Equal | Equal via the example implementation's `left === right` | source-traced (illustrative expression) |
| Unknown escape syntax | `\a` compared with `a` | Distinct literals | | UNCHECKED |
-->

## Findings

### [P1/P2/P3] <Short, specific title>

- **Location:** `<path>:<line or diff anchor> @ <HEAD SHA>`
- **Trigger:** <minimal input, state transition, or interleaving>
- **Behavior → impact:** <observed or source-traced behavior and violated contract>
- **Violates:** <exact acceptance clause from the scope anchor>
- **Witness:** <starting state → input → expected result → actual result; trust assumption>
- **Scope:** <in-scope | out-of-scope (known limit) | unresolved (owner decision)>
- **Evidence tier:** <executed/reproduced | source-traced | inconclusive; include exact command/result or preconditions>
- **Minimal correction:** <smallest feasible fix>
- **Regression:** Negative case: <case that fails before fix>; positive control: <valid behavior that remains valid>
- **Disposition:** <blocker | follow-up | owner decision; for re-review, resolved | still open | superseded | inconclusive>

<!-- Duplicate this finding section as needed. Remove headings for which there are no findings. -->

## Summary

- **Scope / reviewed SHA:**
- **CI evidence:**
- **Covered / unexamined risks:**
- **Findings:** <fixed / open / new counts on re-review>
- **Convergence:** <new findings per decision class this round vs the previous round; recommend `approach-reassess` when a class keeps producing new findings>
- **Conclusion:** <merge recommendation grounded in evidence; “no actionable findings in examined scope” is not a claim of bug-free code>

# Security Review Finding — <audit or change>

## Optional structured findings

Opt in only when the review packet names `.w/review-findings.json` and pins the reviewed base and head. Keep the human security review summary in its ordinary Markdown report, including its terminal `STATUS` line. A security audit without a reviewed commit pair keeps its existing report format.

Write a standalone JSON sidecar with `schemaVersion: 1`, the pinned `reviewedDiff` pair, and a `findings` array. A clean review writes the explicit `findings: []`; a missing sidecar is not zero-findings evidence. Follow the shared [v1 contract](../../code-review/references/review-findings.md), including `suggestion`, `boundary`, `minimalChange`, and `acceptance` for each actionable finding. Do not include `insideDiff`; the checker derives it.

Use the code-review checker at `../../code-review/scripts/review-findings.js` with the pinned pair and repository. This path resolves in both source and shipped plugin layouts. If the code-review checker or Git evidence is not installed or available, leave the Markdown report's terminal status intact and state `UNCHECKED` with the missing capability. A checked sidecar does not replace the Markdown security review.

## Finding

- **Severity:** <critical | high | medium | low>
- **Location:** `<repository-relative path>:<line>`
- **Issue and impact:** <specific security behavior and consequence>
- **Evidence:** <executed | source-traced | inconclusive, with command or trace>
- **Recommendation:** <smallest safe correction>

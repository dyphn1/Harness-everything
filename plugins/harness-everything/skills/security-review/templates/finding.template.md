# Security Review Finding — <audit or change>

## Optional structured findings

Opt in only when the review packet names `.w/review-findings.json` and pins the reviewed base and head. Keep the human security review summary in its ordinary Markdown report, including its terminal `STATUS` line. A security audit without a reviewed commit pair keeps its existing report format.

Write a standalone JSON sidecar with `schemaVersion: 1`, the pinned `reviewedDiff` pair, and a `findings` array. A clean review writes the explicit `findings: []`; a missing sidecar is not zero-findings evidence. Follow the v1 contract in the `code-review` skill's references/review-findings.md, including `suggestion`, `boundary`, `minimalChange`, and `acceptance` for each actionable finding. Do not include `insideDiff`; the checker derives it.

When available, run scripts/review-findings.js check from the `code-review` skill with the pinned pair and repository. If the code-review skill or Git evidence is not installed or available, leave the Markdown report's terminal status intact and state `UNCHECKED` with the missing capability. A checked sidecar does not replace the Markdown security review.

## Finding

- **Severity:** <critical | high | medium | low>
- **Location:** `<repository-relative path>:<line>`
- **Issue and impact:** <specific security behavior and consequence>
- **Evidence:** <executed | source-traced | inconclusive, with command or trace>
- **Recommendation:** <smallest safe correction>

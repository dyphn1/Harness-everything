# Review findings JSON v1

This opt-in format gives a code-review finding a stable structure for later validation and handoff. The JSON sidecar is the structured finding source; keep the Markdown review summary and its existing terminal `STATUS` protocol.

## Envelope

```json
{
  "schemaVersion": 1,
  "reviewedDiff": {
    "base": "<resolved commit id>",
    "head": "<resolved commit id>"
  },
  "findings": []
}
```

An empty `findings` array is a valid zero-findings report. `reviewedDiff` values are full resolved Git commit IDs (40 or 64 hexadecimal characters). The explicit check resolves the caller's `--base` and `--head` and rejects a mismatch.

## Finding fields

| Field | Shape and meaning |
| --- | --- |
| `id` | Non-empty stable identifier, unique within this report. |
| `title` | Non-empty concise finding title. |
| `location` | `{ "path": "repo/relative.js", "side": "old" | "new", "line": 1 }`. The path is repository-relative, uses `/`, has no traversal, colon, backslash, or control characters; line is a positive safe integer. |
| `violates` | Verbatim scope-anchor clause. Must be `null` when `scope` is `unresolved`; otherwise a non-empty string. This checker checks presence, not whether the text is truly verbatim. |
| `witness` | `{ "start", "input", "expected", "actual", "positiveControl", "trustAssumption"? }`. The five required fields are non-empty strings describing the counterexample and its positive control. Optional `trustAssumption` is a non-empty string when present. |
| `evidenceTier` | `executed`, `source-traced`, or `inconclusive`. |
| `evidenceRef` | Non-empty command/result, trace reference, or explicit reason for missing evidence. |
| `scope` | `in-scope`, `out-of-scope`, or `unresolved`. Scope does not imply severity. |
| `severity` | `P1`, `P2`, or `P3`, following the existing review convention. |
| `reviewDisposition` | `blocker`, `follow-up`, `owner-decision`, `resolved`, `still-open`, `superseded`, or `inconclusive`. Recipient acceptance, rejection, or clarification is recorded separately. |
| `cause` | Non-empty mechanism description for an actionable finding. |
| `suggestion` | Non-empty intended correction for an actionable finding. |
| `boundary` | `{ "paths": ["repo/relative/path"], "limits": "optional function/site limit" }`; `limits` may be `null`. Paths follow the same portability rules as `location.path`. |
| `minimalChange` | Non-empty smallest-edit description for an actionable finding. |
| `acceptance` | `{ "check": "command or check", "expected": "expected result", "regression": { "negative": "failure witness", "positiveControl": "valid control" } }`. Every value is a non-empty string. |
| `insideDiff` | **Derived output only.** The input must omit this field. A checked citation becomes `true` or `false`; unavailable Git/diff evidence becomes `{ "status": "unchecked", "diagnostic": "..." }`. `old` locations use the base path/range, including deleted or renamed paths. `false` annotates an unchanged/outside-hunk location and does not change scope or severity. |

For an `unresolved` or `inconclusive` finding, any of `cause`, `suggestion`, `boundary`, `minimalChange`, and `acceptance` may be explicitly `null`. The finding remains visible and is not eligible for a future handoff until it is resolved. Its `evidenceRef` must give the reason. All other fields, including the five witness fields, remain required. Actionable findings require concrete repair and acceptance values.

The v1 checker rejects unknown fields, so derived `insideDiff` or future fields cannot be smuggled in as author-supplied values. Add a schema version before changing this contract.

## Explicit check

```sh
node skills/verification/code-review/scripts/review-findings.js check \
  --file review-findings.json --base <base-ref> --head <head-ref> [--repo <directory>] --json
```

The checker uses only Node.js built-ins and calls the existing `diff-view.js` API for side-aware citation validation and `insideDiff` derivation. With `--json`, it prints either `{ "ok": true, "verification": "checked", "report": ... }` or field-path diagnostics. Invalid JSON, missing fields, duplicate IDs, bad enums, malformed or nonexistent cites, forged `insideDiff`, and a wrong reviewed pair return exit 2 and no normalized report. If Git/diff evidence cannot be obtained, it prints a shape-valid normalized report with `verification: "unchecked"`, marks citations unchecked, and exits 3; that result is not verified and cannot be silently treated as a handoff-ready cite. A fully checked valid report exits 0.

This command is explicitly opt-in. It does not alter generic Markdown report validation, templates, report-writer acceptance, hooks, Stop behavior, dispatch permissions, merge readiness, or generated fix packets. It does not execute the acceptance text or treat a proposed boundary as permission. A later renderer must require recipient-approved finding IDs and separately enforce eligibility.

## Render a fix checklist

After validation, render only recipient-approved IDs into a Markdown checklist:

```sh
node skills/verification/code-review/scripts/review-findings.js render \
  --file review-findings.json --base <base-ref> --head <head-ref> \
  --accept R-1,R-3 [--repo <directory>]
```

`render` first runs the same shape, reviewed-pair, and citation checks as `check`. It refuses invalid or unchecked evidence, unknown IDs, IDs outside `in-scope`, and findings without concrete repair fields; refusals write a diagnostic to stderr and no checklist to stdout. An empty `--accept ""` produces an explicit empty checklist. Findings not accepted are listed only by ID. The boundary is labeled as a reviewer proposal; the coordinator sets the packet write-set. Acceptance text is printed as inert Markdown with fence characters escaped and is never evaluated or executed.

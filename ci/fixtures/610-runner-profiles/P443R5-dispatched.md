# Packet P443R5 — `referenceOnly` moves to reference diagnostics (#443 R5)
Run id p443r5-1204-a · rev 1 · base `8cf4ce56` (main) · Gate: none (start now).

## Scope anchor (verbatim)
#443 R5 finding: "frozen `workflowPlan.systemOne` shape | live output adds `inputEnrichment` (authorized by packet H1b) and a top-level `referenceOnly` (only the manifest **stage** field was authorized, packet F6) | unresolved: decide whether the top-level output field is kept (document) or moved to diagnostics"
Owner decision 2026-12-02 (#443 comment 7350316336): "R5 live outputs | **DIAGNOSTICS**: `referenceOnly` is not a public top-level key in `workflowPlan.systemOne`. It is exposed through the existing reference diagnostics; the exact-keys test is updated with the contract after a consumer check. | To implement"

Out of scope: `inputEnrichment` (authorized, keep), version-id grammar (R4, done), P2-2 active trend, R6, retraining, new schema fields.

## Steps
1. Consumer check first: `grep -rn "referenceOnly" --exclude-dir=node_modules --exclude-dir=.w .` — list every producer and consumer of the top-level `workflowPlan.systemOne.referenceOnly` (router, hooks, OpenCode plugin, exporters, docs, tests, the packaged copy under `plugins/harness-everything/`). Put this table in the report.
2. RED: update the exact-keys test so `workflowPlan.systemOne` no longer has a top-level `referenceOnly` and the same information is reachable through the existing reference diagnostics (whatever field the router already uses for reference-only diagnostics, e.g. the `referenceOnlyOptions` seen in hook output — use the existing one, do not invent a new container). Run it: it must fail on base for that reason.
3. GREEN: move the field in the producer; update every consumer from step 1. Keep the manifest `stage` field (authorized by F6) unchanged.
4. Run `npm run plugin:sync` if a canonical file under `harness-everything/` changed, so the plugin mirror matches.

## Write-set
System One router/plan producer and its consumers found in step 1, their tests, plugin mirror copies produced by `plugin:sync`, and docs that describe the `workflowPlan.systemOne` shape.

## Verification (paste tails)
- RED fail output; GREEN pass output of the exact-keys test.
- `npm test` (or the System One + router suites if `npm test` is too long — name them), `npm run test:consistency`, `npm run test:portability`, `npm run test:mutations`.
- Sandbox note: System One resident/loopback suites may fail in the sandbox; label them UNCHECKED, do not fix them.


## Rules (all packets)
- Use paths relative to the current directory only. Edit only the write-set. No git/gh write commands, no network.
- Commit subjects are not your job; the coordinator commits.

## Error ledger (load in full first)
Read `.agents/harness-everything/errors/README.md` and EVERY `E-*.md` (not a subset). In the report, name the E-ids you applied and any lesson you hit again.

## Report
Write the body to `.w/body.md`, then run `npm run report -- write --body-file .w/body.md --output .w/report.md --status DONE` (or `--status BLOCKED --reason "<reason>"`), then `npm run report -- check --file .w/report.md`. The body lists: files changed, RED evidence (command + failing output tail, if a RED applies), GREEN evidence (command + output tails), the E-ids applied. The report must end with a single `STATUS:` line.

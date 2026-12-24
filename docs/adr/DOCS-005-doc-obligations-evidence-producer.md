---
id: DOCS-005
status: accepted
---

# DOCS-005 — Doc obligations and trusted evidence producer (phase 3a)

## Decision

- Documentation MUST obligations fail closed: missing or untrusted evidence yields a failing result, never a pass.
- Evidence is produced by a trusted producer. Baseline-bound evidence is refused when the baseline has no whole-baseline digest.

## Context

| Issue | Subject |
| --- | --- |
| [#334](https://github.com/dyphn1/Harness-everything/issues/334) | Phase 3a doc-change obligation derivation and evidence producer (#325) |
| [#335](https://github.com/dyphn1/Harness-everything/issues/335) | Bind deleted and renamed paths to baseline evidence |
| [#342](https://github.com/dyphn1/Harness-everything/issues/342) | Read baseline and destination identities exactly once (fix for #335) |

## Why

A check that passes when its evidence is missing is worse than no check, because people trust it. Reviews of [#334](https://github.com/dyphn1/Harness-everything/pull/334) found such cases, for example an incomplete run record and a waiver that named no valid requirement.

## Rejected alternatives

- **Leave deleted and renamed files out of scope.** They had no current file to check, so they could never pass. They are now bound to the recorded earlier version and still need evidence ([#335](https://github.com/dyphn1/Harness-everything/issues/335)).
- **Read an identity again whenever it is needed.** It could change between two reads, so it is read once and reused ([#342](https://github.com/dyphn1/Harness-everything/pull/342)).

## Limits

- Some identities are stated by the caller and are not proven.
- Finding a changed test assertion is a heuristic, not a full parser ([#334](https://github.com/dyphn1/Harness-everything/pull/334)).

## Evidence

- Implementation: [doc-obligations.js](../../skills/documentation/spec-write/scripts/doc-obligations.js), [doc-evidence.js](../../skills/documentation/spec-write/scripts/doc-evidence.js) (digest refusal), [doc-evidence-capture.js](../../skills/documentation/spec-write/scripts/doc-evidence-capture.js). These current source paths are owned by the `spec-write` skill.
- Tests: [docs-obligations-behavior.test.js](../../ci/docs-obligations-behavior.test.js), [docs-evidence-behavior.test.js](../../ci/docs-evidence-behavior.test.js), [docs-evidence-baseline-behavior.test.js](../../ci/docs-evidence-baseline-behavior.test.js).

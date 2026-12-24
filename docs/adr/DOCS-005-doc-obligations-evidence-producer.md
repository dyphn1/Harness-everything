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

Missing or inadequate evidence must not be enough to pass a `MUST`. Reviews of [#334](https://github.com/dyphn1/Harness-everything/pull/334) found cases where it was, for example an incomplete run record and a waiver that named no valid requirement.

## Rejected alternatives

- **Ask for a current file for every path.** A deleted file, or the old name of a renamed one, has none, so a correct deletion or rename could never pass. The old path is now bound to the recorded earlier version, and a rename also binds the new file ([#335](https://github.com/dyphn1/Harness-everything/issues/335)).
- **Read a digest again for every comparison.** It could change between two reads. The digest of the whole baseline is captured once per run, and the digest of a renamed file once for each entry that declares the rename ([#342](https://github.com/dyphn1/Harness-everything/pull/342)).

## Limits

- Some identities are stated by the caller and are not proven.
- Finding a changed test assertion is a heuristic, not a full parser ([#334](https://github.com/dyphn1/Harness-everything/pull/334)).

## Evidence

- Implementation: [doc-obligations.js](../../skills/documentation/spec-write/scripts/doc-obligations.js), [doc-evidence.js](../../skills/documentation/spec-write/scripts/doc-evidence.js) (digest refusal), [doc-evidence-capture.js](../../skills/documentation/spec-write/scripts/doc-evidence-capture.js). These current source paths are owned by the `spec-write` skill.
- Tests: [docs-obligations-behavior.test.js](../../ci/docs-obligations-behavior.test.js), [docs-evidence-behavior.test.js](../../ci/docs-evidence-behavior.test.js), [docs-evidence-baseline-behavior.test.js](../../ci/docs-evidence-baseline-behavior.test.js).

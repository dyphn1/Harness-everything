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

## Evidence

- Implementation: [doc-obligations.js](../../skills/documentation/spec-write/scripts/doc-obligations.js), [doc-evidence.js](../../skills/documentation/spec-write/scripts/doc-evidence.js) (digest refusal), [doc-evidence-capture.js](../../skills/documentation/spec-write/scripts/doc-evidence-capture.js). These current source paths are owned by the `spec-write` skill.
- Tests: [docs-obligations-behavior.test.js](../../ci/docs-obligations-behavior.test.js), [docs-evidence-behavior.test.js](../../ci/docs-evidence-behavior.test.js), [docs-evidence-baseline-behavior.test.js](../../ci/docs-evidence-baseline-behavior.test.js).

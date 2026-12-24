---
id: DOCS-003
status: accepted
---

# DOCS-003 — Contract-style PRD revision chain (D6.9)

## Decision

- An effective PRD is a frozen revision chain with an approval record.
- A change creates a new complete revision copied from the current effective revision. The effective snapshot is never edited in place.
- This replaces the D6.1 living-PRD model for PRDs only. ADRs, tickets and other roles are unchanged.

## Context

| Issue | Subject |
| --- | --- |
| [#325](https://github.com/dyphn1/Harness-everything/issues/325) | Documentation family, PRD/ADR governance and doc-change workflow |

- Contract: [document-lifecycle.md § Contract-style PRD revisions (D6.9)](../doc-governance/document-lifecycle.md#contract-style-prd-revisions-d69).

## Why

The owner decided on 2026-10-17 that an effective PRD is a contract ([#325](https://github.com/dyphn1/Harness-everything/issues/325)). Every revision that was in effect stays readable with its approval. There is still one current truth: the revision in effect.

## Rejected alternatives

- **A living PRD, edited in place.** This was the earlier rule for PRDs (D6.1). The rules for other document roles did not change.

## Evidence

- Implementation: [doc-lifecycle.js](../../skills/documentation/spec-write/scripts/doc-lifecycle.js) (revision identity, approval, immutability and `immutable-revision-modified` diagnostics).
- Test: [docs-prd-revisions-behavior.test.js](../../ci/docs-prd-revisions-behavior.test.js). Its header cites the D6.9 contract section.

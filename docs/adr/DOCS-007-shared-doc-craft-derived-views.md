---
id: DOCS-007
status: accepted
---

# DOCS-007 — Shared doc craft and derived-view regeneration (F2/F3)

## Decision

- Each declared derived view in `derived` MUST be regenerated and must match its source when its inputs change (`derived-regenerate`).
- Doc-skill craft guidance has canonical files under `skills/documentation/references/` and is materialized into each consuming skill's local `references/documentation/_shared/` path, with byte parity checked by the repository sync gates.

## Context

| Issue | Subject | State |
| --- | --- | --- |
| #356 | Share documentation craft across doc skills (#325) | MERGED |
| #357 | Check derived views with regenerate-equals (#325) | MERGED |

- #325 is OPEN as the documentation-family umbrella (see DOCS-001). It is the commit-title parent of both merged PRs.

## Evidence

- Implementation: [doc-obligations.js](../../skills/documentation/spec-write/scripts/doc-obligations.js) (`derived-regenerate` capability at line 10), canonical [writing-craft.md](../../skills/documentation/references/writing-craft.md) and [maintenance.md](../../skills/documentation/references/maintenance.md). The four skill-local copies are generated consumers, not independent sources.
- Tests: [mechanism-325-f3-derived-views.test.js](../../ci/docs-derived-views-behavior.test.js), [mechanism-325-f2-doc-craft.test.js](../../ci/docs-prose-share-remind-behavior.test.js).
- Repo-wide gate, not row-specific: [reference-check.js](../../ci/reference-check.js).

## Open gates

- None specific to #356 or #357.
- #325 is OPEN as the documentation-family umbrella (see DOCS-001).

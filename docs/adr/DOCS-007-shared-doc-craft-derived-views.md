---
id: DOCS-007
status: accepted
---

# DOCS-007 — Shared doc craft and derived-view regeneration (F2/F3)

## Decision

- Each declared derived view in `derived` MUST be regenerated and must match its source when its inputs change (`derived-regenerate`).
- Doc-skill craft guidance has canonical files under `skills/documentation/references/` and is materialized into each consuming skill's local `references/documentation/_shared/` path, with byte parity checked by the repository sync gates.

## Context

| Issue | Subject |
| --- | --- |
| [#356](https://github.com/dyphn1/Harness-everything/issues/356) | Share documentation craft across doc skills (#325) |
| [#357](https://github.com/dyphn1/Harness-everything/issues/357) | Check derived views with regenerate-equals (#325) |

## Why

Four document skills had no shared writing rules ([#325](https://github.com/dyphn1/Harness-everything/issues/325)). An earlier audit had also found that indexes kept by hand drift from their sources.

## Rejected alternatives

- **Let the check run the generator.** Reading a configuration must never execute a command from it. The agent runs the generator in an authorized step, and the check compares the bytes ([#357](https://github.com/dyphn1/Harness-everything/pull/357)).
- **Compare a hash of the source only.** It does not show that the derived text is correct.
- **Make the limit on prose a gate.** More than 50% prose gives a reminder and never changes the result ([#356](https://github.com/dyphn1/Harness-everything/pull/356)).

## Limits

- Each change had one paired task with one run per arm. The first showed that the writing rules were delivered and used, not that the writing improved. The second showed better evidence with the same outcome.

## Evidence

- Implementation: [doc-obligations.js](../../skills/documentation/spec-write/scripts/doc-obligations.js) (`derived-regenerate` capability), canonical [writing-craft.md](../../skills/documentation/references/writing-craft.md) and [maintenance.md](../../skills/documentation/references/maintenance.md). The four skill-local copies are generated consumers, not independent sources.
- Tests: [docs-derived-views-behavior.test.js](../../ci/docs-derived-views-behavior.test.js), [docs-prose-share-remind-behavior.test.js](../../ci/docs-prose-share-remind-behavior.test.js).
- Repo-wide gate, not row-specific: [reference-check.js](../../ci/reference-check.js).

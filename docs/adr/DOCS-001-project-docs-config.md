---
id: DOCS-001
status: accepted
---

# DOCS-001 — Project docs config resolution (D5)

## Decision

- The committed, host-neutral `.agents/harness-everything/project-docs.json` wholly overrides differing host `projectDocs` values.
- `AGENTS.md` is never a configuration source.
- When the project file overrides a differing host value, the resolver reports `project-overrides-host`.

## Context

| Issue | Subject |
| --- | --- |
| [#325](https://github.com/dyphn1/Harness-everything/issues/325) | Documentation family, PRD/ADR governance and doc-change workflow |

- Contract: [document-lifecycle.md § Configuration (D5)](../doc-governance/document-lifecycle.md#configuration-d5).

## Why

Each host kept its own copy of the document settings, the first one found won, and two skills read them with two different resolvers. The same repository could therefore be judged by different rules, depending on the host ([#325](https://github.com/dyphn1/Harness-everything/issues/325)).

## Rejected alternatives

- **Read the settings from `AGENTS.md`.** It is prose, it cannot be parsed reliably, and it drifts.
- **Merge the project file with the host settings field by field.** The project file replaces them as a whole, and a difference is reported.
- **Borrow the settings of another host when the active one has none.** The answer is "none", with a suggestion to create the project file.

## Evidence

- Implementation: [project-docs-resolver.js](../../skills/documentation/spec-write/scripts/project-docs-resolver.js) (`project-overrides-host`), [doc-check.js](../../skills/documentation/spec-write/scripts/doc-check.js).
- Test: [docs-project-config-behavior.test.js](../../ci/docs-project-config-behavior.test.js).
- Repo-wide gate, not row-specific: [reference-check.js](../../ci/reference-check.js).
- `AGENTS.md` exclusion is stated in [document-lifecycle.md](../doc-governance/document-lifecycle.md) (configuration table). The resolver has no `AGENTS.md` read path.
- Config in this repo: [project-docs.json](../../.agents/harness-everything/project-docs.json).

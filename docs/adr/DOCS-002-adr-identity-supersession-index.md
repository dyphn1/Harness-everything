---
id: DOCS-002
status: accepted
---

# DOCS-002 — ADR/REQ identity, supersession and generated index (D6.1–D6.4)

## Decision

- ADR IDs are `<DOMAIN>-NNN` (domain 2–10 uppercase alphanumerics, at least 3 digits). The domain must be declared in `domains`.
- `status` is required and uses `proposed` / `accepted` / `rejected` / `superseded`.
- Aliases and `legacy:` references resolve to one document. Self-aliases and collisions are diagnosed.
- A `supersedes` edge takes effect only from an `accepted` ADR to a target already `superseded`. Cycles are diagnosed.
- `conflicts_with` stays a recorded conflict until an effective `supersedes` edge exists.
- The index in `docs/doc-governance/governed-index.md` is generated, not hand-written.

## Context

| Issue | Subject |
| --- | --- |
| [#325](https://github.com/dyphn1/Harness-everything/issues/325) | Documentation family, PRD/ADR governance and doc-change workflow |

- Contract: [document-lifecycle.md § IDs](../doc-governance/document-lifecycle.md#ids-aliases-and-references-d62-d68), [§ Supersession](../doc-governance/document-lifecycle.md#supersession-d63-d64).

## Why

An earlier audit of a large document set found a decision number used twice, status lists kept by hand that disagreed with their sources, and logs treated as rules ([#325](https://github.com/dyphn1/Harness-everything/issues/325)).

## Rejected alternatives

- **One global number series for requirements.** Numbers grow long and say nothing about the subject.
- **Numbers per requirements document.** They change when a document is split or merged.
- **A `superseded_by` field.** It is derived from `supersedes` in the index, so it does not need to be kept by hand.
- **A fixed order of authority between owner, ADR, PRD and ticket.** It contradicted the separate role of each document. Only `supersedes` or a recorded owner decision settles a conflict.

## Evidence

- Implementation: [doc-lifecycle.js](../../skills/documentation/spec-write/scripts/doc-lifecycle.js) (`ADR_ID`, `unknown-domain`, `supersede-cycle`).
- Test: [docs-lifecycle-behavior.test.js](../../ci/docs-lifecycle-behavior.test.js).
- Repo-wide gate, not row-specific: [reference-check.js](../../ci/reference-check.js).
- Generator: [governed-index.md](../doc-governance/governed-index.md), produced by `doc-lifecycle.js index` (see `derived` in [project-docs.json](../../.agents/harness-everything/project-docs.json)).

# Document Governance: History

What was tried, why it changed and what was removed. For the current behavior, see [README.md](README.md).

## Safe checks

The first checks handled malformed files, renamed paths and unusual names without losing data or passing by accident.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#9](https://github.com/dyphn1/Harness-everything/issues/9) | Docs governance fixes before next release: CHANGELOG ordering, stale audit, missing community files, nested sub-skill version lockstep | 2026-08-28 |
| [#331](https://github.com/dyphn1/Harness-everything/issues/331) | fix(project-docs): host-only init overwrites a malformed manifest | 2026-10-20 |
| [#335](https://github.com/dyphn1/Harness-everything/issues/335) | fix(doc-lifecycle): bind deleted and renamed paths to baseline evidence | 2026-10-20 |
| [#341](https://github.com/dyphn1/Harness-everything/issues/341) | refactor(doc-lifecycle): phased snapshot boundary, conformance suite, obligation contract & guidelines | 2026-11-17 |
| [#383](https://github.com/dyphn1/Harness-everything/issues/383) | fix(doc-lifecycle): make ** glob branches match line terminators | 2026-10-31 |
| [#618](https://github.com/dyphn1/Harness-everything/issues/618) | lifecycle inventory omits unstaged deletions that the raw Git oracle counts | 2026-12-05 |

## A pilot that did not pay off

A runtime credited document checks inside a workflow. It never collected enough real use to justify itself and was removed; [DOCS-006](../adr/DOCS-006-reconciliation-pilot.md) records the decision.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#553](https://github.com/dyphn1/Harness-everything/issues/553) | refactor(e1): retire the opt-in doc-reconciliation runtime and old credit contract | 2026-11-28 |

## A smaller strict area

The strict tier was narrowed to files that define the rules, and diagrams became the first choice for explanations.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#401](https://github.com/dyphn1/Harness-everything/issues/401) | doc-governance: narrow trust surface so unrelated CI/package edits stop requiring U5 review | 2026-11-10 |
| [#437](https://github.com/dyphn1/Harness-everything/issues/437) | discussion(docs): diagram-first document derivation with a restricted CLI, error handling as the first subtree | 2026-12-05 |

## Topic folders

On 2026-12-23 the documents moved into topic folders. Outdated audits and plans were deleted, and the decision records were shortened.

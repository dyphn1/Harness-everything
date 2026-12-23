---
id: DOCS-006
status: superseded
---

# DOCS-006 — Doc reconciliation pilot (S1 default-OFF, F4 limited credit)

> **Superseded by an owner decision, not by another ADR.** [#553](https://github.com/dyphn1/Harness-everything/issues/553) retired the pilot on 2026-11-27 and removed its runtime. Every `HARNESS_DOC_RECONCILIATION_PILOT` value is now ignored. The [full record](https://github.com/dyphn1/Harness-everything/blob/3b8f1a4c4ff80578ae14bfca85fca703aa95f7bf/docs/adr/DOCS-006-reconciliation-pilot.md) and the [operating guide](https://github.com/dyphn1/Harness-everything/blob/3b8f1a4c4ff80578ae14bfca85fca703aa95f7bf/docs/doc-workflow-reconciliation.md) stay in Git.

## Decision

- The pilot was OFF by default and ran only with `HARNESS_DOC_RECONCILIATION_PILOT=1`.
- It failed closed: untrusted evidence was withheld, not credited.
- It could credit `doc-lint` and `link-check` from a host-captured run, `quality-review` from an independent reviewer, and `conflict-check` from a complete corpus, on Claude Code only.
- Every other capability stayed withheld. Expansion needed the #341 E1 decision.

## Why it ended

- E1 never reached its target of 2–3 qualifying cycles; [#375](https://github.com/dyphn1/Harness-everything/pull/375) recorded zero.
- Live runs credited only `doc-lint` and `link-check`. The other two had mechanism tests only.
- The unused path was expensive: removing it cut the Windows self-regression job from 57.5 to 20.1 minutes, one run each ([#553](https://github.com/dyphn1/Harness-everything/issues/553)).

## What remains

- The document checker, obligations and evidence scripts, the policy check, and provider suggestions; see [document-lifecycle.md](../doc-governance/document-lifecycle.md#current-state).
- [E1 pilot retirement and retained document controls](../hosts/platform-capabilities.md#e1-pilot-retirement-and-retained-document-controls-553) lists what each host keeps.

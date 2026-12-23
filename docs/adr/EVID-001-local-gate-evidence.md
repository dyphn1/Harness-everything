---
id: EVID-001
status: proposed
---

# EVID-001 — What a local gate run proves

> Retrospective record of the shipped `npm run verify:all`. It stays `proposed` until the owner accepts it. The [first version](https://github.com/dyphn1/Harness-everything/blob/3b8f1a4c4ff80578ae14bfca85fca703aa95f7bf/docs/adr/EVID-001.md), with its source inventory and recorded runs, stays in Git.

## Decision

- `npm run verify:all` is the local evidence for a change. It runs the main CI gates in CI order and prints a report that can be pasted into a pull request.
- Every known gate appears in a completed report as `PASS`, `FAIL` or `UNCHECKED (<reason>)`. **A gate that did not run is `UNCHECKED` and never counts as passing.**
- A failed gate makes the command exit 1. An `UNCHECKED` gate does not.
- `--fast` runs a subset of the main gates before a push and reports the other main gates as `UNCHECKED`. The optional waza check does not depend on `--fast`: it runs whenever waza is installed, unless `--no-waza` is given. The Node 22 smoke tests run only with `--node22`.
- The local run **overlaps** hosted CI and does not replace it. Hosted CI also covers other systems, the Node 22 installation, and jobs with no local row.
- A recorded result is evidence only with its exact commit and its output.

## Context

- Pull requests #301 and #327 failed after the push because a gate had been skipped locally and nothing said so.
- Local and hosted results are separate layers, as are package, mechanism, live-host and behavior evidence ([AGENTS.md](../../AGENTS.md)).

```mermaid
flowchart LR
  A["Local change"] --> B["npm run verify:all"]
  B --> C{"Every executed gate passed?"}
  C -->|yes| D["Report is pull request evidence"]
  C -->|no| E["Exit 1"]
  B -. "not run" .-> F["UNCHECKED with a reason"]
  G["Hosted CI<br/>three systems, Node 22 floor"] -. "overlaps" .-> B
```

## Limits

- With `--clean`, a failure to prepare the worktree stops the run before any report exists.
- The document policy check is a separate hosted workflow and is not part of this command.
- Some worker sandboxes cannot finish the run, so the coordinator runs it.

## Evidence

- Implementation: [gates-run.js](../../scripts/gates-run.js). The current gate list is in [AGENTS.md](../../AGENTS.md) and is not repeated here.
- Observed full run: 13 PASS, 0 FAIL, 3 UNCHECKED at `c170a96c`, with the log digest ([verification.md](../../benchmarks/results/codex-pr-metadata-2026-10-26/verification.md)).

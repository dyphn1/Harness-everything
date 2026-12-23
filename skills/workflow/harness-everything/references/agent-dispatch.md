# Agent dispatch CLI

Use the installed `harness-everything` skill's CLI to inspect runner constraints, lint packets before dispatch, and run a packet with a selected runner. It reads the adjacent `runner-profiles.json`; Codex reports are finalized by the bundled report writer.

When choosing a host or preparing a packet, see the [cross-platform host experience reference](host-experience.md) (`<this-skill-dir>/references/host-experience.md`) for scoped lessons and their evidence.

```bash
node "<harness-everything-skill>/scripts/worker-dispatch.js" explain codex
node "<harness-everything-skill>/scripts/worker-dispatch.js" lint --runner codex --packet packet.md
node "<harness-everything-skill>/scripts/worker-dispatch.js" --runner codex --model <model> --packet packet.md --worktree <worktree> --scratch <absolute-scratch> --report report.md
```

Replace `codex` with `agy` or `opencode` to inspect or use those runners. `explain` lists the stored runner limits; `lint` checks a packet against them before dispatch. The CLI supports `--help` and JSON output with `--json`.

For general tier routing, see `<this-skill-dir>/references/triage-and-tiers.md`.

## Structured review findings (opt-in)

Reviewer packets may opt in by naming a fresh, worktree-relative `.w/review-findings.json` sidecar and the pinned reviewed base and head in the packet's write-set. Confirm the path is absent before dispatch so a prior run cannot satisfy this run's handoff. Keep the Markdown review summary and its normal terminal `STATUS` line. Follow the `code-review` skill's references/review-findings.md contract and use its scripts/review-findings.js checker and renderer; this is an explicit handoff, not a dispatch permission or verdict change.

The reviewer writes raw v1 JSON to the sidecar. Codex writes only that sidecar and returns the Markdown review in its final output for dispatch to capture with `-o` and finalize. OpenCode and agy write both the report and sidecar according to their worker-writes profiles; agy packet paths must be worktree-relative. Direct `claude -p` is outside dispatch profiles; if it uses the sidecar convention, its caller still owns Markdown capture or writing.

After the run, the coordinator collects the sidecar from the assigned worktree and preserves it with the run artifacts. Accept only a regular file inside that worktree; reject symlinks and paths that resolve outside it. From the trusted checkout, run the `code-review` skill's checker with the coordinator-pinned base and head (and repository path when needed). Exit 0 is eligible for recipient review, exit 2 is invalid, exit 3 is unchecked, and an absent sidecar means no structured evidence. None of these outcomes rewrites the Markdown verdict or grants permission. The recipient selects finding IDs; the coordinator runs the renderer with `--accept` and those IDs before preparing a handoff.

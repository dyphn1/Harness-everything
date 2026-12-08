# Agent dispatch CLI

Use the installed `harness-everything` skill's CLI to inspect runner constraints, lint packets before dispatch, and run a packet with a selected runner. It reads the adjacent `runner-profiles.json`; Codex reports are finalized by the bundled report writer.

When choosing a host or preparing a packet, see the [cross-platform host experience reference](host-experience.md) (`<this-skill-dir>/references/host-experience.md`) for scoped lessons and their evidence.

```bash
node "<harness-everything-skill>/scripts/dispatch.js" explain codex
node "<harness-everything-skill>/scripts/dispatch.js" lint --runner codex --packet packet.md
node "<harness-everything-skill>/scripts/dispatch.js" --runner codex --model <model> --packet packet.md --worktree <worktree> --scratch <absolute-scratch> --report report.md
```

Replace `codex` with `agy` or `opencode` to inspect or use those runners. `explain` lists the stored runner limits; `lint` checks a packet against them before dispatch. The CLI supports `--help` and JSON output with `--json`.

For general tier routing, see `<this-skill-dir>/references/triage-and-tiers.md`.

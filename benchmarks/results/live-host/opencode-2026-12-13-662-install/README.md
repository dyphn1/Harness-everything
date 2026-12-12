# OpenCode 2.4.1 — README install recipes, live (2026-12-13, #662)

One coordinator run on macOS 26.6 (Darwin 25.6, arm64), OpenCode `2.4.1`, Node 24.22.1. Candidate: Harness `91ccae03` (branch `fix/662-opencode-artifact-root`). The installed `harness-enforcement.js` sha256 `af47da70…8465` equals `opencode-plugin/index.mjs` at that commit in every run. An earlier run on `013066a6` gave the same results; it was repeated because the entry changed afterwards.

## Method

[`run.sh`](run.sh) runs each case like this:

1. Create a fresh `HOME` with no `XDG_*` variables, plus an external project directory outside the source checkout.
2. Extract the README command block verbatim (`<!-- opencode-install:global|project -->`) and run it.
3. Start a long-lived `opencode serve` with a random `OPENCODE_PASSWORD`, then send one prompt with `opencode run --server … -m opencode/hy4-flash-free`.
4. Wait 45 s for post-turn plugin work, stop the server, and list every file under the fresh `~/.agents`.

Paths in the logs are replaced by `<RUN>` / `<HARNESS_SOURCE>`.

## Results

| Case | Recipe | Router | Session / observation state | Evidence |
|---|---|---|---|---|
| Global (`~/.config/opencode`) | exit 0 | ran: 0 `router-unavailable`; the model emitted the injected label contract | `workflow-run.json`, `current-session`, System One observation index/session/text, session-workspace map (6 files) | [g1.txt](g1.txt) |
| External project (`<project>/.opencode`) | exit 0 | ran (same signals) | 6 files | [p1.txt](p1.txt) |
| Degraded control (global recipe, then the bundle's `hooks/` removed) | exit 0 | `[Harness] OpenCode router-unavailable (runtime-incomplete-hookScripts; count=1)` on server stderr | none | [d1.txt](d1.txt) |

## What this does and does not establish

- **Establishes:** both documented recipes produce a plugin that OpenCode 2.4.1 loads on a long-lived server in a clean HOME outside the source checkout. The router runs, and session plus observation state persists. An incomplete bundle degrades without writing state.
- **Does not establish:**
  - User visibility of the degraded notice. The once-per-session notice goes to model context, and the model's reply did not repeat it. The user-visible signal observed was the server stderr warning only.
  - Other OpenCode versions or other OSes.
  - npm-package install.
  - Ledger lessons, cancellation, or session create/delete reset.
- The label contract in the model's output is indirect evidence of context injection, not a captured injection trace.

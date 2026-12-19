# Antigravity (agy)

## Reads from this repo
- `AGENTS.md` (and `GEMINI.md`) natively; project root dir is `.agents/` (there is no `.antigravity/`).
- `.agents/agents/*.md` (generated roles; `tools` uses only documented names — an unmapped name can hang the subagent), `.agents/rules/*.md`.
- `.agents/hooks.json` and `mcp_config.json` need workspace trust; CLI permissions, sandbox and model are user-level only (`~/.gemini/antigravity-cli/settings.json`).

## Known issues
| Date | Issue | Evidence |
|---|---|---|
| 2026-12-19 | `trigger: glob` rules never entered context, neither after `read_file` on a matching file nor after writing `v2/README.md` (agy 1.6.1 CLI); agy's builtin docs list only `always_on` / `model_decision`. Generated rules use `trigger: model_decision` with the paths in the description. | executed (Helium review + coordinator write probe) |
| 2026-12-19 | With `model_decision`, both rule descriptions are in context from session start, but the bodies are not loaded automatically after reading a matching file; the agent must choose to open them. Rules that must always apply belong in `AGENTS.md`. | executed (coordinator probe, 17e22984) |
| 2026-12-19 | Live: agy lists the four `harness-*` subagents from a fresh clone and loads `AGENTS.md` into its user rules. | executed |
| 2026-12-19 | The repo already uses `.agents/` for the error ledger and `.agents/plugins/marketplace.json`; agy treats `.agents/plugins/<name>/` as project plugins. No error observed, not specifically tested. | inconclusive |
| 2026-12-19 | Ledger reading: Helium fully read 7 of 51 `E-*.md` records and scanned the rest via `index.jsonl`, despite the packet asking for all. | executed (report) |

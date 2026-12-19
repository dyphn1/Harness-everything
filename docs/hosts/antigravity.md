# Antigravity (agy)

## Reads from this repo
- `AGENTS.md` (and `GEMINI.md`) natively; project root dir is `.agents/` (there is no `.antigravity/`).
- `.agents/agents/*.md` (generated roles; `tools` uses only documented names — an unmapped name can hang the subagent), `.agents/rules/*.md`.
- `.agents/hooks.json` and `mcp_config.json` need workspace trust; CLI permissions, sandbox and model are user-level only (`~/.gemini/antigravity-cli/settings.json`).

## Known issues
| Date | Issue | Evidence |
|---|---|---|
| 2026-12-19 | A `trigger: glob` rule was not injected after `read_file` on a matching file; agy's builtin docs list only `always_on` / `model_decision`. Generated rules now use `trigger: model_decision` with the paths in the description. Whether `glob` fires on edit is untested. | executed (Helium, pr702-review) + inconclusive (edit) |
| 2026-12-19 | Live: agy lists the four `harness-*` subagents from a fresh clone and loads `AGENTS.md` into its user rules. | executed |
| 2026-12-19 | The repo already uses `.agents/` for the error ledger and `.agents/plugins/marketplace.json`; agy treats `.agents/plugins/<name>/` as project plugins. No error observed, not specifically tested. | inconclusive |
| 2026-12-19 | Ledger reading: Helium fully read 7 of 51 `E-*.md` records and scanned the rest via `index.jsonl`, despite the packet asking for all. | executed (report) |

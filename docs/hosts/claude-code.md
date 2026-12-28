# Claude Code

The [platform matrix](platform-capabilities.md) describes the macOS sessions on Claude Code 2.1.358 (2026-12-26), including secret masking and subagent behavior. The owner also reported local sessions on 2.1.353 (2026-12-19).

## Reads from this repo
- `AGENTS.md` natively **only while the repo has no `CLAUDE.md`** (2.1.277+). Do not add a root `CLAUDE.md`.
- `.claude/agents/*.md` (generated roles), `.claude/rules/*.md` (`paths:` rules load when a matching file is read or edited).
- `.claude/settings.json` would be honoured for hooks and deny/ask rules at once, allow rules only after workspace trust; not committed (owner 2026-12-19).

## Known issues
| Date | Issue | Evidence |
|---|---|---|
| 2026-12-19 | `.gitignore` ignored all of `.claude/`; narrowed to commit only `agents/` and `rules/`. | executed (`git check-ignore`) |
| 2026-12-19 | v2 hooks live in user `~/.claude/settings.json`; committing them too would fire every hook twice. | source-traced |
| 2026-12-19 | Live: `claude -p --model haiku --setting-sources project,local` in a clone lists the four `harness-*` agents; the main checkout without them answers NONE. | executed |
| 2026-12-19 | The monitor-cron experience is addressed to Claude Code only (no session cron on other hosts). | source-traced |

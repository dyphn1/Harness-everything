# OpenCode (V2 only)

To install the plugin, follow [its README](../../opencode-plugin/README.md).

## Reads from this repo
- `AGENTS.md` natively (searched upward; nested ones load on file read); `CLAUDE.md` only as a fallback.
- `.opencode/agents/*.md` (generated roles, `mode: subagent`), `.opencode/commands/`, `.opencode/plugins/*.{js,ts}`, project `opencode.json(c)`. No path-scoped rules.

## Known issues
| Date | Issue | Evidence |
|---|---|---|
| 2026-12-19 | Live: `opencode debug agents --standalone` in a clone lists the four `harness-*` agents as `mode: subagent`. | executed |
| 2026-12-19 | Local user config uses singular `permission` / `plugin` keys where the docs show plural; which one 2.4.1 honours is not live-tested. | inconclusive |
| 2026-12-19 | Skills are read from `.opencode/skills`, `.claude/skills` and `.agents/skills`, not the repo's `skills/`; repo skill dirs stay out (owner 2026-12-19). | source-traced (docs) |

# Host Notes

Different hosts have different strengths. Harness gives each one a path to the same purpose and does not force identical features. When one host does something best, the others learn from it.

## Shared documents

| Document | Read it for |
| --- | --- |
| [platform-capabilities.md](platform-capabilities.md), [platform-compatibility.json](platform-compatibility.json) | What works where, and the evidence for it |
| [troubleshooting.md](troubleshooting.md) | Setup, hooks and host problems |
| [openai-plugin.md](openai-plugin.md), [codex-action-gate.md](codex-action-gate.md) | The Codex package and its action gate |
| [claude-plugin-certification.md](claude-plugin-certification.md) | What the Claude Code plugin may contain |
| [history.md](history.md) | How host support changed |

Cursor and Copilot have documented support for standalone skills. The installer can write to Continue, but whether Continue finds the skills is unknown. Publishing to the ChatGPT Plugin Directory is still open.

## Notes per host

One file per host, and one for the four hosts without hooks: what it reads from this repo, and known issues found by live runs. Shared rules live in [AGENTS.md](../../AGENTS.md) and [multi-agent-roles.md](../multi-agent/multi-agent-roles.md); a problem that only one host has goes in that host's file, with date, version and evidence label (`executed` / `source-traced` / `inconclusive`).

| Host | File | Tested version |
|---|---|---|
| Claude Code | [claude-code.md](claude-code.md) | 2.1.353 |
| Codex CLI | [codex.md](codex.md) | 0.178.0 |
| Antigravity (agy) | [antigravity.md](antigravity.md) | 1.6.1 |
| OpenCode | [opencode.md](opencode.md) | 2.4.1 (V2 only) |
| Cursor, GitHub Copilot, Continue, Hermes | [advisory-hosts.md](advisory-hosts.md) | None live |

## Open work

| Issue | Subject |
| --- | --- |
| [#674](https://github.com/dyphn1/Harness-everything/issues/674) | fix(codex): Stop hook output may not match the Codex hook contract, so workflow reminders likely never reach the model |
| [#577](https://github.com/dyphn1/Harness-everything/issues/577) | track(upstream/codex): sessionend 3s clamp convergence after #380 |
| [#514](https://github.com/dyphn1/Harness-everything/issues/514) | test(agy): retain real-host plugin lifecycle evidence before live capability sign-off |
| [#122](https://github.com/dyphn1/Harness-everything/issues/122) | fix(codex): plugin-bundled hooks are not mounted/discovered by live host |
| [#110](https://github.com/dyphn1/Harness-everything/issues/110) | fix(codex): align action-gate with PermissionRequest and execpolicy approval semantics |
| [#82](https://github.com/dyphn1/Harness-everything/issues/82) | [Compatibility] evaluate standalone skills vs plugin support across agent platforms |
| [#75](https://github.com/dyphn1/Harness-everything/issues/75) | feat(distribution): publish Harness-everything to the ChatGPT Plugin Directory |

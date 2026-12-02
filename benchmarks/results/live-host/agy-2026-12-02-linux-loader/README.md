# Antigravity CLI Linux plugin loading for #514

| Field | Observed value |
| --- | --- |
| Host | Antigravity CLI 1.5.21 |
| OS | Debian GNU/Linux 13.7, x86_64, kernel 6.18.64 |
| Node | 24.22.3 |
| Harness | 1.5.3 at `970f168455e75a5a42b2181e9074b57c78fd7017` |
| Scope | Global package in a disposable home. Separate clean home for the project-only probe and its control. |

## Loader checks

Commands below use a disposable profile and a local checkout.

| Command or check | Observed result |
| --- | --- |
| `agy plugin validate --json ./plugins/harness-everything` | Validation succeeded. The host selected `.antigravity-plugin/plugin.json` and found 28 skills, one rule and one hook. It reported two warnings for the other hosts' `hooks/hooks.json` and `plugin.json` plus a no-logo note. |
| `agy plugin validate --strict --json ./plugins/harness-everything` | Exit 1 with those two warnings. |
| `agy plugin install <checkout>/plugins/harness-everything` | The CLI installed the package under `<profile>/.gemini/config/plugins/harness-everything`. The installed root `hooks.json` was byte-identical to the source. |
| `agy plugin list --json` | The installed plugin appeared enabled at version 1.5.3 with the `harness-everything` hook and `AGENTS.md` rule. The separate clean profile listed zero global plugins. |

## Lifecycle evidence

A temporary Git workspace carried the package at `.agents/plugins/harness-everything/`. A second Git workspace using the same clean profile had no project plugin. In each workspace, `agy --print-timeout 12s --print "Reply with HELLO, with no tool calls." --output-format json` stopped at Google authentication. Neither run produced a lifecycle trace. Project-only loading and global/project isolation therefore remain open.

| Acceptance item | Evidence and disposition |
| --- | --- |
| Global loader | Linux CLI 1.5.21 validation, install and list confirmed above. The macOS and Windows lifecycle samples remain scoped to their recorded versions. |
| Project-only loader and IDE write tools | Earlier macOS CLI evidence covers temporary project-scope hook discovery. Windows CLI 1.5.17 exercised `write_file` inside and outside its subdirectory workspace. Full isolation and IDE-specific `write_to_file`, `replace_file_content` and `multi_replace_file_content` remain unchecked. |
| `PostToolUse` outcome | Earlier macOS and Windows shell traces lack structured exit status. The Windows trace preserved unset verification timestamps. Verification credit requires a structured success outcome. |
| `Stop` | The Windows CLI test observed `NO_TOOL_CALL`, with one continuation for a pending edit and a later allow. Live `model_stop` remains unchecked. |

Sources: [PR #513 and macOS host evidence](../agy-2026-11-23/README.md), [Windows read-only handoff](../agy-2026-11-26-516-read-only/README.md), [Windows CLI #516 acceptance](https://github.com/dyphn1/Harness-everything/issues/516#issuecomment-7182359426). Upstream outcome and wait-marker tracking continues under [#538](https://github.com/dyphn1/Harness-everything/issues/538).

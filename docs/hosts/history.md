# Hosts: History

What was tried, why it changed and what was removed. For the current behavior, see [README.md](README.md).

## Packages for each host

Manifests, hook lists and copied files had to match what each host really loads. Many early packages looked correct and silently did nothing.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#37](https://github.com/dyphn1/Harness-everything/issues/37) | fix(opencode-plugin): plugin.json declares 2 of 5 hooks; circuit-breaker is unreachable and untested in CI | 2026-09-20 |
| [#72](https://github.com/dyphn1/Harness-everything/issues/72) | feat(plugin): package Harness-everything skills as an OpenAI Plugin for ChatGPT/Codex | 2026-09-14 |
| [#78](https://github.com/dyphn1/Harness-everything/issues/78) | [Docs] Align platform capability docs with OpenAI/Codex plugin and add drift gate | 2026-09-11 |
| [#86](https://github.com/dyphn1/Harness-everything/issues/86) | plugin.json fails manifest validation: repository must be string, agents should be array | 2026-09-14 |
| [#102](https://github.com/dyphn1/Harness-everything/issues/102) | fix(claude-plugin): remove duplicate hooks registration that prevents 0.3.7-beta from loading | 2026-09-17 |
| [#109](https://github.com/dyphn1/Harness-everything/issues/109) | fix(plugin): plugin:sync deletes the Codex-only action-gate PostToolUse adapter | 2026-09-15 |
| [#127](https://github.com/dyphn1/Harness-everything/issues/127) | fix(opencode-plugin): opencode only auto-loads *.ts/*.js — documented .mjs install path silently no-ops (live-host confirmed) | 2026-09-17 |
| [#210](https://github.com/dyphn1/Harness-everything/issues/210) | fix(codex): make packaged helper scripts self-contained and retire legacy tier-router guidance | 2026-09-21 |

## OpenCode, V2 only

OpenCode changed its plugin interface. Support for the old one was removed, and event names were taken from a live session.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#362](https://github.com/dyphn1/Harness-everything/issues/362) | OpenCode 2 fails to load the plugin: named-export-only module rejected (SchemaError at ["default"]) | 2026-10-23 |
| [#450](https://github.com/dyphn1/Harness-everything/issues/450) | opencode: steering/retry turn lifecycle can overwrite a pending prompt route | 2026-12-02 |
| [#453](https://github.com/dyphn1/Harness-everything/issues/453) | opencode: remove OpenCode 1.x (V1 named-export) support | 2026-11-24 |
| [#509](https://github.com/dyphn1/Harness-everything/issues/509) | fix(opencode): ledger lessons never queue because the v2 shell tool is named shell | 2026-11-22 |
| [#662](https://github.com/dyphn1/Harness-everything/issues/662) | fix(opencode): README global install layout never resolves the Harness runtime (router-unavailable) | 2026-12-12 |
| [#668](https://github.com/dyphn1/Harness-everything/issues/668) | opencode: make an unavailable Harness runtime discoverable to the user, not only to the model and server log | 2026-12-21 |

## Codex and Antigravity in daily use

Updates stopped breaking sessions that were still running, and the Stop reminder learned the limits of each host.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#323](https://github.com/dyphn1/Harness-everything/issues/323) | fix(codex): compat-hook update deletes the runtime live sessions still use, and can reinstall from a feature worktree | 2026-11-02 |
| [#516](https://github.com/dyphn1/Harness-everything/issues/516) | fix(agy): Verify-Before-Claim stop loop and verification-detection failures on Windows Antigravity | 2026-11-26 |
| [#642](https://github.com/dyphn1/Harness-everything/issues/642) | fix(agy): Stop gate misses documented MAX_FORCED_INVOCATIONS and continuation_active | 2026-12-06 |
| [#704](https://github.com/dyphn1/Harness-everything/issues/704) | feat(codex): compact CLI workflow and bounded evidence-backed Stop continuation | 2026-12-19 |

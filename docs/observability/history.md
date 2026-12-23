# Observability: History

What was tried, why it changed and what was removed. For the current behavior, see [README.md](README.md).

## Counting skills correctly

Counts differed between hosts because each one loads skills in its own way. A scan of the sessions was reconciled with the events.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#683](https://github.com/dyphn1/Harness-everything/issues/683) | fix(usage): skill counts miss Claude injected/shell loads, relative Codex paths, OpenCode V2 and Hermes | 2026-12-16 |

## Choosing a usage tool

The repository built its console on `codeburn`, added optional session browsing through AgentsView, and planned a deeper integration. The author has since moved to token-monitor; no final decision is recorded.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#676](https://github.com/dyphn1/Harness-everything/issues/676) | feat(console): cross-agent usage console built on codeburn, with Harness scripts and training actions | open |
| [#678](https://github.com/dyphn1/Harness-everything/issues/678) | feat(ui): AgentsView integration architecture and local-first console shell | open |

# Multi-Agent Work: History

What was tried, why it changed and what was removed. For the current behavior, see [README.md](README.md).

## From a template to managed workers

The first version described a shared memory that had no code behind it. Real use led to one-shot workers started by a command that knows the limits of each runner.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#1](https://github.com/dyphn1/Harness-everything/issues/1) | build-multi-agent-system: flagship "multi-agent SQLite memory" has zero implementation code | 2026-08-28 |
| [#26](https://github.com/dyphn1/Harness-everything/issues/26) | [Enhancement] Merge create-agent-launcher and build-multi-agent-system with agency-agents | 2026-08-31 |
| [#43](https://github.com/dyphn1/Harness-everything/issues/43) | refactor(multi-agent-workspace): split .harness/multi-agent - template and runtime state out, ADR zones resolved per repo | 2026-09-10 |
| [#466](https://github.com/dyphn1/Harness-everything/issues/466) | Dispatch launcher for one-shot runners (Avoid: stdin, TMPDIR, quota per key, no worker gh/network) | 2026-12-04 |
| [#468](https://github.com/dyphn1/Harness-everything/issues/468) | C8 one-shot runner template exits silently before dispatch (set -e + trailing && in validate_inputs) | 2026-11-21 |
| [#497](https://github.com/dyphn1/Harness-everything/issues/497) | fix(dispatch): readiness rejects 'READY.' and codex reasoning effort cannot be set | 2026-11-21 |
| [#610](https://github.com/dyphn1/Harness-everything/issues/610) | feat(dispatch): ship runner limits for codex, agy and opencode as data, a cli and a skill | 2026-12-04 |
| [#647](https://github.com/dyphn1/Harness-everything/issues/647) | feat(dispatch): agents with the plugin installed bypass the dispatch CLI and launch raw runner commands | 2026-12-08 |

## Trusting a report

A worker can say it finished. Checks for changed files and for the form of the report made that claim testable.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#464](https://github.com/dyphn1/Harness-everything/issues/464) | fix(report-writer): validate Codex host-label schema before stripping terminal metadata (P2) | 2026-11-20 |
| [#470](https://github.com/dyphn1/Harness-everything/issues/470) | Write-set checker misses tracked changes hidden by assume-unchanged / skip-worktree | 2026-11-20 |
| [#542](https://github.com/dyphn1/Harness-everything/issues/542) | follow-up(report): finalized-report check accepts padded BLOCKED but rejects padded DONE | 2026-12-01 |

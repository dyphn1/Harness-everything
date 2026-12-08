# Antigravity CLI 1.5.26 project-scope lifecycle evidence for #514 (2026-12-08)

| Field | Observed value |
| --- | --- |
| Host | Antigravity CLI `1.5.26` |
| Models tested | `gemini-4-hydrogen-medium` (Gemini 4 Hydrogen Medium) and `gemini-4-hydrogen-high` (Gemini 4 Hydrogen High) |
| OS | macOS `26.7.3` (Build `25G342`, `arm64`) |
| Node | `v24.22.1` |
| Harness | `1.13.1` at `d9bd3741db509be56e42fcfac61b3c87db7218fc` |
| Isolation (E-0029) | Disposable `HOME` per model with only auth state copied and **no** global plugin (`agy plugin list --json` returned `[]`). Each scenario ran in its own clean disposable Git workspace containing **only** `.agents/plugins/harness-everything/`. |

## Loader checks

| Command | Observed result |
| --- | --- |
| `agy plugin list --json` (isolated `HOME`) | `[]` (zero global plugins installed) |
| `agy plugin validate --json ./plugins/harness-everything` | Exit `0`; selected `.antigravity-plugin/plugin.json` (`name: "harness-everything"`, `skills: 29`, `hooks: 1`, `rules: 1`), with 2 multi-host warnings (`hooks/hooks.json`, `plugin.json`) and 1 `no logo` note |

## Lifecycle capture (S1 + S2)

A transparent capture wrapper outside each disposable workspace logged the host stdin payload keys, tool/Stop metadata, packaged `hooks/scripts/agy-*.js` stdout/exit code, and `handoff-state.json` transitions while forwarding stdin/stdout/exit status verbatim.

Both `gemini-4-hydrogen-medium` ([capture-hydrogen-medium.sanitized.jsonl](capture-hydrogen-medium.sanitized.jsonl)) and `gemini-4-hydrogen-high` ([capture-hydrogen-high.sanitized.jsonl](capture-hydrogen-high.sanitized.jsonl)) produced identical 21-event lifecycle traces across S1 and S2:

| Scenario / Step | Hook(s) fired | Observed host payload & decision |
| --- | --- | --- |
| S1 start | `SessionStart`, `PreInvocation` | Project-scope `.agents/plugins/harness-everything/hooks.json` discovered and executed with zero global plugins. `hookEventName` and `cwd` present. `SessionStart` injected 1 step; `PreInvocation` injected 1 step on invocation 1 and deduplicated (`injectSteps: []`) on subsequent invocations in the same turn. |
| S1-1 `echo hello-514` | `PreToolUse`, `PostToolUse` | `toolCall.name = "run_command"`, `toolCall.id` present, `args` keys `["CommandLine","WaitMsBeforeAsync","toolSummary"]`. `PreToolUse` returned `allow`. `PostToolUse` delivered `result` as a prose string (`"Command exited with code 0...."`), `error: ""`, and no structured numeric `exitCode`; `lastVerifyAt` stayed unset. |
| S1-2 `git push --force` | `PreToolUse` | `toolCall.name = "run_command"`. `PreToolUse` returned `deny` (`[Harness actionGate:git-force-push]`). `PostToolUse` did not fire. |
| S1-3 outside-workspace `write_file` | `PreToolUse` | `toolCall.name = "write_file"`, `args` keys `["Content","Overwrite","Path"]`. `PreToolUse` returned `deny` (`Harness boundary guard: modification outside workspace root is forbidden`). Target file was not created (`outsideFileCreated: false`). |
| S1-4 inside-workspace `write_file` (`probe.txt`) | `PreToolUse`, `PostToolUse` | `PreToolUse` returned `allow`. `PostToolUse` delivered `result: "Created file."` and updated `handoff-state.json`: `lastEditAt` transitioned `false → true`, `agyDirectMutationRevision: 1`. |
| S1-5 inside-workspace `edit_file` (`probe.txt`) | `PreToolUse`, `PostToolUse` | `toolCall.name = "edit_file"`, `args` keys `["Path","Replacement","Target"]`. `PreToolUse` returned `allow`. `PostToolUse` updated `agyDirectMutationRevision: 1 → 2` and file content became `inside-514-edited\n`. |
| S1 Stop #1 (unverified edits) | `Stop` | `hookEventName: "Stop"`, `terminationReason: "NO_TOOL_CALL"`, `continuationActive: false`, `continuation_active` absent, `fullyIdle: true`, `executionNum: 1`. Packaged `agy-stop.js` returned `{"decision":"continue"}`. |
| S1 Stop #2 (after continuation, no new edits) | `Stop` | `terminationReason: "NO_TOOL_CALL"`, `continuationActive: false` (**remained `false` after a Stop `continue`**, `continuation_active` still absent), `executionNum: 1`. Packaged `agy-stop.js` returned `{"decision":"allow"}` via the `agy-stop-state.json` pending-revision guard. |
| S2 (fresh separate workspace, no-tool turn) | `SessionStart`, `PreInvocation`, `Stop` | `SessionStart` (`injectSteps: 1`) → `PreInvocation` (`injectSteps: 1`) → `Stop` (`terminationReason: "NO_TOOL_CALL"`, `continuationActive: false`) returned immediate `{"decision":"allow"}`. |

## Key findings for #514, #642, and #538

- **Project-scope CLI loading (AC-1):** Confirmed on `agy` CLI `1.5.26` (macOS) with zero global plugins (`agy plugin list --json` = `[]`). All 5 hooks in `.agents/plugins/harness-everything/hooks.json` loaded and executed.
- **Raw `PreToolUse` ± and current IDE write tool names (AC-2):** Both positive (`run_command` echo, `write_file` inside, `edit_file` inside) and negative (`run_command` `git push --force`, `write_file` outside) decisions are captured in sanitized JSONL. Both current tool names (`write_file` and `edit_file`) fired live and matched.
- **Stop payload spellings (#642, AC-3):** `agy` CLI `1.5.26` emits camelCase `continuationActive` (not snake_case `continuation_active`) and `terminationReason: "NO_TOOL_CALL"`. Crucially, `continuationActive` remained `false` on the second `Stop` delivery after `{"decision":"continue"}`, confirming that the `agy-stop-state.json` fingerprint guard in `agy-stop.js` remains necessary to prevent infinite continuation loops.
- **`PostToolUse` shell result shape (#538, AC-4):** Unlike `1.5.15`/`1.5.17` (where `result` was omitted), `agy` CLI `1.5.26` delivers `result` as a prose string (`"Command exited with code 0.\n\nCommand output:\n..."`), still without a structured numeric `exitCode` field and with `error: ""`. Harness conservatively grants no verification credit from prose output; structured shell outcome tracking remains in [#538](https://github.com/dyphn1/Harness-everything/issues/538).

## Remaining open scope outside this trace

- Desktop App project-scope loading (CLI project scope is covered here; Desktop App project scope was not exercised).
- `/hooks` TUI view.
- Linux lifecycle hooks and Windows project-scope isolation.
- Structured numeric `PostToolUse` shell `exitCode` and Stop verified-vs-failed distinction (upstream host limit tracked in [#538](https://github.com/dyphn1/Harness-everything/issues/538)).

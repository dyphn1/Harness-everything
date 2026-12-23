# Cross-agent usage console

Tracking issue: [#676](https://github.com/dyphn1/harness-everything/issues/676). Related: [#598](https://github.com/dyphn1/harness-everything/issues/598) (observation collector), [#83](https://github.com/dyphn1/harness-everything/issues/83) (telemetry), [#397](https://github.com/dyphn1/harness-everything/issues/397), [#590](https://github.com/dyphn1/harness-everything/issues/590).

One plain-script path that answers three questions for Claude Code, Codex, OpenCode and Antigravity across machines, **with no agent in the loop**:

| Question | Source | Status |
| --- | --- | --- |
| Per-model calls, tokens and cost for today / 7d / 30d | codeburn `export` records | Phase 0 |
| Which skills and MCP tools ran, by name | Own session scan | Claude Code, Codex, OpenCode done; Antigravity skills experimental, MCP pending (Phase 2) |
| Where the spend went (task category) | codeburn `category` per call | Phase 0 (keyword classifier, see cautions) |

## Data flow

```mermaid
flowchart LR
  subgraph M1["Machine A (cron / launchd)"]
    CB1["codeburn export -f json"] --> C1["collect.js"]
    S1["~/.claude/projects<br/>~/.codex/sessions<br/>OpenCode storage + db<br/>~/.gemini/antigravity*"] --> C1
  end
  subgraph M2["Machine B"]
    C2["collect.js"]
  end
  C1 --> D[("shared folder<br/>snapshots/&lt;device&gt;.json")]
  C2 --> D
  D --> A["aggregate.js"]
  A --> J["usage-summary.json"]
  A --> R["usage-report.md"]
  A --> H["usage-dashboard.html<br/>(offline)"]
  J -. later .-> UI["Stitch UI / plugin"]
```

- Each device writes only its own `snapshots/<device>.json`, so a shared folder never has write conflicts.
- Snapshots hold daily aggregates only: no prompts, file contents, paths, project names, session IDs or tool arguments ([telemetry.md](telemetry.md) privacy defaults).
- Nothing is uploaded. Sharing is whatever folder you point `--out` at.

## Run it

```bash
npm install -g codeburn            # once per machine (MIT, getagentseal/codeburn)
export HARNESS_USAGE_DIR=~/Sync/agent-usage   # any synced folder; default ~/.agents/harness-everything/usage
npm run usage:collect -- --device mbp-work --timezone Asia/Taipei
npm run usage:report               # writes usage-report.md, usage-summary.json and usage-dashboard.html
```

To start the local console, run `npm run usage:console`. It refreshes a stale summary and serves the usage figures from that summary alone; it does not look for, download or start AgentsView. To also browse sessions in the pinned AgentsView release, run `npm run usage:browser` (equivalent to `node telemetry/usage/launch.js --open --agentsview`): it finds or installs AgentsView v0.51.0, starts it on loopback next to the console and opens the 7-day view. If AgentsView cannot be found, installed or started, the console keeps running with AgentsView disconnected. Press Ctrl+C to stop the local servers. The existing collect, report and offline dashboard commands above remain available independently.

| Option | Script | Meaning |
| --- | --- | --- |
| `--out DIR` | collect, aggregate | Where snapshots (collect) or the report files (aggregate) go; default `$HARNESS_USAGE_DIR`, else `~/.agents/harness-everything/usage` |
| `--in DIR` | aggregate | Folder whose `snapshots/` are merged; same default as `--out` |
| `--days N` | collect | Window size 1..400, default 30 |
| `--device LABEL` | collect | Snapshot name; default `$HARNESS_USAGE_DEVICE`, else `host-<sha8>` of this machine's OS id |
| `--timezone TZ` | collect | IANA timezone for day boundaries, also passed to codeburn; default `$TZ`, else the system timezone |
| `--codeburn CMD` | collect | e.g. `"npx -y codeburn@0.9.28"` when not installed globally |
| `--codeburn-json FILE` | collect | Use a saved `codeburn export -f json` file |
| `--no-scan` | collect | Skip the skill/MCP session scan |
| `--check` | collect | Also run `codeburn report --format json` for the same window and record whether totals match (cost within 0.5% or $0.01, whichever is larger, so rounding never fails it; calls and tokens exact). Every overview field (cost, calls, input, output, cacheRead, cacheWrite) must be present: a missing field is unverified, and a report that is missing, unreadable or not JSON is not a match either |
| `--codeburn-report-json FILE` | collect | Use a saved `codeburn report --format json` file for `--check` |
| `--home DIR` | collect | Read agent sessions under another home folder only (`CODEX_HOME` and `OPENCODE_*` are ignored then). It also counts as another machine, so a label your normal runs use stops with exit 4: use it with its own `--device` |
| `--force` | collect | Take over a device label another machine wrote |
| `--today YYYY-MM-DD` | collect | Last day of the window instead of today (for tests and back-fills) |
| `--no-html` | aggregate | Skip `usage-dashboard.html` |
| `--today YYYY-MM-DD` | aggregate | Anchor for today / 7d / 30d, shown as a historical view; default the current date in the snapshots' timezone |
| `--top N` | aggregate | Rows in each top list (skills, MCP tools, other tools), 1..1000, default 50 |

Environment: `HARNESS_USAGE_DIR` (folder), `HARNESS_USAGE_DEVICE` (label), `HARNESS_CODEBURN` (same as `--codeburn`), `CODEX_HOME`, `OPENCODE_DATA_DIR`, `OPENCODE_CONFIG_DIR` (where those agents keep their data). A bad date, an unknown timezone or an option without a value exits 2.

Exit codes: `0` ok, `2` bad option, `3` codeburn missing or failed, `4` another machine already writes this device label (pass `--force` to take it over), `5` `--check` found a mismatch, `6` the codeburn export is missing, unreadable or not in a supported format (`codeburn.export.v3` with a `records[]` array whose rows carry a timestamp, provider, model, token counts and cost). `aggregate.js` exits `2` on a bad option and `3` when there are no snapshots yet.

### When a run fails

Token and cost data is kept apart from the run that fetched it:

| Run result | `sources.codeburn.status` | Token data in the snapshot (`codeburnData.state`) |
| --- | --- | --- |
| Export valid, `--check` matched or not asked | `ok` | `fresh`: this run's data |
| codeburn missing or failed | `missing` / `failed` | `preserved`: the last good data from this machine, with its own `asOf` and window; `none` if there never was any |
| Export in an unsupported format | `invalid` | same as above; never read as zero usage |
| `--check` disagrees with `codeburn report`, leaves a field out, or the report cannot be read | `mismatch` | same as above; the disagreeing data is not kept |

The last good data is found under any label of the same machine (`hostKey`), and keeps the timezone its days were cut in (`codeburnData.timezone`); `codeburnData.timezoneMismatch` is set when that differs from the latest run's, and the report says so instead of relabelling the days.

The skill and MCP scan is independent and always fresh. Each agent's scan is recorded in `sources.sessionScan.hosts` as `ok`, `not-found` (nothing on disk: zero by fact), `partial` (errors, but some records were read: counts may be low) or `failed` (errors and no record read, even if files were found; `rowsRead` counts the records read); the scan as a whole is `complete`, `partial` or `disabled` (`--no-scan`). Errors are an unreadable directory or file (with its error code, never its path), a malformed JSON file or JSONL row, an unreadable or malformed OpenCode config, a corrupt OpenCode database or one with no supported table layout, and a malformed row inside a supported one (the other rows still count). A byte order mark at the start of a Windows-written file and CRLF line endings are read normally. The unfinished last row of a session file that is still being written is counted in `truncatedTails` and is not an error. Antigravity MCP calls are not read yet: the host lists `unsupported: ["mcp"]`, each window lists them under `coverage.unsupported`, and the report says they are not counted, not zero.

`aggregate.js` sums only `fresh` and `preserved` data, and only rows dated inside the window their source vouches for (token rows inside the trusted data's window, skill and MCP rows inside a scan that ran and whose window is valid). It counts a machine once even under several labels; preserved token data keeps its own malformed-row status, and per window lists devices with no token data inside the window under `coverage.missing` (nothing of theirs is in the totals), devices whose token data covers only part of the window under `coverage.partial` (their rows for `coveredFrom`..`coveredTo` are in the totals, the other days are missing), devices whose scan was off, unusable or did not reach the window at all under `coverage.scanMissing` (no skill or MCP counts from them), devices whose scan reached only part of the window under `coverage.scanWindowPartial` (their skill and MCP counts for `coveredFrom`..`coveredTo` are included, the other days are missing), devices whose scan was partial (an agent's data could not be read) under `coverage.scanPartial`, and devices with malformed rows or windows that were left out under `coverage.invalid`. A window is `complete` only when all six are empty; `complete` is about the metrics each scanner supports, and `coverage.unsupported` names the rest. The report and dashboard say which devices are degraded.

The dashboard and its data contract are in [usage-console-ui.md](usage-console-ui.md).

### Schedule (no agent)

| OS | Entry |
| --- | --- |
| macOS / Linux cron | `0 * * * * PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin HARNESS_USAGE_DIR=$HOME/Sync/agent-usage; cd ~/harness-everything && npm run -s usage:collect -- --device mbp --timezone Asia/Taipei && npm run -s usage:report` |
| macOS launchd | `ProgramArguments` = `/bin/zsh -lc "cd ~/harness-everything && npm run -s usage:collect -- --device mbp --timezone Asia/Taipei"`, `EnvironmentVariables` = `HARNESS_USAGE_DIR` → your synced folder, `StartInterval` 3600 |
| Windows | `schtasks /Create /SC HOURLY /TN agent-usage /TR "cmd /c set HARNESS_USAGE_DIR=%USERPROFILE%\Sync\agent-usage&& cd /d %USERPROFILE%\harness-everything && npm run -s usage:collect -- --device win --timezone Asia/Taipei && npm run -s usage:report"` |

A scheduled job does not read your shell profile: give it `HARNESS_USAGE_DIR` and `--timezone` itself, or its snapshots land in the default folder and its days are cut in the system timezone. cron's `PATH` usually lacks `npm`, `node` and `codeburn` (nvm, Homebrew); put their folders in `PATH` as above (`command -v node codeburn` shows them), or use `--codeburn` with a full path. `zsh -l` reads `~/.zprofile`, not `~/.zshrc`. Run `usage:report` on whichever machine you read the report from.

## Phases

```mermaid
flowchart LR
  P0["P0 whole path"] --> P1["P1 real-data baseline"] --> P2["P2 coverage:<br/>OpenCode, agy"] --> P3["P3 cross-machine<br/>hardening"] --> P4["P4 Harness link:<br/>#598, training actions"] --> P5["P5 UI (Stitch)"] --> P6["P6 plugin"]
```

| Phase | Goal | Exit check | Watch out for |
| --- | --- | --- | --- |
| **P0** whole path | collect → snapshot → aggregate → Markdown, no agent | `npm run test:usage` passes; real codeburn 0.9.28 parses synthetic Claude and Codex sessions | Synthetic data only; numbers are not a baseline |
| **P1** baseline | Run on real machines for a week | Report totals match `codeburn report -p 30days` within rounding; skill counts spot-checked against transcripts | codeburn Input semantics; per-device timezone must match |
| **P2** coverage | Skill/MCP counts for OpenCode and agy | Fixtures from real OpenCode (SQLite) and agy sessions; counts in snapshot | agy conversations are protobuf; may need agentsview `agy-reader` or codeburn upstream |
| **P3** cross-machine | Stale-device warning, retention, optional agentsview | Report flags snapshots older than 36h (done); documented sync recipes | Clock skew; two devices with one label overwrite each other |
| **P4** Harness link | Same counts feed #598 observations and expose `system-one-*` training scripts as console actions | Observation collector keeps per-skill counts, not just a deduped list | Keep one source of truth for skill counts; do not double count |
| **P5** UI | Static page (Stitch-designed) reading `usage-summary.json` | Page renders all three questions offline | No server; the JSON schema is the contract |
| **P6** plugin | Ship as part of the Harness plugin / Claude Code mod | Install path verified on each host | Packaging rules in [openai-plugin.md](../hosts/openai-plugin.md) and host manifests |

### Phase status (2026-12-14)

| Phase | Status | Done here | Left |
| --- | --- | --- | --- |
| P0 | Done | Whole path | |
| P1 | Tooling done | `collect --check` reconciles against `codeburn report`; mismatch exits 5; unsupported exports exit 6; failed runs keep the last good data | A week of real runs on each machine (needs real history) |
| P2 | Partly done | OpenCode JSON storage and SQLite (legacy and v2 tables, streamed, bounded by date) scanned for skills, and for MCP calls of servers named in the OpenCode config; agy skill reads from path fields of tool rows in `brain/*/…/transcript.jsonl` (experimental, shown apart); `probe.js` prints a store's shape without content | agy MCP and tool-call format: run `probe.js --host antigravity` on a real machine and share the output |
| P3 | Partly done | Stale-device warning; device-label guard (`hostKey`, exit 4); mixed device timezones flagged | Retention of old snapshots; agentsview option |
| P4 | Not started | | #598 link and training actions |
| P5 | Baseline done | Offline `usage-dashboard.html`; Stitch brief and data contract in [usage-console-ui.md](usage-console-ui.md) | Generate and export the Stitch screens |
| P6 | Not started | | Plugin packaging |

### Local verification (P1, P2)

```bash
npm run usage:collect -- --device mbp-work --timezone Asia/Taipei --check   # exit 0 and "check vs codeburn report: MATCH" expected
npm run usage:report && open "$HARNESS_USAGE_DIR/usage-dashboard.html"
node telemetry/usage/probe.js --host antigravity    # prints key paths and counts only; read it before sharing
node telemetry/usage/probe.js --host opencode
```

If `--check` reports a mismatch, the snapshot lists both sides under `sources.codeburn.check`.

## Phase 0 results (2026-12-14, cloud Linux, Node 22.23.5)

No real agent history exists on the test machine, so Phase 0 used synthetic sessions written in each host's on-disk format.

| Check | Result |
| --- | --- |
| `npm install -g codeburn` → 0.9.28 | ok |
| codeburn reads synthetic Claude JSONL (6 calls, 2 models) | ok; export schema `codeburn.export.v3` |
| codeburn reads synthetic Codex rollout (3 `token_count` events) | ok; input 7,000 uncached + 34,000 cache read = 41,000 |
| codeburn skill count for a turn with `Skill tdd`, `Read debugging/SKILL.md`, `Skill code-review` | **1** (`tdd` only), reproduces the limit in #676 |
| Own scan on the same sessions | `tdd` 1, `debugging` 1, `code-review` 2 (Claude + Codex) |
| codeburn MCP detail | server only (`github` 3) |
| Own scan MCP detail | `github/get_issue`, `github/list_prs`, `github/get_pull_request` |
| Two devices merged (laptop-a today, desktop-b 5 days ago) | today $0.10 / 9 calls; 7d $0.13 / 12 calls |
| Private strings (paths, session IDs, prompt, tool args) in snapshot or summary | 0 matches |
| `ci/usage-console.test.js` | 27 checks passed at P0; 162 now, run in CI through `npm test` (self-regression) |

## Cautions for later phases

- **Claude "Input" is near zero.** Under prompt caching most input arrives as cache write/read, so the report shows `Input (all)` = input + cache write + cache read. Costs from codeburn are already correct.
- **Codex input includes cached tokens upstream;** codeburn splits them, so `Input (all)` is comparable across hosts.
- **Task categories are codeburn's English keyword classifier.** Chinese prompts fall into generic buckets; treat the category split as rough until a classifier that reads Chinese replaces it (see the zh routing work in #657).
- **codeburn is a moving dependency.** The collector records codeburn's version and export schema and flags an export without `records[]`. Pin with `--codeburn "npx -y codeburn@0.9.28"` if a release breaks it.
- **Skill detection is path-based.** A skill counts when the `Skill` tool runs or a `skills/<name>/SKILL.md` or `skills/<family>/<name>/SKILL.md` file is read, with `/` or `\` separators. A `SKILL.md` anywhere else (a project root, a template folder) and a glob such as `skills/*/SKILL.md` are not skills and their folder names are never recorded. Skills loaded another way (inline in a system prompt, plugin bundles) are not seen.
- **Codex MCP counts use `mcp_tool_call_end` only**, so a begin/end pair counts once.
- **OpenCode** skill and MCP counts come from both storage layouts. A store migrated from JSON to SQLite may keep both copies, so each tool part is counted once by its id.
- **OpenCode MCP attribution needs the config.** A tool counts as MCP only when its name starts with a server declared under `mcp` in the global OpenCode config (`~/.config/opencode/opencode.json[c]`, or `$OPENCODE_CONFIG_DIR`). Other tools with an underscore are reported as "other tools", not MCP. Servers declared only in a project config are not seen yet.
- **Antigravity** skill counts are experimental: a SKILL.md counts only in a path field of a transcript row that is not user or model text, and only when the row has its own timestamp. They are marked experimental in the summary, report and dashboard. MCP counts wait for real data from `probe.js`.
- **Days are local to each device.** Each snapshot is cut by its own `--timezone`; when devices differ, the report says so. One device whose kept data predates a timezone change is reported as a timezone discrepancy on that device, not as mixed devices.
- **Snapshot files are untrusted input.** `aggregate.js` skips a file with an unsafe label or no valid window, treats a negative or non-numeric count as zero, and escapes table cells, so an edited file cannot inflate totals or add markup.
- **`node:sqlite`** is used for OpenCode databases (Node 22.13+; `engines` only asks for 22). On older Node the SQLite part is skipped and recorded in `sources.sessionScan`.
- **Machine identity** (`hostKey`) is a hash of the OS machine id (IOPlatformUUID on macOS, MachineGuid on Windows, `/etc/machine-id` on Linux) and the home folder, so a hostname that changes with the network (common on macOS) is still one machine. Only when no id is readable does it fall back to the hostname. Each snapshot lists the old hostname-based key under `legacyHostKeys`. Machines are grouped by `hostKey` alone; a snapshot an earlier version wrote joins the one machine whose snapshots list its key. Two machines with distinct OS ids but the same hostname and home (a restored image, standardized hostnames) list the same old key and still count as two machines; an old snapshot either could have written is left out as unresolved and named in the report, and `collect.js` will not take it over (exit 4 unless `--force`). Delete it, or keep it only on the machine it came from.
- **Device labels must be unique;** the default is a hash of the OS machine id, and a label written by another machine stops the run (exit 4).
- **Windows:** codeburn runs through `cmd` (npm installs it as a `.cmd`); arguments with spaces, such as a temp folder under a user name with a space, are quoted for it. Not yet run on a real Windows machine.
- **Changing a machine's label** leaves its old snapshot file behind. `aggregate.js` counts the machine once (same `hostKey`) under its newest snapshot, uses the newest trusted token data from any of its labels, reports the older file as left out, and you can delete it once the new label has a good run.
- **Do not use `codeburn share`, `devices` or `sync`** for this console: they are LAN pairing or OTLP export paths this design does not need.
- **agentsview** (kenn-io/agentsview, MIT) is the optional cross-machine layer if a shared folder is not enough: it reads all four hosts and pushes to PostgreSQL, but has no task categories or per-name skill/MCP counts.

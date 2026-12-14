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

| Option | Script | Meaning |
| --- | --- | --- |
| `--days N` | collect | Window size, default 30 |
| `--device LABEL` | collect | Snapshot name; default `host-<sha8(hostname)>` |
| `--timezone TZ` | collect | Day boundaries; also passed to codeburn |
| `--codeburn CMD` | collect | e.g. `"npx -y codeburn@0.9.28"` when not installed globally |
| `--codeburn-json FILE` | collect | Use a saved `codeburn export -f json` file |
| `--no-scan` | collect | Skip the skill/MCP session scan |
| `--check` | collect | Also run `codeburn report --format json` for the same window and record whether totals match (cost within 0.5%, calls and tokens exact) |
| `--codeburn-report-json FILE` | collect | Use a saved `codeburn report --format json` file for `--check` |
| `--home DIR` | collect | Read agent sessions under another home folder |
| `--force` | collect | Take over a device label another machine wrote |
| `--no-html` | aggregate | Skip `usage-dashboard.html` |
| `--today YYYY-MM-DD` | aggregate | Anchor for today / 7d / 30d; default newest snapshot |

Exit codes: `0` ok, `2` bad option, `3` codeburn missing or failed (the snapshot is still written with the scan and the error recorded), `4` another machine already writes this device label (pass `--force` to take it over), `5` `--check` found a mismatch (the snapshot is still written).

The dashboard and its data contract are in [usage-console-ui.md](usage-console-ui.md).

### Schedule (no agent)

| OS | Entry |
| --- | --- |
| macOS / Linux cron | `0 * * * * cd ~/harness-everything && npm run -s usage:collect -- --device mbp && npm run -s usage:report` |
| macOS launchd | `ProgramArguments` = `/bin/sh -lc "cd ~/harness-everything && npm run -s usage:collect -- --device mbp"`, `StartInterval` 3600 |
| Windows | `schtasks /Create /SC HOURLY /TN agent-usage /TR "cmd /c cd /d %USERPROFILE%\harness-everything && npm run -s usage:collect -- --device win"` |

Run `usage:report` on whichever machine you read the report from.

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
| **P6** plugin | Ship as part of the Harness plugin / Claude Code mod | Install path verified on each host | Packaging rules in [openai-plugin.md](openai-plugin.md) and host manifests |

### Phase status (2026-12-14)

| Phase | Status | Done here | Left |
| --- | --- | --- | --- |
| P0 | Done | Whole path, 27 checks | |
| P1 | Tooling done | `collect --check` reconciles against `codeburn report`; mismatch exits 5 | A week of real runs on each machine (needs real history) |
| P2 | Partly done | OpenCode JSON storage and SQLite (legacy and v2 tables) scanned for skills and `server_tool` MCP calls; agy skill reads from `brain/*/…/transcript.jsonl` (experimental); `probe.js` prints a store's shape without content | agy MCP and tool-call format: run `probe.js --host antigravity` on a real machine and share the output |
| P3 | Partly done | Stale-device warning; device-label guard (`hostKey`, exit 4) | Retention of old snapshots; agentsview option |
| P4 | Not started | | #598 link and training actions |
| P5 | Baseline done | Offline `usage-dashboard.html`; Stitch brief and data contract in [usage-console-ui.md](usage-console-ui.md) | Generate and export the Stitch screens |
| P6 | Not started | | Plugin packaging |

### Local verification (P1, P2)

```bash
npm run usage:collect -- --device mbp-work --timezone Asia/Taipei --check   # exit 0 and "check: match" expected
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
| `ci/usage-console.test.js` | 27 checks pass |

## Cautions for later phases

- **Claude "Input" is near zero.** Under prompt caching most input arrives as cache write/read, so the report shows `Input (all)` = input + cache write + cache read. Costs from codeburn are already correct.
- **Codex input includes cached tokens upstream;** codeburn splits them, so `Input (all)` is comparable across hosts.
- **Task categories are codeburn's English keyword classifier.** Chinese prompts fall into generic buckets; treat the category split as rough until a classifier that reads Chinese replaces it (see the zh routing work in #657).
- **codeburn is a moving dependency.** The collector records codeburn's version and export schema and flags an export without `records[]`. Pin with `--codeburn "npx -y codeburn@0.9.28"` if a release breaks it.
- **Skill detection is path-based.** A skill counts when the `Skill` tool runs or a `skills/<name>/SKILL.md` file is read. Skills loaded another way (inline in a system prompt, plugin bundles) are not seen.
- **Codex MCP counts use `mcp_tool_call_end` only**, so a begin/end pair counts once.
- **OpenCode** skill and MCP counts come from both storage layouts. A store migrated from JSON to SQLite may keep both copies, so each tool part is counted once by its id.
- **Antigravity** skill counts are a guess from SKILL.md paths in transcript lines; MCP counts wait for real data from `probe.js`.
- **`node:sqlite`** is used for OpenCode databases (Node 22.13+). On older Node the SQLite part is skipped and recorded in `sources.sessionScan`.
- **Device labels must be unique;** the default is a hash of the hostname, and a label written by another machine stops the run (exit 4).
- **Do not use `codeburn share`, `devices` or `sync`** for this console: they are LAN pairing or OTLP export paths this design does not need.
- **agentsview** (kenn-io/agentsview, MIT) is the optional cross-machine layer if a shared folder is not enough: it reads all four hosts and pushes to PostgreSQL, but has no task categories or per-name skill/MCP counts.

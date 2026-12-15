# Usage console UI (Phase 5)

Tracking issue: [#676](https://github.com/dyphn1/harness-everything/issues/676). Data side: [usage-console.md](usage-console.md).

The console UI has two layers:

| Layer | Status | Where |
| --- | --- | --- |
| **Baseline dashboard** | Done. `aggregate.js` writes `usage-dashboard.html` next to the report. | [`telemetry/usage/dashboard.js`](../telemetry/usage/dashboard.js) |
| **Stitch-designed UI** | Brief below; not generated yet. | Later: `ui/usage-console/` |

Both read the same JSON, so the Stitch UI changes the look, not the data path.

## Baseline dashboard

```bash
npm run usage:report          # also writes usage-dashboard.html; --no-html skips it
open "$HARNESS_USAGE_DIR/usage-dashboard.html"   # Windows: start, Linux: xdg-open
```

- One HTML file. The summary is embedded, charts are inline SVG, and a Content-Security-Policy of `default-src 'none'` stops every network request. It opens from disk with no server.
- Light and dark follow the system setting.
- Every chart has a legend or direct labels, a hover tooltip and a "Table view", so nothing depends on color alone.

```mermaid
flowchart TB
  H["Header: title, devices, data date | Today / 7 days / 30 days"]
  W["Warnings: stale snapshot (over 36h), codeburn missing on a device"]
  K["KPI tiles: Cost | Calls | Input tokens incl. cache | Output tokens"]
  T["Daily cost by agent, 30 days (stacked bars, fixed agent colors)"]
  G1["Cost by model (bar color = agent)"]
  G2["Where the spend went (task category)"]
  G3["Skills, top 10"]
  G4["MCP tools, top 10"]
  D["Devices table"]
  H --> W --> K --> T --> G1 & G2
  G1 --> G3
  G2 --> G4
  G3 & G4 --> D
```

| Question from #676 | Panel |
| --- | --- |
| Per-model use and tokens for today / 7d / 30d | Window switch, KPI tiles, Cost by model (tooltip and table carry calls, input incl. cache, output, share) |
| Skill and MCP calls | Skills, MCP tools |
| Where the spend goes | Where the spend went, Daily cost by agent |

### Agent colors

Fixed order, never reassigned when an agent has no data. Checked with the dataviz palette validator: every check passes in both modes; light mode warns on contrast, so every chart carries a legend or labels plus a table view.

| Agent | Light | Dark |
| --- | --- | --- |
| claude | `#257de0` | `#338ced` |
| codex | `#f47230` | `#e76624` |
| opencode | `#00b894` | `#00a888` |
| antigravity | `#f2a600` | `#d28e05` |
| other | `#8c8c8c` | `#7a7a7a` |

Chrome: surface `#ffffff` / `#191919`, page `#f9f9f9` / `#0b0b0b`, text `#191919` / `#efefef`, secondary text `#666666` / `#9c9c9c`, grid `#e7e7e7` / `#303030`, axis `#c2c2c2` / `#474747`. Font: system UI.

## Data contract: `harness.usage.summary.v1`

The UI reads `usage-summary.json` (or the copy embedded in the dashboard as `<script type="application/json" id="usage-data">`). Fields a UI may rely on:

| Path | Type | Meaning |
| --- | --- | --- |
| `schema` | string | `harness.usage.summary.v1`; refuse anything else |
| `generatedAt` | ISO time | When `aggregate.js` ran |
| `today` | `YYYY-MM-DD` | Anchor day for all windows |
| `todaySource` | `current` / `override` | `override` means a historical view (`--today`); label it |
| `timezones[]`, `mixedTimezones` | string[], bool | Device timezones; flag when they differ |
| `devices[]` | `{device, generatedAt, stale, timezone, window{from,to,days}, codeburn, codeburnStatus, codeburnError, invalid{rows, windows[]}, data{state, asOf, window, timezone, timezoneMismatch, from}, scan{state, window, hosts}}` | One row per machine. `codeburnStatus` is the last run (`ok`, `missing`, `failed`, `invalid`, `mismatch`); `data.state` is the token data used (`fresh`, `preserved`, `none`), `data.timezone` the timezone its days were cut in, `data.from` the older label it came from (null when it is this label's own); `stale` is true when the snapshot was older than 36 hours as the summary was made; `invalid` counts malformed rows and names malformed windows that were left out; `scan.state` is `complete`, `partial`, `invalid` or `disabled`, `scan.hosts` maps each agent to `ok`, `not-found`, `partial` or `failed`, and `scan.errors` lists what a partial or failed agent could not read |
| `windows.today` / `windows["7d"]` / `windows["30d"]` | object | Same shape for each window, below |
| `.from`, `.to` | `YYYY-MM-DD` | Inclusive range |
| `.coverage` | `{complete, missing[], partial[{device, coveredFrom, coveredTo}], scanMissing[], scanWindowPartial[{device, coveredFrom, coveredTo}], scanPartial[], invalid[{device, rows, windows[]}], unsupported[{device, host, metric}]}` | Devices with no trusted token data inside the window (`missing`: nothing of theirs is in the totals), token data for only part of it (`partial`: the totals hold their rows for `coveredFrom`..`coveredTo` only), no scan in the window (`scanMissing`), a scan that reached only part of it (`scanWindowPartial`: skill and MCP counts for `coveredFrom`..`coveredTo` are included), a partial scan (`scanPartial`), or malformed rows or windows left out (`invalid`). Show as incomplete, never as zero. When every device is `missing`, show no figures (a dash), not $0.00. `unsupported` names metrics a scanner cannot read yet (Antigravity MCP): show them as not counted, never as zero |
| `.totals` | `{cost, calls, inputAll, outputTokens}` | `inputAll` = input + cache write + cache read |
| `.models[]` | `{provider, model, calls, inputTokens, outputTokens, reasoningTokens, cacheWriteTokens, cacheReadTokens, inputAll, cost, costShare}` | Sorted by cost; `costShare` in percent |
| `.devices[]` | `{device, calls, cost}` | Per-device split of the window |
| `.categories[]` | `{category, calls, cost, costShare}` | codeburn task category |
| `.skills[]` | `{name, count, experimental}` | Top N skill uses; `experimental` is the part from Antigravity's unverified scan |
| `.mcpServers[]` | `{server, count}` | All MCP servers |
| `.mcpTools[]` | `{server, tool, count}` | Top N MCP tools |
| `.otherTools[]` | `{provider, name, count}` | Tools not shown to be MCP or skills (OpenCode) |
| `daily[]` | `{date, provider, calls, cost}` | 30-day trend from trusted data, one row per day and agent with data |
| `experimentalSkills` | bool | Some skill counts are experimental |
| `skipped[]` | `{file, reason}` | Files in `snapshots/` that were not merged |

Rules for any UI: no network requests, no prompts or paths (the summary holds none), unknown providers fall into "other", a missing window renders as empty, not as an error, and a device in `coverage.missing` is shown as missing data, never as zero; a device in `coverage.partial` is named with the days it covers.

## Stitch brief

Goal: a desktop-first console that answers the three #676 questions at a glance, for one person who runs four coding agents on several machines. It is part of Harness Everything but must stand on its own (no Harness concepts on screen).

Screens:

1. **Overview** (the baseline layout above): window switch, KPI tiles, 30-day stacked trend, cost by model, task categories, top skills, top MCP tools, devices.
2. **Model detail** (click a model): daily calls and cost for that model, input / cache write / cache read / output split, which devices used it.
3. **Skills and MCP** (click a skill or tool): daily counts, which agents used it, skills never used in 30 days (needs the installed-skills list, a later data field).
4. **Devices**: last snapshot time per device, stale warning, codeburn status, per-device cost.

Later, Phase 4: a **Training actions** panel that lists Harness `system-one-*` scripts as buttons that copy the command, never run it from the page.

States to design: empty (no snapshots), one device, stale device, codeburn missing on a device, a device showing preserved (older) data, preserved data in another timezone, scan off or partial on a device, incomplete window, a device covering only part of a window, a scan covering only part of a window, malformed data left out, an unresolved old snapshot, a window with no device data, historical view, mixed timezones, experimental counts, very long model or skill names, 0 cost with non-zero calls (local models).

### Prompt to paste into Stitch

```text
Design a desktop web dashboard called "Agent usage" for one developer who uses four AI coding agents (Claude Code, Codex, OpenCode, Antigravity) on several computers. Calm, data-dense, light and dark themes, system font, no illustrations.

Top bar: title, "N devices · data up to <date>", and a segmented control Today / 7 days / 30 days (7 days selected).
Row of four KPI tiles: Cost (USD), Calls, Input tokens (incl. cache), Output tokens.
Full-width card: "Daily cost by agent", 30 thin stacked bars, one fixed color per agent (Claude blue #257de0, Codex orange #f47230, OpenCode green #00b894, Antigravity amber #f2a600), legend above, y-axis in dollars, hover tooltip listing each agent's cost and calls.
Two-column grid of cards with horizontal bar lists (top 10, value label at bar end, "Table view" toggle under each):
- "Cost by model" (bar color = agent),
- "Where the spend went" (task categories such as coding, debugging, exploration),
- "Skills" (uses per skill),
- "MCP tools" (calls per server · tool).
Bottom card: "Devices" table with device name, last snapshot time, window, codeburn status; a yellow left-border warning row when a snapshot is older than 36 hours.
Also design: a model detail page, a skills and MCP detail page, a devices page, and the empty state "No snapshots yet: run npm run usage:collect".
Rules: no dual axes, no pie charts, no gradients, 4px rounded bar ends, thin gridlines, colors never carry meaning alone (legend or labels plus a table view).
```

## Next steps

| Step | Exit check |
| --- | --- |
| Generate the four screens in Stitch from the prompt | Screens cover every field in the data contract and the listed states |
| Export to `ui/usage-console/` as static HTML/CSS/JS | Opens from disk; reads `usage-summary.json` by file picker or the embedded copy; no network requests |
| Swap `dashboard.js` output for the Stitch build, or keep both | `npm run test:usage` still passes; the HTML still has no `http` sources |
| Package with the plugin (Phase 6) | See [openai-plugin.md](openai-plugin.md) and host manifests |

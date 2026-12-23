# Usage console UI (Phase 5)

Tracking issue: [#676](https://github.com/dyphn1/harness-everything/issues/676). Data side: [usage-console.md](usage-console.md).

The console UI has two layers:

| Layer | Status | Where |
| --- | --- | --- |
| **Baseline dashboard** | Done. `aggregate.js` writes `usage-dashboard.html` next to the report. | [`telemetry/usage/dashboard.js`](../../telemetry/usage/dashboard.js) |
| **Stitch-designed UI** | Brief below; not generated yet. | Later: `ui/usage-console/` |
| **Console shell next to AgentsView** | Read-only adapter and macOS external AgentsView v0.51.0 integration are in place; the post-fix Chromium rerun is pending. Windows and signature checks remain open ([#678](https://github.com/dyphn1/harness-everything/issues/678), [#679](https://github.com/dyphn1/harness-everything/issues/679)). | [`telemetry/usage/console.js`](../../telemetry/usage/console.js), [`console-adapter.js`](../../telemetry/usage/console-adapter.js), [live-host evidence](../../benchmarks/results/live-host/agentsview-2026-12-15/README.md) |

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
  G3["Skills, top 50"]
  G4["MCP tools, top 50"]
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

## Console shell and AgentsView (#678, #679)

[#678](https://github.com/dyphn1/harness-everything/issues/678) picks option A: a companion shell next to an **unmodified, pinned** AgentsView release. [#679](https://github.com/dyphn1/harness-everything/issues/679) puts the Harness usage summary into it read-only.

```bash
npm run usage:report                                   # as before; the shell reads its output
node telemetry/usage/console.js                        # http://127.0.0.1:7431/usage?window=7d
node telemetry/usage/console.js --agentsview http://127.0.0.1:8080 \
  --agentsview-routes telemetry/usage/agentsview-routes.v0.51.0.json --timezone Asia/Taipei
```

| Part | What it does | What it never does |
| --- | --- | --- |
| `console-adapter.js` (#679) | Loads `usage-summary.json` or the copy inside `usage-dashboard.html`; refuses any schema but `harness.usage.summary.v1`; checks every row and field that the panel, `aggregate.notes()` and the dashboard read, and lists each bad one by path (a malformed value is `invalid`, never zero or dropped); builds one window (`today`, `7d`, `30d`) with source, gaps, unsupported metrics, capabilities and date alignment | Parse sessions, write files, read AgentsView data, add its figures to AgentsView's |
| `console.js` (#678 shell) | Serves `/usage?window=…` (Harness panel), `/agentsview?window=…` (status and links), `/dashboard` (the baseline dashboard from the same summary), `/healthz` | Embed, proxy or frame AgentsView, change its headers, run scripts or actions |

Rules the shell keeps:

- **Loopback only.** It binds `127.0.0.1`, answers only `Host` headers that name loopback on its own port (421 otherwise, against DNS rebinding), and `--agentsview` must be a loopback URL with no credentials.
- **Read-only.** GET and HEAD only (405 otherwise). It has no action capability; the script runner is [#680](https://github.com/dyphn1/harness-everything/issues/680).
- **No scripts.** Shell pages send `default-src 'none'; style-src 'self'; frame-ancestors 'none'` and `X-Frame-Options: DENY`. The window switch and tabs are plain links, so direct URLs, reload and back/forward work without JavaScript. `/dashboard` keeps the dashboard's own inline-only CSP.
- **Two sources, two labels.** The panel names its source (Harness usage report: codeburn export plus Harness session scan) and says its figures are not AgentsView's and are never added to them.
- **Gaps stay visible.** Missing, partial, invalid, stale (summary older than 36 h), preserved data, timezone mismatches and unsupported metrics (Antigravity MCP) are shown as such. A window with no trusted data shows a dash, not $0.00. A missing or unreadable summary explains itself and leaves AgentsView links working.
- **Filters it cannot answer are off.** Today / 7 days / 30 days only; no custom range, no per-model, per-device or per-skill daily detail; sessions are AgentsView's. An unknown `window` is a 400, not a guess.
- **Compact counts.** Calls and tokens use three significant figures with K/M/B suffixes from 1,000 up; smaller values stay exact, and each displayed count keeps its exact integer in a `title` attribute.
- **Disconnected AgentsView.** The shell probes the base URL once per page (1.5 s). When it does not answer, the AgentsView tab says "Disconnected" and the Harness panel works as before.
- **Verified external boundary.** On macOS darwin arm64, AgentsView v0.51.0 was checksum-matched to upstream `SHA256SUMS`, started on loopback with an isolated synthetic archive, and exercised at both `/` and its native `--base-path /av`. The shell stays external: AgentsView's `X-Frame-Options: DENY` and `frame-ancestors 'none'` prohibit framing, and the Harness shell does not proxy its API. See the [captured run and browser evidence](../../benchmarks/results/live-host/agentsview-2026-12-15/README.md).
- **Ownership.** Upstream supplies the separately installed AgentsView runtime and owns its archive, data and authentication. Harness owns the companion shell, usage adapter and versioned route data. The shell reads only the Harness usage summary and opens AgentsView links; it does not read or copy the AgentsView archive.
- **Upgrade.** For a target AgentsView release, verify its archive checksum against that release's upstream checksum file, then validate every route and query parameter against the running version. Add a new `agentsview-routes.v<VERSION>.json` rather than reusing a route file checked against another version, and update the invocation to that file.
- **Fallback.** Without a route file, the shell links only to the AgentsView start page. If AgentsView is unavailable, its page reports the disconnection while the offline report, dashboard and Harness panel remain usable.

### AgentsView deep links

The shell does not guess AgentsView's URLs. Without `--agentsview-routes` it links only to the AgentsView start page. Once the routes are checked against the running release, record them:

```json
{
  "agentsviewVersion": "0.51.0",
  "verified": true,
  "routes": { "sessions": "/…", "usage": "/…?from={from}&to={to}", "activity": "/…" }
}
```

Paths are relative to `--agentsview` (so a `--base-path` mount works), must start with one `/`, may not use `.` or `..` segments (plain or percent-encoded) or encoded slashes, and may use `{from}` and `{to}` only; a link that would still land outside the base path is not shown. Dates are handed over only when every device's usage days were cut in one timezone and it equals `--timezone`; otherwise the link drops its query and the page says why. With `"verified": false` the page flags the links as unchecked.

### Still open for #678 (needs a real machine)

| Step | Why it is not done here |
| --- | --- |
| Windows live-host behavior | Still needs a Windows runtime/browser run |
| `SHA256SUMS.sig` verification | Still needs a trusted upstream signing identity; the macOS archive checksum matched `SHA256SUMS`, whose signature was not verified |
| Auth-required mode | Still unverified; the observed default loopback API answered without credentials |
| Same-origin Harness mount | Optional for the selected external-link architecture; native AgentsView `/av` base-path behavior was verified, while framing is prohibited by upstream headers |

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
Two-column grid of cards with horizontal bar lists (top 50, value label at bar end, "Table view" toggle under each):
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
| Package with the plugin (Phase 6) | See [openai-plugin.md](../hosts/openai-plugin.md) and host manifests |

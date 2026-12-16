# AgentsView v0.51.0 on the Harness console

## Run identity and boundary

- Candidate baseline: `5d75bd1b1ca3897b30c207357c9cdd23b158b1e1` (PR #682 before B1 edits).
- AgentsView: v0.51.0, upstream commit `294caef8138f26503379518ad4867f8ee7cf8c87`, build `2026-12-09T18:15:20Z`.
- Host: macOS 25.6.0, `darwin arm64`; Node.js v24.22.1.
- Browser: Playwright Chromium 160.0.8195.19 headless shell.
- Package integrity: tarball SHA-256 `ec09ad5edec11f0c691b17ad87c607cf0ba37100340141d7e7710381af367020` matched the upstream `SHA256SUMS` entry. `SHA256SUMS.sig` was downloaded but not verified.
- Evidence boundary: upstream runtime and synthetic archive stayed isolated under temporary HOME/data directories. Both services bound to loopback only. The shell linked externally to AgentsView; its native `--base-path /av` deployment served under `/av`. No proxy or frame embedding was used. Upstream `X-Frame-Options: DENY` and `frame-ancestors 'none'` prohibit framing.
- The synthetic archive contains three fixture sessions dated 2026-12-10 through 2026-12-12. No real usage summary, archive, token or credential is included here.

## Baseline evidence (A1 and A3; executed)

| Check | Result | Evidence |
| --- | --- | --- |
| Pinned package, version and startup | Checksum matched; foreground loopback start reported v0.51.0 and a DB under the isolated temporary data directory. `--version` and `/api/v1/version` agreed on v0.51.0 and upstream commit. | `evidence/api-version.headers` |
| API and health probes | `/api/v1/version`, `/api/v1/sessions`, `/api/v1/usage/summary`, and `/api/v1/sync/status` returned JSON. Candidate health paths returned the SPA shell rather than a health JSON endpoint. | A1 report; version response retained here |
| Root page, asset and headers | Root HTML and a JavaScript asset returned 200. HTML carried `X-Frame-Options: DENY` and `frame-ancestors 'none'`. | `evidence/root.headers`, `asset.headers` |
| Native `/av` base path | `/av/`, prefixed assets, APIs and Sessions/Usage/Activity deep links loaded; unprefixed root/API paths returned 404. | `evidence/i2-root.headers` and A1 captured route outcomes |
| Cross-origin and preflight boundary | No `Access-Control-Allow-Origin`; preflight returned 403. Default loopback API answered without credentials; auth-required mode remains open. | `evidence/cors-*.headers` |
| External navigation and shared dates | **37/37 HTTP checks passed**, including direct routes and `/av` links for Sessions, Usage and Activity. | `evidence/http-checks.json` |
| Upstream disconnect/reconnect | **3/3 checks passed**; Harness Usage stayed available while AgentsView was down. | `evidence/http-checks.json` |
| Chromium browser smoke before B1 | **11/12 steps passed**. The one failure was F-1: six CSP console errors on Usage because the Devices section had an inline style. AgentsView itself had 0 console errors. | `evidence/smoke-log.json`, screenshots below |

Screenshots use only the synthetic archive and summary:

- [Harness Usage, 7 days](evidence/smoke-usage-7d.png)
- [Harness shell, AgentsView status and links](evidence/smoke-shell-agentsview.png)
- [AgentsView Sessions](evidence/smoke-av-sessions.png)
- [AgentsView Usage](evidence/smoke-av-usage.png)

### B1 rerun

Candidate `07435619`, same synthetic setup, consoles started with the checked-in `telemetry/usage/agentsview-routes.v0.51.0.json`:

| Check | Result |
| --- | --- |
| HTTP checks (A3 set: windows, deep-link dates, timezone mismatch, `/av` base path) | 37/37 pass |
| Disconnect / reconnect | 3/3 pass |
| Chromium smoke (A3 steps + computed Devices `margin-top`) | 13/13 pass; shell console/page errors: 0; Devices `margin-top` = `12px` from `/console.css` |
| Sessions / Usage / Activity rendered with shared dates `2026-12-09 - 2026-12-15` | pass |
| `node --test ci/usage-console-shell.test.js`, `npm run test:usage`, `verify:all -- --fast` | pass (5 PASS, 0 FAIL, 11 UNCHECKED by design of `--fast`) |

Step log: [`evidence/smoke-log-rerun.json`](evidence/smoke-log-rerun.json). F-1 (inline style blocked by the shell CSP) does not recur.

## Open observations

- **O-1 — inconclusive, live host.** A1 observed `/api/v1/sessions` total `1` and sync `stats.total_sessions` `3` for the same synthetic archive; A3 observed `/api/v1/sessions` total `0` while the rendered Sessions page showed 3. The cause is unestablished. Harness uses rendered links and dates, not those API totals.
- **O-2 — open.** Windows live-host behavior and verification of `SHA256SUMS.sig` need separate evidence. Auth-required mode also remains unverified. A same-origin Harness mount is optional for the chosen external-link design.

## Evidence files

Only selected response-header captures, A3's HTTP and browser check summaries, and the four synthetic screenshots are retained. Machine paths, HOME/TMPDIR values, auth material and A4 real-summary data are excluded. The scrub check for `/Users/`, `/private/`, `auth_token` and `Bearer` returned zero matches in this evidence directory.

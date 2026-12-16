#!/usr/bin/env node
'use strict';

/**
 * Local operations console shell (#678, option A) with the Harness usage panel (#679).
 *
 * Usage:
 *   node telemetry/usage/console.js [--summary FILE] [--port 7431]
 *     [--agentsview http://127.0.0.1:8080] [--agentsview-routes FILE] [--timezone TZ]
 *
 * A companion shell next to an unmodified AgentsView release: it serves the
 * Harness usage summary read-only and links out to AgentsView for sessions,
 * usage and activity. It does not embed AgentsView, read its database, proxy it
 * or change its headers. It has no actions: nothing on these pages runs a script.
 *
 * --summary   usage-summary.json or usage-dashboard.html; default
 *             $HARNESS_USAGE_DIR/usage-summary.json, else
 *             ~/.agents/harness-everything/usage/usage-summary.json. Read again
 *             on every request, so a new `npm run usage:report` shows on reload.
 * --port      loopback port, default 7431; 0 picks a free one.
 * --agentsview  base URL of a running AgentsView, loopback only.
 * --agentsview-routes  JSON {"agentsviewVersion", "verified", "routes": {"sessions",
 *             "usage", "activity"}} with paths such as "/usage?from={from}&to={to}".
 *             Without it the shell links to the AgentsView start page only.
 * --timezone  timezone AgentsView shows days in; dates are passed to it only
 *             when the usage days were cut in the same one. Default: this
 *             machine's timezone.
 *
 * Binds 127.0.0.1 only, answers only Host headers that name loopback, serves
 * GET and HEAD only, and sends a CSP of default-src 'none' with no scripts.
 * Exit codes: 0 stopped, 2 bad option.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const { renderHtml } = require('./dashboard');
const { loadSummary, buildConsoleModel, WINDOW_KEYS, WINDOW_LABELS, SOURCE } = require('./console-adapter');

const DEFAULT_PORT = 7431;
const PROBE_TIMEOUT_MS = 1500;
const AGENTSVIEW_SECTIONS = [['sessions', 'Sessions'], ['usage', 'Usage'], ['activity', 'Activity']];
const PLACEHOLDERS = new Set(['from', 'to']);

const CSP = "default-src 'none'; style-src 'self'; img-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
// The baseline dashboard needs its own inline script and style; it makes no requests either.
const DASHBOARD_CSP = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

function isTimezone(v) {
  try { new Intl.DateTimeFormat('en-CA', { timeZone: String(v) }); return Boolean(v); } catch (_) { return false; }
}

function isLoopbackHost(hostname) {
  const h = String(hostname).replace(/^\[|\]$/g, '').toLowerCase();
  return h === 'localhost' || h === '::1' || /^127(\.\d{1,3}){3}$/.test(h);
}

function parseAgentsViewUrl(raw) {
  let u;
  try { u = new URL(raw); } catch (_) { throw new Error('--agentsview must be a URL such as http://127.0.0.1:8080'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('--agentsview must use http or https');
  if (!isLoopbackHost(u.hostname)) throw new Error('--agentsview must point at this machine (127.0.0.1, ::1 or localhost); the console does not reach other hosts');
  if (u.username || u.password || u.search || u.hash) throw new Error('--agentsview takes a base URL with no credentials, query or fragment');
  if (!u.pathname.endsWith('/')) u.pathname += '/';
  return u;
}

// Route templates stay relative to the base URL and may use {from} and {to} only.
function validateRoutes(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error('routes file must hold a JSON object');
  const routes = doc.routes;
  if (!routes || typeof routes !== 'object' || Array.isArray(routes)) throw new Error('routes file needs a "routes" object');
  const out = {};
  for (const [key, tpl] of Object.entries(routes)) {
    if (!AGENTSVIEW_SECTIONS.some(([k]) => k === key)) throw new Error(`unknown AgentsView section "${key}" (expected sessions, usage or activity)`);
    if (typeof tpl !== 'string' || !tpl.startsWith('/') || tpl.startsWith('//') || /[\s\\]/.test(tpl) || /^\/[^?#]*:/.test(tpl)) throw new Error(`route "${key}" must be a path starting with one /`);
    // No dot segments, plain or percent-encoded, and no encoded slashes: a route
    // must stay under the --agentsview base path.
    const routePath = tpl.split(/[?#]/)[0];
    let decoded;
    try { decoded = decodeURIComponent(routePath); } catch (_) { throw new Error(`route "${key}" has a broken percent-encoding`); }
    if (/%2f|%5c/i.test(routePath) || decoded.split('/').some(seg => seg === '.' || seg === '..')) throw new Error(`route "${key}" must not use . or .. segments`);
    for (const m of tpl.matchAll(/\{([^}]*)\}/g)) if (!PLACEHOLDERS.has(m[1])) throw new Error(`route "${key}" uses {${m[1]}}; only {from} and {to} are allowed`);
    out[key] = tpl;
  }
  return {
    agentsviewVersion: typeof doc.agentsviewVersion === 'string' ? doc.agentsviewVersion : null,
    verified: doc.verified === true,
    routes: out,
  };
}

function defaultSummary() {
  const dir = process.env.HARNESS_USAGE_DIR || path.join(os.homedir(), '.agents', 'harness-everything', 'usage');
  return path.join(dir, 'usage-summary.json');
}

function parseArgs(argv) {
  const args = { port: DEFAULT_PORT };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined || v === '') throw new Error(`${key} needs a value`);
      return v;
    };
    if (key === '--summary') args.summary = next();
    else if (key === '--port') args.port = Number(next());
    else if (key === '--agentsview') args.agentsview = next();
    else if (key === '--agentsview-routes') args.routesFile = next();
    else if (key === '--timezone') args.timezone = next();
    else if (key === '--help' || key === '-h') args.help = true;
    else throw new Error(`unknown option ${key}`);
  }
  if (!Number.isInteger(args.port) || args.port < 0 || args.port > 65535) throw new Error('--port must be a whole number 0..65535');
  if (args.timezone !== undefined && !isTimezone(args.timezone)) throw new Error(`unknown timezone ${args.timezone}`);
  if (args.routesFile && !args.agentsview) throw new Error('--agentsview-routes needs --agentsview');
  return args;
}

function resolveConfig(args) {
  const cfg = {
    summary: args.summary || defaultSummary(),
    port: args.port,
    timezone: args.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
    agentsview: null,
  };
  if (args.agentsview) {
    const base = parseAgentsViewUrl(args.agentsview);
    let routes = { agentsviewVersion: null, verified: false, routes: {} };
    if (args.routesFile) {
      let doc;
      try { doc = JSON.parse(fs.readFileSync(args.routesFile, 'utf8')); } catch (err) { throw new Error(`cannot read ${args.routesFile}: ${err.message}`); }
      routes = validateRoutes(doc);
    }
    cfg.agentsview = { base, ...routes };
  }
  return cfg;
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Counts are expected to be non-negative integers. Keep their exact value in
// the title; the visible label uses three significant figures from 1K upward.
function compactNumber(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '–';
  const sign = n < 0 ? '-' : '';
  const value = Math.abs(n);
  if (value < 1e3) return `${sign}${String(value)}`;
  const units = ['', 'K', 'M', 'B'];
  let unit = Math.min(Math.floor(Math.log10(value) / 3), units.length - 1);
  let rounded = Number((value / (1e3 ** unit)).toPrecision(3));
  if (rounded >= 1000 && unit < units.length - 1) {
    unit++;
    rounded = Number((value / (1e3 ** unit)).toPrecision(3));
  }
  return `${sign}${String(rounded)}${units[unit]}`;
}
const num = n => ({ text: compactNumber(n), exact: Number.isFinite(n) ? String(n) : null });
const usd = n => `$${Number(n).toFixed(2)}`;
const when = iso => (iso ? `${esc(String(iso).replace('T', ' ').slice(0, 16))} UTC` : 'unknown');

// One probe of the AgentsView base URL: reachable means it answered at all.
function probeAgentsView(av) {
  if (!av) return Promise.resolve({ state: 'not-configured' });
  return new Promise(resolve => {
    const lib = av.base.protocol === 'https:' ? https : http;
    let done = false;
    const finish = r => { if (!done) { done = true; resolve(r); } };
    const req = lib.request(av.base, { method: 'GET', timeout: PROBE_TIMEOUT_MS, headers: { accept: 'text/html' } }, res => {
      finish({ state: res.statusCode < 500 ? 'reachable' : 'error', status: res.statusCode });
      res.destroy();
    });
    req.on('timeout', () => { req.destroy(); finish({ state: 'unreachable', error: 'timed out' }); });
    req.on('error', err => finish({ state: 'unreachable', error: err.code || err.message }));
    req.end();
  });
}

// The link must land on the base origin under the base path, whatever the template says.
function underBase(av, relative) {
  let u;
  try { u = new URL(`.${relative}`, av.base); } catch (_) { return null; }
  return u.origin === av.base.origin && u.pathname.startsWith(av.base.pathname) ? u.href : null;
}

function agentsViewLink(av, key, model) {
  const tpl = av.routes[key];
  if (!tpl) return { href: null, datesPassed: false };
  const usesDates = /\{(from|to)\}/.test(tpl);
  const aligned = Boolean(model && model.dates.aligned);
  if (usesDates && !aligned) {
    // Drop the date part rather than hand over days cut in another timezone.
    const bare = tpl.split('?')[0].replace(/\{(from|to)\}/g, '');
    return { href: underBase(av, bare), datesPassed: false };
  }
  const filled = tpl.replace(/\{(from|to)\}/g, (_, k) => encodeURIComponent(model.window[k]));
  const href = underBase(av, filled);
  return { href, datesPassed: Boolean(href) && usesDates };
}

const CSS = `:root{color-scheme:light dark;--page:#f9f9f9;--surface:#fff;--ink:#191919;--ink-2:#666;--grid:#e7e7e7;--ring:rgba(11,11,11,.10);--warn:#fbb315;--accent:#257de0}
@media (prefers-color-scheme:dark){:root{--page:#0b0b0b;--surface:#191919;--ink:#efefef;--ink-2:#9c9c9c;--grid:#303030;--ring:rgba(255,255,255,.10);--accent:#338ced}}
*{box-sizing:border-box}body{margin:0;font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;background:var(--page);color:var(--ink)}
nav{display:flex;gap:4px;align-items:center;padding:10px 24px;border-bottom:1px solid var(--ring);background:var(--surface)}
nav b{margin-right:16px}nav a{color:var(--ink-2);text-decoration:none;padding:6px 12px;border-radius:8px}
nav a[aria-current="page"]{color:var(--ink);background:var(--grid);font-weight:600}
main{max-width:1120px;margin:0 auto;padding:20px 24px}h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:0 0 8px}
.sub{color:var(--ink-2);font-size:13px}.seg{display:inline-flex;border:1px solid var(--ring);border-radius:8px;overflow:hidden;background:var(--surface);margin:12px 0}
.seg a{color:var(--ink-2);text-decoration:none;padding:6px 14px}.seg a[aria-current="true"]{color:var(--ink);font-weight:600;background:var(--grid)}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin:12px 0}
.tile,.card{background:var(--surface);border:1px solid var(--ring);border-radius:12px;padding:16px}.tile .v{font-size:26px;font-weight:600}
.tables{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;margin-top:12px}.table-card{min-width:0;overflow-x:auto}
.warn{border-left:3px solid var(--warn);padding:6px 10px;background:var(--surface);margin:6px 0;font-size:13px}
.src{border-left:3px solid var(--accent);padding:8px 12px;background:var(--surface);margin:8px 0;font-size:13px}
table{border-collapse:collapse;width:100%;min-width:max-content;font-variant-numeric:tabular-nums}th,td{text-align:left;padding:4px 8px;border-bottom:1px solid var(--grid);white-space:nowrap}
th{color:var(--ink-2);font-weight:500}td.n,th.n{text-align:right}.muted{color:var(--ink-2)}a{color:var(--accent)}
ul.links{list-style:none;padding:0}ul.links li{margin:6px 0}.devices{margin-top:12px}`;

function page(title, active, windowKey, body) {
  const w = WINDOW_KEYS.includes(windowKey) ? windowKey : '7d';
  const nav = [['usage', `/usage?window=${w}`, 'Harness usage'], ['agentsview', `/agentsview?window=${w}`, 'AgentsView']]
    .map(([k, href, label]) => `<a href="${esc(href)}"${k === active ? ' aria-current="page"' : ''}>${esc(label)}</a>`).join('');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${esc(title)} · Agent console</title>
<link rel="stylesheet" href="/console.css">
</head>
<body>
<nav aria-label="Console"><b>Agent console</b>${nav}</nav>
<main>
${body}
</main>
</body>
</html>
`;
}

function windowSwitch(base, current) {
  return `<div class="seg" role="group" aria-label="Time window">${WINDOW_KEYS.map(k => `<a href="${esc(`${base}?window=${k}`)}" aria-current="${k === current}">${esc(WINDOW_LABELS[k])}</a>`).join('')}</div>`;
}

const SOURCE_PROBLEMS = {
  missing: 'No usage summary yet. Run npm run usage:collect on each machine, then npm run usage:report.',
  unreadable: 'The usage summary could not be read.',
  'not-json': 'The usage summary is not valid JSON.',
  'no-embedded-data': 'This dashboard file holds no embedded summary.',
  'schema-mismatch': 'The usage summary is in a format this console does not support.',
  invalid: 'The usage summary is missing fields this console needs.',
};

function sourceProblem(src) {
  const detail = src.problems && src.problems.length ? `<p class="sub">Fields: ${esc(src.problems.slice(0, 12).join(', '))}${src.problems.length > 12 ? ', …' : ''}</p>` : '';
  return `<div class="warn" role="status">${esc(SOURCE_PROBLEMS[src.status] || 'The usage summary is not available.')} <span class="muted">(${esc(src.status)}${src.error ? `: ${esc(src.error)}` : ''})</span></div>${detail}
<p class="sub">File: ${esc(src.file)}. Nothing is shown as zero. AgentsView is unaffected.</p>`;
}

function rows(headers, list, numeric, map) {
  if (!list.length) return '<p class="muted">No data in this window.</p>';
  return `<table><thead><tr>${headers.map((h, i) => `<th${numeric[i] ? ' class="n"' : ''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${list.map(r => `<tr>${map(r).map((c, i) => {
    const metric = c && typeof c === 'object' && Object.hasOwn(c, 'text');
    const value = metric ? c.text : c;
    const title = metric && c.exact !== null ? ` title="${esc(c.exact)}"` : '';
    return `<td${numeric[i] ? ' class="n"' : ''}${title}>${esc(value)}</td>`;
  }).join('')}</tr>`).join('')}</tbody></table>`;
}

function dataLabel(d) {
  if (!d || d.state === 'none') return 'none';
  if (d.state === 'preserved') return `preserved from ${String(d.asOf || '').replace('T', ' ').slice(0, 16)} UTC${d.timezone ? `, days in ${d.timezone}` : ''}${d.timezoneMismatch ? ' (other timezone than latest run)' : ''}`;
  return 'fresh';
}

function renderUsage(model, av, probe) {
  const s = model.source;
  const f = model.figures;
  const tile = (label, value) => {
    const metric = value && typeof value === 'object' && Object.hasOwn(value, 'text');
    const text = metric ? value.text : value;
    const title = metric && value.exact !== null ? ` title="${esc(value.exact)}"` : '';
    return `<div class="tile"><div class="sub">${esc(label)}</div><div class="v"${title}>${text === null ? '–' : esc(text)}</div></div>`;
  };
  const dash = v => (f ? v : null);
  const unsupportedKeys = new Set();
  const unsupported = model.unsupported.filter(u => {
    const key = JSON.stringify([u.device, u.host, u.metric]);
    if (unsupportedKeys.has(key)) return false;
    unsupportedKeys.add(key);
    return true;
  });
  return `<h1>Harness usage</h1>
<div class="sub">${esc(model.window.label)}: ${esc(model.window.from)} – ${esc(model.window.to)} · ${model.devices.length} device(s) · ${s.historical ? `historical view as of ${esc(s.today)}` : `data up to ${esc(s.today)}`} · days in ${esc(s.timezones.join(', ') || 'unknown')}</div>
${windowSwitch('/usage', model.window.key)}
<div class="src"><b>Source: ${esc(s.label)}</b> (${esc(s.schema)}), ${esc(s.basis)}. Summary made ${when(s.generatedAt)}${s.ageHours === null ? '' : `, ${Math.round(s.ageHours)} h ago`}.
These figures are not AgentsView's usage report and are never added to it; AgentsView prices and counts on its own.</div>
${s.stale ? `<div class="warn" role="status">This summary is more than 36 hours old. Run npm run usage:report again for current figures.</div>` : ''}
${model.state === 'no-data' ? '<div class="warn" role="status">No device has trusted token data in this window, so no figures are shown.</div>' : ''}
${model.state === 'no-devices' ? '<div class="warn" role="status">The summary has no devices.</div>' : ''}
${model.notes.filter(n => !n.startsWith('Not counted yet, so not zero:')).map(n => `<div class="warn" role="status">${esc(n)}</div>`).join('')}
${model.gaps.map(g => `<div class="warn" role="status">${esc(g.text)}</div>`).join('')}
${unsupported.map(u => `<div class="warn" role="status">${esc(u.text)}</div>`).join('')}
<section class="tiles" aria-label="Totals">
${tile('Cost (USD)', dash(f && usd(f.cost)))}${tile('Calls', dash(f && num(f.calls)))}${tile('Input tokens incl. cache', dash(f && num(f.inputAll)))}${tile('Output tokens', dash(f && num(f.outputTokens)))}
</section>
<div class="tables">
<section class="card table-card"><h2>Models</h2>${rows(['Agent', 'Model', 'Calls', 'Input (all)', 'Output', 'Cost'], model.models, [0, 0, 1, 1, 1, 1], m => [m.provider, m.model, num(m.calls), num(m.inputAll), num(m.outputTokens), usd(m.cost)])}</section>
<section class="card table-card"><h2>Where the spend went</h2><div class="sub">codeburn task category</div>${rows(['Category', 'Calls', 'Cost', 'Share'], model.categories, [0, 1, 1, 1], c => [c.category, num(c.calls), usd(c.cost), `${c.costShare}%`])}</section>
<section class="card table-card"><h2>Skills</h2><div class="sub">Top 50 by uses in this window${model.experimentalSkills ? '; Antigravity counts are experimental' : ''}</div>${rows(['Skill', 'Uses', 'Experimental'], model.skills, [0, 1, 1], k => [k.name, num(k.count), k.experimental ? num(k.experimental) : ''])}</section>
<section class="card table-card"><h2>MCP tools</h2><div class="sub">Top 50 by calls in this window</div>${rows(['Server', 'Tool', 'Calls'], model.mcpTools, [0, 0, 1], t => [t.server, t.tool, num(t.count)])}</section>
</div>
<div class="tables"><section class="card table-card devices"><h2>Devices</h2>${rows(['Device', 'Snapshot', 'Timezone', 'Last codeburn run', 'Token data', 'Skill/MCP scan', 'Stale'], model.devices, [0, 0, 0, 0, 0, 0, 0],
    d => [d.device, String(d.snapshotAt).replace('T', ' ').slice(0, 16), d.timezone, d.codeburnStatus, dataLabel(d.data), d.scan ? d.scan.state : 'unknown', d.staleAtReport ? 'yes' : 'no'])}</section>
</div>
<p class="sub">Not available from this summary, so not offered: custom date ranges, per-model, per-device or per-skill daily detail, and session lists. ${av ? `For sessions and drill-down use <a href="${esc(`/agentsview?window=${model.window.key}`)}">AgentsView</a>${probe && probe.state !== 'reachable' ? ' (not reachable right now)' : ''}.` : 'Sessions live in AgentsView; start this console with --agentsview to link to it.'}
<a href="/dashboard">Full offline dashboard</a> (same summary).</p>`;
}

function renderAgentsView(av, probe, model, windowKey) {
  if (!av) {
    return `<h1>AgentsView</h1>
<div class="warn" role="status">AgentsView is not configured. The usage figures do not need it. To browse sessions in AgentsView, run npm run usage:browser, or start AgentsView yourself and pass --agentsview http://127.0.0.1:PORT to this console.</div>
<p class="sub">The console itself never starts, installs or embeds AgentsView; it only links to a copy that is running.</p>`;
  }
  const statusLine = {
    reachable: `answering at ${esc(av.base.origin)}`,
    error: `answered with HTTP ${esc(probe.status)} at ${esc(av.base.origin)}`,
    unreachable: `not reachable at ${esc(av.base.origin)} (${esc(probe.error || 'no answer')}). The Harness usage panel still works.`,
  }[probe.state] || 'unknown';
  const items = [`<li><a href="${esc(av.base.href)}" target="_blank" rel="noopener noreferrer">Open AgentsView</a></li>`];
  for (const [key, label] of AGENTSVIEW_SECTIONS) {
    const link = agentsViewLink(av, key, model);
    items.push(link.href
      ? `<li><a href="${esc(link.href)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>${link.datesPassed ? ` <span class="sub">${esc(model.window.from)} – ${esc(model.window.to)}</span>` : ''}</li>`
      : `<li class="muted">${esc(label)}: deep link not set</li>`);
  }
  const datesNote = model
    ? (model.dates.aligned ? `Dates are handed over as ${esc(model.dates.timezone)} days.` : `Dates are not handed over: ${esc(model.dates.reason)}.`)
    : 'No usage summary, so no dates are handed over.';
  return `<h1>AgentsView</h1>
<div class="sub">${probe.state === 'reachable' ? '' : '<b>Disconnected:</b> '}${statusLine}</div>
${windowSwitch('/agentsview', windowKey)}
<div class="src">AgentsView keeps its own session archive, usage report and pricing. The console links to it and does not read or copy its data.</div>
${av.verified ? '' : `<div class="warn" role="status">${Object.keys(av.routes).length ? `Deep links ${av.agentsviewVersion ? `for AgentsView ${esc(av.agentsviewVersion)} ` : ''}are not yet checked against a running release.` : 'No deep links configured: pass --agentsview-routes once they are checked against the running release.'}</div>`}
<ul class="links">${items.join('')}</ul>
<p class="sub">${datesNote}</p>`;
}

// Load, validate and build the window. Validation should catch every bad shape;
// if building or rendering still fails, the page reports the summary as invalid
// instead of failing as a whole.
function usableSummary(file, windowKey, timezone) {
  const src = loadSummary(file);
  if (src.status !== 'ok') return src;
  try {
    const model = buildConsoleModel(src.summary, { window: windowKey, displayTimezone: timezone });
    return { ...src, model, body: (av, probe) => renderUsage(model, av, probe) };
  } catch (err) {
    return { ...src, status: 'invalid', error: `cannot build the view: ${err.message}` };
  }
}

function send(req, res, status, type, body, extra = {}) {
  const headers = {
    'content-type': type,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    'cross-origin-opener-policy': 'same-origin',
    'cross-origin-resource-policy': 'same-origin',
    'content-security-policy': CSP,
    ...extra,
  };
  res.writeHead(status, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
}

function createConsoleServer(cfg) {
  return http.createServer(async (req, res) => {
    try {
      const port = req.socket.localPort;
      const hostHeader = String(req.headers.host || '');
      let hostOk = false;
      try { const h = new URL(`http://${hostHeader}`); hostOk = isLoopbackHost(h.hostname) && Number(h.port || 80) === port; } catch (_) { hostOk = false; }
      // Refuse names that only resolve to loopback by DNS (rebinding).
      if (!hostOk) return send(req, res, 421, 'text/plain; charset=utf-8', 'Misdirected request: open this console on 127.0.0.1 or localhost.\n');
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(req, res, 405, 'text/plain; charset=utf-8', 'Read-only console: GET and HEAD only.\n', { allow: 'GET, HEAD' });
      const url = new URL(req.url, `http://127.0.0.1:${port}`);
      const winParam = url.searchParams.get('window');
      const windowKey = winParam === null ? '7d' : winParam;
      const badWindow = !WINDOW_KEYS.includes(windowKey);
      if (url.pathname === '/console.css') return send(req, res, 200, 'text/css; charset=utf-8', CSS);
      if (url.pathname === '/') return send(req, res, 302, 'text/plain; charset=utf-8', '', { location: '/usage?window=7d' });
      if ((url.pathname === '/usage' || url.pathname === '/agentsview') && badWindow) {
        const base = url.pathname;
        return send(req, res, 400, 'text/html; charset=utf-8', page('Unknown window', base.slice(1), '7d',
          `<h1>Unknown window</h1><p>This summary has ${WINDOW_KEYS.map(k => `<a href="${esc(`${base}?window=${k}`)}">${esc(WINDOW_LABELS[k])}</a>`).join(', ')} only; custom ranges are not supported.</p>`));
      }
      if (url.pathname === '/usage') {
        const src = usableSummary(cfg.summary, windowKey, cfg.timezone);
        const probe = cfg.agentsview ? await probeAgentsView(cfg.agentsview) : null;
        let body = null;
        if (src.status === 'ok') {
          try { body = src.body(cfg.agentsview, probe); } catch (err) { Object.assign(src, { status: 'invalid', error: `cannot render: ${err.message}` }); }
        }
        if (body === null) body = `<h1>Harness usage</h1>${windowSwitch('/usage', windowKey)}${sourceProblem(src)}`;
        return send(req, res, 200, 'text/html; charset=utf-8', page('Harness usage', 'usage', windowKey, body));
      }
      if (url.pathname === '/agentsview') {
        const src = usableSummary(cfg.summary, windowKey, cfg.timezone);
        const model = src.status === 'ok' ? src.model : null;
        const probe = await probeAgentsView(cfg.agentsview);
        return send(req, res, 200, 'text/html; charset=utf-8', page('AgentsView', 'agentsview', windowKey, renderAgentsView(cfg.agentsview, probe, model, windowKey)));
      }
      if (url.pathname === '/dashboard') {
        const src = usableSummary(cfg.summary, '7d', cfg.timezone);
        let html = null;
        if (src.status === 'ok') {
          try { const { notes } = require('./aggregate'); html = renderHtml(src.summary, notes(src.summary)); } catch (err) { Object.assign(src, { status: 'invalid', error: `cannot render: ${err.message}` }); }
        }
        if (html === null) return send(req, res, 404, 'text/html; charset=utf-8', page('Dashboard', 'usage', '7d', `<h1>Dashboard</h1>${sourceProblem(src)}`));
        return send(req, res, 200, 'text/html; charset=utf-8', html, { 'content-security-policy': DASHBOARD_CSP });
      }
      if (url.pathname === '/healthz') {
        const src = usableSummary(cfg.summary, '7d', cfg.timezone);
        const probe = await probeAgentsView(cfg.agentsview);
        return send(req, res, 200, 'application/json; charset=utf-8', `${JSON.stringify({ ok: true, source: SOURCE.id, summary: src.status, agentsview: probe.state })}\n`);
      }
      return send(req, res, 404, 'text/html; charset=utf-8', page('Not found', '', '7d', '<h1>Not found</h1><p><a href="/usage?window=7d">Harness usage</a></p>'));
    } catch (err) {
      if (!res.headersSent) send(req, res, 500, 'text/plain; charset=utf-8', 'Console error.\n');
      else res.destroy();
    }
  });
}

function main() {
  let args;
  let cfg;
  try { args = parseArgs(process.argv.slice(2)); if (!args.help) cfg = resolveConfig(args); } catch (err) { console.error(err.message); process.exit(2); }
  if (args.help) { console.log(fs.readFileSync(__filename, 'utf8').split('*/')[0]); return; }
  const server = createConsoleServer(cfg);
  server.on('error', err => { console.error(`cannot listen on 127.0.0.1:${cfg.port}: ${err.code || err.message}`); process.exit(2); });
  server.listen(cfg.port, '127.0.0.1', () => {
    const { port } = server.address();
    console.log(`Agent console on http://127.0.0.1:${port}/usage?window=7d`);
    console.log(`  summary: ${cfg.summary}`);
    console.log(`  AgentsView: ${cfg.agentsview ? cfg.agentsview.base.href : 'not configured'}`);
    console.log('  read-only; Ctrl+C stops it');
  });
  const stop = () => server.close(() => process.exit(0));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

if (require.main === module) main();

module.exports = { parseArgs, resolveConfig, validateRoutes, parseAgentsViewUrl, isLoopbackHost, agentsViewLink, probeAgentsView, createConsoleServer, compactNumber, CSP, DEFAULT_PORT };

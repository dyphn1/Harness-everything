'use strict';

/**
 * Read-only adapter from harness.usage.summary.v1 to the operations console (#679).
 *
 * The usage summary written by aggregate.js is the only Harness reporting source:
 * this file never parses agent sessions, never writes anything and never joins
 * AgentsView data. It loads usage-summary.json (or the copy embedded in
 * usage-dashboard.html), checks it against the fields the console relies on, and
 * turns one window into a view model that keeps provenance, coverage gaps and
 * unsupported metrics visible instead of showing them as zero.
 *
 *   const { loadSummary, buildConsoleModel } = require('./console-adapter');
 *   const src = loadSummary('/path/usage-summary.json');
 *   if (src.status === 'ok') buildConsoleModel(src.summary, { window: '7d' });
 */

const fs = require('fs');
const path = require('path');
const { notes } = require('./aggregate');

const SUPPORTED_SCHEMA = 'harness.usage.summary.v1';
const WINDOW_KEYS = ['today', '7d', '30d'];
const WINDOW_LABELS = { today: 'Today', '7d': '7 days', '30d': '30 days' };
const MAX_BYTES = 64 * 1024 * 1024;
const STALE_HOURS = 36;

// Where the figures come from. AgentsView has its own usage report and pricing:
// the console labels both and never adds one to the other.
const SOURCE = Object.freeze({
  id: 'harness-usage',
  label: 'Harness usage report',
  basis: 'codeburn export per device + Harness skill/MCP session scan, merged by telemetry/usage/aggregate.js',
  schema: SUPPORTED_SCHEMA,
});

// What the summary can answer. Filters it cannot answer stay disabled in the UI.
const CAPABILITIES = Object.freeze({
  windows: WINDOW_KEYS,
  customRange: false,
  perProviderDaily: true, // daily[] holds 30 days per agent, cost and calls only
  perModelDaily: false,
  perDeviceDaily: false,
  perSkillDaily: false,
  topN: true, // skills, MCP tools and other tools are top-N lists, not full lists
  sessionDrilldown: false, // sessions live in AgentsView
});

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = v => typeof v === 'number' && Number.isFinite(v);
const isStr = v => typeof v === 'string';
// A real calendar day: 2026-02-30 and 2026-99-99 are not.
const isDay = v => {
  if (!isStr(v) || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v;
};

function extractEmbedded(html) {
  const m = /<script type="application\/json" id="usage-data">([\s\S]*?)<\/script>/.exec(html);
  return m ? m[1] : null;
}

/**
 * Loads a summary file. Never throws: the status says what went wrong.
 * status: ok | missing | unreadable | not-json | no-embedded-data | schema-mismatch | invalid
 */
function loadSummary(file) {
  const out = { file, status: 'ok', summary: null, error: null, problems: [] };
  let text;
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return { ...out, status: 'unreadable', error: 'not a file' };
    if (st.size > MAX_BYTES) return { ...out, status: 'unreadable', error: `larger than ${MAX_BYTES} bytes` };
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    return { ...out, status: err.code === 'ENOENT' ? 'missing' : 'unreadable', error: err.code || err.message };
  }
  if (/\.html?$/i.test(path.extname(file))) {
    const embedded = extractEmbedded(text);
    if (embedded === null) return { ...out, status: 'no-embedded-data', error: 'no <script id="usage-data"> block' };
    text = embedded;
  }
  let data;
  try { data = JSON.parse(text); } catch (err) { return { ...out, status: 'not-json', error: err.message }; }
  if (!isObj(data) || data.schema !== SUPPORTED_SCHEMA) {
    return { ...out, status: 'schema-mismatch', error: `expected ${SUPPORTED_SCHEMA}, found ${isObj(data) && isStr(data.schema) ? data.schema : 'no schema'}` };
  }
  const problems = validateSummary(data);
  if (problems.length) return { ...out, status: 'invalid', error: `${problems.length} problem(s)`, problems };
  return { ...out, summary: data };
}

/**
 * Lists every field the console, aggregate.notes() and the dashboard read that is
 * missing or of the wrong type, with its path. Every row of every list is checked:
 * a malformed value is reported, never read as zero or dropped.
 */
function validateSummary(s) {
  const p = [];
  if (!isObj(s)) return ['summary is not an object'];
  const need = (ok, where) => { if (!ok) p.push(where); };
  const isIso = v => isStr(v) && !Number.isNaN(Date.parse(v));
  const strOrNull = v => v === null || v === undefined || isStr(v);
  const isRange = v => isObj(v) && isDay(v.from) && isDay(v.to);
  // fields: { name: check } for every element of an array.
  const rowsOf = (list, at, fields) => {
    if (!Array.isArray(list)) { p.push(at); return; }
    list.forEach((r, i) => {
      if (!isObj(r)) { p.push(`${at}[${i}]`); return; }
      for (const [k, ok] of Object.entries(fields)) if (!ok(r[k])) p.push(`${at}[${i}].${k}`);
    });
  };
  const strList = (list, at) => {
    if (!Array.isArray(list)) { p.push(at); return; }
    list.forEach((v, i) => need(isStr(v), `${at}[${i}]`));
  };

  need(s.schema === SUPPORTED_SCHEMA, 'schema');
  need(isIso(s.generatedAt), 'generatedAt');
  need(isDay(s.today), 'today');
  need(s.todaySource === undefined || s.todaySource === 'current' || s.todaySource === 'override', 'todaySource');
  strList(s.timezones, 'timezones');
  need(typeof s.mixedTimezones === 'boolean', 'mixedTimezones');
  need(s.experimentalSkills === undefined || typeof s.experimentalSkills === 'boolean', 'experimentalSkills');

  if (!Array.isArray(s.devices)) p.push('devices');
  (Array.isArray(s.devices) ? s.devices : []).forEach((d, i) => {
    const at = `devices[${i}]`;
    if (!isObj(d)) { p.push(at); return; }
    need(isStr(d.device), `${at}.device`);
    need(isIso(d.generatedAt), `${at}.generatedAt`);
    need(d.stale === undefined || typeof d.stale === 'boolean', `${at}.stale`);
    need(d.timezone === undefined || isStr(d.timezone), `${at}.timezone`);
    need(isRange(d.window), `${at}.window`);
    need(isStr(d.codeburnStatus), `${at}.codeburnStatus`);
    need(strOrNull(d.codeburnError), `${at}.codeburnError`);
    if (d.invalid !== undefined) {
      if (!isObj(d.invalid)) p.push(`${at}.invalid`);
      else { need(isNum(d.invalid.rows), `${at}.invalid.rows`); strList(d.invalid.windows, `${at}.invalid.windows`); }
    }
    const data = d.data;
    if (!isObj(data) || !['fresh', 'preserved', 'none'].includes(data.state)) p.push(`${at}.data.state`);
    else {
      if (data.state === 'preserved') {
        need(isIso(data.asOf), `${at}.data.asOf`);
        need(isRange(data.window), `${at}.data.window`);
      } else need(data.window === null || data.window === undefined || isRange(data.window), `${at}.data.window`);
      need(strOrNull(data.timezone), `${at}.data.timezone`);
      need(strOrNull(data.from), `${at}.data.from`);
      need(data.timezoneMismatch === undefined || typeof data.timezoneMismatch === 'boolean', `${at}.data.timezoneMismatch`);
    }
    const sc = d.scan;
    if (!isObj(sc) || !['complete', 'partial', 'invalid', 'disabled'].includes(sc.state)) p.push(`${at}.scan.state`);
    else {
      if (!isObj(sc.hosts) || !Object.values(sc.hosts).every(isStr)) p.push(`${at}.scan.hosts`);
      need(sc.window === null || sc.window === undefined || isRange(sc.window), `${at}.scan.window`);
      if (sc.errors !== undefined) {
        if (!isObj(sc.errors)) p.push(`${at}.scan.errors`);
        else for (const [h, list] of Object.entries(sc.errors)) strList(list, `${at}.scan.errors.${h}`);
      }
    }
  });

  if (!isObj(s.windows)) p.push('windows');
  for (const key of WINDOW_KEYS) {
    const w = isObj(s.windows) ? s.windows[key] : undefined;
    const at = `windows.${key}`;
    if (!isObj(w)) { p.push(at); continue; }
    need(isDay(w.from) && isDay(w.to), `${at}.from/to`);
    if (!isObj(w.totals)) p.push(`${at}.totals`);
    else for (const k of ['cost', 'calls', 'inputAll', 'outputTokens']) need(isNum(w.totals[k]), `${at}.totals.${k}`);
    const c = w.coverage;
    if (!isObj(c)) p.push(`${at}.coverage`);
    else {
      need(typeof c.complete === 'boolean', `${at}.coverage.complete`);
      for (const k of ['missing', 'scanMissing', 'scanPartial']) strList(c[k], `${at}.coverage.${k}`);
      for (const k of ['partial', 'scanWindowPartial']) rowsOf(c[k], `${at}.coverage.${k}`, { device: isStr, coveredFrom: isDay, coveredTo: isDay });
      rowsOf(c.invalid, `${at}.coverage.invalid`, { device: isStr, rows: isNum, windows: v => Array.isArray(v) && v.every(isStr) });
      rowsOf(c.unsupported, `${at}.coverage.unsupported`, { device: isStr, host: isStr, metric: isStr });
    }
    rowsOf(w.models, `${at}.models`, {
      provider: isStr, model: isStr, calls: isNum, inputTokens: isNum, outputTokens: isNum, reasoningTokens: isNum,
      cacheWriteTokens: isNum, cacheReadTokens: isNum, inputAll: isNum, cost: isNum, costShare: isNum,
    });
    rowsOf(w.devices, `${at}.devices`, { device: isStr, calls: isNum, cost: isNum });
    rowsOf(w.categories, `${at}.categories`, { category: isStr, calls: isNum, cost: isNum, costShare: isNum });
    rowsOf(w.skills, `${at}.skills`, { name: isStr, count: isNum, experimental: isNum });
    rowsOf(w.mcpServers, `${at}.mcpServers`, { server: isStr, count: isNum });
    rowsOf(w.mcpTools, `${at}.mcpTools`, { server: isStr, tool: isStr, count: isNum });
    rowsOf(w.otherTools, `${at}.otherTools`, { provider: isStr, name: isStr, count: isNum });
  }
  // aggregate.js always writes daily (an empty array when there is no data); the dashboard needs it.
  rowsOf(s.daily, 'daily', { date: isDay, provider: isStr, calls: isNum, cost: isNum });
  if (s.skipped !== undefined) rowsOf(s.skipped, 'skipped', { file: isStr, reason: isStr, unresolvedLegacy: v => v === undefined || (Array.isArray(v) && v.every(isStr)) });
  return p;
}

function hoursSince(iso, now) {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : Math.max(0, (now - t) / 3600e3);
}

/**
 * Dates can be handed to another view only when everything was cut in one
 * timezone and that timezone is the one the other view uses.
 */
function dateAlignment(summary, displayTimezone) {
  const zones = summary.timezones || [];
  const shifted = (summary.devices || []).filter(d => d.data && d.data.timezoneMismatch).map(d => d.device);
  if (summary.mixedTimezones || zones.length !== 1) return { aligned: false, timezone: null, reason: `devices use different timezones (${zones.join(', ') || 'unknown'})` };
  if (shifted.length) return { aligned: false, timezone: zones[0], reason: `kept data on ${shifted.join(', ')} was cut in another timezone` };
  if (!displayTimezone) return { aligned: false, timezone: zones[0], reason: 'the other view\'s timezone is not known' };
  if (zones[0] !== displayTimezone) return { aligned: false, timezone: zones[0], reason: `usage days are cut in ${zones[0]}, the console runs in ${displayTimezone}` };
  return { aligned: true, timezone: zones[0], reason: null };
}

/**
 * One window of the summary as the console shows it.
 * figures is null when no device has trusted token data in the window: show a
 * dash, never $0.00.
 */
function buildConsoleModel(summary, opts = {}) {
  const key = WINDOW_KEYS.includes(opts.window) ? opts.window : '7d';
  const now = opts.now === undefined ? Date.now() : opts.now;
  const w = summary.windows[key];
  const c = w.coverage;
  const devices = summary.devices.map(d => ({
    device: d.device,
    timezone: d.timezone || 'unknown',
    snapshotAt: d.generatedAt,
    staleAtReport: d.stale === true,
    codeburnStatus: d.codeburnStatus,
    data: d.data,
    scan: d.scan,
  }));
  const noData = devices.length === 0 || devices.every(d => c.missing.includes(d.device));
  const ageHours = hoursSince(summary.generatedAt, now);
  const gaps = [];
  if (c.missing.length) gaps.push({ kind: 'missing', devices: c.missing, text: `No trusted token data from ${c.missing.join(', ')} in this window: left out, not zero.` });
  for (const x of c.partial) gaps.push({ kind: 'partial', devices: [x.device], text: `${x.device} counted for ${x.coveredFrom} – ${x.coveredTo} only; other days are missing, not zero.` });
  if (c.scanMissing.length) gaps.push({ kind: 'scan-missing', devices: c.scanMissing, text: `No skill or MCP scan from ${c.scanMissing.join(', ')} in this window.` });
  for (const x of c.scanWindowPartial) gaps.push({ kind: 'scan-window-partial', devices: [x.device], text: `Skill and MCP counts from ${x.device} cover ${x.coveredFrom} – ${x.coveredTo} only.` });
  if (c.scanPartial.length) gaps.push({ kind: 'scan-partial', devices: c.scanPartial, text: `Some agents' sessions could not be read on ${c.scanPartial.join(', ')}; skill and MCP counts may be low.` });
  for (const x of c.invalid) gaps.push({ kind: 'invalid', devices: [x.device], text: `Malformed data from ${x.device} was left out; counts may be low.` });
  return {
    source: {
      ...SOURCE,
      generatedAt: summary.generatedAt,
      ageHours,
      // The summary itself is old: the snapshots inside may be older still.
      stale: ageHours === null || ageHours > STALE_HOURS,
      today: summary.today,
      historical: summary.todaySource === 'override',
      timezones: summary.timezones,
      mixedTimezones: summary.mixedTimezones,
    },
    window: { key, label: WINDOW_LABELS[key], from: w.from, to: w.to },
    state: devices.length === 0 ? 'no-devices' : noData ? 'no-data' : c.complete ? 'complete' : 'incomplete',
    figures: noData ? null : { ...w.totals },
    gaps,
    unsupported: c.unsupported.map(u => ({ ...u, text: `${u.host} ${String(u.metric).toUpperCase()} calls on ${u.device}: not counted yet, not zero` })),
    notes: notes(summary),
    devices,
    models: w.models,
    perDevice: w.devices,
    categories: w.categories,
    skills: w.skills,
    experimentalSkills: summary.experimentalSkills === true,
    mcpServers: w.mcpServers,
    mcpTools: w.mcpTools,
    otherTools: w.otherTools,
    daily: Array.isArray(summary.daily) ? summary.daily.filter(d => d.date >= w.from && d.date <= w.to) : [],
    capabilities: CAPABILITIES,
    dates: dateAlignment(summary, opts.displayTimezone),
  };
}

module.exports = { SUPPORTED_SCHEMA, WINDOW_KEYS, WINDOW_LABELS, SOURCE, CAPABILITIES, loadSummary, validateSummary, buildConsoleModel, dateAlignment, extractEmbedded };

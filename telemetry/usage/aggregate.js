#!/usr/bin/env node
'use strict';

/**
 * Merge per-device usage snapshots (#676) into one summary and report.
 *
 * Usage:
 *   node telemetry/usage/aggregate.js [--in DIR] [--out DIR] [--today YYYY-MM-DD] [--top 10] [--no-html]
 *
 * --in defaults to $HARNESS_USAGE_DIR, else ~/.agents/harness-everything/usage;
 * it reads every DIR/snapshots/*.json written by collect.js. Writes
 * usage-summary.json and usage-report.md to --out (default: the same DIR).
 *
 * Input tokens are reported as "input (all)" = input + cache write + cache read,
 * because Claude's plain input count is near zero under prompt caching.
 *
 * Only trusted token data is summed: fresh from a successful run, or the last
 * good data a failed run preserved. A device with no trusted data inside a
 * window is listed under that window's coverage.missing, never counted as zero.
 * A device whose trusted data covers only part of a window is listed under
 * coverage.partial: its rows for the days it covers are in the totals.
 * --today defaults to the current date in the snapshots' timezone.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { renderHtml } = require('./dashboard');

const SCHEMA = 'harness.usage.summary.v1';
const SNAPSHOT = 'harness.usage.snapshot.v1';
const WINDOWS = [['today', 1], ['7d', 7], ['30d', 30]];

function parseArgs(argv) {
  const args = { top: 10 };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    const next = () => argv[++i];
    if (key === '--in') args.in = next();
    else if (key === '--out') args.out = next();
    else if (key === '--today') args.today = next();
    else if (key === '--top') args.top = Number(next());
    else if (key === '--no-html') args.html = false;
    else if (key === '--help' || key === '-h') args.help = true;
    else throw new Error(`unknown option ${key}`);
  }
  if (!Number.isInteger(args.top) || args.top < 1 || args.top > 1000) throw new Error('--top must be a whole number 1..1000');
  if (args.today !== undefined && !isDay(args.today)) throw new Error('--today must be a real date as YYYY-MM-DD');
  for (const k of ['in', 'out']) if (k in args && !args[k]) throw new Error(`--${k} needs a value`);
  return args;
}

function isDay(v) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

function isTimezone(v) {
  try { new Intl.DateTimeFormat('en-CA', { timeZone: String(v) }); return Boolean(v); } catch (_) { return false; }
}

// A snapshot is a file anyone with the folder can edit: labels must be the
// collector's safe names, timezones real, and numbers finite and not negative.
const SAFE_LABEL = /^[\w.:@/+-]{1,80}$/;
const COUNT_FIELDS = ['calls', 'count', 'inputTokens', 'outputTokens', 'reasoningTokens', 'cacheWriteTokens', 'cacheReadTokens', 'cost', 'sessions'];
// The name fields each kind of row must carry as strings. A row without them,
// or without a real date, is dropped and counted, never guessed at.
const REQUIRED = {
  models: ['provider', 'model'], categories: ['provider', 'category'], sessions: [],
  skills: ['provider', 'name'], mcp: ['provider', 'server', 'tool'], otherTools: ['provider', 'name'],
};
// Token rows (from codeburn) and scan rows (from the session scan) can come
// from different runs once data is preserved, so their problems are kept apart.
const TOKEN_KINDS = new Set(['models', 'categories', 'sessions']);
function sanitizeRows(rows, kind, bad) {
  const side = TOKEN_KINDS.has(kind) ? 'token' : 'scan';
  if (!Array.isArray(rows)) { if (rows !== undefined && rows !== null) bad[side]++; return []; }
  const out = [];
  for (const r of rows) {
    if (!r || typeof r !== 'object' || Array.isArray(r) || !isDay(r.date) || REQUIRED[kind].some(f => typeof r[f] !== 'string' || !r[f])) { bad[side]++; continue; }
    const row = { ...r };
    for (const k of Object.keys(row)) {
      if (COUNT_FIELDS.includes(k)) { const n = Number(row[k]); row[k] = Number.isFinite(n) && n >= 0 ? n : 0; }
      else if (k !== 'date' && typeof row[k] === 'string' && !SAFE_LABEL.test(row[k])) row[k] = 'other';
    }
    out.push(row);
  }
  return out;
}

// A window a snapshot claims: two real days in order, or nothing.
const isWindow = w => Boolean(w) && typeof w === 'object' && isDay(w.from) && isDay(w.to) && w.from <= w.to;

function sanitize(snap) {
  const s = { ...snap };
  const bad = { token: 0, scan: 0, windows: [] };
  if (s.timezone && !isTimezone(s.timezone)) s.timezone = 'unknown';
  if (s.codeburnData && typeof s.codeburnData === 'object') {
    const d = { ...s.codeburnData };
    if (d.timezone && !isTimezone(d.timezone)) d.timezone = 'unknown';
    // Data that claims to be trusted but names no real window cannot be placed in
    // any window, so it counts as no data rather than as complete coverage.
    if ((d.state === 'fresh' || d.state === 'preserved') && !isWindow(d.window)) { bad.windows.push('token data'); d.state = 'invalid'; }
    s.codeburnData = d;
  }
  const scan = s.sources && s.sources.sessionScan;
  if (scan && scan.enabled === true && scan.window !== undefined && scan.window !== null && !isWindow(scan.window)) {
    bad.windows.push('skill and MCP scan');
    s.sources = { ...s.sources, sessionScan: { ...scan, enabled: true, state: 'invalid', window: null } };
  }
  for (const k of Object.keys(REQUIRED)) s[k] = sanitizeRows(s[k], k, bad);
  s.invalid = { rows: bad.token + bad.scan, tokenRows: bad.token, scanRows: bad.scan, windows: bad.windows };
  return s;
}

function shiftDay(ymd, delta) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function loadSnapshots(dir) {
  const snapDir = path.join(dir, 'snapshots');
  const out = [];
  const skipped = [];
  let names = [];
  try { names = fs.readdirSync(snapDir).filter(n => n.endsWith('.json')); } catch (_) { /* none yet */ }
  for (const name of names.sort()) {
    try {
      const snap = JSON.parse(fs.readFileSync(path.join(snapDir, name), 'utf8'));
      if (!snap || snap.schema !== SNAPSHOT) { skipped.push({ file: name, reason: `schema ${snap && snap.schema}` }); continue; }
      if (!SAFE_LABEL.test(String(snap.device || '')) || !snap.window || !isDay(snap.window.from) || !isDay(snap.window.to)) {
        skipped.push({ file: name, reason: 'invalid device label or window' });
        continue;
      }
      out.push(sanitize(snap));
    } catch (err) {
      skipped.push({ file: name, reason: 'unreadable json' });
    }
  }
  // One machine, several labels (it was collected under another --device
  // before): count it once, under its newest snapshot, or its usage would count
  // twice. Its token data is the newest trusted data among all its labels, so a
  // failed run under a new label never hides the last good data of an old one.
  // Machines are grouped by hostKey alone. A snapshot an earlier version wrote
  // (no legacyHostKeys field) is joined to the one machine whose snapshots list
  // its key; two machines can list the same old key (same hostname and home,
  // as on a restored image), and then the old snapshot is left out as
  // unresolved rather than merging them or guessing which one it was.
  const groups = new Map();
  const add = (k, snap) => groups.set(k, (groups.get(k) || []).concat(snap));
  const legacy = new Map();
  for (const snap of out) {
    if (!snap.hostKey) continue;
    if (Array.isArray(snap.legacyHostKeys)) add(snap.hostKey, snap);
    else legacy.set(snap.hostKey, (legacy.get(snap.hostKey) || []).concat(snap));
  }
  const claimants = new Map();
  for (const [key, group] of groups) {
    for (const k of new Set([key, ...group.flatMap(g => g.legacyHostKeys.filter(x => typeof x === 'string'))])) {
      claimants.set(k, (claimants.get(k) || new Set()).add(key));
    }
  }
  const unresolved = new Set();
  for (const [key, olds] of legacy) {
    const owners = [...(claimants.get(key) || [])];
    if (owners.length === 1) { for (const snap of olds) add(owners[0], snap); continue; }
    if (owners.length === 0) { for (const snap of olds) add(key, snap); continue; }
    const labels = owners.map(o => groups.get(o).reduce((a, b) => (String(b.generatedAt) > String(a.generatedAt) ? b : a)).device).sort();
    for (const snap of olds) {
      unresolved.add(snap);
      skipped.push({ file: `${snap.device}.json`, reason: `unresolved legacy snapshot: written by an earlier version and could belong to ${labels.join(' or ')}`, unresolvedLegacy: labels });
    }
  }
  const groupOf = new Map();
  for (const group of groups.values()) for (const snap of group) groupOf.set(snap, group);
  const kept = [];
  for (const snap of out) {
    if (!snap.hostKey) { kept.push(snap); continue; }
    if (unresolved.has(snap)) continue;
    const group = groupOf.get(snap);
    const newest = group.reduce((a, b) => (String(b.generatedAt) > String(a.generatedAt) ? b : a));
    if (snap !== newest) {
      skipped.push({ file: `${snap.device}.json`, reason: `same machine as newer snapshot ${newest.device}` });
      continue;
    }
    kept.push(withNewestTrustedData(newest, group));
  }
  // Two files claiming one device label (copied or hand-edited): keep the newest.
  const byLabel = new Map();
  for (const snap of kept) {
    const other = byLabel.get(snap.device);
    if (!other) { byLabel.set(snap.device, snap); continue; }
    const [newer, older] = String(snap.generatedAt) > String(other.generatedAt) ? [snap, other] : [other, snap];
    byLabel.set(snap.device, newer);
    skipped.push({ file: `${older.device}.json`, reason: 'duplicate device label' });
  }
  return { snapshots: kept.filter(s => byLabel.get(s.device) === s), skipped };
}

// The newest snapshot of a machine, carrying the newest trusted token data
// found under any of its labels. Status and scan data stay the newest run's.
function withNewestTrustedData(newest, group) {
  let best = newest;
  let bestData = trustedData(newest);
  for (const snap of group) {
    const d = trustedData(snap);
    if (d.state === 'none') continue;
    if (bestData.state === 'none' || String(d.asOf) > String(bestData.asOf)) { best = snap; bestData = d; }
  }
  if (best === newest) return newest;
  return {
    ...newest,
    codeburnData: {
      state: 'preserved', asOf: bestData.asOf, window: bestData.window, timezone: bestData.timezone,
      timezoneMismatch: Boolean(bestData.timezone && newest.timezone && bestData.timezone !== newest.timezone),
      from: best.device,
    },
    models: best.models || [], categories: best.categories || [], sessions: best.sessions || [],
    // The token rows' problems travel with them; the scan's stay this run's.
    invalid: mergeInvalid(best.invalid, newest.invalid),
  };
}

function mergeInvalid(tokenSide, scanSide) {
  const t = tokenSide || {}; const sc = scanSide || {};
  const tokenRows = Number(t.tokenRows) || 0; const scanRows = Number(sc.scanRows) || 0;
  const windows = [...(t.windows || []).filter(w => w === 'token data'), ...(sc.windows || []).filter(w => w !== 'token data')];
  return { rows: tokenRows + scanRows, tokenRows, scanRows, windows };
}

function group(rows, keyFn, sumFields) {
  const map = new Map();
  for (const r of rows) {
    const key = keyFn(r);
    const k = JSON.stringify(key);
    const acc = map.get(k) || { ...key, ...Object.fromEntries(sumFields.map(f => [f, 0])) };
    for (const f of sumFields) acc[f] += Number(r[f]) || 0;
    map.set(k, acc);
  }
  return [...map.values()];
}

const round = (n, d = 4) => Math.round(n * 10 ** d) / 10 ** d;

// Token and cost data in a snapshot that may be summed. Snapshots written
// before codeburnData existed are trusted only if their run fully succeeded.
function trustedData(s) {
  if (s.codeburnData && typeof s.codeburnData === 'object') {
    const d = s.codeburnData;
    if ((d.state === 'fresh' || d.state === 'preserved') && d.window && d.window.from && d.window.to) {
      const timezone = d.timezone || (d.state === 'fresh' ? s.timezone : null) || null;
      return { ...d, timezone, timezoneMismatch: Boolean(timezone && s.timezone && timezone !== s.timezone) };
    }
    return { state: 'none', asOf: null, window: null, timezone: null };
  }
  const cb = (s.sources && s.sources.codeburn) || {};
  const good = cb.ok === true && !cb.error && !(cb.check && cb.check.ok === false);
  return good
    ? { state: 'fresh', asOf: s.generatedAt, window: { from: s.window.from, to: s.window.to }, timezone: s.timezone || null, timezoneMismatch: false }
    : { state: 'none', asOf: null, window: null, timezone: null };
}

// What the skill and MCP scan covered: complete, partial (a host failed) or
// disabled. Snapshots from before scan states existed count as complete only
// if the scan was on.
function unsupportedMetrics(snapshots) {
  const out = [];
  for (const s of snapshots) {
    const sc = scanInfo(s);
    if (sc.state === 'disabled') continue;
    for (const [host, r] of Object.entries(sc.hosts)) {
      if (!r || r.state === 'not-found') continue;
      for (const metric of r.unsupported || []) out.push({ device: s.device, host, metric });
    }
  }
  return out;
}

function scanInfo(s) {
  const sc = (s.sources && s.sources.sessionScan) || {};
  if (sc.enabled !== true) return { state: 'disabled', window: null, hosts: sc.hosts || {} };
  if (sc.state === 'invalid') return { state: 'invalid', window: null, hosts: sc.hosts || {} };
  const state = sc.state === 'partial' ? 'partial' : 'complete';
  return { state, window: sc.window || s.window, hosts: sc.hosts || {} };
}

const covers = (win, from, to) => Boolean(win) && win.from <= from && win.to >= to;
const overlaps = (win, from, to) => Boolean(win) && win.from <= to && win.to >= from;

function currentDay(timezone) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
  catch (_) { return new Date().toISOString().slice(0, 10); }
}

function summarize(snapshots, today, top = 10) {
  const data = new Map(snapshots.map(s => [s.device, trustedData(s)]));
  const tokenKinds = new Set(['models', 'categories']);
  // A row counts only inside the window its source vouches for: token rows inside
  // the trusted data's window, scan rows inside a usable scan's window. A row a
  // snapshot carries outside it, or from a scan that was off or invalid, is ignored.
  const sourceWindow = (s, kind) => {
    if (tokenKinds.has(kind)) { const d = data.get(s.device); return d.state === 'none' ? null : d.window; }
    const sc = scanInfo(s);
    return sc.state === 'complete' || sc.state === 'partial' ? sc.window : null;
  };
  const all = kind => snapshots.flatMap(s => {
    const win = sourceWindow(s, kind);
    if (!win) return [];
    return (s[kind] || []).filter(r => r.date >= win.from && r.date <= win.to).map(r => ({ ...r, device: s.device }));
  });
  const windows = {};
  for (const [label, days] of WINDOWS) {
    const from = shiftDay(today, -(days - 1));
    const inside = kind => all(kind).filter(r => r.date >= from && r.date <= today);
    const coverage = {
      // No trusted token data inside the window: nothing from these devices is in the totals.
      missing: snapshots.filter(s => !overlaps(data.get(s.device).window, from, today)).map(s => s.device),
      // Trusted data covers only part of the window: the totals hold these devices'
      // rows for coveredFrom..coveredTo only; the other days are missing, not zero.
      partial: snapshots.filter(s => { const win = data.get(s.device).window; return overlaps(win, from, today) && !covers(win, from, today); })
        .map(s => { const win = data.get(s.device).window; return { device: s.device, coveredFrom: win.from > from ? win.from : from, coveredTo: win.to < today ? win.to : today }; }),
      // Skill and MCP scan was off, unusable, or did not reach this window at all: no counts from these.
      scanMissing: snapshots.filter(s => { const sc = scanInfo(s); return sc.state === 'disabled' || sc.state === 'invalid' || !overlaps(sc.window, from, today); }).map(s => s.device),
      // Scan reached only part of the window: its counts for coveredFrom..coveredTo are
      // included; the other days are missing, not zero.
      scanWindowPartial: snapshots.filter(s => { const sc = scanInfo(s); return (sc.state === 'complete' || sc.state === 'partial') && overlaps(sc.window, from, today) && !covers(sc.window, from, today); })
        .map(s => { const win = scanInfo(s).window; return { device: s.device, coveredFrom: win.from > from ? win.from : from, coveredTo: win.to < today ? win.to : today }; }),
      // Scan ran but some agent's data could not be read: counts may be low.
      scanPartial: snapshots.filter(s => { const sc = scanInfo(s); return sc.state === 'partial' && overlaps(sc.window, from, today); }).map(s => s.device),
      // Rows or windows in a snapshot that were malformed and left out: its counts may be low.
      invalid: snapshots.filter(s => s.invalid && (s.invalid.rows || s.invalid.windows.length)).map(s => ({ device: s.device, rows: s.invalid.rows, windows: s.invalid.windows })),
      // Metrics an agent's scanner cannot read yet (Antigravity MCP): not counted, not zero.
      // complete is about the supported metrics only.
      unsupported: unsupportedMetrics(snapshots),
    };
    coverage.complete = ['missing', 'partial', 'scanMissing', 'scanWindowPartial', 'scanPartial', 'invalid'].every(k => coverage[k].length === 0);
    const rawModels = group(inside('models'), r => ({ provider: r.provider, model: r.model }),
      ['calls', 'inputTokens', 'outputTokens', 'reasoningTokens', 'cacheWriteTokens', 'cacheReadTokens', 'cost']);
    // Totals come from unrounded sums, so they agree with the per-device rows.
    const totalCost = rawModels.reduce((s, m) => s + m.cost, 0);
    const models = rawModels
      .map(m => ({ ...m, inputAll: m.inputTokens + m.cacheWriteTokens + m.cacheReadTokens, cost: round(m.cost) }))
      .sort((a, b) => b.cost - a.cost || b.calls - a.calls);
    for (const m of models) m.costShare = totalCost ? round(m.cost / totalCost * 100, 1) : 0;
    const devices = group(inside('models'), r => ({ device: r.device }), ['calls', 'cost'])
      .map(d => ({ ...d, cost: round(d.cost) })).sort((a, b) => b.cost - a.cost);
    const categories = group(inside('categories'), r => ({ category: r.category }), ['calls', 'cost'])
      .map(c => ({ ...c, cost: round(c.cost), costShare: totalCost ? round(c.cost / totalCost * 100, 1) : 0 }))
      .sort((a, b) => b.cost - a.cost);
    const skills = group(inside('skills').map(r => ({ ...r, experimental: r.via === 'experimental' ? r.count : 0 })), r => ({ name: r.name }), ['count', 'experimental'])
      .sort((a, b) => b.count - a.count).slice(0, top);
    const otherTools = group(inside('otherTools'), r => ({ provider: r.provider, name: r.name }), ['count']).sort((a, b) => b.count - a.count).slice(0, top);
    const mcpTools = group(inside('mcp'), r => ({ server: r.server, tool: r.tool }), ['count']).sort((a, b) => b.count - a.count).slice(0, top);
    const mcpServers = group(inside('mcp'), r => ({ server: r.server }), ['count']).sort((a, b) => b.count - a.count);
    windows[label] = {
      from, to: today,
      totals: {
        cost: round(totalCost),
        calls: models.reduce((s, m) => s + m.calls, 0),
        inputAll: models.reduce((s, m) => s + m.inputAll, 0),
        outputTokens: models.reduce((s, m) => s + m.outputTokens, 0),
      },
      coverage, models, devices, categories, skills, mcpServers, mcpTools, otherTools,
    };
  }
  // Daily cost and calls per provider for the 30-day window: the dashboard's trend chart.
  const from30 = shiftDay(today, -29);
  const timezones = [...new Set(snapshots.flatMap(s => [s.timezone || 'unknown', data.get(s.device).timezone].filter(Boolean)))].sort();
  const daily = group(all('models').filter(r => r.date >= from30 && r.date <= today), r => ({ date: r.date, provider: r.provider }), ['calls', 'cost'])
    .map(d => ({ ...d, cost: round(d.cost) }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.provider.localeCompare(b.provider));
  return {
    schema: SCHEMA,
    generatedAt: new Date().toISOString(),
    today,
    timezones,
    // Day boundaries differ between devices: a "day" is not the same 24 hours everywhere.
    // One timezone per device: its data's when it has data, else its run's. A
    // single device whose kept data predates a timezone change is flagged by
    // timezoneMismatch instead.
    mixedTimezones: new Set(snapshots.map(s => data.get(s.device).timezone || s.timezone || 'unknown')).size > 1,
    devices: snapshots.map(s => {
      const cb = (s.sources && s.sources.codeburn) || {};
      const d = data.get(s.device);
      return {
        device: s.device,
        generatedAt: s.generatedAt,
        // Older than 36 hours when this summary was made: the machine may have stopped collecting.
        stale: !(Date.now() - Date.parse(s.generatedAt) <= 36 * 3600e3),
        timezone: s.timezone || 'unknown',
        window: s.window,
        codeburn: cb.ok === true && d.state === 'fresh',
        codeburnStatus: cb.status || (cb.ok ? 'ok' : 'missing'),
        codeburnError: cb.error || (s.sources && s.sources.codeburn ? null : 'missing'),
        invalid: s.invalid || { rows: 0, windows: [] },
        data: {
          state: d.state, asOf: d.asOf || null, window: d.window || null,
          timezone: d.timezone || null, timezoneMismatch: Boolean(d.timezoneMismatch), from: d.from || null,
        },
        scan: (() => {
          const sc = scanInfo(s);
          return {
            state: sc.state, window: sc.window,
            hosts: Object.fromEntries(Object.entries(sc.hosts).map(([h, r]) => [h, (r && r.state) || 'ok'])),
            errors: Object.fromEntries(Object.entries(sc.hosts).filter(([, r]) => r && Array.isArray(r.errors) && r.errors.length).map(([h, r]) => [h, r.errors])),
          };
        })(),
      };
    }),
    windows,
    daily,
    experimentalSkills: all('skills').some(r => r.via === 'experimental'),
  };
}

const num = n => Number(n).toLocaleString('en-US');
const usd = n => `$${Number(n).toFixed(2)}`;

// Table cells come from snapshot files: keep them from breaking the table or adding markup.
const cell = v => String(v).replace(/[|\\]/g, m => `\\${m}`).replace(/[<>]/g, m => (m === '<' ? '&lt;' : '&gt;')).replace(/[\r\n]+/g, ' ');

function table(headers, rows) {
  if (!rows.length) return '_No data._\n';
  return [`| ${headers.join(' | ')} |`, `| ${headers.map(() => '---').join(' | ')} |`, ...rows.map(r => `| ${r.map(cell).join(' | ')} |`)].join('\n') + '\n';
}

function dataLabel(d) {
  if (d.state === 'fresh') return 'fresh';
  if (d.state === 'preserved') return `preserved from ${d.asOf} (${d.window.from}..${d.window.to}${d.timezone ? `, ${d.timezone}` : ''}${d.from ? `, label ${d.from}` : ''})`;
  return 'none';
}

function scanLabel(sc) {
  if (!sc) return 'unknown';
  const hosts = Object.entries(sc.hosts || {}).map(([h, st]) => `${h} ${st}`).join(', ');
  return hosts ? `${sc.state} (${hosts})` : sc.state;
}

// Warnings shared by the Markdown report and the dashboard.
function notes(summary) {
  const out = [];
  const now = Date.parse(summary.generatedAt);
  const stale = summary.devices.filter(d => (typeof d.stale === 'boolean' ? d.stale : now - Date.parse(d.generatedAt) > 36 * 3600e3)).map(d => d.device);
  if (stale.length) out.push(`Stale snapshots (older than 36h): ${stale.join(', ')}`);
  const failed = summary.devices.filter(d => d.codeburnStatus !== 'ok');
  if (failed.length) out.push(`Last codeburn run did not succeed on ${failed.map(d => `${d.device} (${d.codeburnStatus})`).join(', ')}; ${failed.some(d => d.data.state === 'preserved') ? 'earlier good data is shown where it exists' : 'no token data from them'}.`);
  const shifted = summary.devices.filter(d => d.data && d.data.timezoneMismatch);
  if (shifted.length) out.push(`Token data kept from an earlier run uses another timezone than the latest run: ${shifted.map(d => `${d.device} (${d.data.timezone} vs ${d.timezone})`).join(', ')}. Its days were cut in ${shifted.map(d => d.data.timezone).join(', ')}, not relabelled.`);
  const scanOff = summary.devices.filter(d => d.scan && d.scan.state !== 'complete');
  if (scanOff.length) out.push(`Skill and MCP scan is ${scanOff.map(d => `${d.scan.state} on ${d.device}${d.scan.state === 'partial' ? ` (${Object.entries(d.scan.hosts).filter(([, st]) => st === 'partial' || st === 'failed').map(([h, st]) => `${h} ${st}${d.scan.errors && d.scan.errors[h] ? `: ${d.scan.errors[h].join(', ')}` : ''}`).join(', ')})` : ''}`).join('; ')}; skill and MCP counts are incomplete.`);
  const unsupported = Object.values(summary.windows || {})[0];
  const unsup = unsupported && unsupported.coverage && unsupported.coverage.unsupported || [];
  if (unsup.length) out.push(`Not counted yet, so not zero: ${[...new Set(unsup.map(u => `${u.host} ${u.metric.toUpperCase()} calls`))].join(', ')} (${[...new Set(unsup.map(u => u.device))].join(', ')}).`);
  if (summary.mixedTimezones) out.push(`Devices use different timezones (${summary.timezones.join(', ')}), so day boundaries differ between them.`);
  if (summary.todaySource === 'override') out.push(`Historical view: windows end on ${summary.today}, not today.`);
  const sameMachine = (summary.skipped || []).filter(k => /^same machine as/.test(k.reason));
  if (sameMachine.length) out.push(`Left out older snapshots of a machine that changed its device label: ${sameMachine.map(k => k.file).join(', ')}. Delete them once the new label is in use.`);
  const invalid = summary.devices.filter(d => d.invalid && (d.invalid.rows || (d.invalid.windows || []).length));
  if (invalid.length) out.push(`Left out malformed snapshot data: ${invalid.map(d => [d.invalid.rows ? `${d.invalid.rows} row(s)` : '', ...(d.invalid.windows || []).map(w => `${w} window`)].filter(Boolean).join(' and ') + ` from ${d.device}`).join('; ')}; counts from them may be low.`);
  const legacy = (summary.skipped || []).filter(k => k.unresolvedLegacy);
  if (legacy.length) out.push(`Left out snapshots from an earlier version that more than one machine could have written: ${legacy.map(k => `${k.file} (${k.unresolvedLegacy.join(' or ')})`).join(', ')}. Delete each, or keep it only on the machine it came from, so it is not counted twice or under the wrong machine.`);
  if (summary.experimentalSkills) out.push('Antigravity skill counts are experimental until checked against real transcripts.');
  return out;
}

function renderMarkdown(summary) {
  const asOf = summary.todaySource === 'override' ? `historical view as of ${summary.today}` : `as of ${summary.today}`;
  const out = [`# Agent usage report`, '', `Generated ${summary.generatedAt}, ${asOf} (${summary.timezones.join(', ')}).`, ''];
  out.push('## Devices', '', table(['Device', 'Snapshot', 'Window', 'codeburn run', 'Token data', 'Skill/MCP scan'],
    summary.devices.map(d => [d.device, d.generatedAt, `${d.window.from}..${d.window.to}`,
      d.codeburnStatus === 'ok' ? 'ok' : `${d.codeburnStatus} (${d.codeburnError})`, dataLabel(d.data), scanLabel(d.scan)])));
  for (const note of notes(summary)) out.push(`> ${note}`, '');
  for (const [label, w] of Object.entries(summary.windows)) {
    out.push(`## ${label} (${w.from}..${w.to})`, '');
    if (w.coverage.missing.length) out.push(`> Incomplete: no trusted token data in this window from ${w.coverage.missing.join(', ')}; totals leave them out (missing, not zero).`, '');
    if ((w.coverage.partial || []).length) out.push(`> Partly covered: totals include ${w.coverage.partial.map(p => `${p.device} for ${p.coveredFrom}..${p.coveredTo} only`).join(', ')}; their other days are missing, not zero.`, '');
    if (w.coverage.scanMissing.length) out.push(`> Incomplete: skill and MCP scan was off or does not reach this window for ${w.coverage.scanMissing.join(', ')}; no skill or MCP counts from them.`, '');
    if ((w.coverage.scanWindowPartial || []).length) out.push(`> Partly covered: skill and MCP counts include ${w.coverage.scanWindowPartial.map(p => `${p.device} for ${p.coveredFrom}..${p.coveredTo} only`).join(', ')}; their other days are missing, not zero.`, '');
    if ((w.coverage.invalid || []).length) out.push(`> Incomplete: malformed data left out from ${w.coverage.invalid.map(i => i.device).join(', ')}; counts may be low.`, '');
    if (w.coverage.scanPartial.length) out.push(`> Partial: some agents' sessions could not be read on ${w.coverage.scanPartial.join(', ')}; skill and MCP counts may be low.`, '');
    out.push(`Total ${usd(w.totals.cost)} over ${num(w.totals.calls)} calls; input (all) ${num(w.totals.inputAll)}, output ${num(w.totals.outputTokens)} tokens.`, '');
    out.push('### Models', '', table(['Provider', 'Model', 'Calls', 'Input (all)', 'Output', 'Cost', 'Share'],
      w.models.map(m => [m.provider, m.model, num(m.calls), num(m.inputAll), num(m.outputTokens), usd(m.cost), `${m.costShare}%`])));
    out.push('### Where the spend went (codeburn task category)', '', table(['Category', 'Calls', 'Cost', 'Share'],
      w.categories.map(c => [c.category, num(c.calls), usd(c.cost), `${c.costShare}%`])));
    out.push('### Skills', '', table(['Skill', 'Uses', 'Of which experimental'], w.skills.map(s => [s.name, num(s.count), s.experimental ? num(s.experimental) : ''])));
    out.push('### MCP tools', '', table(['Server', 'Tool', 'Calls'], w.mcpTools.map(t => [t.server, t.tool, num(t.count)])));
    if (w.otherTools.length) out.push('### Other tools (not shown to be MCP)', '', table(['Agent', 'Tool', 'Calls'], w.otherTools.map(t => [t.provider, t.name, num(t.count)])));
    if (summary.devices.length > 1) out.push('### Devices', '', table(['Device', 'Calls', 'Cost'], w.devices.map(d => [d.device, num(d.calls), usd(d.cost)])));
  }
  return out.join('\n');
}

function defaultDir() {
  return process.env.HARNESS_USAGE_DIR || path.join(os.homedir(), '.agents', 'harness-everything', 'usage');
}

function main() {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (err) { console.error(err.message); process.exit(2); }
  if (args.help) { console.log(fs.readFileSync(__filename, 'utf8').split('*/')[0]); return; }
  const inDir = args.in || defaultDir();
  const outDir = args.out || inDir;
  const { snapshots, skipped } = loadSnapshots(inDir);
  if (!snapshots.length) { console.error(`no snapshots under ${path.join(inDir, 'snapshots')}; run collect.js first`); process.exit(3); }
  const zones = [...new Set(snapshots.map(s => s.timezone).filter(Boolean))];
  const today = args.today || currentDay(zones.length === 1 ? zones[0] : Intl.DateTimeFormat().resolvedOptions().timeZone);
  const summary = summarize(snapshots, today, args.top);
  summary.todaySource = args.today ? 'override' : 'current';
  summary.skipped = skipped;
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'usage-summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
  fs.writeFileSync(path.join(outDir, 'usage-report.md'), renderMarkdown(summary));
  if (args.html !== false) fs.writeFileSync(path.join(outDir, 'usage-dashboard.html'), renderHtml(summary, notes(summary)));
  console.log(`merged ${snapshots.length} snapshot(s)${skipped.length ? `, skipped ${skipped.length}` : ''}`);
  console.log(`  ${path.join(outDir, 'usage-report.md')}`);
  if (args.html !== false) console.log(`  ${path.join(outDir, 'usage-dashboard.html')}`);
  for (const [label, w] of Object.entries(summary.windows)) console.log(`  ${label}: ${usd(w.totals.cost)}, ${w.totals.calls} calls, ${w.skills.length} skills, ${w.mcpTools.length} mcp tools`);
}

if (require.main === module) main();

module.exports = { parseArgs, summarize, renderMarkdown, loadSnapshots, trustedData, scanInfo, notes, isDay, SCHEMA };

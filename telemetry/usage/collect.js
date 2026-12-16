#!/usr/bin/env node
'use strict';

/**
 * Cross-agent usage collector (#676), one run per machine, no agent needed.
 *
 * 1. Runs codeburn (MIT, getagentseal/codeburn) for per-call tokens, cost and
 *    task category across Claude Code, Codex, OpenCode and Antigravity.
 * 2. Scans local session stores for per-name skill and MCP-tool counts, which
 *    codeburn does not export (see scanners.js for what each host gives).
 * 3. Writes one privacy-safe snapshot per device: no prompts, paths, project
 *    names, session IDs or tool arguments, only daily aggregates.
 *
 * Usage:
 *   node telemetry/usage/collect.js [--days 30] [--out DIR] [--device LABEL]
 *        [--timezone Asia/Taipei] [--codeburn CMD] [--codeburn-json FILE]
 *        [--check] [--codeburn-report-json FILE] [--home DIR] [--no-scan] [--force]
 *
 * --out defaults to $HARNESS_USAGE_DIR, else ~/.agents/harness-everything/usage.
 * Point it at a synced folder (private git repo, Syncthing, cloud drive) to
 * combine machines; each device only ever writes its own file.
 *
 * --check also runs `codeburn report --format json` for the same window and
 * records whether its totals match the snapshot (Phase 1 reconciliation).
 *
 * Token and cost data is kept apart from the attempt that fetched it. When
 * codeburn is missing, fails, returns an export this collector does not
 * support, or --check finds a mismatch, the new data is not trusted: the
 * snapshot keeps the last good codeburn data from this machine (marked
 * "preserved", with its own as-of time and window) or none at all, and the
 * failed attempt is recorded in sources.codeburn. Skill and MCP scan data is
 * independent and always fresh.
 *
 * Machine identity (hostKey) comes from the OS machine id (IOPlatformUUID on
 * macOS, MachineGuid on Windows, /etc/machine-id on Linux; the hostname only
 * when none is readable) and the home folder, so a changing hostname does not
 * make the same machine look like a new one. --home counts as another machine.
 *
 * Exit codes: 0 ok, 2 bad option, 3 codeburn missing or failed,
 * 4 another machine already writes this device label, 5 --check mismatch,
 * 6 codeburn export missing, unreadable or not in a supported format.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const scanners = require('./scanners');
const { scanHermes } = require('./scan-hermes');

const SCHEMA = 'harness.usage.snapshot.v1';
const SAFE_NAME = /^[\w.:@/+-]{1,80}$/;
const SUPPORTED_EXPORTS = new Set(['codeburn.export.v3']);
const RECORD_NUMBERS = ['inputTokens', 'outputTokens', 'reasoningTokens', 'cacheWriteTokens', 'cacheReadTokens', 'cost'];

function parseArgs(argv) {
  const args = { days: 30, scan: true };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    const next = () => argv[++i];
    if (key === '--days') args.days = Number(next());
    else if (key === '--out') args.out = next();
    else if (key === '--device') args.device = next();
    else if (key === '--timezone') args.timezone = next();
    else if (key === '--codeburn') args.codeburn = next();
    else if (key === '--codeburn-json') args.codeburnJson = next();
    else if (key === '--codeburn-report-json') args.codeburnReportJson = next();
    else if (key === '--check') args.check = true;
    else if (key === '--home') args.home = next();
    else if (key === '--today') args.today = next();
    else if (key === '--no-scan') args.scan = false;
    else if (key === '--force') args.force = true;
    else if (key === '--help' || key === '-h') args.help = true;
    else throw new Error(`unknown option ${key}`);
  }
  if (!Number.isInteger(args.days) || args.days < 1 || args.days > 400) throw new Error('--days must be 1..400');
  if (args.today !== undefined && !isDay(args.today)) throw new Error('--today must be a real date as YYYY-MM-DD');
  if (args.timezone !== undefined && !isTimezone(args.timezone)) throw new Error(`--timezone ${JSON.stringify(args.timezone)} is not a known IANA timezone`);
  for (const k of ['out', 'home', 'codeburn', 'codeburnJson', 'codeburnReportJson', 'device', 'timezone', 'today']) {
    if (k in args && (args[k] === undefined || args[k] === '')) throw new Error(`--${k.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)} needs a value`);
  }
  if (args.device !== undefined && !/^[\w.@:+-]{1,80}$/.test(args.device)) throw new Error('--device may use letters, digits and . _ - @ : + only');
  return args;
}

// A real calendar day as YYYY-MM-DD (2026-02-30 is not one).
function isDay(v) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

function isTimezone(v) {
  try { new Intl.DateTimeFormat('en-CA', { timeZone: String(v) }); return Boolean(v); } catch (_) { return false; }
}

const sha = (value, n = 8) => crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, n);
const safeName = value => (SAFE_NAME.test(String(value || '')) ? String(value) : 'other');

function dayIn(timezone) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
  return ts => {
    if (ts === null || ts === undefined || ts === '') return null;
    let ms = typeof ts === 'number' ? ts : Date.parse(ts);
    if (typeof ts === 'number' && ts < 1e12) ms = ts * 1000; // epoch seconds
    return Number.isFinite(ms) ? fmt.format(new Date(ms)) : null;
  };
}

function shiftDay(ymd, delta) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

// ---------- codeburn ----------

// cmd.exe quoting for the Windows shell: npm installs codeburn as a .cmd
// shim, which only runs through a shell, and the shell splits unquoted
// arguments at spaces (a temp folder under C:\Users\First Last\...).
function winQuote(arg) {
  const a = String(arg);
  return a && !/[\s"&|<>^()%!]/.test(a) ? a : `"${a.replace(/"/g, '""')}"`;
}

function codeburnRunner(args, platform = process.platform) {
  const [bin, ...pre] = String(args.codeburn || process.env.HARNESS_CODEBURN || 'codeburn').trim().split(/\s+/).filter(Boolean);
  const env = { ...process.env };
  if (args.home) env.HOME = env.USERPROFILE = args.home;
  const win = platform === 'win32';
  return extra => {
    const argv = [...pre, ...extra];
    if (win) {
      // Invoke cmd.exe explicitly with windowsVerbatimArguments instead of
      // shell: true so Node 24+ does not emit DEP0190 while still running .cmd shims.
      const cmdLine = [bin, ...argv].map(winQuote).join(' ');
      return spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${cmdLine}"`], {
        encoding: 'utf8', env, windowsVerbatimArguments: true, maxBuffer: 256 * 1024 * 1024,
      });
    }
    return spawnSync(bin, argv, {
      encoding: 'utf8', env, maxBuffer: 256 * 1024 * 1024,
    });
  };
}

// The export contract this collector understands. A valid empty records[] is
// zero usage; anything else that does not fit is invalid, never zero.
function validateExport(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 'export is not a JSON object';
  if (!SUPPORTED_EXPORTS.has(data.schema)) return `unsupported export schema ${JSON.stringify(data.schema === undefined ? null : data.schema)} (supported: ${[...SUPPORTED_EXPORTS].join(', ')})`;
  if (!Array.isArray(data.records)) return 'export has no records[] array';
  for (let i = 0; i < data.records.length; i++) {
    const r = data.records[i];
    if (!r || typeof r !== 'object') return `record ${i} is not an object`;
    if (!Number.isFinite(Date.parse(r.timestamp))) return `record ${i} has no valid timestamp`;
    for (const f of ['provider', 'model']) if (typeof r[f] !== 'string' || !r[f]) return `record ${i} has no ${f}`;
    for (const f of RECORD_NUMBERS) if (typeof r[f] !== 'number' || !Number.isFinite(r[f]) || r[f] < 0) return `record ${i} has no valid ${f}`;
  }
  return null;
}

function readExport(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (err) {
    return { error: err && err.code === 'ENOENT' ? 'export file not found' : `export file unreadable (${(err && err.code) || 'error'})` };
  }
  try { return { data: JSON.parse(text) }; } catch (_) { return { error: 'export is not valid JSON' }; }
}

function runCodeburn(args, from, to, tmpDir) {
  if (args.codeburnJson) {
    const read = readExport(args.codeburnJson);
    if (read.error) return { ok: false, status: 'invalid', source: 'file', error: read.error };
    const invalid = validateExport(read.data);
    if (invalid) return { ok: false, status: 'invalid', source: 'file', exportSchema: read.data && read.data.schema, error: invalid };
    return { ok: true, status: 'ok', source: 'file', data: read.data };
  }
  const run = codeburnRunner(args);
  const version = run(['--version']);
  if (version.error || version.status !== 0) {
    return { ok: false, status: 'missing', error: 'codeburn not found; install with `npm install -g codeburn`' };
  }
  const out = path.join(tmpDir, 'codeburn-export.json');
  const res = run(['--timezone', args.timezone, 'export', '-f', 'json', '-o', out, '--from', from, '--to', to]);
  if (res.status !== 0 || !fs.existsSync(out)) {
    return { ok: false, status: 'failed', version: version.stdout.trim(), error: `codeburn export failed (exit ${res.status})` };
  }
  const read = readExport(out);
  if (read.error) return { ok: false, status: 'invalid', source: 'cli', version: version.stdout.trim(), error: read.error };
  const invalid = validateExport(read.data);
  if (invalid) return { ok: false, status: 'invalid', source: 'cli', version: version.stdout.trim(), exportSchema: read.data && read.data.schema, error: invalid };
  return { ok: true, status: 'ok', source: 'cli', version: version.stdout.trim(), data: read.data };
}

// The report to check against, or { error } when it cannot be read: a broken
// report must end as a failed check, never as an exception or a MATCH.
function codeburnReport(args, from, to) {
  if (args.codeburnReportJson) {
    let text;
    try { text = fs.readFileSync(args.codeburnReportJson, 'utf8'); } catch (_) { return { error: 'codeburn report file unreadable' }; }
    try { return JSON.parse(text); } catch (_) { return { error: 'codeburn report is not valid JSON' }; }
  }
  const res = codeburnRunner(args)(['--timezone', args.timezone, 'report', '--format', 'json', '--from', from, '--to', to]);
  if (res.error && res.error.code === 'ENOENT') return { error: 'codeburn not found for the report' };
  if (res.status !== 0) return { error: `codeburn report failed (exit ${res.status === null ? 'none' : res.status})` };
  try { return JSON.parse(res.stdout); } catch (_) { return { error: 'codeburn report is not valid JSON' }; }
}

// Phase 1: the snapshot's totals must equal codeburn's own report for the same
// window. Every documented overview field must be a finite number: a field the
// report leaves out is unverified, and an unverified check is not a MATCH.
const REPORT_FIELDS = [
  ['cost', ov => ov.cost], ['calls', ov => ov.calls],
  ['input', ov => ov.tokens && ov.tokens.input], ['output', ov => ov.tokens && ov.tokens.output],
  ['cacheRead', ov => ov.tokens && ov.tokens.cacheRead], ['cacheWrite', ov => ov.tokens && ov.tokens.cacheWrite],
];

function reconcile(report, models) {
  if (report && report.error) return { ok: false, mismatches: [], unverified: [], error: report.error };
  const ov = report && report.overview;
  if (!ov || typeof ov !== 'object') return { ok: false, mismatches: [], unverified: [], error: 'codeburn report gave no overview' };
  const sum = f => models.reduce((s, m) => s + (Number(m[f]) || 0), 0);
  const snapshot = {
    cost: sum('cost'), calls: sum('calls'), input: sum('inputTokens'), output: sum('outputTokens'),
    cacheRead: sum('cacheReadTokens'), cacheWrite: sum('cacheWriteTokens'),
  };
  const reportSide = {};
  const unverified = [];
  for (const [f, get] of REPORT_FIELDS) {
    const v = get(ov);
    if (typeof v === 'number' && Number.isFinite(v)) reportSide[f] = v;
    else { reportSide[f] = null; unverified.push(f); }
  }
  const mismatches = [];
  if (reportSide.cost !== null && Math.abs(snapshot.cost - reportSide.cost) > Math.max(0.01, reportSide.cost * 0.005)) mismatches.push('cost');
  for (const f of ['calls', 'input', 'output', 'cacheRead', 'cacheWrite']) {
    if (reportSide[f] !== null && snapshot[f] !== reportSide[f]) mismatches.push(f);
  }
  const round = n => Math.round(n * 1e4) / 1e4;
  snapshot.cost = round(snapshot.cost);
  if (reportSide.cost !== null) reportSide.cost = round(reportSide.cost);
  return { ok: mismatches.length === 0 && unverified.length === 0, mismatches, unverified, snapshot, report: reportSide };
}

function checkError(check) {
  if (check.error) return check.error;
  const parts = [];
  if (check.mismatches.length) parts.push(`codeburn report disagrees on ${check.mismatches.join(', ')}`);
  if (check.unverified.length) parts.push(`codeburn report lacks ${check.unverified.join(', ')}`);
  return parts.join('; ');
}

function bump(map, key, fields) {
  const k = key.join('\u0000');
  const row = map.get(k) || Object.fromEntries(Object.keys(fields).map(f => [f, 0]));
  for (const [f, v] of Object.entries(fields)) row[f] += Number(v) || 0;
  map.set(k, row);
}

const rows = (map, names) => [...map].map(([k, v]) => ({ ...Object.fromEntries(k.split('\u0000').map((x, i) => [names[i], x])), ...v }));

// codeburn records -> daily model and category rows. Project and session ID are dropped here.
function summarizeCodeburn(data, toDay, from = '0000-00-00', to = '9999-99-99') {
  const models = new Map();
  const categories = new Map();
  const sessions = new Map();
  for (const r of (data && data.records) || []) {
    const date = toDay(r.timestamp);
    if (!date || date < from || date > to) continue;
    const provider = safeName(r.provider);
    bump(models, [date, provider, safeName(r.model)], {
      calls: 1,
      inputTokens: r.inputTokens,
      outputTokens: r.outputTokens,
      reasoningTokens: r.reasoningTokens,
      cacheWriteTokens: r.cacheWriteTokens,
      cacheReadTokens: r.cacheReadTokens,
      cost: r.cost,
      estimatedCalls: r.estimated ? 1 : 0,
      unpricedCalls: r.unpriced ? 1 : 0,
    });
    bump(categories, [date, provider, safeName(r.category)], { calls: 1, cost: r.cost });
    const s = sessions.get(date) || new Set();
    s.add(sha(`${provider}:${r.sessionId}`, 12));
    sessions.set(date, s);
  }
  return {
    models: rows(models, ['date', 'provider', 'model']),
    categories: rows(categories, ['date', 'provider', 'category']),
    sessions: [...sessions].map(([date, s]) => ({ date, sessions: s.size })),
  };
}

// ---------- session scan ----------

function scanSessions(home, from, to, toDay, opts = {}) {
  const skills = new Map();
  const mcp = new Map();
  const other = new Map();
  const ctx = {
    day: toDay,
    inWindow: d => Boolean(d) && d >= from && d <= to,
    skill: (date, provider, name, via) => {
      const n = String(name || '').trim();
      if (n) bump(skills, [date, provider, safeName(n), via], { count: 1 });
    },
    mcp: (date, provider, server, tool) => {
      if (server && tool) bump(mcp, [date, provider, safeName(server), safeName(tool)], { count: 1 });
    },
    // A tool the scanner cannot prove is MCP (or a skill): counted, never attributed.
    other: (date, provider, name) => {
      if (name) bump(other, [date, provider, safeName(name)], { count: 1 });
    },
    // Lower bound for indexed store queries: two days before the window covers any timezone.
    sinceMs: Date.parse(`${from}T00:00:00Z`) - 2 * 86400e3,
    // Upper bound also includes a timezone margin; each scanner applies inWindow to rows.
    untilMs: Date.parse(`${to}T00:00:00Z`) + 2 * 86400e3,
  };
  // Each host is scanned on its own: one that throws or reports errors is
  // marked, and the others' results still count.
  const run = (fn) => {
    try { return hostState(fn()); } catch (_) { return { state: 'failed', error: 'scanner error' }; }
  };
  const hosts = {
    claude: run(() => scanners.scanClaude(home, ctx)),
    codex: run(() => scanners.scanCodex(opts.codexHome || path.join(home, '.codex'), ctx)),
    opencode: run(() => scanners.scanOpencode(opts.opencodeDir || scanners.opencodeDataDir(home), ctx, opts.opencodeConfigDir || scanners.opencodeConfigDir(home))),
    antigravity: run(() => scanners.scanAntigravity(home, ctx)),
    hermes: run(() => scanHermes(opts.hermesHome || process.env.HERMES_HOME || path.join(home, '.hermes'), ctx)),
  };
  const states = Object.values(hosts).map(h => h.state);
  return {
    hosts,
    // complete: every host was read (or is not installed); partial: some host failed.
    state: states.some(x => x === 'failed' || x === 'partial') ? 'partial' : 'complete',
    skills: rows(skills, ['date', 'provider', 'name', 'via']),
    mcp: rows(mcp, ['date', 'provider', 'server', 'tool']),
    otherTools: rows(other, ['date', 'provider', 'name']),
  };
}

// ok: read; not-found: nothing of this agent on disk (not installed, zero by
// fact); partial: read with errors, so counts may be low;
// failed: errors and nothing read. Unsupported metrics (r.unsupported) are
// kept as they are: not counted, which is not zero.
function hostState(result) {
  const r = { ...result };
  const found = (Number(r.files) || 0) + (Number(r.databases) || 0);
  // With errors, what counts is whether any record was read, not whether a
  // file was found: a store whose every file is unreadable or broken failed.
  const read = r.rowsRead === undefined ? found : Number(r.rowsRead) || 0;
  if (Array.isArray(r.errors) && r.errors.length) r.state = read ? 'partial' : 'failed';
  else r.state = found ? 'ok' : 'not-found';
  return r;
}

// ---------- main ----------

// The OS's own id for this machine, which a hostname change (DHCP, a new
// network on macOS) leaves alone. Hashed before use; null when unreadable.
function machineId(platform = process.platform, run = spawnSync, read = fs.readFileSync) {
  try {
    if (platform === 'darwin') {
      const out = run('ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], { encoding: 'utf8', timeout: 5000 });
      const m = String((out && out.stdout) || '').match(/"IOPlatformUUID"\s*=\s*"([0-9A-Fa-f-]{16,})"/);
      return m ? m[1].toUpperCase() : null;
    }
    if (platform === 'win32') {
      const out = run('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], { encoding: 'utf8', timeout: 5000 });
      const m = String((out && out.stdout) || '').match(/MachineGuid\s+REG_SZ\s+([0-9A-Fa-f-]{16,})/);
      return m ? m[1].toLowerCase() : null;
    }
    for (const f of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
      try { const v = String(read(f, 'utf8')).trim(); if (/^[0-9a-f]{16,}$/i.test(v)) return v.toLowerCase(); } catch (_) { /* next */ }
    }
  } catch (_) { /* fall back to the hostname */ }
  return null;
}

let cachedMachineId;
const thisMachine = () => (cachedMachineId === undefined ? (cachedMachineId = machineId()) : cachedMachineId);
const resolveHome = home => path.resolve(home || os.homedir());

function hostKey(home, id = thisMachine()) {
  return sha(`${id ? `id:${id}` : os.hostname()}\u0000${resolveHome(home)}`, 12);
}

// The key earlier versions wrote (hostname and home as given): a snapshot
// under it is the same machine.
function legacyHostKey(home) {
  return sha(`${os.hostname()}\u0000${home || os.homedir()}`, 12);
}

const machineKeys = home => [...new Set([hostKey(home), legacyHostKey(home)])];

// Which snapshots in the folder are this machine's. Its own key always is. A
// snapshot an earlier version wrote (no legacyHostKeys field) under this
// machine's old key is too, unless another machine's snapshot also lists that
// old key: two machines with one hostname and home (a restored image) share it,
// and then nobody can tell whose the old snapshot was, so neither takes it.
function ownership(snaps, mine, old) {
  const contested = old !== mine && [].concat(snaps || []).some(p => p && Array.isArray(p.legacyHostKeys) && p.hostKey && p.hostKey !== mine
    && (p.hostKey === old || p.legacyHostKeys.includes(old)));
  const owns = p => Boolean(p && p.hostKey) && (p.hostKey === mine
    || (old !== mine && p.hostKey === old && !Array.isArray(p.legacyHostKeys) && !contested));
  return { owns, contested };
}

function defaultDevice() {
  const id = thisMachine();
  return `host-${sha(id ? `id:${id}` : os.hostname())}`;
}

function readPrior(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; }
}

// Codeburn data a snapshot may carry: fresh from this run, or the last good
// data from any earlier snapshot of the same machine, whatever its label. The
// data keeps the timezone its day buckets were cut in.
function priorGoodData(priors, key) {
  const keys = [].concat(key);
  let best = null;
  for (const prior of [].concat(priors || [])) {
    if (!prior || prior.schema !== SCHEMA || !keys.includes(prior.hostKey)) continue;
    const d = prior.codeburnData;
    if (!d || (d.state !== 'fresh' && d.state !== 'preserved') || !d.asOf) continue;
    if (best && String(best.asOf) >= String(d.asOf)) continue;
    best = {
      asOf: d.asOf, window: d.window, timezone: d.timezone || prior.timezone || null,
      // The label the data was collected under, when it was another one.
      from: d.from || prior.device || null,
      models: prior.models || [], categories: prior.categories || [], sessions: prior.sessions || [],
    };
  }
  return best;
}

function collect(args, prior = null) {
  const timezone = args.timezone || process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  args.timezone = timezone;
  const toDay = dayIn(timezone);
  const to = args.today || toDay(Date.now());
  const from = shiftDay(to, -(args.days - 1));
  const home = resolveHome(args.home);
  const device = safeName(args.device || process.env.HARNESS_USAGE_DEVICE || defaultDevice());
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-usage-'));
  try {
    const cb = runCodeburn(args, from, to, tmp);
    const summary = cb.ok ? summarizeCodeburn(cb.data, toDay, from, to) : null;
    const check = args.check && cb.ok ? reconcile(codeburnReport(args, from, to), summary.models) : null;
    const status = cb.ok && check && !check.ok ? 'mismatch' : cb.status;
    const attemptedAt = new Date().toISOString();
    let data;
    if (status === 'ok') {
      data = { state: 'fresh', asOf: attemptedAt, window: { from, to }, timezone, ...summary };
    } else {
      const good = priorGoodData(prior, machineKeys(args.home));
      data = good ? { state: 'preserved', ...good } : { state: 'none', asOf: null, window: null, timezone: null, models: [], categories: [], sessions: [] };
    }
    // --home reads that folder alone: the CODEX_HOME and OPENCODE_* overrides point at the real home.
    const codexHome = args.home ? path.join(home, '.codex') : (process.env.CODEX_HOME || path.join(home, '.codex'));
    const env = args.home ? {} : process.env;
    const scan = args.scan ? scanSessions(home, from, to, toDay, {
      codexHome, opencodeDir: scanners.opencodeDataDir(home, env), opencodeConfigDir: scanners.opencodeConfigDir(home, env),
      hermesHome: env.HERMES_HOME || path.join(home, '.hermes'),
    }) : { state: 'disabled', hosts: {}, skills: [], mcp: [] };
    return {
      schema: SCHEMA,
      device,
      hostKey: hostKey(args.home),
      // Keys earlier versions wrote for this machine, so their snapshots count as the same machine.
      legacyHostKeys: machineKeys(args.home).filter(k => k !== hostKey(args.home)),
      generatedAt: attemptedAt,
      timezone,
      window: { from, to, days: args.days },
      sources: {
        // This run's attempt. ok means the data below is fresh from it.
        codeburn: {
          ok: status === 'ok',
          status,
          attemptedAt,
          source: cb.source || null,
          version: cb.version || null,
          exportSchema: cb.ok ? cb.data.schema : (cb.exportSchema || null),
          error: status === 'ok' ? null : (status === 'mismatch' ? checkError(check) : cb.error),
          check,
        },
        // Skill and MCP scan: complete, partial (a host failed) or disabled (--no-scan).
        sessionScan: { enabled: Boolean(args.scan), state: scan.state, window: args.scan ? { from, to } : null, hosts: scan.hosts },
      },
      // Trusted token and cost data: fresh, preserved from the last good run, or none.
      // timezoneMismatch: preserved buckets were cut in another timezone than this run's.
      codeburnData: {
        state: data.state, asOf: data.asOf, window: data.window, timezone: data.timezone,
        timezoneMismatch: Boolean(data.timezone && data.timezone !== timezone),
        from: data.state === 'preserved' && data.from && data.from !== device ? data.from : null,
      },
      models: data.models,
      categories: data.categories,
      sessions: data.sessions,
      skills: scan.skills,
      mcp: scan.mcp,
      otherTools: scan.otherTools || [],
    };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function defaultOut() {
  return process.env.HARNESS_USAGE_DIR || path.join(os.homedir(), '.agents', 'harness-everything', 'usage');
}

function main() {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (err) { console.error(err.message); process.exit(2); }
  if (args.help) { console.log(fs.readFileSync(__filename, 'utf8').split('*/')[0]); return; }
  const device = safeName(args.device || process.env.HARNESS_USAGE_DEVICE || defaultDevice());
  const dir = path.join(args.out || defaultOut(), 'snapshots');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${device}.json`);
  const prior = readPrior(file);
  const all = fs.readdirSync(dir).filter(n => n.endsWith('.json')).map(name => (name === `${device}.json` ? prior : readPrior(path.join(dir, name))));
  const { owns, contested } = ownership(all, hostKey(args.home), legacyHostKey(args.home));
  if (prior && prior.hostKey && !owns(prior) && !args.force) {
    const legacy = contested && !Array.isArray(prior.legacyHostKeys) && prior.hostKey === legacyHostKey(args.home);
    console.error(legacy
      ? `device label "${device}" holds a snapshot from an earlier version that another machine with the same hostname could also have written; pass a different --device, or --force if it is this machine's`
      : `device label "${device}" already belongs to another machine; pass a different --device, or --force to take it over`);
    process.exit(4);
  }
  // Last good data may sit under an older label of this machine.
  const priors = all.filter(owns);
  const snapshot = collect(args, priors);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(snapshot, null, 2)}\n`);
  fs.renameSync(tmp, file);
  const cb = snapshot.sources.codeburn;
  console.log(`snapshot ${file}`);
  console.log(`  window ${snapshot.window.from}..${snapshot.window.to} (${snapshot.timezone})`);
  const data = snapshot.codeburnData;
  console.log(`  codeburn ${cb.ok ? `ok ${cb.version || cb.source}` : `${cb.status.toUpperCase()}: ${cb.error}`}; data ${data.state}${data.state === 'preserved' ? ` (as of ${data.asOf}, ${data.window.from}..${data.window.to})` : ''}; model rows ${snapshot.models.length}`);
  const hostStates = Object.entries(snapshot.sources.sessionScan.hosts).map(([h, r]) => `${h} ${r.state}`).join(', ');
  console.log(`  scan ${snapshot.sources.sessionScan.state}${hostStates ? ` (${hostStates})` : ''}; skill rows ${snapshot.skills.length}; mcp rows ${snapshot.mcp.length}`);
  if (cb.check) {
    console.log(`  check vs codeburn report: ${cb.check.ok ? 'MATCH' : `NOT MATCHED: ${checkError(cb.check)}`}`);
    if (!cb.check.ok && cb.check.snapshot) console.log(`    snapshot ${JSON.stringify(cb.check.snapshot)}\n    report   ${JSON.stringify(cb.check.report)}`);
  }
  process.exitCode = { ok: 0, missing: 3, failed: 3, mismatch: 5, invalid: 6 }[cb.status] ?? 3;
}

if (require.main === module) main();

module.exports = {
  parseArgs, collect, summarizeCodeburn, scanSessions, reconcile, codeburnReport, priorGoodData, validateExport, dayIn,
  hostKey, legacyHostKey, machineKeys, ownership, machineId, winQuote, codeburnRunner, isDay, SCHEMA,
};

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
 * Exit codes: 0 ok, 2 bad option, 3 codeburn missing or failed,
 * 4 another machine already writes this device label, 5 --check mismatch.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const scanners = require('./scanners');

const SCHEMA = 'harness.usage.snapshot.v1';
const SAFE_NAME = /^[\w.:@/+-]{1,80}$/;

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
  if (args.device !== undefined && !/^[\w.@:+-]{1,80}$/.test(args.device)) throw new Error('--device may use letters, digits and . _ - @ : + only');
  return args;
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

function codeburnRunner(args) {
  const [bin, ...pre] = String(args.codeburn || process.env.HARNESS_CODEBURN || 'codeburn').trim().split(/\s+/).filter(Boolean);
  const env = { ...process.env };
  if (args.home) env.HOME = env.USERPROFILE = args.home;
  return extra => spawnSync(bin, [...pre, ...extra], {
    encoding: 'utf8', env, shell: process.platform === 'win32', maxBuffer: 256 * 1024 * 1024,
  });
}

function runCodeburn(args, from, to, tmpDir) {
  if (args.codeburnJson) {
    return { ok: true, source: 'file', data: JSON.parse(fs.readFileSync(args.codeburnJson, 'utf8')) };
  }
  const run = codeburnRunner(args);
  const version = run(['--version']);
  if (version.error || version.status !== 0) {
    return { ok: false, error: 'codeburn not found; install with `npm install -g codeburn`' };
  }
  const out = path.join(tmpDir, 'codeburn-export.json');
  const res = run(['--timezone', args.timezone, 'export', '-f', 'json', '-o', out, '--from', from, '--to', to]);
  if (res.status !== 0 || !fs.existsSync(out)) {
    return { ok: false, version: version.stdout.trim(), error: `codeburn export failed (exit ${res.status})` };
  }
  return { ok: true, source: 'cli', version: version.stdout.trim(), data: JSON.parse(fs.readFileSync(out, 'utf8')) };
}

function codeburnReport(args, from, to) {
  if (args.codeburnReportJson) return JSON.parse(fs.readFileSync(args.codeburnReportJson, 'utf8'));
  const res = codeburnRunner(args)(['--timezone', args.timezone, 'report', '--format', 'json', '--from', from, '--to', to]);
  if (res.status !== 0) return null;
  try { return JSON.parse(res.stdout); } catch (_) { return null; }
}

// Phase 1: the snapshot's totals must equal codeburn's own report for the same window.
function reconcile(report, models) {
  const ov = report && report.overview;
  if (!ov) return { ok: false, mismatches: ['codeburn report gave no overview'] };
  const sum = f => models.reduce((s, m) => s + (Number(m[f]) || 0), 0);
  const snapshot = {
    cost: sum('cost'), calls: sum('calls'), input: sum('inputTokens'), output: sum('outputTokens'),
    cacheRead: sum('cacheReadTokens'), cacheWrite: sum('cacheWriteTokens'),
  };
  const tokens = ov.tokens || {};
  const reportSide = {
    cost: Number(ov.cost) || 0, calls: Number(ov.calls) || 0,
    input: tokens.input ?? null, output: tokens.output ?? null,
    cacheRead: tokens.cacheRead ?? null, cacheWrite: tokens.cacheWrite ?? null,
  };
  const mismatches = [];
  if (Math.abs(snapshot.cost - reportSide.cost) > Math.max(0.01, reportSide.cost * 0.005)) mismatches.push('cost');
  for (const f of ['calls', 'input', 'output', 'cacheRead', 'cacheWrite']) {
    if (reportSide[f] !== null && snapshot[f] !== reportSide[f]) mismatches.push(f);
  }
  const round = n => Math.round(n * 1e4) / 1e4;
  snapshot.cost = round(snapshot.cost);
  reportSide.cost = round(reportSide.cost);
  return { ok: mismatches.length === 0, mismatches, snapshot, report: reportSide };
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
  const unknownSchema = !data || !Array.isArray(data.records);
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
    unknownSchema,
    models: rows(models, ['date', 'provider', 'model']),
    categories: rows(categories, ['date', 'provider', 'category']),
    sessions: [...sessions].map(([date, s]) => ({ date, sessions: s.size })),
  };
}

// ---------- session scan ----------

function scanSessions(home, from, to, toDay, opts = {}) {
  const skills = new Map();
  const mcp = new Map();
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
  };
  const hosts = {
    claude: scanners.scanClaude(home, ctx),
    codex: scanners.scanCodex(opts.codexHome || path.join(home, '.codex'), ctx),
    opencode: scanners.scanOpencode(opts.opencodeDir || scanners.opencodeDataDir(home), ctx),
    antigravity: scanners.scanAntigravity(home, ctx),
  };
  return {
    hosts,
    skills: rows(skills, ['date', 'provider', 'name', 'via']),
    mcp: rows(mcp, ['date', 'provider', 'server', 'tool']),
  };
}

// ---------- main ----------

function hostKey(home) {
  return sha(`${os.hostname()}\u0000${home}`, 12);
}

function collect(args) {
  const timezone = args.timezone || process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  args.timezone = timezone;
  const toDay = dayIn(timezone);
  const to = args.today || toDay(Date.now());
  const from = shiftDay(to, -(args.days - 1));
  const home = args.home || os.homedir();
  const device = safeName(args.device || process.env.HARNESS_USAGE_DEVICE || `host-${sha(os.hostname())}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-usage-'));
  try {
    const cb = runCodeburn(args, from, to, tmp);
    const summary = cb.ok ? summarizeCodeburn(cb.data, toDay, from, to) : { models: [], categories: [], sessions: [], unknownSchema: false };
    const check = args.check && cb.ok ? reconcile(codeburnReport(args, from, to), summary.models) : null;
    const codexHome = args.home ? path.join(args.home, '.codex') : (process.env.CODEX_HOME || path.join(home, '.codex'));
    const scan = args.scan ? scanSessions(home, from, to, toDay, { codexHome }) : { hosts: {}, skills: [], mcp: [] };
    return {
      schema: SCHEMA,
      device,
      hostKey: hostKey(home),
      generatedAt: new Date().toISOString(),
      timezone,
      window: { from, to, days: args.days },
      sources: {
        codeburn: {
          ok: cb.ok,
          source: cb.source || null,
          version: cb.version || null,
          exportSchema: cb.ok ? cb.data.schema || null : null,
          error: cb.ok ? (summary.unknownSchema ? 'export has no records[]; schema changed?' : null) : cb.error,
          check,
        },
        sessionScan: { enabled: args.scan, hosts: scan.hosts },
      },
      models: summary.models,
      categories: summary.categories,
      sessions: summary.sessions,
      skills: scan.skills,
      mcp: scan.mcp,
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
  const snapshot = collect(args);
  const dir = path.join(args.out || defaultOut(), 'snapshots');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${snapshot.device}.json`);
  if (fs.existsSync(file) && !args.force) {
    let prior = null;
    try { prior = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { /* unreadable: overwrite */ }
    if (prior && prior.hostKey && prior.hostKey !== snapshot.hostKey) {
      console.error(`device label "${snapshot.device}" already belongs to another machine; pass a different --device, or --force to take it over`);
      process.exit(4);
    }
  }
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(snapshot, null, 2)}\n`);
  fs.renameSync(tmp, file);
  const cb = snapshot.sources.codeburn;
  console.log(`snapshot ${file}`);
  console.log(`  window ${snapshot.window.from}..${snapshot.window.to} (${snapshot.timezone})`);
  console.log(`  codeburn ${cb.ok ? `ok ${cb.version || cb.source}` : `MISSING: ${cb.error}`}; model rows ${snapshot.models.length}`);
  console.log(`  scan ${JSON.stringify(snapshot.sources.sessionScan.hosts)}; skill rows ${snapshot.skills.length}; mcp rows ${snapshot.mcp.length}`);
  if (cb.check) {
    console.log(`  check vs codeburn report: ${cb.check.ok ? 'MATCH' : `MISMATCH ${cb.check.mismatches.join(', ')}`}`);
    if (!cb.check.ok && cb.check.snapshot) console.log(`    snapshot ${JSON.stringify(cb.check.snapshot)}\n    report   ${JSON.stringify(cb.check.report)}`);
  }
  if (!cb.ok) process.exitCode = 3;
  else if (cb.check && !cb.check.ok) process.exitCode = 5;
}

if (require.main === module) main();

module.exports = { parseArgs, collect, summarizeCodeburn, scanSessions, reconcile, dayIn, SCHEMA };

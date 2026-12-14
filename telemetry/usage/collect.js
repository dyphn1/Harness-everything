#!/usr/bin/env node
'use strict';

/**
 * Cross-agent usage collector (#676), one run per machine, no agent needed.
 *
 * 1. Runs codeburn (MIT, getagentseal/codeburn) for per-call tokens, cost and
 *    task category across Claude Code, Codex, OpenCode and Antigravity.
 * 2. Scans Claude Code and Codex session files itself for per-name skill and
 *    MCP-tool counts, which codeburn does not export.
 * 3. Writes one privacy-safe snapshot per device: no prompts, paths, project
 *    names, session IDs or tool arguments, only daily aggregates.
 *
 * Usage:
 *   node telemetry/usage/collect.js [--days 30] [--out DIR] [--device LABEL]
 *        [--timezone Asia/Taipei] [--codeburn CMD] [--codeburn-json FILE]
 *        [--home DIR] [--no-scan]
 *
 * --out defaults to $HARNESS_USAGE_DIR, else ~/.agents/harness-everything/usage.
 * Point it at a synced folder (private git repo, Syncthing, cloud drive) to
 * combine machines; each device only ever writes its own file.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const SCHEMA = 'harness.usage.snapshot.v1';
const SAFE_NAME = /^[\w.:@/+-]{1,80}$/;
const SKILL_PATH = /[\\/]skills[\\/]([^\\/\s"'`]+)[\\/]SKILL\.md/g;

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
    else if (key === '--home') args.home = next();
    else if (key === '--today') args.today = next();
    else if (key === '--no-scan') args.scan = false;
    else if (key === '--help' || key === '-h') args.help = true;
    else throw new Error(`unknown option ${key}`);
  }
  if (!Number.isInteger(args.days) || args.days < 1 || args.days > 400) throw new Error('--days must be 1..400');
  return args;
}

const sha = (value, n = 8) => crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, n);
const safeName = value => (SAFE_NAME.test(String(value || '')) ? String(value) : 'other');

function dayIn(timezone) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
  return ts => {
    const ms = typeof ts === 'number' ? ts : Date.parse(ts);
    return Number.isFinite(ms) ? fmt.format(new Date(ms)) : null;
  };
}

function shiftDay(ymd, delta) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

// ---------- codeburn ----------

function splitCommand(cmd) {
  return String(cmd).trim().split(/\s+/).filter(Boolean);
}

function runCodeburn(args, from, to, tmpDir) {
  if (args.codeburnJson) {
    return { ok: true, source: 'file', data: JSON.parse(fs.readFileSync(args.codeburnJson, 'utf8')) };
  }
  const [bin, ...pre] = splitCommand(args.codeburn || process.env.HARNESS_CODEBURN || 'codeburn');
  const out = path.join(tmpDir, 'codeburn-export.json');
  const env = { ...process.env };
  if (args.home) env.HOME = env.USERPROFILE = args.home;
  const version = spawnSync(bin, [...pre, '--version'], { encoding: 'utf8', env, shell: process.platform === 'win32' });
  if (version.error || version.status !== 0) {
    return { ok: false, error: 'codeburn not found; install with `npm install -g codeburn`' };
  }
  const res = spawnSync(bin, [...pre, '--timezone', args.timezone, 'export', '-f', 'json', '-o', out, '--from', from, '--to', to], {
    encoding: 'utf8', env, shell: process.platform === 'win32', maxBuffer: 64 * 1024 * 1024,
  });
  if (res.status !== 0 || !fs.existsSync(out)) {
    return { ok: false, version: version.stdout.trim(), error: `codeburn export failed (exit ${res.status})` };
  }
  return { ok: true, source: 'cli', version: version.stdout.trim(), data: JSON.parse(fs.readFileSync(out, 'utf8')) };
}

function bump(map, key, fields) {
  const row = map.get(key.join('\u0000')) || Object.fromEntries(Object.keys(fields).map(k => [k, 0]));
  for (const [k, v] of Object.entries(fields)) row[k] += Number(v) || 0;
  map.set(key.join('\u0000'), row);
  return row;
}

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
  const rows = (map, names) => [...map].map(([k, v]) => ({ ...Object.fromEntries(k.split('\u0000').map((x, i) => [names[i], x])), ...v }));
  return {
    unknownSchema,
    models: rows(models, ['date', 'provider', 'model']),
    categories: rows(categories, ['date', 'provider', 'category']),
    sessions: [...sessions].map(([date, s]) => ({ date, sessions: s.size })),
  };
}

// ---------- session scan: skills and MCP tools ----------

function walk(dir, match, out = [], depth = 0) {
  if (depth > 6) return out;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return out; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, match, out, depth + 1);
    else if (e.isFile() && match(e.name)) out.push(full);
  }
  return out;
}

function readLines(file, onRow) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (_) { return; }
  for (const line of text.split('\n')) {
    if (!line) continue;
    let row;
    try { row = JSON.parse(line); } catch (_) { continue; }
    onRow(row);
  }
}

function skillsInText(text) {
  const names = new Set();
  for (const m of String(text || '').matchAll(SKILL_PATH)) names.add(m[1]);
  return [...names];
}

function scanClaude(root, inWindow, toDay, add) {
  const files = walk(path.join(root, '.claude', 'projects'), n => n.endsWith('.jsonl'));
  const seen = new Set();
  for (const file of files) {
    readLines(file, row => {
      if (row.type !== 'assistant' || !row.message || !Array.isArray(row.message.content)) return;
      const date = toDay(row.timestamp);
      if (!date || !inWindow(date)) return;
      for (const c of row.message.content) {
        if (!c || c.type !== 'tool_use' || !c.name) continue;
        const id = c.id || `${row.uuid}:${c.name}`;
        if (seen.has(id)) continue; // a streamed message can repeat a block
        seen.add(id);
        const input = c.input || {};
        if (c.name === 'Skill') add('skills', date, 'claude', { name: String(input.skill || input.name || input.command || '').replace(/^\//, '').split(/\s/)[0], via: 'tool' });
        else if (c.name === 'Read' && /[\\/]SKILL\.md$/.test(String(input.file_path || ''))) add('skills', date, 'claude', { name: path.basename(path.dirname(String(input.file_path))), via: 'read' });
        else if (c.name.startsWith('mcp__')) {
          const [, server, ...tool] = c.name.split('__');
          add('mcp', date, 'claude', { server, tool: tool.join('__') });
        }
      }
    });
  }
  return files.length;
}

function scanCodex(base, inWindow, toDay, add) {
  const files = [path.join(base, 'sessions'), path.join(base, 'archived_sessions')]
    .flatMap(dir => walk(dir, n => n.startsWith('rollout-') && n.endsWith('.jsonl')));
  for (const file of files) {
    readLines(file, row => {
      const p = row.payload || {};
      const date = toDay(row.timestamp);
      if (!date || !inWindow(date)) return;
      if (row.type === 'event_msg' && p.type === 'mcp_tool_call_end' && p.invocation) {
        add('mcp', date, 'codex', { server: p.invocation.server, tool: p.invocation.tool });
      } else if (row.type === 'response_item' && (p.type === 'function_call' || p.type === 'custom_tool_call')) {
        for (const name of skillsInText(p.arguments || p.input)) add('skills', date, 'codex', { name, via: 'read' });
      }
    });
  }
  return files.length;
}

function scanSessions(home, from, to, toDay, codexHome = path.join(home, '.codex')) {
  const inWindow = d => d >= from && d <= to;
  const counts = { skills: new Map(), mcp: new Map() };
  const add = (kind, date, provider, item) => {
    if (kind === 'skills') {
      if (!item.name) return;
      bump(counts.skills, [date, provider, safeName(item.name), item.via], { count: 1 });
    } else {
      bump(counts.mcp, [date, provider, safeName(item.server), safeName(item.tool)], { count: 1 });
    }
  };
  const files = {
    claude: scanClaude(home, inWindow, toDay, add),
    codex: scanCodex(codexHome, inWindow, toDay, add),
  };
  const rows = (map, names) => [...map].map(([k, v]) => ({ ...Object.fromEntries(k.split('\u0000').map((x, i) => [names[i], x])), ...v }));
  return {
    files,
    skills: rows(counts.skills, ['date', 'provider', 'name', 'via']),
    mcp: rows(counts.mcp, ['date', 'provider', 'server', 'tool']),
  };
}

// ---------- main ----------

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
    const codexHome = args.home ? path.join(args.home, '.codex') : (process.env.CODEX_HOME || path.join(home, '.codex'));
    const scan = args.scan ? scanSessions(home, from, to, toDay, codexHome) : { files: {}, skills: [], mcp: [] };
    return {
      schema: SCHEMA,
      device,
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
        },
        sessionScan: { enabled: args.scan, files: scan.files },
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
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(snapshot, null, 2)}\n`);
  fs.renameSync(tmp, file);
  const cb = snapshot.sources.codeburn;
  console.log(`snapshot ${file}`);
  console.log(`  window ${snapshot.window.from}..${snapshot.window.to} (${snapshot.timezone})`);
  console.log(`  codeburn ${cb.ok ? `ok ${cb.version || cb.source}` : `MISSING: ${cb.error}`}; model rows ${snapshot.models.length}`);
  console.log(`  scanned files ${JSON.stringify(snapshot.sources.sessionScan.files)}; skill rows ${snapshot.skills.length}; mcp rows ${snapshot.mcp.length}`);
  if (!cb.ok) process.exitCode = 3;
}

if (require.main === module) main();

module.exports = { parseArgs, collect, summarizeCodeburn, scanSessions, skillsInText, SCHEMA };

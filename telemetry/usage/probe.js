#!/usr/bin/env node
'use strict';

/**
 * Print the *shape* of local session stores, never their content (#676, Phase 2).
 *
 * Used to finish a scanner for a host whose on-disk format is not yet known
 * (Antigravity transcripts today). Output lists, per host: file counts, JSON
 * key paths with value types, and how often each enum-like value appears in
 * keys named type/kind/role/tool/toolName/step_type/name. Only values that look
 * like an enum (letters, digits, _ - : and no file extension) and recur are
 * printed; keys that look like data (not plain identifiers) are shown as
 * <key> and not opened, and tool inputs and results are never opened. For
 * OpenCode it also reads the SQLite store's table columns and row payloads.
 *
 * Usage: node telemetry/usage/probe.js [--host antigravity|opencode|codex|claude] [--home DIR] [--max-files 20]
 */

const os = require('os');
const path = require('path');
const scanners = require('./scanners');

const ENUM_KEYS = new Set(['type', 'kind', 'role', 'name', 'tool', 'toolName', 'tool_name', 'step_type', 'stepType']);
// An enum-like value: an identifier, not a file name (no .ext) and not free text.
const ENUM_VALUE = /^[A-Za-z][\w:-]{0,47}$/;
const MIN_REPEATS = 2;
// A key that is part of a schema: a plain identifier. Anything else (hyphens,
// dots, spaces, digits first) is treated as data and not printed or opened.
const SCHEMA_KEY = /^[A-Za-z_$][A-Za-z0-9_$]{0,40}$/;
// Tool inputs and results have caller-chosen keys; record that they exist, never what is inside.
const OPAQUE_KEYS = new Set([
  'arguments', 'args', 'input', 'params', 'parameters', 'output', 'result', 'metadata', 'content_blocks',
  'toolUseResult', 'tool_result', 'toolResult', 'results', 'attachment', 'attachments',
]);

function parseArgs(argv) {
  const args = { host: 'antigravity', maxFiles: 20 };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--host') args.host = argv[++i];
    else if (argv[i] === '--home') args.home = argv[++i];
    else if (argv[i] === '--max-files') args.maxFiles = Number(argv[++i]);
    else if (argv[i] === '--help' || argv[i] === '-h') args.help = true;
    else throw new Error(`unknown option ${argv[i]}`);
  }
  return args;
}

function shape(value, prefix, out) {
  if (Array.isArray(value)) {
    out.types.set(`${prefix}[]`, 'array');
    for (const item of value.slice(0, 20)) shape(item, `${prefix}[]`, out);
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (!SCHEMA_KEY.test(k)) {
        const p = prefix ? `${prefix}.<key>` : '<key>';
        out.types.set(p, 'data key (not opened)');
        continue;
      }
      const p = prefix ? `${prefix}.${k}` : k;
      if (ENUM_KEYS.has(k) && typeof v === 'string' && ENUM_VALUE.test(v)) {
        const key = `${p} = ${v}`;
        out.enums.set(key, (out.enums.get(key) || 0) + 1);
      }
      if (OPAQUE_KEYS.has(k) && v && typeof v === 'object') { out.types.set(p, Array.isArray(v) ? 'array (not opened)' : 'object (not opened)'); continue; }
      shape(v, p, out);
    }
    return;
  }
  const t = value === null ? 'null' : typeof value;
  const prior = out.types.get(prefix);
  out.types.set(prefix, prior && prior !== t ? `${prior}|${t}` : t);
}

// OpenCode's SQLite store: column names per table, and the payload shape of
// recent rows. Table and column names are schema, not content.
function sqliteShape(home, out, maxRows) {
  const DatabaseSync = scanners.loadSqlite();
  const dir = scanners.opencodeDataDir(home);
  let names = [];
  try { names = require('fs').readdirSync(dir).filter(n => /^opencode.*\.db$/.test(n)); } catch (_) { return 0; }
  let rows = 0;
  if (!DatabaseSync) { if (names.length) out.types.set('sqlite', 'node:sqlite unavailable (Node >= 22.13 needed)'); return 0; }
  for (const name of names) {
    let db;
    try { db = new DatabaseSync(path.join(dir, name), { readOnly: true }); } catch (_) { out.types.set('sqlite', 'cannot open'); continue; }
    try {
      for (const t of scanners.tableNames(db)) {
        if (!SCHEMA_KEY.test(t)) continue;
        const cols = db.prepare(`PRAGMA table_info("${t}")`).all().map(c => c.name).filter(c => SCHEMA_KEY.test(c));
        out.types.set(`sqlite.${t}`, `columns ${cols.join(', ')}`);
        if (cols.includes('data') && ['part', 'message', 'session_message'].includes(t)) {
          for (const r of db.prepare(`SELECT data FROM "${t}" ORDER BY rowid DESC LIMIT ?`).iterate(maxRows)) {
            let v; try { v = JSON.parse(scanners.blobText(r.data)); } catch (_) { continue; }
            rows++;
            shape(v, `sqlite.${t}.data`, out);
          }
        }
      }
    } catch (_) { out.types.set('sqlite', 'unexpected schema'); } finally { db.close(); }
  }
  return rows;
}

function filesFor(host, home) {
  if (host === 'antigravity') {
    return scanners.AGY_APPS.flatMap(app => scanners.walk(path.join(home, '.gemini', app, 'brain'), n => n.endsWith('.jsonl'), [], 0, 5));
  }
  if (host === 'opencode') return scanners.walk(path.join(scanners.opencodeDataDir(home), 'storage', 'part'), n => n.endsWith('.json'));
  if (host === 'codex') return scanners.walk(path.join(home, '.codex', 'sessions'), n => n.endsWith('.jsonl'));
  if (host === 'claude') return scanners.walk(path.join(home, '.claude', 'projects'), n => n.endsWith('.jsonl'));
  throw new Error(`unknown host ${host}`);
}

function main() {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (err) { console.error(err.message); process.exit(2); }
  if (args.help) { console.log(require('fs').readFileSync(__filename, 'utf8').split('*/')[0]); return; }
  const home = args.home || os.homedir();
  const files = filesFor(args.host, home);
  const out = { types: new Map(), enums: new Map() };
  let lines = 0;
  for (const file of files.slice(-args.maxFiles)) {
    if (file.endsWith('.json')) {
      const v = (() => { try { return JSON.parse(require('fs').readFileSync(file, 'utf8')); } catch (_) { return null; } })();
      if (v) { lines++; shape(v, '', out); }
    } else {
      scanners.readLines(file, row => { lines++; shape(row, '', out); });
    }
  }
  if (args.host === 'opencode') lines += sqliteShape(home, out, args.maxFiles * 50);
  console.log(`# ${args.host} shape (${files.length} files found, ${Math.min(files.length, args.maxFiles)} read, ${lines} records)`);
  console.log('\n## key paths');
  for (const [k, t] of [...out.types].sort()) console.log(`${k}: ${t}`);
  console.log('\n## enum-like values (count)');
  // A value seen once is more likely an identifier from data than a schema enum.
  for (const [k, n] of [...out.enums].filter(([, n]) => n >= MIN_REPEATS).sort((a, b) => b[1] - a[1]).slice(0, 200)) console.log(`${k}  (${n})`);
  console.log('\nNo string content is printed above; review before sharing anyway.');
}

if (require.main === module) main();

module.exports = { shape };

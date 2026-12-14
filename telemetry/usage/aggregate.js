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
  return args;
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
      if (snap.schema !== SNAPSHOT) { skipped.push({ file: name, reason: `schema ${snap.schema}` }); continue; }
      out.push(snap);
    } catch (err) {
      skipped.push({ file: name, reason: 'unreadable json' });
    }
  }
  return { snapshots: out, skipped };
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

function summarize(snapshots, today, top = 10) {
  const all = kind => snapshots.flatMap(s => (s[kind] || []).map(r => ({ ...r, device: s.device })));
  const windows = {};
  for (const [label, days] of WINDOWS) {
    const from = shiftDay(today, -(days - 1));
    const inside = kind => all(kind).filter(r => r.date >= from && r.date <= today);
    const models = group(inside('models'), r => ({ provider: r.provider, model: r.model }),
      ['calls', 'inputTokens', 'outputTokens', 'reasoningTokens', 'cacheWriteTokens', 'cacheReadTokens', 'cost'])
      .map(m => ({ ...m, inputAll: m.inputTokens + m.cacheWriteTokens + m.cacheReadTokens, cost: round(m.cost) }))
      .sort((a, b) => b.cost - a.cost || b.calls - a.calls);
    const totalCost = models.reduce((s, m) => s + m.cost, 0);
    for (const m of models) m.costShare = totalCost ? round(m.cost / totalCost * 100, 1) : 0;
    const devices = group(inside('models'), r => ({ device: r.device }), ['calls', 'cost'])
      .map(d => ({ ...d, cost: round(d.cost) })).sort((a, b) => b.cost - a.cost);
    const categories = group(inside('categories'), r => ({ category: r.category }), ['calls', 'cost'])
      .map(c => ({ ...c, cost: round(c.cost), costShare: totalCost ? round(c.cost / totalCost * 100, 1) : 0 }))
      .sort((a, b) => b.cost - a.cost);
    const skills = group(inside('skills'), r => ({ name: r.name }), ['count']).sort((a, b) => b.count - a.count).slice(0, top);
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
      models, devices, categories, skills, mcpServers, mcpTools,
    };
  }
  // Daily cost and calls per provider for the 30-day window: the dashboard's trend chart.
  const from30 = shiftDay(today, -29);
  const daily = group(all('models').filter(r => r.date >= from30 && r.date <= today), r => ({ date: r.date, provider: r.provider }), ['calls', 'cost'])
    .map(d => ({ ...d, cost: round(d.cost) }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.provider.localeCompare(b.provider));
  return {
    schema: SCHEMA,
    generatedAt: new Date().toISOString(),
    today,
    devices: snapshots.map(s => ({
      device: s.device,
      generatedAt: s.generatedAt,
      window: s.window,
      codeburn: s.sources && s.sources.codeburn ? s.sources.codeburn.ok : false,
      codeburnError: s.sources && s.sources.codeburn ? s.sources.codeburn.error : 'missing',
    })),
    windows,
    daily,
  };
}

const num = n => Number(n).toLocaleString('en-US');
const usd = n => `$${Number(n).toFixed(2)}`;

function table(headers, rows) {
  if (!rows.length) return '_No data._\n';
  return [`| ${headers.join(' | ')} |`, `| ${headers.map(() => '---').join(' | ')} |`, ...rows.map(r => `| ${r.join(' | ')} |`)].join('\n') + '\n';
}

function renderMarkdown(summary) {
  const out = [`# Agent usage report`, '', `Generated ${summary.generatedAt} for ${summary.today}.`, ''];
  out.push('## Devices', '', table(['Device', 'Snapshot', 'Window', 'codeburn'],
    summary.devices.map(d => [d.device, d.generatedAt, `${d.window.from}..${d.window.to}`, d.codeburn ? 'ok' : `missing (${d.codeburnError})`])));
  const stale = summary.devices.filter(d => Date.parse(summary.generatedAt) - Date.parse(d.generatedAt) > 36 * 3600e3);
  if (stale.length) out.push(`> Stale snapshots (older than 36h): ${stale.map(d => d.device).join(', ')}`, '');
  for (const [label, w] of Object.entries(summary.windows)) {
    out.push(`## ${label} (${w.from}..${w.to})`, '');
    out.push(`Total ${usd(w.totals.cost)} over ${num(w.totals.calls)} calls; input (all) ${num(w.totals.inputAll)}, output ${num(w.totals.outputTokens)} tokens.`, '');
    out.push('### Models', '', table(['Provider', 'Model', 'Calls', 'Input (all)', 'Output', 'Cost', 'Share'],
      w.models.map(m => [m.provider, m.model, num(m.calls), num(m.inputAll), num(m.outputTokens), usd(m.cost), `${m.costShare}%`])));
    out.push('### Where the spend went (codeburn task category)', '', table(['Category', 'Calls', 'Cost', 'Share'],
      w.categories.map(c => [c.category, num(c.calls), usd(c.cost), `${c.costShare}%`])));
    out.push('### Skills', '', table(['Skill', 'Uses'], w.skills.map(s => [s.name, num(s.count)])));
    out.push('### MCP tools', '', table(['Server', 'Tool', 'Calls'], w.mcpTools.map(t => [t.server, t.tool, num(t.count)])));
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
  const today = args.today || snapshots.map(s => s.window.to).sort().pop();
  const summary = summarize(snapshots, today, args.top);
  summary.skipped = skipped;
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'usage-summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
  fs.writeFileSync(path.join(outDir, 'usage-report.md'), renderMarkdown(summary));
  if (args.html !== false) fs.writeFileSync(path.join(outDir, 'usage-dashboard.html'), renderHtml(summary));
  console.log(`merged ${snapshots.length} snapshot(s)${skipped.length ? `, skipped ${skipped.length}` : ''}`);
  console.log(`  ${path.join(outDir, 'usage-report.md')}`);
  if (args.html !== false) console.log(`  ${path.join(outDir, 'usage-dashboard.html')}`);
  for (const [label, w] of Object.entries(summary.windows)) console.log(`  ${label}: ${usd(w.totals.cost)}, ${w.totals.calls} calls, ${w.skills.length} skills, ${w.mcpTools.length} mcp tools`);
}

if (require.main === module) main();

module.exports = { parseArgs, summarize, renderMarkdown, loadSnapshots, SCHEMA };

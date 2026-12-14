'use strict';

/**
 * Per-host session scanners for the usage console (#676).
 *
 * Each scanner reads one host's local session store and reports only
 * (date, provider, name) counts for skills and MCP tools. Nothing else from a
 * session (prompts, paths, arguments, IDs) leaves the scanner.
 *
 * | Host        | Store                                                     | Skills                         | MCP tools                     |
 * |-------------|-----------------------------------------------------------|--------------------------------|-------------------------------|
 * | Claude Code | ~/.claude/projects/**.jsonl                               | Skill tool, Read of SKILL.md    | mcp__server__tool             |
 * | Codex       | ~/.codex/{sessions,archived_sessions}/**rollout-*.jsonl   | SKILL.md path in a tool call    | mcp_tool_call_end invocation  |
 * | OpenCode    | <data>/storage/part/** JSON, <data>/opencode*.db SQLite   | skill tool, read of SKILL.md    | server_tool (non built-in)    |
 * | Antigravity | ~/.gemini/<app>/brain/<id>/.system_generated/logs/transcript.jsonl | SKILL.md path anywhere (experimental) | not yet (needs a real sample) |
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const SKILL_PATH = /[\\/]skills[\\/]([^\\/\s"'`]+)[\\/]SKILL\.md/g;
const OPENCODE_BUILTINS = new Set([
  'bash', 'read', 'edit', 'write', 'glob', 'grep', 'task', 'fetch', 'search', 'todo', 'skill', 'patch',
  'list', 'webfetch', 'websearch', 'todowrite', 'todoread', 'multiedit', 'lsp_diagnostics', 'lsp_hover',
  'codesearch', 'invalid', 'apply_patch', 'question',
]);
const AGY_APPS = ['antigravity', 'antigravity-cli', 'antigravity-ide'];

function walk(dir, match, out = [], depth = 0, maxDepth = 6) {
  if (depth > maxDepth) return out;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return out; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, match, out, depth + 1, maxDepth);
    else if (e.isFile() && match(e.name, full)) out.push(full);
  }
  return out;
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; }
}

function readLines(file, onRow) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (_) { return; }
  for (const line of text.split('\n')) {
    if (!line) continue;
    let row;
    try { row = JSON.parse(line); } catch (_) { continue; }
    onRow(row, line);
  }
}

function skillsInText(text) {
  const names = new Set();
  for (const m of String(text || '').matchAll(SKILL_PATH)) names.add(m[1]);
  return [...names];
}

const skillFromReadPath = file => (/[\\/]SKILL\.md$/.test(String(file || '')) ? path.basename(path.dirname(String(file))) : null);

// ---------- Claude Code ----------

function scanClaude(home, ctx) {
  const files = walk(path.join(home, '.claude', 'projects'), n => n.endsWith('.jsonl'));
  const seen = new Set();
  for (const file of files) {
    readLines(file, row => {
      if (row.type !== 'assistant' || !row.message || !Array.isArray(row.message.content)) return;
      const date = ctx.day(row.timestamp);
      if (!ctx.inWindow(date)) return;
      for (const c of row.message.content) {
        if (!c || c.type !== 'tool_use' || !c.name) continue;
        const id = c.id || `${row.uuid}:${c.name}`;
        if (seen.has(id)) continue; // a streamed message can repeat a block
        seen.add(id);
        const input = c.input || {};
        if (c.name === 'Skill') ctx.skill(date, 'claude', String(input.skill || input.name || input.command || '').replace(/^\//, '').split(/\s/)[0], 'tool');
        else if (c.name === 'Read' && skillFromReadPath(input.file_path)) ctx.skill(date, 'claude', skillFromReadPath(input.file_path), 'read');
        else if (c.name.startsWith('mcp__')) {
          const [, server, ...tool] = c.name.split('__');
          ctx.mcp(date, 'claude', server, tool.join('__'));
        }
      }
    });
  }
  return { files: files.length };
}

// ---------- Codex ----------

function scanCodex(codexHome, ctx) {
  const files = [path.join(codexHome, 'sessions'), path.join(codexHome, 'archived_sessions')]
    .flatMap(dir => walk(dir, n => n.startsWith('rollout-') && n.endsWith('.jsonl')));
  for (const file of files) {
    readLines(file, row => {
      const p = row.payload || {};
      const date = ctx.day(row.timestamp);
      if (!ctx.inWindow(date)) return;
      if (row.type === 'event_msg' && p.type === 'mcp_tool_call_end' && p.invocation) {
        ctx.mcp(date, 'codex', p.invocation.server, p.invocation.tool);
      } else if (row.type === 'response_item' && (p.type === 'function_call' || p.type === 'custom_tool_call')) {
        for (const name of skillsInText(p.arguments || p.input)) ctx.skill(date, 'codex', name, 'read');
      }
    });
  }
  return { files: files.length };
}

// ---------- OpenCode ----------

function opencodeDataDir(home, env = process.env) {
  if (env.OPENCODE_DATA_DIR) return env.OPENCODE_DATA_DIR;
  const xdg = env.XDG_DATA_HOME && home === os.homedir() ? env.XDG_DATA_HOME : path.join(home, '.local', 'share');
  return path.join(xdg, 'opencode');
}

function opencodeTool(ctx, date, tool, input) {
  const name = String(tool || '');
  if (!name) return;
  const lower = name.toLowerCase();
  if (lower === 'skill') { ctx.skill(date, 'opencode', input && (input.name || input.skill), 'tool'); return; }
  if (lower === 'read') {
    const skill = skillFromReadPath(input && (input.filePath || input.file_path || input.path));
    if (skill) ctx.skill(date, 'opencode', skill, 'read');
    return;
  }
  if (name.startsWith('mcp__')) {
    const [, server, ...rest] = name.split('__');
    ctx.mcp(date, 'opencode', server, rest.join('__'));
    return;
  }
  if (OPENCODE_BUILTINS.has(lower)) return;
  const cut = name.indexOf('_');
  if (cut > 0 && cut < name.length - 1) ctx.mcp(date, 'opencode', name.slice(0, cut), name.slice(cut + 1));
}

function partTime(part, fallback) {
  const t = part && part.state && part.state.time;
  return (t && (t.start || t.end)) || (part && part.time && (part.time.start || part.time.created)) || fallback;
}

function scanOpencodeFiles(dataDir, ctx, seenParts) {
  const msgTime = new Map();
  for (const file of walk(path.join(dataDir, 'storage', 'message'), n => n.endsWith('.json'))) {
    const m = readJson(file);
    if (m && m.id && m.time) msgTime.set(m.id, m.time.created || m.time.completed);
  }
  const parts = walk(path.join(dataDir, 'storage', 'part'), n => n.endsWith('.json'));
  for (const file of parts) {
    const part = readJson(file);
    if (!part || part.type !== 'tool') continue;
    const id = part.id || path.basename(file, '.json');
    if (seenParts.has(id)) continue;
    seenParts.add(id);
    const date = ctx.day(partTime(part, msgTime.get(part.messageID || path.basename(path.dirname(file)))));
    if (!ctx.inWindow(date)) continue;
    opencodeTool(ctx, date, part.tool, part.state && part.state.input);
  }
  return parts.length;
}

function loadSqlite() {
  const original = process.emitWarning;
  process.emitWarning = (warning, ...rest) => {
    const type = typeof rest[0] === 'string' ? rest[0] : rest[0] && rest[0].type;
    if (type === 'ExperimentalWarning' || /SQLite/i.test(String(warning))) return;
    original.call(process, warning, ...rest);
  };
  try { return require('node:sqlite').DatabaseSync; } catch (_) { return null; } finally { process.emitWarning = original; }
}

function tableNames(db) {
  return new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(r => r.name));
}

const blobText = v => (typeof v === 'string' ? v : Buffer.from(v || []).toString('utf8'));

function scanOpencodeDb(file, ctx, seenParts) {
  const DatabaseSync = loadSqlite();
  if (!DatabaseSync) return { error: 'node:sqlite unavailable (Node >= 22.13 needed)' };
  let db;
  try { db = new DatabaseSync(file, { readOnly: true }); } catch (err) { return { error: 'cannot open database' }; }
  let rows = 0;
  try {
    const tables = tableNames(db);
    if (tables.has('part') && tables.has('message')) {
      for (const r of db.prepare('SELECT p.id AS id, p.data AS data, m.time_created AS t FROM part p JOIN message m ON m.id = p.message_id').all()) {
        rows++;
        let part;
        try { part = JSON.parse(blobText(r.data)); } catch (_) { continue; }
        if (!part || part.type !== 'tool') continue;
        // A store migrated from JSON to SQLite can keep both copies: count each part once.
        const id = r.id || part.id;
        if (id && seenParts.has(id)) continue;
        if (id) seenParts.add(id);
        const date = ctx.day(partTime(part, Number(r.t)));
        if (ctx.inWindow(date)) opencodeTool(ctx, date, part.tool, part.state && part.state.input);
      }
    }
    if (tables.has('session_message')) {
      for (const r of db.prepare("SELECT data, time_created AS t FROM session_message WHERE type = 'assistant'").all()) {
        rows++;
        let payload;
        try { payload = JSON.parse(blobText(r.data)); } catch (_) { continue; }
        const date = ctx.day(Number(r.t));
        if (!ctx.inWindow(date) || !Array.isArray(payload && payload.content)) continue;
        for (const c of payload.content) {
          if (c && c.type === 'tool') opencodeTool(ctx, date, c.name || c.tool, c.state && c.state.input);
        }
      }
    }
    return { rows };
  } catch (_) {
    return { rows, error: 'unexpected schema' };
  } finally {
    db.close();
  }
}

function scanOpencode(dataDir, ctx) {
  const result = { files: 0, databases: 0, errors: [] };
  const seenParts = new Set();
  result.files = scanOpencodeFiles(dataDir, ctx, seenParts);
  let dbs = [];
  try { dbs = fs.readdirSync(dataDir).filter(n => /^opencode.*\.db$/.test(n)); } catch (_) { /* none */ }
  for (const name of dbs) {
    const r = scanOpencodeDb(path.join(dataDir, name), ctx, seenParts);
    result.databases++;
    if (r.error) result.errors.push(r.error);
  }
  return result;
}

// ---------- Antigravity (experimental) ----------

function rowTime(row) {
  for (const key of ['timestamp', 'createdAt', 'created_at', 'time', 'ts']) {
    const v = row && row[key];
    if (typeof v === 'string' || typeof v === 'number') return v;
  }
  return null;
}

function scanAntigravity(home, ctx) {
  const files = AGY_APPS.flatMap(app => walk(path.join(home, '.gemini', app, 'brain'),
    (n, full) => n === 'transcript.jsonl' && /[\\/]\.system_generated[\\/]logs[\\/]/.test(full), [], 0, 5));
  for (const file of files) {
    let mtime = null;
    try { mtime = fs.statSync(file).mtimeMs; } catch (_) { /* gone */ }
    const seen = new Set();
    readLines(file, (row, line) => {
      const date = ctx.day(rowTime(row) || mtime);
      if (!ctx.inWindow(date)) return;
      for (const name of skillsInText(line)) {
        const key = `${date}:${name}:${line.length}`;
        if (seen.has(key)) continue;
        seen.add(key);
        ctx.skill(date, 'antigravity', name, 'read');
      }
    });
  }
  return { files: files.length, experimental: true };
}

module.exports = {
  scanClaude, scanCodex, scanOpencode, scanAntigravity, opencodeDataDir, skillsInText, loadSqlite, walk, readLines, AGY_APPS,
};

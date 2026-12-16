'use strict';

const fs = require('fs');
const path = require('path');
const { issues, loadSqlite, skillFromReadPath } = require('./scanners');

function parseArguments(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  if (typeof value !== 'string') return null;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch (_) { return null; }
}

function scanHermes(hermesHome, ctx) {
  const iss = issues();
  const file = path.join(hermesHome, 'state.db');
  try { fs.statSync(file); } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
      return { files: 0, databases: 0, errors: [], truncatedTails: 0, rowsRead: 0, unsupported: ['mcp'] };
    }
    iss.add(`unreadable database (${err && /^[A-Z0-9_]+$/.test(err.code || '') ? err.code : 'error'})`);
    return { files: 0, databases: 1, ...issueDetails(iss), unsupported: ['mcp'] };
  }

  const DatabaseSync = loadSqlite();
  if (!DatabaseSync) {
    iss.add('node:sqlite unavailable (Node >= 22.13 needed)');
    return { files: 0, databases: 1, ...issueDetails(iss), unsupported: ['mcp'] };
  }

  let db;
  try { db = new DatabaseSync(file, { readOnly: true }); } catch (err) {
    iss.add(/not a database|malformed|corrupt/i.test(String(err && err.message)) ? 'corrupt database' : 'cannot open database');
    return { files: 0, databases: 1, ...issueDetails(iss), unsupported: ['mcp'] };
  }

  const seen = new Set();
  try {
    const lower = Number.isFinite(ctx.sinceMs) ? ctx.sinceMs / 1000 : 0;
    const upper = Number.isFinite(ctx.untilMs) ? ctx.untilMs / 1000 : Number.MAX_SAFE_INTEGER;
    const rows = db.prepare(`SELECT id, timestamp, tool_calls FROM messages
      WHERE role = 'assistant' AND timestamp >= ? AND timestamp < ?`).iterate(lower, upper);
    for (const row of rows) {
      let calls;
      try {
        calls = JSON.parse(row.tool_calls || '[]');
        if (!Array.isArray(calls)) throw new Error('tool_calls is not an array');
      } catch (_) {
        iss.add('malformed database row');
        continue;
      }
      iss.read++;
      const date = ctx.day(row.timestamp);
      if (!ctx.inWindow(date)) continue;
      for (let index = 0; index < calls.length; index++) {
        const toolCall = calls[index];
        if (!toolCall || toolCall.type !== 'function' || !toolCall.function) continue;
        const name = String(toolCall.function.name || '');
        const args = parseArguments(toolCall.function.arguments);
        if (name === 'skill_view') {
          const id = toolCall.call_id || toolCall.id || `${row.id}:${index}`;
          if (seen.has(id)) continue;
          seen.add(id);
          if (args && args.name) ctx.skill(date, 'hermes', args.name, 'tool');
        } else if (name === 'read_file' && args) {
          const skill = skillFromReadPath(args.file_path || args.filePath || args.path);
          if (skill) ctx.skill(date, 'hermes', skill, 'read');
        }
      }
    }
  } catch (err) {
    const message = String(err && err.message);
    iss.add(/not a database|malformed|corrupt/i.test(message) ? 'corrupt database' : /no such table|no such column/i.test(message) ? 'unsupported database layout' : 'unexpected schema');
  } finally {
    db.close();
  }

  return { files: 0, databases: 1, ...issueDetails(iss), unsupported: ['mcp'] };
}

function issueDetails(iss) {
  return { errors: iss.list(), truncatedTails: iss.truncatedTails, rowsRead: iss.read };
}

module.exports = { scanHermes };

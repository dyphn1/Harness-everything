#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { scanSessions, SCHEMA } = require('../telemetry/usage/collect.js');
const { loadSqlite } = require('../telemetry/usage/scanners.js');

// node:sqlite arrived after the Node 22.0.0 runtime floor. The scanner loads it
// optionally; this suite must too, and on a Node without it checks the
// fallback contract instead of crashing.
const DatabaseSync = loadSqlite();

const TODAY = '2026-12-14';
const from = '2026-11-15';
const toDay = ts => {
  if (typeof ts === 'number') ts *= ts < 1e12 ? 1000 : 1;
  const date = new Date(ts);
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : null;
};
const ctxOptions = { codexHome: path.join(os.tmpdir(), 'usage-hermes-no-codex') };

function writeDatabase(home, rows) {
  const file = path.join(home, '.hermes', 'state.db');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE messages (id TEXT, session_id TEXT, role TEXT, content TEXT, tool_call_id TEXT, tool_calls TEXT, tool_name TEXT, timestamp REAL); CREATE TABLE sessions (id TEXT, source TEXT, started_at REAL);');
  const add = db.prepare('INSERT INTO messages (id, session_id, role, content, tool_call_id, tool_calls, tool_name, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  for (const row of rows) add.run(row.id, row.session_id || 'private-session', row.role || 'assistant', row.content || 'must-not-be-read', row.tool_call_id || null, JSON.stringify(row.tool_calls || []), row.tool_name || null, row.timestamp);
  db.close();
  return file;
}

function call(id, name, args) {
  return { id: `item-${id}`, call_id: id, type: 'function', function: { name, arguments: JSON.stringify(args) } };
}

function claudeFixture(home) {
  const claudeFile = path.join(home, '.claude', 'projects', 'fixture', 'session.jsonl');
  fs.mkdirSync(path.dirname(claudeFile), { recursive: true });
  fs.writeFileSync(claudeFile, `${JSON.stringify({ type: 'assistant', timestamp: `${TODAY}T10:00:00Z`, message: { content: [{ type: 'tool_use', id: 'claude-1', name: 'Skill', input: { skill: 'tdd' } }] } })}\n`);
}

// Runtime floor (no node:sqlite): a missing database is not-found, an existing
// one fails with an explicit reason, and other hosts still count.
function floorChecks() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-usage-hermes-floor-'));
  const home = path.join(temp, 'home');
  fs.mkdirSync(home, { recursive: true });
  claudeFixture(home);
  const original = process.env.HERMES_HOME;
  try {
    process.env.HERMES_HOME = path.join(temp, 'absent', '.hermes');
    const absent = scanSessions(home, from, TODAY, toDay, ctxOptions);
    assert.strictEqual(absent.hosts.hermes.state, 'not-found', 'without node:sqlite a missing Hermes database is still not-found');
    const present = path.join(temp, 'present', '.hermes');
    fs.mkdirSync(present, { recursive: true });
    fs.writeFileSync(path.join(present, 'state.db'), 'SQLite format 3\u0000');
    process.env.HERMES_HOME = present;
    const scan = scanSessions(home, from, TODAY, toDay, ctxOptions);
    assert.strictEqual(scan.hosts.hermes.state, 'failed', `without node:sqlite an existing Hermes database fails that host: ${JSON.stringify(scan.hosts.hermes)}`);
    assert(scan.hosts.hermes.errors.some(error => /node:sqlite unavailable/.test(error)), 'the reason names the missing node:sqlite');
    assert.strictEqual(scan.hosts.claude.state, 'ok', 'other hosts are unaffected');
    assert(scan.skills.some(row => row.provider === 'claude' && row.name === 'tdd'), 'other hosts still contribute skill counts');
  } finally {
    if (original === undefined) delete process.env.HERMES_HOME;
    else process.env.HERMES_HOME = original;
    fs.rmSync(temp, { recursive: true, force: true });
  }
  console.log(`All Hermes usage checks passed (node:sqlite unavailable on Node ${process.versions.node}: fallback contract checked)`);
}

function main() {
  if (!DatabaseSync) return floorChecks();
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-usage-hermes-'));
  const home = path.join(temp, 'home');
  const override = path.join(temp, 'override');
  fs.mkdirSync(home, { recursive: true });
  writeDatabase(override, [
    { id: 'a1', timestamp: Date.parse(`${TODAY}T12:00:00Z`) / 1000, tool_calls: [
      call('same-call', 'skill_view', { name: 'alpha' }),
      call('call-2', 'skill_view', { name: 'alpha' }),
      call('call-3', 'skill_view', { name: 'beta' }),
      call('list-1', 'skills_list', {}),
      call('read-1', 'read_file', { path: '/repo/skills/family/read-one/SKILL.md' }),
      call('read-win-1', 'read_file', { path: 'C:\\Users\\x\\skills\\family\\win-skill\\SKILL.md' }),
    ] },
    { id: 'a2', timestamp: Date.parse(`${TODAY}T12:01:00Z`) / 1000, tool_calls: [call('same-call', 'skill_view', { name: 'alpha' })] },
    { id: 'old', timestamp: Date.parse('2026-11-14T12:00:00Z') / 1000, tool_calls: [call('old-1', 'skill_view', { name: 'too-old' })] },
    { id: 'future', timestamp: Date.parse('2026-12-15T12:00:00Z') / 1000, tool_calls: [call('future-1', 'skill_view', { name: 'too-new' })] },
  ]);

  const original = process.env.HERMES_HOME;
  process.env.HERMES_HOME = path.join(override, '.hermes');
  try {
    const scan = scanSessions(home, from, TODAY, toDay, ctxOptions);
    const hermes = scan.hosts.hermes;
    assert(hermes && hermes.state === 'ok', `HERMES_HOME override is scanned as a readable Hermes host: ${JSON.stringify(hermes)}`);
    const count = name => scan.skills.filter(row => row.provider === 'hermes' && row.name === name).reduce((n, row) => n + row.count, 0);
    assert.strictEqual(count('alpha'), 2, `skill_view calls count once per call_id, including distinct calls of the same skill: ${JSON.stringify({ skills: scan.skills, hermes })}`);
    assert.strictEqual(count('beta'), 1, 'a second skill_view name is counted');
    assert.strictEqual(count('read-one'), 1, 'read_file of a skill SKILL.md uses the shared path recognizer');
    assert.strictEqual(count('win-skill'), 1, 'Windows read_file paths with backslashes use the shared path recognizer');
    assert.strictEqual(count('too-old'), 0, 'out-of-window Hermes rows are excluded');
    assert.strictEqual(count('too-new'), 0, 'Hermes rows after the window are excluded');
    assert.strictEqual(count('skills_list'), 0, 'skills_list is not a skill use');
    assert.strictEqual(SCHEMA, 'harness.usage.snapshot.v1', 'snapshot schema is unchanged');

    delete process.env.HERMES_HOME;
    const absent = scanSessions(home, from, TODAY, toDay, ctxOptions);
    assert.strictEqual(absent.hosts.hermes.state, 'not-found', 'missing Hermes is reported as not installed');

    const brokenHome = path.join(temp, 'broken');
    fs.mkdirSync(brokenHome, { recursive: true });
    claudeFixture(home);
    fs.mkdirSync(path.join(brokenHome, '.hermes'), { recursive: true });
    fs.writeFileSync(path.join(brokenHome, '.hermes', 'state.db'), 'not a sqlite database');
    process.env.HERMES_HOME = path.join(brokenHome, '.hermes');
    const broken = scanSessions(home, from, TODAY, toDay, ctxOptions);
    assert.strictEqual(broken.hosts.hermes.state, 'failed', 'a corrupt Hermes database fails that host');
    assert(broken.hosts.hermes.errors.some(error => /corrupt database/.test(error)), 'corrupt database reason is retained');
    assert.strictEqual(broken.hosts.claude.state, 'ok', 'a Hermes failure does not fail another host');
    assert(broken.skills.some(row => row.provider === 'claude' && row.name === 'tdd'), 'other hosts still contribute skill counts');
  } finally {
    if (original === undefined) delete process.env.HERMES_HOME;
    else process.env.HERMES_HOME = original;
    fs.rmSync(temp, { recursive: true, force: true });
  }

  console.log('All Hermes usage checks passed');
}

main();

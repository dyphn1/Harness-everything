#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { scanSessions, dayIn } = require('../telemetry/usage/collect.js');
const { loadSqlite } = require('../telemetry/usage/scanners.js');

const DatabaseSync = loadSqlite();
if (!DatabaseSync) {
  console.log('SKIP node:sqlite unavailable');
  process.exit(0);
}

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-skill-k3-'));
try {
  const home = path.join(temp, 'home');
  const dataDir = path.join(home, '.local', 'share', 'opencode');
  const configDir = path.join(home, '.config', 'opencode');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(configDir, { recursive: true });
  fs.writeFileSync(path.join(configDir, 'opencode.jsonc'), '{"mcp":{"github":{"type":"remote"}}}');

  const db = new DatabaseSync(path.join(dataDir, 'opencode.db'));
  db.exec('CREATE TABLE message (id TEXT, session_id TEXT, time_created INTEGER, data TEXT); CREATE TABLE part (id TEXT, message_id TEXT, session_id TEXT, data TEXT); CREATE TABLE session_part (message_id TEXT, session_id TEXT, ordinal INTEGER, type TEXT, call_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT);');
  const inWindow = Date.parse('2026-12-14T05:00:00Z');
  const old = Date.parse('2026-11-01T05:00:00Z');
  db.prepare('INSERT INTO message VALUES (?, ?, ?, ?)').run('v1-message', 'session-1', inWindow, '{}');
  const v1 = db.prepare('INSERT INTO part VALUES (?, ?, ?, ?)');
  const partData = (id, tool, input, callID) => JSON.stringify({ id, type: 'tool', tool, callID, state: { input } });
  v1.run('v1-skill-part', 'v1-message', 'session-1', partData('v1-skill-part', 'skill', { name: 'v1-skill' }));
  v1.run('shared-v1-part', 'v1-message', 'session-1', partData('shared-v1-part', 'skill', { name: 'deduped-skill' }, 'shared-call'));
  v1.run('shared-part-id', 'v1-message', 'session-1', partData('shared-part-id', 'skill', { name: 'part-id-deduped' }));

  const v2 = db.prepare('INSERT INTO session_part VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const v2Tool = (messageID, ordinal, callID, time, payload) => v2.run(messageID, 'session-2', ordinal, 'tool', callID, time, time + 1, JSON.stringify(payload));
  v2Tool('v2-message', 0, 'skill-call', inWindow, { type: 'tool', id: 'skill-part', name: 'skill', state: { input: { name: 'v2-skill' } } });
  v2Tool('v2-message', 1, 'read-call', inWindow, { type: 'tool', id: 'read-part', name: 'read', state: { input: { path: '/repo/skills/family/read-skill/SKILL.md' } } });
  v2Tool('v2-message', 2, 'other-read-call', inWindow, { type: 'tool', id: 'other-read-part', name: 'read', state: { input: { path: '/repo/README.md' } } });
  v2Tool('v2-message', 3, 'edit-call', inWindow, { type: 'tool', id: 'edit-part', name: 'edit', state: { input: { path: '/repo/skills/family/edited-skill/SKILL.md' } } });
  v2Tool('v2-message', 4, 'windows-read-call', inWindow, { type: 'tool', id: 'windows-read-part', name: 'read', state: { input: { filePath: 'C:\\repo\\skills\\win-skill\\SKILL.md' } } });
  v2Tool('v2-message', 5, 'mcp-call', inWindow, { type: 'tool', id: 'mcp-part', name: 'github_search_issues', state: { input: { q: 'private' } } });
  v2Tool('v2-message', 6, 'shared-call', inWindow, { type: 'tool', id: 'different-v2-id', name: 'skill', state: { input: { name: 'deduped-skill' } } });
  v2Tool('v2-message', 7, 'alternate-skill-call', inWindow, { type: 'tool', id: 'alternate-skill-part', name: 'skill', state: { input: { skill: 'v2-skill-alternate' } } });
  v2Tool('v2-message', 8, 'shared-part-call', inWindow, { type: 'tool', id: 'shared-part-id', name: 'skill', state: { input: { name: 'part-id-deduped' } } });
  v2Tool('old-message', 0, 'old-call', old, { type: 'tool', id: 'old-part', name: 'skill', state: { input: { name: 'too-old' } } });
  db.close();

  const result = scanSessions(home, '2026-11-15', '2026-12-14', dayIn('UTC'), { opencodeDir: dataDir, opencodeConfigDir: configDir });
  const skillCount = name => (result.skills.find(row => row.provider === 'opencode' && row.name === name) || {}).count || 0;
  assert.strictEqual(skillCount('v1-skill'), 1, 'the V1 SQLite part path remains counted');
  assert.strictEqual(skillCount('v2-skill'), 1, 'a V2 skill tool is counted once');
  assert.strictEqual(skillCount('v2-skill-alternate'), 1, 'a V2 skill tool accepts the input.skill field');
  assert.strictEqual(skillCount('read-skill'), 1, 'a V2 read of a skills/.../SKILL.md path is counted');
  assert.strictEqual(skillCount('win-skill'), 1, 'a V2 Windows read path is counted');
  assert.strictEqual(skillCount('deduped-skill'), 1, 'a V1/V2 call shared by call_id is counted once');
  assert.strictEqual(skillCount('part-id-deduped'), 1, 'a V1/V2 call shared by part id is counted once');
  assert.strictEqual(skillCount('too-old'), 0, 'V2 rows outside the requested window are ignored');
  assert.strictEqual(skillCount('edited-skill'), 0, 'editing a SKILL.md is not a skill use');
  assert.strictEqual(result.skills.some(row => row.provider === 'opencode' && row.name === 'README'), false, 'reading a non-skill file is not a skill use');
  assert(result.mcp.some(row => row.provider === 'opencode' && row.server === 'github' && row.tool === 'search_issues'), 'V2 MCP tool names follow the V1 configured-server naming rule');
  console.log('OpenCode V2 usage skill checks passed');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

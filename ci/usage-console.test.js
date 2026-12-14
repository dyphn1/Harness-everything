#!/usr/bin/env node
'use strict';

// Cross-agent usage console (#676): collect.js + aggregate.js run without an
// agent and without codeburn installed (a recorded codeburn export stands in).

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const COLLECT = path.join(ROOT, 'telemetry/usage/collect.js');
const AGGREGATE = path.join(ROOT, 'telemetry/usage/aggregate.js');
const EXPORT = path.join(ROOT, 'ci/fixtures/676-usage-console/codeburn-export.json');
const TODAY = '2026-12-14';

let failed = 0;
function check(condition, message, detail = '') {
  if (condition) console.log(`  PASS ${message}`);
  else { console.error(`  FAIL ${message}${detail ? ` (${detail})` : ''}`); failed++; }
}
const node = (script, args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: { ...process.env, HARNESS_USAGE_DIR: '' } });
const jsonl = (file, rows) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, rows.map(r => JSON.stringify(r)).join('\n') + '\n'); };

function claudeFixture(home) {
  const ts = m => `${TODAY}T03:${String(m).padStart(2, '0')}:00.000Z`;
  const asst = (m, content) => ({ type: 'assistant', sessionId: 'secret-session', cwd: '/private/project', uuid: `a${m}`, timestamp: ts(m), message: { model: 'claude-opus-4-6', role: 'assistant', content } });
  const skillCall = { type: 'tool_use', id: 't1', name: 'Skill', input: { skill: 'tdd' } };
  jsonl(path.join(home, '.claude/projects/-private-project/secret-session.jsonl'), [
    { type: 'user', timestamp: ts(0), message: { role: 'user', content: 'PRIVATE PROMPT TEXT' } },
    asst(1, [skillCall]),
    asst(2, [skillCall]), // the same block streamed twice counts once
    asst(3, [{ type: 'tool_use', id: 't2', name: 'Read', input: { file_path: '/home/x/.claude/skills/debugging/SKILL.md' } }]),
    asst(4, [{ type: 'tool_use', id: 't3', name: 'mcp__github__get_issue', input: { token: 'PRIVATE-ARG' } },
      { type: 'tool_use', id: 't4', name: 'Skill', input: { skill: 'code-review' } }]),
    asst(5, [{ type: 'tool_use', id: 't5', name: 'Read', input: { file_path: '/private/project/README.md' } }]),
    { ...asst(6, [{ type: 'tool_use', id: 't6', name: 'Skill', input: { skill: 'too-old' } }]), timestamp: '2026-10-01T00:00:00.000Z' },
  ]);
}

function codexFixture(home) {
  const ts = s => `${TODAY}T04:00:${String(s).padStart(2, '0')}.000Z`;
  const invocation = { server: 'github', tool: 'get_pull_request', arguments: { secret: 'PRIVATE-ARG' } };
  jsonl(path.join(home, '.codex/sessions/2026/12/14/rollout-2026-12-14T04-00-00-fixture.jsonl'), [
    { timestamp: ts(0), type: 'session_meta', payload: { id: 'fixture', cwd: '/private/project' } },
    { timestamp: ts(1), type: 'response_item', payload: { type: 'function_call', name: 'shell', call_id: 'c1', arguments: JSON.stringify({ command: ['bash', '-lc', 'cat /h/.codex/skills/code-review/SKILL.md'] }) } },
    { timestamp: ts(2), type: 'event_msg', payload: { type: 'mcp_tool_call_begin', call_id: 'c2', invocation } },
    { timestamp: ts(3), type: 'event_msg', payload: { type: 'mcp_tool_call_end', call_id: 'c2', invocation } },
  ]);
}

function main() {
  console.log('=== Cross-agent usage console (#676) ===');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-usage-test-'));
  const home = path.join(temp, 'home');
  const usage = path.join(temp, 'usage');
  claudeFixture(home);
  codexFixture(home);

  const base = ['--home', home, '--out', usage, '--timezone', 'UTC', '--today', TODAY];
  const a = node(COLLECT, [...base, '--device', 'laptop-a', '--codeburn-json', EXPORT]);
  check(a.status === 0, 'collect exits 0 with a codeburn export', a.stderr);
  const snapFile = path.join(usage, 'snapshots', 'laptop-a.json');
  const raw = fs.existsSync(snapFile) ? fs.readFileSync(snapFile, 'utf8') : '';
  const snap = raw ? JSON.parse(raw) : {};
  check(snap.schema === 'harness.usage.snapshot.v1', 'snapshot carries its schema');
  check(snap.window && snap.window.from === '2026-11-15' && snap.window.to === TODAY, 'default window is the last 30 days', JSON.stringify(snap.window));
  for (const secret of ['PRIVATE', '/private/project', '/fixture/project', 'fixture-session', 'secret-session', '/home/x']) {
    check(!raw.includes(secret), `snapshot omits ${secret}`);
  }

  const models = snap.models || [];
  const opusToday = models.find(m => m.date === TODAY && m.model === 'claude-opus-4-6');
  check(opusToday && opusToday.calls === 4 && opusToday.cacheReadTokens === 84500, 'codeburn records fold into daily model rows', JSON.stringify(opusToday));
  check(!models.some(m => m.date < '2026-11-15'), 'records outside the window are dropped');
  check((snap.categories || []).some(c => c.date === '2026-12-04' && c.category === 'debugging'), 'task categories keep their day');

  const skill = (name, provider) => (snap.skills || []).filter(s => s.name === name && (!provider || s.provider === provider)).reduce((n, s) => n + s.count, 0);
  check(skill('tdd') === 1, 'a repeated Skill block counts once', String(skill('tdd')));
  check(skill('debugging', 'claude') === 1, 'a Read of SKILL.md counts as a skill use');
  check(skill('code-review', 'claude') === 1 && skill('code-review', 'codex') === 1, 'every skill in a turn counts, on both hosts');
  check(skill('too-old') === 0, 'session rows outside the window are dropped');
  check(skill('README.md') === 0 && !(snap.skills || []).some(s => s.name === 'project'), 'ordinary reads are not skills');
  const mcp = snap.mcp || [];
  check(mcp.some(r => r.provider === 'claude' && r.server === 'github' && r.tool === 'get_issue' && r.count === 1), 'Claude mcp__server__tool keeps the tool name');
  check(mcp.some(r => r.provider === 'codex' && r.tool === 'get_pull_request' && r.count === 1), 'a Codex MCP call counts once (end event only)');

  const b = node(COLLECT, [...base, '--device', 'desktop-b', '--codeburn', path.join(temp, 'no-such-codeburn'), '--no-scan']);
  check(b.status === 3, 'missing codeburn exits 3', String(b.status));
  const snapB = JSON.parse(fs.readFileSync(path.join(usage, 'snapshots', 'desktop-b.json'), 'utf8'));
  check(snapB.sources.codeburn.ok === false && /npm install -g codeburn/.test(snapB.sources.codeburn.error), 'missing codeburn is recorded, not hidden');

  fs.writeFileSync(path.join(usage, 'snapshots', 'junk.json'), '{"schema":"other"}');
  const g = node(AGGREGATE, ['--in', usage, '--today', TODAY]);
  check(g.status === 0, 'aggregate exits 0', g.stderr);
  const summary = JSON.parse(fs.readFileSync(path.join(usage, 'usage-summary.json'), 'utf8'));
  check(summary.devices.length === 2 && summary.skipped.length === 1, 'aggregate merges devices and skips foreign files');
  const opus = w => summary.windows[w].models.find(m => m.model === 'claude-opus-4-6');
  check(opus('today').calls === 4 && opus('7d').calls === 4 && opus('30d').calls === 5, 'today/7d/30d windows cut by day');
  check(opus('today').inputAll === 8 + 1900 + 84500, 'input (all) adds cache write and cache read');
  check(summary.windows.today.skills.find(s => s.name === 'code-review').count === 2, 'skills sum across hosts');
  const md = fs.readFileSync(path.join(usage, 'usage-report.md'), 'utf8');
  check(/## 30d/.test(md) && /### MCP tools/.test(md) && /desktop-b \| .* \| missing/.test(md), 'markdown report has windows, MCP tools and codeburn status');

  fs.rmSync(temp, { recursive: true, force: true });
  if (failed) { console.error(`\n${failed} check(s) failed`); process.exit(1); }
  console.log('\nAll usage console checks passed');
}

main();

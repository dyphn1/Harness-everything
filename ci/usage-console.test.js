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
const PROBE = path.join(ROOT, 'telemetry/usage/probe.js');
const EXPORT = path.join(ROOT, 'ci/fixtures/676-usage-console/codeburn-export.json');
const TODAY = '2026-12-14';

let failed = 0;
function check(condition, message, detail = '') {
  if (condition) console.log(`  PASS ${message}`);
  else { console.error(`  FAIL ${message}${detail ? ` (${detail})` : ''}`); failed++; }
}
const node = (script, args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: { ...process.env, HARNESS_USAGE_DIR: '', HERMES_HOME: '', OPENCODE_DATA_DIR: '', OPENCODE_CONFIG_DIR: '' } });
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
    // Canonical source layout skills/<family>/<id>/SKILL.md.
    { timestamp: ts(4), type: 'response_item', payload: { type: 'function_call', name: 'shell', call_id: 'c3', arguments: JSON.stringify({ command: ['bash', '-lc', 'cat /repo/skills/verification/verify-loop/SKILL.md'] }) } },
    // Windows path: JSON encoding doubles each backslash.
    { timestamp: ts(5), type: 'response_item', payload: { type: 'function_call', name: 'shell', call_id: 'c4', arguments: JSON.stringify({ command: ['powershell', '-c', 'Get-Content C:\\Users\\x\\.codex\\skills\\win-skill\\SKILL.md'] }) } },
  ]);
}

function opencodeFixture(home) {
  const dir = path.join(home, '.local/share/opencode');
  const now = Date.parse(`${TODAY}T05:00:00.000Z`);
  const write = (file, obj) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), JSON.stringify(obj)); };
  fs.mkdirSync(path.join(home, '.config/opencode'), { recursive: true });
  fs.writeFileSync(path.join(home, '.config/opencode/opencode.jsonc'),
    '{\n  // MCP servers decide what counts as MCP\n  "mcp": { "github": { "type": "remote" }, "context7": { "type": "local" }, },\n}\n');
  write('storage/session/proj/ses_1.json', { id: 'ses_1', directory: '/private/oc', time: { created: now } });
  write('storage/message/ses_1/msg_a1.json', { id: 'msg_a1', sessionID: 'ses_1', role: 'assistant', time: { created: now } });
  write('storage/part/msg_u1/prt_0.json', { id: 'prt_0', messageID: 'msg_u1', type: 'text', text: 'PRIVATE PROMPT' });
  const tool = (id, name, input, start = now) => write(`storage/part/msg_a1/${id}.json`, { id, messageID: 'msg_a1', type: 'tool', tool: name, state: { status: 'completed', input, time: { start, end: start + 10 } } });
  tool('prt_1', 'skill', { name: 'brainstorming' });
  tool('prt_2', 'read', { filePath: '/home/x/.config/opencode/skills/tdd/SKILL.md' });
  tool('prt_3', 'github_search_issues', { q: 'PRIVATE-ARG' });
  tool('prt_4', 'bash', { command: 'PRIVATE-ARG' });
  tool('prt_5', 'todowrite', {});
  tool('prt_7', 'my_custom_tool', { q: 'PRIVATE-ARG' }); // underscore, but no such MCP server
  tool('prt_6', 'skill', { name: 'too-old' }, Date.parse('2026-09-01T00:00:00Z'));
  let DatabaseSync = null;
  const warn = process.emitWarning;
  process.emitWarning = () => {};
  try { ({ DatabaseSync } = require('node:sqlite')); } catch (_) { /* older Node */ } finally { process.emitWarning = warn; }
  if (!DatabaseSync) return false;
  const db = new DatabaseSync(path.join(dir, 'opencode.db'));
  db.exec('CREATE TABLE message (id TEXT, session_id TEXT, time_created INTEGER, data TEXT); CREATE TABLE part (id TEXT, message_id TEXT, session_id TEXT, data TEXT); CREATE TABLE session_message (id TEXT, type TEXT, time_created INTEGER, data TEXT);');
  db.prepare('INSERT INTO message VALUES (?, ?, ?, ?)').run('msg_d1', 'ses_2', now, '{}');
  // Older history: below the query bound, must not change the counts.
  const old = Date.parse('2026-06-01T00:00:00Z');
  db.prepare('INSERT INTO message VALUES (?, ?, ?, ?)').run('msg_old', 'ses_0', old, '{}');
  db.prepare('INSERT INTO part VALUES (?, ?, ?, ?)').run('prt_old', 'msg_old', 'ses_0', JSON.stringify({ type: 'tool', tool: 'skill', state: { input: { name: 'diagnose' } } }));
  db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?)').run('sm_old', 'assistant', old, JSON.stringify({ content: [{ type: 'tool', name: 'context7_resolve_library_id' }] }));
  const part = db.prepare('INSERT INTO part VALUES (?, ?, ?, ?)');
  part.run('prt_d1', 'msg_d1', 'ses_2', JSON.stringify({ type: 'tool', tool: 'skill', state: { input: { name: 'diagnose' } } }));
  // prt_1 was migrated from JSON storage and still exists there: counted once.
  part.run('prt_1', 'msg_d1', 'ses_2', JSON.stringify({ id: 'prt_1', type: 'tool', tool: 'skill', state: { input: { name: 'brainstorming' } } }));
  db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?)').run('sm_1', 'assistant', now,
    JSON.stringify({ content: [{ type: 'tool', name: 'context7_resolve_library_id', state: { input: { q: 'PRIVATE-ARG' } } }, { type: 'text', text: 'PRIVATE PROMPT' }] }));
  db.close();
  return true;
}

function antigravityFixture(home) {
  jsonl(path.join(home, '.gemini/antigravity/brain/cascade-1/.system_generated/logs/transcript.jsonl'), [
    { type: 'USER_INPUT', timestamp: `${TODAY}T06:00:00.000Z`, text: 'PRIVATE PROMPT, see /home/x/.gemini/skills/prompt-mention/SKILL.md', path: '/home/x/.gemini/skills/prompt-mention/SKILL.md' },
    { type: 'TOOL_CALL', timestamp: `${TODAY}T06:00:05.000Z`, args: { path: '/home/x/.gemini/skills/writing-plans/SKILL.md' } },
    { type: 'TOOL_RESULT', timestamp: `${TODAY}T06:00:06.000Z`, output: 'the docs mention /home/x/.gemini/skills/result-mention/SKILL.md' },
    { type: 'PLANNER_RESPONSE', timestamp: `${TODAY}T06:00:07.000Z`, file: '/home/x/.gemini/skills/model-mention/SKILL.md' },
    { type: 'TOOL_CALL', args: { path: '/home/x/.gemini/skills/undated/SKILL.md' } },
  ]);
}

function main() {
  console.log('=== Cross-agent usage console (#676) ===');
  // Child suites print their own PASS/FAIL lines; pass them through so a CI
  // failure shows which check failed and why.
  const suite = (label, run) => {
    const result = run();
    process.stdout.write(result.stdout || '');
    process.stderr.write(result.stderr || '');
    check(result.status === 0, label, result.error ? result.error.message : `exit ${result.status}`);
  };
  suite('K1 Claude/Codex skill-load scanner suite passes', () => node(path.join(ROOT, 'ci/usage-skill-claude-codex.test.js'), []));
  suite('OpenCode V2 SQLite skill-use coverage', () => node(path.join(ROOT, 'ci/usage-skill-opencode.test.js'), []));
  suite('Hermes scanner suite passes', () => spawnSync(process.execPath, [path.join(__dirname, 'usage-skill-hermes.test.js')], { encoding: 'utf8' }));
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
  check(skill('verify-loop', 'codex') === 1, 'a canonical skills/<family>/<id>/SKILL.md read counts under its id');
  check(skill('win-skill', 'codex') === 1, 'a Windows SKILL.md path inside JSON-encoded arguments counts');
  check(skill('README.md') === 0 && !(snap.skills || []).some(s => s.name === 'project'), 'ordinary reads are not skills');
  const mcp = snap.mcp || [];
  check(mcp.some(r => r.provider === 'claude' && r.server === 'github' && r.tool === 'get_issue' && r.count === 1), 'Claude mcp__server__tool keeps the tool name');
  check(mcp.some(r => r.provider === 'codex' && r.tool === 'get_pull_request' && r.count === 1), 'a Codex MCP call counts once (end event only)');

  // A second machine: its own home, so its own host key.
  const b = node(COLLECT, [...base.map(x => (x === home ? path.join(temp, 'home-b') : x)), '--device', 'desktop-b', '--codeburn', path.join(temp, 'no-such-codeburn'), '--no-scan']);
  check(b.status === 3, 'missing codeburn exits 3', String(b.status));
  const snapB = JSON.parse(fs.readFileSync(path.join(usage, 'snapshots', 'desktop-b.json'), 'utf8'));
  check(snapB.sources.codeburn.ok === false && /npm install -g codeburn/.test(snapB.sources.codeburn.error), 'missing codeburn is recorded, not hidden');
  check(snapB.codeburnData.state === 'none' && snapB.models.length === 0, 'a failed first run has no token data, not zero data');

  // P1: an export this collector does not support is invalid, never zero usage.
  const exportJson = JSON.parse(fs.readFileSync(EXPORT, 'utf8'));
  const variant = (name, body) => { const f = path.join(temp, `${name}.json`); fs.writeFileSync(f, typeof body === 'string' ? body : JSON.stringify(body)); return f; };
  const badRecord = { ...exportJson, records: exportJson.records.map((r, i) => (i === 0 ? { ...r, cost: 'free' } : r)) };
  const invalid = [
    ['no records[]', variant('no-records', { ...exportJson, records: undefined })],
    ['records not an array', variant('records-object', { ...exportJson, records: {} })],
    ['unknown schema', variant('schema-v9', { ...exportJson, schema: 'codeburn.export.v9' })],
    ['a record without a numeric cost', variant('bad-record', badRecord)],
    ['broken JSON', variant('broken', '{"schema":')],
  ];
  const scratch = path.join(temp, 'scratch');
  for (const [what, file] of invalid) {
    const r = node(COLLECT, ['--home', home, '--out', scratch, '--today', TODAY, '--timezone', 'UTC', '--device', 'inv', '--codeburn-json', file, '--no-scan']);
    const snapI = JSON.parse(fs.readFileSync(path.join(scratch, 'snapshots', 'inv.json'), 'utf8'));
    check(r.status === 6 && snapI.sources.codeburn.status === 'invalid' && snapI.codeburnData.state === 'none', `invalid export (${what}) exits 6 with no token data`, `${r.status} ${snapI.sources.codeburn.error}`);
    fs.rmSync(scratch, { recursive: true, force: true });
  }
  const empty = node(COLLECT, ['--home', home, '--out', scratch, '--today', TODAY, '--timezone', 'UTC', '--device', 'empty', '--codeburn-json', variant('empty', { ...exportJson, records: [] }), '--no-scan']);
  const snapE = JSON.parse(fs.readFileSync(path.join(scratch, 'snapshots', 'empty.json'), 'utf8'));
  check(empty.status === 0 && snapE.codeburnData.state === 'fresh' && snapE.models.length === 0, 'a valid empty records[] is fresh zero usage');

  // P1: a failed run or a --check mismatch keeps the last good data and says so.
  const keep = path.join(temp, 'keep');
  const keepArgs = ['--home', home, '--out', keep, '--today', TODAY, '--timezone', 'UTC', '--device', 'laptop-a', '--no-scan'];
  const keepFile = path.join(keep, 'snapshots', 'laptop-a.json');
  check(node(COLLECT, [...keepArgs, '--codeburn-json', EXPORT]).status === 0, 'baseline good snapshot');
  const goodSnap = JSON.parse(fs.readFileSync(keepFile, 'utf8'));
  const fail = node(COLLECT, [...keepArgs, '--codeburn', path.join(temp, 'no-such-codeburn')]);
  const afterFail = JSON.parse(fs.readFileSync(keepFile, 'utf8'));
  check(fail.status === 3 && afterFail.sources.codeburn.status === 'missing', 'a later failed run exits 3 and records the attempt');
  check(afterFail.codeburnData.state === 'preserved' && afterFail.codeburnData.asOf === goodSnap.codeburnData.asOf
    && JSON.stringify(afterFail.models) === JSON.stringify(goodSnap.models), 'the failed run keeps the last good token data with its own as-of time');
  const goodTotals = goodSnap.models.reduce((n, m) => n + m.calls, 0);
  const mismatchReport = variant('mismatch-report', { overview: { cost: 0, calls: goodTotals + 7, tokens: {} } });
  const mm = node(COLLECT, [...keepArgs, '--codeburn-json', EXPORT, '--check', '--codeburn-report-json', mismatchReport]);
  const afterMismatch = JSON.parse(fs.readFileSync(keepFile, 'utf8'));
  check(mm.status === 5 && afterMismatch.sources.codeburn.status === 'mismatch' && afterMismatch.codeburnData.state === 'preserved', 'a --check mismatch exits 5 and keeps the last good data instead of the new data');
  const invalidAfter = node(COLLECT, [...keepArgs, '--codeburn-json', invalid[0][1]]);
  check(invalidAfter.status === 6 && JSON.parse(fs.readFileSync(keepFile, 'utf8')).codeburnData.state === 'preserved', 'an invalid export also keeps the last good data');
  // A device with no trusted data, and a legacy snapshot whose run failed, add nothing to trusted totals.
  const legacy = { ...goodSnap, device: 'legacy', hostKey: 'other', legacyHostKeys: undefined, codeburnData: undefined, sources: { codeburn: { ok: true, error: 'export has no records[]; schema changed?' } } };
  fs.writeFileSync(path.join(keep, 'snapshots', 'legacy.json'), JSON.stringify(legacy));
  node(COLLECT, ['--home', path.join(temp, 'nohome'), '--out', keep, '--today', TODAY, '--timezone', 'UTC', '--device', 'never-good', '--codeburn', path.join(temp, 'no-such-codeburn'), '--no-scan']);
  const ka = node(AGGREGATE, ['--in', keep, '--today', TODAY]);
  const kSummary = JSON.parse(fs.readFileSync(path.join(keep, 'usage-summary.json'), 'utf8'));
  const gSummary = require(AGGREGATE).summarize([goodSnap], TODAY);
  check(ka.status === 0 && kSummary.windows['30d'].totals.calls === gSummary.windows['30d'].totals.calls && kSummary.windows['30d'].totals.cost === gSummary.windows['30d'].totals.cost,
    'only trusted data reaches the totals', JSON.stringify(kSummary.windows['30d'].totals));
  check(['legacy', 'never-good'].every(d => kSummary.windows['30d'].coverage.missing.includes(d)) && !kSummary.windows['30d'].coverage.missing.includes('laptop-a'), 'devices without trusted data are listed as missing, not zero', JSON.stringify({ c: kSummary.windows['30d'].coverage, sk: kSummary.skipped }));
  const kDev = kSummary.devices.find(d => d.device === 'laptop-a');
  check(kDev.codeburnStatus === 'invalid' && kDev.data.state === 'preserved' && kDev.codeburn === false, 'the summary shows the degraded device and its preserved data');
  const kMd = fs.readFileSync(path.join(keep, 'usage-report.md'), 'utf8');
  check(/Incomplete: no trusted token data/.test(kMd) && /preserved from/.test(kMd) && /did not succeed/.test(kMd), 'the report says which data is preserved and which is missing');
  check(/Incomplete: no trusted token data/.test(fs.readFileSync(path.join(keep, 'usage-dashboard.html'), 'utf8')), 'the dashboard shows missing coverage');

  fs.writeFileSync(path.join(usage, 'snapshots', 'junk.json'), '{"schema":"other"}');
  const g = node(AGGREGATE, ['--in', usage, '--today', TODAY]);
  check(g.status === 0, 'aggregate exits 0', g.stderr);
  const summary = JSON.parse(fs.readFileSync(path.join(usage, 'usage-summary.json'), 'utf8'));
  check(summary.devices.length === 2 && summary.skipped.length === 1, 'aggregate merges devices and skips foreign files');
  const opus = w => summary.windows[w].models.find(m => m.model === 'claude-opus-4-6');
  check(opus('today').calls === 4 && opus('7d').calls === 4 && opus('30d').calls === 5, 'today/7d/30d windows cut by day');
  check(opus('today').inputAll === 8 + 1900 + 84500, 'input (all) adds cache write and cache read');
  check(summary.windows.today.skills.find(s => s.name === 'code-review').count === 2, 'skills sum across hosts');
  // One machine collected under two labels counts once (newest snapshot wins).
  const dup = path.join(temp, 'dup');
  for (const label of ['old-label', 'new-label']) node(COLLECT, [...base.map(a => (a === usage ? dup : a)), '--device', label, '--codeburn-json', EXPORT, '--no-scan']);
  node(AGGREGATE, ['--in', dup, '--today', TODAY]);
  const dupSummary = JSON.parse(fs.readFileSync(path.join(dup, 'usage-summary.json'), 'utf8'));
  check(dupSummary.devices.length === 1 && dupSummary.devices[0].device === 'new-label' && dupSummary.windows.today.totals.calls === snap.models.filter(m => m.date === TODAY).reduce((n, m) => n + m.calls, 0),
    'a machine with two labels is counted once, newest label kept', JSON.stringify(dupSummary.devices.map(d => d.device)));
  check(dupSummary.skipped.some(k => k.file === 'old-label.json' && /same machine/.test(k.reason)) && /changed its device label/.test(fs.readFileSync(path.join(dup, 'usage-report.md'), 'utf8')), 'the older label is reported as left out');
  check(summary.todaySource === 'override' && /historical view/.test(fs.readFileSync(path.join(usage, 'usage-report.md'), 'utf8')), '--today is labelled as a historical view');
  const now = node(AGGREGATE, ['--in', usage, '--out', path.join(temp, 'now')]);
  const nowSummary = JSON.parse(fs.readFileSync(path.join(temp, 'now', 'usage-summary.json'), 'utf8'));
  const realToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  check(now.status === 0 && nowSummary.today === realToday && nowSummary.todaySource === 'current', 'without --today the windows end on the current date', nowSummary.today);
  const mixed = require(AGGREGATE).summarize([{ ...snap, timezone: 'UTC' }, { ...snap, device: 'tz-b', timezone: 'Asia/Taipei', codeburnData: { ...snap.codeburnData, timezone: 'Asia/Taipei' } }], TODAY);
  check(mixed.mixedTimezones === true && require(AGGREGATE).notes({ ...mixed, generatedAt: new Date().toISOString() }).some(n => /different timezones/.test(n)), 'mixed device timezones are flagged');
  const md = fs.readFileSync(path.join(usage, 'usage-report.md'), 'utf8');
  check(/## 30d/.test(md) && /### MCP tools/.test(md) && /desktop-b \| .* \| missing/.test(md), 'markdown report has windows, MCP tools and codeburn status');

  // Dashboard (Phase 5): written next to the report, data embedded, no network.
  const htmlFile = path.join(usage, 'usage-dashboard.html');
  const html = fs.existsSync(htmlFile) ? fs.readFileSync(htmlFile, 'utf8') : '';
  check(html.includes('id="usage-data"') && html.includes('"harness.usage.summary.v1"'), 'aggregate writes usage-dashboard.html with the summary embedded');
  check(!/(src|href)\s*=\s*["']?(https?:)?\/\//i.test(html) && !/@import|url\(\s*["']?https?:/i.test(html) && /default-src 'none'/.test(html), 'dashboard loads nothing over the network');
  check(Array.isArray(summary.daily) && summary.daily.some(d => d.date === TODAY && d.provider === 'claude' && d.calls > 0), 'summary carries the 30-day daily series');
  const noHtml = path.join(temp, 'no-html');
  check(node(AGGREGATE, ['--in', usage, '--out', noHtml, '--today', TODAY, '--no-html']).status === 0 && !fs.existsSync(path.join(noHtml, 'usage-dashboard.html')), '--no-html skips the dashboard');
  const evil = { ...summary, devices: [{ ...summary.devices[0], device: '</script><script>alert(1)</script>' }] };
  const evilHtml = require(path.join(ROOT, 'telemetry/usage/dashboard.js')).renderHtml(evil);
  check(!evilHtml.includes('</script><script>alert(1)'), 'names cannot break out of the embedded data');

  // Device label guard (Phase 3): a second machine may not reuse a label.
  const other = path.join(temp, 'other-home');
  fs.mkdirSync(other, { recursive: true });
  const taken = node(COLLECT, ['--home', other, '--out', usage, '--today', TODAY, '--device', 'laptop-a', '--codeburn-json', EXPORT, '--no-scan']);
  check(taken.status === 4, 'a label written by another machine exits 4', String(taken.status));
  check(node(COLLECT, ['--home', other, '--out', usage, '--today', TODAY, '--device', 'laptop-a', '--codeburn-json', EXPORT, '--no-scan', '--force']).status === 0, '--force takes the label over');
  check(node(COLLECT, [...base, '--device', 'bad/label', '--codeburn-json', EXPORT]).status === 2, 'unsafe device labels are refused');

  // OpenCode, Antigravity and --check (Phases 1 and 2), in a fresh home.
  const home2 = path.join(temp, 'home2');
  const usage2 = path.join(temp, 'usage2');
  const hasSqlite = opencodeFixture(home2);
  antigravityFixture(home2);
  const base2 = ['--home', home2, '--out', usage2, '--timezone', 'UTC', '--today', TODAY, '--device', 'oc', '--codeburn-json', EXPORT];
  const c = node(COLLECT, base2);
  check(c.status === 0, 'collect scans OpenCode and Antigravity stores', c.stderr);
  const raw2 = fs.readFileSync(path.join(usage2, 'snapshots', 'oc.json'), 'utf8');
  const snap2 = JSON.parse(raw2);
  check(!/PRIVATE|\/private\/oc|\/home\/x|ses_1|cascade-1/.test(raw2), 'OpenCode and Antigravity details stay out of the snapshot');
  check(!c.stderr.includes('ExperimentalWarning'), 'no SQLite warning on stderr');
  const skill2 = (name, provider) => (snap2.skills || []).filter(r => r.name === name && r.provider === provider).reduce((n, r) => n + r.count, 0);
  const mcp2 = (server, tool) => (snap2.mcp || []).filter(r => r.provider === 'opencode' && r.server === server && r.tool === tool).reduce((n, r) => n + r.count, 0);
  check(skill2('brainstorming', 'opencode') === 1, 'OpenCode skill tool counts once, also when JSON and SQLite both hold it', String(skill2('brainstorming', 'opencode')));
  check(skill2('tdd', 'opencode') === 1, 'OpenCode read of SKILL.md counts');
  check(skill2('too-old', 'opencode') === 0, 'OpenCode parts outside the window are dropped');
  check(mcp2('github', 'search_issues') === 1, 'OpenCode <server>_<tool> counts as MCP for a configured server');
  const other2 = (snap2.otherTools || []).filter(r => r.provider === 'opencode' && r.name === 'my_custom_tool').reduce((n, r) => n + r.count, 0);
  check(other2 === 1 && !(snap2.mcp || []).some(r => r.server === 'my'), 'an underscore tool with no configured server is not MCP');
  check(!(snap2.mcp || []).some(r => r.provider === 'opencode' && ['bash', 'todowrite'].includes(r.server)), 'OpenCode built-in tools are not MCP');
  if (hasSqlite) {
    check(skill2('diagnose', 'opencode') === 1, 'OpenCode SQLite part table is read');
    check(mcp2('context7', 'resolve_library_id') === 1, 'OpenCode SQLite session_message table is read; older history below the bound does not change counts');
  } else {
    console.log('  SKIP OpenCode SQLite checks (node:sqlite unavailable)');
  }
  check(skill2('writing-plans', 'antigravity') === 1 && snap2.skills.some(r => r.name === 'writing-plans' && r.via === 'experimental'), 'Antigravity tool-call SKILL.md path counts, marked experimental');
  check(['prompt-mention', 'result-mention', 'model-mention', 'undated'].every(n => skill2(n, 'antigravity') === 0), 'Antigravity prompt, result and model text mentions and undated rows do not count');
  check(snap2.sources.sessionScan.hosts.antigravity.undated === 1, 'undated Antigravity rows are counted as undated, not given a file date');

  const totals = f => snap2.models.reduce((n, m) => n + m[f], 0);
  const report = calls => ({ overview: { cost: totals('cost'), calls, tokens: { input: totals('inputTokens'), output: totals('outputTokens'), cacheRead: totals('cacheReadTokens'), cacheWrite: totals('cacheWriteTokens') } } });
  const good = path.join(temp, 'report-good.json');
  const bad = path.join(temp, 'report-bad.json');
  fs.writeFileSync(good, JSON.stringify(report(totals('calls'))));
  fs.writeFileSync(bad, JSON.stringify(report(totals('calls') + 3)));
  const ok = node(COLLECT, [...base2, '--check', '--codeburn-report-json', good, '--no-scan']);
  const okSnap = JSON.parse(fs.readFileSync(path.join(usage2, 'snapshots', 'oc.json'), 'utf8'));
  check(ok.status === 0 && okSnap.sources.codeburn.check && okSnap.sources.codeburn.check.ok === true, '--check records a match', ok.stderr);
  const miss = node(COLLECT, [...base2, '--check', '--codeburn-report-json', bad, '--no-scan']);
  const missSnap = JSON.parse(fs.readFileSync(path.join(usage2, 'snapshots', 'oc.json'), 'utf8'));
  check(miss.status === 5 && missSnap.sources.codeburn.check.mismatches.includes('calls'), '--check mismatch exits 5 and names the field', String(miss.status));

  // Re-review P2: --check validates the report contract.
  const reportFile = (name, body) => { const f = path.join(temp, `report-${name}.json`); fs.writeFileSync(f, typeof body === 'string' ? body : JSON.stringify(body)); return f; };
  const checkRun = file => {
    const r = node(COLLECT, [...base2, '--check', '--codeburn-report-json', file, '--no-scan']);
    return { status: r.status, snap: JSON.parse(fs.readFileSync(path.join(usage2, 'snapshots', 'oc.json'), 'utf8')) };
  };
  check(node(COLLECT, [...base2, '--check', '--codeburn-report-json', good, '--no-scan']).status === 0, 'a matching report restores fresh data before the contract checks');
  const goodAsOf = JSON.parse(fs.readFileSync(path.join(usage2, 'snapshots', 'oc.json'), 'utf8')).codeburnData.asOf;
  const noTokens = report(totals('calls'));
  delete noTokens.overview.tokens;
  for (const [what, file] of [
    ['an empty overview', reportFile('empty-overview', { overview: {} })],
    ['missing token fields', reportFile('no-tokens', noTokens)],
    ['malformed JSON', reportFile('malformed', '{"overview": ')],
    ['a missing report file', path.join(temp, 'no-such-report.json')],
  ]) {
    const r = checkRun(file);
    const cb = r.snap.sources.codeburn;
    check(r.status === 5 && cb.status === 'mismatch' && cb.check.ok === false && r.snap.codeburnData.state === 'preserved' && r.snap.codeburnData.asOf === goodAsOf,
      `${what} is not a MATCH and keeps the last good data`, `${r.status} ${cb.error}`);
  }
  check(/lacks input, output, cacheRead, cacheWrite/.test(checkRun(reportFile('no-tokens-2', noTokens)).snap.sources.codeburn.error), 'missing report fields are named as unverified');
  const emptyExport = path.join(temp, 'export-empty.json');
  fs.writeFileSync(emptyExport, JSON.stringify({ ...JSON.parse(fs.readFileSync(EXPORT, 'utf8')), records: [] }));
  const zero = node(COLLECT, [...base2, '--device', 'zero', '--codeburn-json', emptyExport, '--check', '--codeburn-report-json',
    reportFile('zero', { overview: { cost: 0, calls: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } } }), '--no-scan']);
  check(zero.status === 0, 'a well-formed zero report matches an empty export', zero.stdout + zero.stderr);

  // Re-review P1: a disabled or failed scan is never complete coverage.
  const cov = path.join(temp, 'coverage');
  const aggCov = () => {
    node(AGGREGATE, ['--in', cov, '--today', TODAY]);
    return {
      summary: JSON.parse(fs.readFileSync(path.join(cov, 'usage-summary.json'), 'utf8')),
      md: fs.readFileSync(path.join(cov, 'usage-report.md'), 'utf8'),
      html: fs.readFileSync(path.join(cov, 'usage-dashboard.html'), 'utf8'),
    };
  };
  const emptyHome = path.join(temp, 'empty-home');
  fs.mkdirSync(emptyHome, { recursive: true });
  const covBase = ['--home', emptyHome, '--out', cov, '--timezone', 'UTC', '--today', TODAY, '--device', 'cov', '--codeburn-json', EXPORT];
  node(COLLECT, [...covBase, '--no-scan']);
  let cv = aggCov();
  let w = cv.summary.windows['30d'].coverage;
  check(w.complete === false && w.scanMissing.includes('cov') && w.missing.length === 0, 'a valid export with --no-scan is incomplete: scan missing', JSON.stringify(w));
  check(cv.summary.devices[0].scan.state === 'disabled' && /scan was off/.test(cv.md) && /scan was off/.test(cv.html) && /disabled on cov/.test(cv.md), 'the report and dashboard say the scan was off');
  node(COLLECT, covBase);
  cv = aggCov();
  w = cv.summary.windows['30d'].coverage;
  const zeroHosts = cv.summary.devices[0].scan.hosts;
  check(w.complete === true && cv.summary.devices[0].scan.state === 'complete' && Object.values(zeroHosts).every(st => st === 'not-found') && cv.summary.windows['30d'].skills.length === 0,
    'a scan that finds no agents is complete zero, told apart from a disabled scan', JSON.stringify(zeroHosts));
  const brokenDir = path.join(emptyHome, '.local/share/opencode');
  fs.mkdirSync(brokenDir, { recursive: true });
  fs.writeFileSync(path.join(brokenDir, 'opencode.db'), 'not a database');
  claudeFixture(emptyHome);
  const broken = node(COLLECT, covBase);
  const brokenSnap = JSON.parse(fs.readFileSync(path.join(cov, 'snapshots', 'cov.json'), 'utf8'));
  check(broken.status === 0 && brokenSnap.sources.sessionScan.state === 'partial' && brokenSnap.sources.sessionScan.hosts.opencode.state === 'failed' && brokenSnap.sources.sessionScan.hosts.opencode.errors.some(e => e === 'corrupt database' || (!require(path.join(ROOT, 'telemetry/usage/scanners.js')).loadSqlite() && /node:sqlite unavailable/.test(e))) && brokenSnap.sources.sessionScan.hosts.claude.state === 'ok',
    'a corrupt OpenCode database with nothing read marks that host failed and the scan partial', JSON.stringify(brokenSnap.sources.sessionScan));
  check(brokenSnap.skills.some(r => r.provider === 'claude' && r.name === 'tdd'), 'other hosts still count when one scanner fails');
  cv = aggCov();
  w = cv.summary.windows['30d'].coverage;
  check(w.complete === false && w.scanPartial.includes('cov') && /Partial: some agents/.test(cv.md) && /Partial: some agents/.test(cv.html) && /opencode failed/.test(cv.md),
    'a partial scan is shown as partial, not complete', JSON.stringify(w));

  // Re-review P1: a failed run under a new label keeps the old label's good data.
  const moved = path.join(temp, 'moved');
  const movedHome = path.join(temp, 'moved-home');
  fs.mkdirSync(movedHome, { recursive: true });
  const movedBase = ['--home', movedHome, '--out', moved, '--today', TODAY, '--no-scan'];
  node(COLLECT, [...movedBase, '--timezone', 'UTC', '--device', 'label-a', '--codeburn-json', EXPORT]);
  const snapA = JSON.parse(fs.readFileSync(path.join(moved, 'snapshots', 'label-a.json'), 'utf8'));
  const aggMoved = () => { node(AGGREGATE, ['--in', moved, '--today', TODAY]); return JSON.parse(fs.readFileSync(path.join(moved, 'usage-summary.json'), 'utf8')); };
  const aSummary = aggMoved();
  const failB = node(COLLECT, [...movedBase, '--timezone', 'UTC', '--device', 'label-b', '--codeburn', path.join(temp, 'no-such-codeburn')]);
  const snapBMoved = JSON.parse(fs.readFileSync(path.join(moved, 'snapshots', 'label-b.json'), 'utf8'));
  check(failB.status === 3 && snapBMoved.codeburnData.state === 'preserved' && snapBMoved.codeburnData.asOf === snapA.codeburnData.asOf,
    'a failed run under a new label preserves the old label\'s good data', JSON.stringify(snapBMoved.codeburnData));
  let mSummary = aggMoved();
  check(mSummary.devices.length === 1 && mSummary.devices[0].device === 'label-b' && mSummary.devices[0].codeburnStatus === 'missing' && mSummary.devices[0].data.state === 'preserved'
    && JSON.stringify(mSummary.windows['30d'].totals) === JSON.stringify(aSummary.windows['30d'].totals),
  'success A then failed B: one machine, A\'s exact totals, B shown degraded', JSON.stringify(mSummary.windows['30d'].totals));
  // The same holds when B's file carries no data (written before this fix): aggregate looks across labels.
  fs.writeFileSync(path.join(moved, 'snapshots', 'label-b.json'), JSON.stringify({ ...snapBMoved, codeburnData: { state: 'none', asOf: null, window: null }, models: [], categories: [], sessions: [] }));
  mSummary = aggMoved();
  check(mSummary.devices.length === 1 && mSummary.devices[0].data.from === 'label-a' && JSON.stringify(mSummary.windows['30d'].totals) === JSON.stringify(aSummary.windows['30d'].totals),
    'aggregate takes a machine\'s newest trusted data from any of its labels', JSON.stringify(mSummary.devices[0].data));
  node(COLLECT, [...movedBase, '--timezone', 'UTC', '--device', 'label-b', '--codeburn-json', emptyExport]);
  mSummary = aggMoved();
  check(mSummary.devices.length === 1 && mSummary.devices[0].data.state === 'fresh' && mSummary.windows['30d'].totals.calls === 0, 'a later good run under the new label replaces the old data');

  // Re-review P1: preserved buckets keep their timezone.
  const tz = path.join(temp, 'tz');
  const tzBase = ['--home', movedHome, '--out', tz, '--today', TODAY, '--device', 'tz', '--no-scan'];
  node(COLLECT, [...tzBase, '--timezone', 'UTC', '--codeburn-json', EXPORT]);
  node(COLLECT, [...tzBase, '--timezone', 'Asia/Taipei', '--codeburn', path.join(temp, 'no-such-codeburn')]);
  const tzSnap = JSON.parse(fs.readFileSync(path.join(tz, 'snapshots', 'tz.json'), 'utf8'));
  check(tzSnap.timezone === 'Asia/Taipei' && tzSnap.codeburnData.state === 'preserved' && tzSnap.codeburnData.timezone === 'UTC' && tzSnap.codeburnData.timezoneMismatch === true,
    'success in UTC then a failed run in Asia/Taipei keeps the UTC buckets and flags it', JSON.stringify(tzSnap.codeburnData));
  node(AGGREGATE, ['--in', tz, '--today', TODAY]);
  const tzSummary = JSON.parse(fs.readFileSync(path.join(tz, 'usage-summary.json'), 'utf8'));
  check(tzSummary.mixedTimezones === false && tzSummary.timezones.includes('UTC') && !/different timezones/.test(fs.readFileSync(path.join(tz, 'usage-report.md'), 'utf8')) && /another timezone than the latest run: tz \(UTC vs Asia\/Taipei\)/.test(fs.readFileSync(path.join(tz, 'usage-report.md'), 'utf8')),
    'the report names one device\'s timezone discrepancy without calling it mixed devices');

  // Re-review 3 P1: read errors and unsupported layouts are never a valid zero.
  const { scanSessions } = require(COLLECT);
  const ioHome = path.join(temp, 'io-home');
  claudeFixture(ioHome);
  codexFixture(ioHome);
  const dayUtc = v => { const t = typeof v === 'number' ? v : Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null; };
  const scanIo = () => scanSessions(ioHome, '2026-11-15', TODAY, dayUtc, { codexHome: path.join(ioHome, '.codex') });
  const withFsFault = (pred, fn) => {
    const orig = { readdirSync: fs.readdirSync, readFileSync: fs.readFileSync };
    const fault = () => Object.assign(new Error('injected'), { code: 'EACCES' });
    fs.readdirSync = function (p, ...rest) { if (pred('dir', String(p))) throw fault(); return orig.readdirSync.call(fs, p, ...rest); };
    fs.readFileSync = function (p, ...rest) { if (pred('file', String(p))) throw fault(); return orig.readFileSync.call(fs, p, ...rest); };
    try { return fn(); } finally { Object.assign(fs, orig); }
  };
  const clean = scanIo();
  check(clean.state === 'complete' && clean.hosts.claude.state === 'ok' && clean.hosts.codex.state === 'ok', 'a clean scan of readable stores is complete', JSON.stringify(clean.hosts));
  const deniedDir = withFsFault((kind, p) => kind === 'dir' && /[\\/]\.claude[\\/]projects$/.test(p), scanIo);
  check(deniedDir.state === 'partial' && deniedDir.hosts.claude.state === 'failed' && deniedDir.hosts.claude.errors.includes('unreadable directory (EACCES)'),
    'an unreadable store directory (EACCES) is failed, not not-found', JSON.stringify(deniedDir.hosts.claude));
  check(deniedDir.hosts.codex.state === 'ok' && deniedDir.skills.some(r => r.provider === 'codex' && r.name === 'code-review'), 'other hosts keep their counts when one store is unreadable');
  const deniedFile = withFsFault((kind, p) => kind === 'file' && /secret-session\.jsonl$/.test(p), scanIo);
  check(deniedFile.state === 'partial' && deniedFile.hosts.claude.state === 'failed' && deniedFile.hosts.claude.errors.includes('unreadable file (EACCES)'),
    'an unreadable only session file makes the host failed: found but nothing read', JSON.stringify(deniedFile.hosts.claude));
  const second = path.join(ioHome, '.claude/projects/-second/other.jsonl');
  fs.mkdirSync(path.dirname(second), { recursive: true });
  fs.writeFileSync(second, `${JSON.stringify({ type: 'user', timestamp: `${TODAY}T01:00:00.000Z` })}\n`);
  const deniedOne = withFsFault((kind, p) => kind === 'file' && /secret-session\.jsonl$/.test(p), scanIo);
  check(deniedOne.hosts.claude.state === 'partial' && deniedOne.hosts.claude.rowsRead === 1,
    'an unreadable session file beside a readable one makes the host partial, not ok', JSON.stringify(deniedOne.hosts.claude));
  const allBroken = path.join(ioHome, '.claude/projects/-second/broken.jsonl');
  fs.writeFileSync(second, 'garbage1\ngarbage2\n');
  fs.writeFileSync(allBroken, 'garbage3\n');
  const garbage = withFsFault((kind, p) => kind === 'file' && /secret-session\.jsonl$/.test(p), scanIo);
  check(garbage.hosts.claude.state === 'failed' && garbage.hosts.claude.errors.includes('malformed JSONL row x3'),
    'a store whose every row is malformed is failed, not partial', JSON.stringify(garbage.hosts.claude));
  fs.rmSync(path.dirname(second), { recursive: true, force: true });
  check(!JSON.stringify(deniedFile.hosts).includes(ioHome), 'scan errors carry no paths');

  const tailFile = path.join(ioHome, '.claude/projects/-tail/tail.jsonl');
  fs.mkdirSync(path.dirname(tailFile), { recursive: true });
  fs.writeFileSync(tailFile, `${JSON.stringify({ type: 'user', timestamp: `${TODAY}T01:00:00.000Z` })}\n{"type":"assistant","times`);
  let sc = scanIo();
  check(sc.hosts.claude.state === 'ok' && sc.hosts.claude.truncatedTails === 1, 'an unfinished last row of a file being written is expected, not an error', JSON.stringify(sc.hosts.claude));
  fs.writeFileSync(tailFile, `{"type":"user",bad}\n${JSON.stringify({ type: 'user', timestamp: `${TODAY}T01:00:00.000Z` })}\n`);
  sc = scanIo();
  check(sc.hosts.claude.state === 'partial' && sc.hosts.claude.errors.includes('malformed JSONL row'), 'a malformed complete row makes the host partial', JSON.stringify(sc.hosts.claude));
  fs.rmSync(path.dirname(tailFile), { recursive: true, force: true });

  const { loadSqlite } = require(path.join(ROOT, 'telemetry/usage/scanners.js'));
  const DatabaseSync = loadSqlite();
  if (DatabaseSync) {
    const ocDir = path.join(ioHome, '.local/share/opencode');
    fs.mkdirSync(ocDir, { recursive: true });
    const db = new DatabaseSync(path.join(ocDir, 'opencode.db'));
    db.exec('CREATE TABLE unrelated (id TEXT)');
    db.close();
    sc = scanSessions(ioHome, '2026-11-15', TODAY, dayUtc, { codexHome: path.join(ioHome, '.codex'), opencodeDir: ocDir, opencodeConfigDir: path.join(ioHome, 'no-config') });
    check(sc.state === 'partial' && sc.hosts.opencode.state === 'failed' && sc.hosts.opencode.errors.includes('unsupported database layout') && sc.hosts.claude.state === 'ok',
      'a valid OpenCode database with only an unrelated table is failed (nothing read), never ok', JSON.stringify(sc.hosts.opencode));
    fs.rmSync(ocDir, { recursive: true, force: true });
    // A supported layout with one corrupt payload: the valid row still counts, and the scan is partial.
    fs.mkdirSync(ocDir, { recursive: true });
    const db2 = new DatabaseSync(path.join(ocDir, 'opencode.db'));
    db2.exec('CREATE TABLE message (id TEXT, time_created INTEGER); CREATE TABLE part (id TEXT, message_id TEXT, data TEXT)');
    db2.prepare('INSERT INTO message VALUES (?, ?)').run('m1', Date.parse(`${TODAY}T07:00:00.000Z`));
    const scanDb = () => scanSessions(ioHome, '2026-11-15', TODAY, dayUtc, { codexHome: path.join(ioHome, '.codex'), opencodeDir: ocDir, opencodeConfigDir: path.join(ioHome, 'no-config') });
    db2.prepare('INSERT INTO part VALUES (?, ?, ?)').run('p1', 'm1', JSON.stringify({ type: 'tool', tool: 'skill', state: { input: { name: 'db-skill' } } }));
    sc = scanDb();
    check(sc.hosts.opencode.state === 'ok' && sc.state === 'complete', 'a clean supported OpenCode database is complete', JSON.stringify(sc.hosts.opencode));
    db2.prepare('INSERT INTO part VALUES (?, ?, ?)').run('p2', 'm1', '{"type":"tool",');
    sc = scanDb();
    check(sc.hosts.opencode.state === 'partial' && sc.hosts.opencode.errors.includes('malformed database row') && sc.skills.some(r => r.provider === 'opencode' && r.name === 'db-skill'),
      'a corrupt payload in a supported OpenCode database is partial and the valid row still counts', JSON.stringify(sc.hosts.opencode));
    db2.close();
    fs.rmSync(ocDir, { recursive: true, force: true });
  } else {
    console.log('  SKIP node:sqlite unavailable: unrelated-table check');
  }
  const absent = scanSessions(path.join(temp, 'nobody'), '2026-11-15', TODAY, dayUtc, { codexHome: path.join(temp, 'nobody', '.codex') });
  check(absent.state === 'complete' && Object.values(absent.hosts).every(h => h.state === 'not-found' && h.errors.length === 0), 'genuinely absent stores are still not-found and complete');

  // Antigravity MCP is unsupported: shown as not counted, never as zero.
  const agyOut = path.join(temp, 'agy');
  const agyHome = path.join(temp, 'agy-home');
  antigravityFixture(agyHome);
  node(COLLECT, ['--home', agyHome, '--out', agyOut, '--timezone', 'UTC', '--today', TODAY, '--device', 'agy', '--codeburn-json', EXPORT]);
  node(AGGREGATE, ['--in', agyOut, '--today', TODAY]);
  const agySummary = JSON.parse(fs.readFileSync(path.join(agyOut, 'usage-summary.json'), 'utf8'));
  const agyCov = agySummary.windows['30d'].coverage;
  check(agyCov.unsupported.some(u => u.device === 'agy' && u.host === 'antigravity' && u.metric === 'mcp') && agyCov.complete === true,
    'Antigravity MCP is listed as unsupported; complete covers the supported metrics', JSON.stringify(agyCov));
  check(/Not counted yet, so not zero: antigravity MCP calls/.test(fs.readFileSync(path.join(agyOut, 'usage-report.md'), 'utf8'))
    && /Not counted yet, so not zero/.test(fs.readFileSync(path.join(agyOut, 'usage-dashboard.html'), 'utf8')), 'the report and dashboard say Antigravity MCP is not counted yet');
  check(cv.summary.windows['30d'].coverage.unsupported.length === 0, 'no unsupported note when Antigravity is not installed');

  // probe.js prints shape only.
  const probe = node(PROBE, ['--host', 'codex', '--home', home]);
  check(probe.status === 0 && /response_item|event_msg/.test(probe.stdout), 'probe prints the store shape', probe.stderr);
  check(!/PRIVATE|\/private\/project|\/home\/x/.test(probe.stdout), 'probe prints no content');
  const probeOc = node(PROBE, ['--host', 'opencode', '--home', home2]);
  check(probeOc.status === 0 && !/PRIVATE/.test(probeOc.stdout), 'probe reads OpenCode without printing content', probeOc.stderr);

  // Independent acceptance of 2623e87 (three testers): regressions for what they found.
  const acc = path.join(temp, 'acc');
  const accHome = path.join(temp, 'acc-home');
  // A SKILL.md outside a skills/ folder is no skill, and its folder name never appears.
  const ts = m => `${TODAY}T05:${String(m).padStart(2, '0')}:00.000Z`;
  jsonl(path.join(accHome, '.claude/projects/-p/s.jsonl'), [
    { type: 'assistant', uuid: 'x1', timestamp: ts(1), message: { content: [{ type: 'tool_use', id: 'k1', name: 'Read', input: { file_path: '/home/u/ZQPROJ-acme/SKILL.md' } }] } },
    { type: 'assistant', uuid: 'x2', timestamp: ts(2), message: { content: [{ type: 'tool_use', id: 'k2', name: 'Read', input: { file_path: '/home/u/templates/SKILL.md' } }] } },
    { type: 'assistant', uuid: 'x3', timestamp: ts(3), message: { content: [{ type: 'tool_use', id: 'k3', name: 'Read', input: { file_path: '/home/u/.claude/skills/real-skill/SKILL.md' } }] } },
  ]);
  jsonl(path.join(accHome, '.gemini/antigravity/brain/c/.system_generated/logs/transcript.jsonl'), [
    { type: 'TOOL_CALL', timestamp: ts(4), args: { path: '/home/u/ZQAGY-client/SKILL.md' } },
  ]);
  jsonl(path.join(accHome, '.codex/sessions/2026/12/14/rollout-a.jsonl'), [
    { timestamp: ts(5), type: 'response_item', payload: { type: 'function_call', name: 'shell', call_id: 'g1', arguments: JSON.stringify({ command: ['bash', '-lc', 'ls /r/skills/*/SKILL.md'] }) } },
  ]);
  // A Windows-written file may start with a byte order mark: its first row still counts.
  fs.writeFileSync(path.join(accHome, '.claude/projects/-p/bom.jsonl'), `\uFEFF${JSON.stringify({ type: 'assistant', uuid: 'b1', timestamp: ts(6), message: { content: [{ type: 'tool_use', id: 'b1', name: 'Skill', input: { skill: 'bom-skill' } }] } })}\n`);
  const accRun = node(COLLECT, ['--home', accHome, '--out', acc, '--timezone', 'UTC', '--today', TODAY, '--device', 'acc', '--codeburn-json', EXPORT]);
  const accRaw = fs.readFileSync(path.join(acc, 'snapshots', 'acc.json'), 'utf8');
  const accSnap = JSON.parse(accRaw);
  const accSkills = accSnap.skills.map(r => r.name);
  check(accRun.status === 0 && accSkills.includes('real-skill') && !accSkills.some(n => /ZQ|templates|other/.test(n)),
    'only a SKILL.md under a skills/ folder counts; other SKILL.md files and globs are not skills', JSON.stringify(accSkills));
  check(!/ZQPROJ|ZQAGY|templates/.test(accRaw), 'a SKILL.md outside skills/ never leaks its folder name');
  check(accSkills.includes('bom-skill') && accSnap.sources.sessionScan.hosts.claude.state === 'ok', 'a byte order mark does not lose the first row', JSON.stringify(accSnap.sources.sessionScan.hosts.claude));

  for (const flag of ['--help', '-h']) {
    const help = node(AGGREGATE, [flag]);
    check(help.status === 0 && help.stdout.includes('Usage:') &&
      ['--in', '--out', '--today', '--top', '--no-html'].every(option => help.stdout.includes(option)) &&
      !/^\s*(?:#!|['"]use strict|\/\*|\*)/m.test(help.stdout), `aggregate ${flag} prints clean usage`);
  }

  // Bad dates, timezones and numbers are bad options (exit 2), not crashes.
  for (const [script, args, what] of [
    [COLLECT, ['--timezone', 'Mars/Phobos'], 'an unknown timezone'], [COLLECT, ['--today', '2026-99-99'], 'an impossible --today'],
    [COLLECT, ['--today', '2026-02-30'], 'a day that does not exist'], [COLLECT, ['--out'], 'an option with no value'],
    [AGGREGATE, ['--today', 'foo'], 'aggregate --today foo'], [AGGREGATE, ['--today', '2026-02-30'], 'aggregate --today 2026-02-30'],
    [AGGREGATE, ['--top', 'abc'], 'aggregate --top abc'], [AGGREGATE, ['--top', '0'], 'aggregate --top 0'],
  ]) {
    const r = node(script, [...args, '--codeburn-json', EXPORT].filter((v, i, a) => script === COLLECT || (v !== '--codeburn-json' && a[i - 1] !== '--codeburn-json')));
    check(r.status === 2 && !/RangeError|at .*\.js:\d+/.test(r.stderr), `${what} exits 2 with a message`, `${r.status} ${r.stderr.slice(0, 120)}`);
  }
  const noExport = node(COLLECT, ['--home', accHome, '--out', path.join(temp, 'noexp'), '--timezone', 'UTC', '--today', TODAY, '--device', 'n', '--no-scan', '--codeburn-json', path.join(temp, 'nope.json')]);
  check(noExport.status === 6 && /export file not found/.test(noExport.stdout + noExport.stderr), 'a missing export file says so (exit 6)', noExport.stdout);

  // A device whose data covers only part of a window is partly covered, and its rows are in the totals.
  const part = path.join(temp, 'part');
  node(COLLECT, ['--home', accHome, '--out', part, '--timezone', 'UTC', '--today', '2026-12-07', '--device', 'dold', '--no-scan', '--codeburn-json', EXPORT]);
  node(AGGREGATE, ['--in', part, '--today', TODAY]);
  const partSummary = JSON.parse(fs.readFileSync(path.join(part, 'usage-summary.json'), 'utf8'));
  const partMd = fs.readFileSync(path.join(part, 'usage-report.md'), 'utf8');
  const p30 = partSummary.windows['30d'];
  check(p30.totals.calls > 0 && !p30.coverage.missing.includes('dold') && p30.coverage.partial.some(p => p.device === 'dold' && p.coveredTo === '2026-12-07') && p30.coverage.complete === false,
    'data covering part of a window is listed as partial and is in the totals, not called missing', JSON.stringify(p30.coverage));
  check(/Partly covered: totals include dold for \d{4}-\d{2}-\d{2}\.\.2026-12-07 only/.test(partMd) && /## 30d[^#]*Partly covered/.test(partMd), 'the report says which days of a partly covered device are in the totals');
  check(partSummary.windows.today.coverage.missing.includes('dold') && partSummary.windows.today.totals.calls === 0, 'a window with none of its data lists the device as missing');
  const partHtml = fs.readFileSync(path.join(part, 'usage-dashboard.html'), 'utf8');
  check(/Partly covered/.test(partHtml), 'the dashboard shows partly covered devices');
  if (fs.existsSync('/tmp/shotjs/node_modules/jsdom')) {
    const { JSDOM, VirtualConsole } = require('/tmp/shotjs/node_modules/jsdom');
    const errors = [];
    const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(String(e && e.message)));
    const dom = new JSDOM(partHtml, { runScripts: 'dangerously', virtualConsole: vc });
    const btn = [...dom.window.document.querySelectorAll('.seg button')].find(b => b.dataset.win === 'today');
    if (btn) btn.click();
    const tiles = dom.window.document.getElementById('tiles').textContent;
    check(errors.length === 0 && /—/.test(tiles) && !/\$0\.00/.test(tiles), 'with no device data in a window the dashboard shows no figures, not $0.00', `${errors.join('; ')} ${tiles}`);
  }

  // Machine identity: the same home written two ways is one machine; legacy keys join the group.
  const { hostKey, legacyHostKey, machineId, winQuote } = require(COLLECT);
  check(hostKey(accHome) === hostKey(`${accHome}/`) && hostKey(accHome) === hostKey(path.relative(process.cwd(), accHome) || '.'), '--home written as relative, absolute or with a trailing slash is one machine');
  check(machineId('darwin', () => ({ stdout: '  "IOPlatformUUID" = "1A2B3C4D-0000-1111-2222-333344445555"\n' })) === '1A2B3C4D-0000-1111-2222-333344445555', 'macOS machine id comes from IOPlatformUUID, not the hostname');
  check(machineId('win32', () => ({ stdout: '\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Cryptography\r\n    MachineGuid    REG_SZ    0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0\r\n' })) === '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0', 'Windows machine id comes from MachineGuid');
  check(machineId('linux', null, () => 'abcdef0123456789abcdef0123456789\n') === 'abcdef0123456789abcdef0123456789' && machineId('darwin', () => ({ stdout: '' })) === null, 'Linux reads /etc/machine-id; an unreadable id falls back to the hostname');
  check(hostKey(accHome, 'id-1') === hostKey(accHome, 'id-1') && hostKey(accHome, 'id-1') !== hostKey(accHome, 'id-2'), 'the machine key follows the OS machine id');
  check(accSnap.legacyHostKeys.every(k => typeof k === 'string') && (accSnap.legacyHostKeys.length === 0 || accSnap.legacyHostKeys.includes(legacyHostKey(accHome))), 'a snapshot lists the key earlier versions used for its machine');
  const legacyDir = path.join(temp, 'legacy-key');
  fs.mkdirSync(path.join(legacyDir, 'snapshots'), { recursive: true });
  const oldKeySnap = { ...accSnap, device: 'old-name', hostKey: 'legacykey000', legacyHostKeys: undefined, generatedAt: '2026-12-13T00:00:00.000Z' };
  fs.writeFileSync(path.join(legacyDir, 'snapshots', 'old-name.json'), JSON.stringify(oldKeySnap));
  fs.writeFileSync(path.join(legacyDir, 'snapshots', 'acc.json'), JSON.stringify({ ...accSnap, legacyHostKeys: ['legacykey000'] }));
  node(AGGREGATE, ['--in', legacyDir, '--today', TODAY]);
  const legacySummary = JSON.parse(fs.readFileSync(path.join(legacyDir, 'usage-summary.json'), 'utf8'));
  check(legacySummary.devices.length === 1 && legacySummary.devices[0].device === 'acc', 'a snapshot under the old machine key counts as the same machine, not a second one', JSON.stringify(legacySummary.devices.map(d => d.device)));
  check(winQuote('C:\\Users\\First Last\\AppData\\Local\\Temp\\x.json') === '"C:\\Users\\First Last\\AppData\\Local\\Temp\\x.json"' && winQuote('--from') === '--from' && winQuote('a"b') === '"a""b"', 'Windows shell arguments with spaces or quotes are quoted');

  // A relabel names where preserved data came from.
  const rel = path.join(temp, 'relabel');
  node(COLLECT, ['--home', accHome, '--out', rel, '--timezone', 'UTC', '--today', TODAY, '--device', 'A', '--no-scan', '--codeburn-json', EXPORT]);
  const noBurnRes = node(COLLECT, ['--home', accHome, '--out', rel, '--timezone', 'UTC', '--today', TODAY, '--device', 'B', '--no-scan', '--codeburn', path.join(temp, 'no-such-codeburn')]);
  check(!/DEP0190/.test(noBurnRes.stderr), 'Windows codeburn runner does not trigger DEP0190', noBurnRes.stderr);
  const relSnap = JSON.parse(fs.readFileSync(path.join(rel, 'snapshots', 'B.json'), 'utf8'));
  node(AGGREGATE, ['--in', rel, '--today', TODAY]);
  const relSummary = JSON.parse(fs.readFileSync(path.join(rel, 'usage-summary.json'), 'utf8'));
  check(relSnap.codeburnData.from === 'A' && relSummary.devices[0].data.from === 'A', 'data preserved from an older label names that label', JSON.stringify(relSummary.devices[0].data));
  check(typeof relSummary.devices[0].stale === 'boolean', 'each device carries a stale flag for the UI');

  // Snapshot files are untrusted: bad numbers, labels and markup do not reach the totals or the report.
  const badDir = path.join(temp, 'bad-snaps');
  fs.mkdirSync(path.join(badDir, 'snapshots'), { recursive: true });
  const evilSnap = JSON.parse(JSON.stringify(accSnap));
  evilSnap.device = 'evil'; evilSnap.hostKey = 'evilkey00000'; evilSnap.legacyHostKeys = [];
  evilSnap.models = [{ date: TODAY, provider: 'claude', model: '</script><script>x|y', calls: -5, inputTokens: 1, outputTokens: 1, reasoningTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, cost: 'abc' }];
  evilSnap.timezone = '</script>';
  fs.writeFileSync(path.join(badDir, 'snapshots', 'evil.json'), JSON.stringify(evilSnap));
  fs.writeFileSync(path.join(badDir, 'snapshots', 'worse.json'), JSON.stringify({ ...evilSnap, device: 'bad|<b>label' }));
  node(AGGREGATE, ['--in', badDir, '--today', TODAY]);
  const badSummary = JSON.parse(fs.readFileSync(path.join(badDir, 'usage-summary.json'), 'utf8'));
  const badMd = fs.readFileSync(path.join(badDir, 'usage-report.md'), 'utf8');
  check(badSummary.windows.today.totals.calls >= 0 && badSummary.windows.today.totals.cost === 0 && badSummary.devices.length === 1 && badSummary.skipped.some(k => /invalid device label/.test(k.reason)),
    'negative or non-numeric counts and unsafe labels in a snapshot are not summed or shown', JSON.stringify(badSummary.windows.today.totals));
  check(!/<script>|<\/script>/.test(badMd), 'snapshot text cannot add markup to the Markdown report');

  // probe.js: keys and values that look like data are not printed.
  const probeHome = path.join(temp, 'probe-home');
  jsonl(path.join(probeHome, '.claude/projects/-p/s.jsonl'), [
    { type: 'user', toolUseResult: { 'ZQKEY-customer-acme': { ZQKEY2_secret_repo: 1 } }, attachment: { name: 'ZQFILE-merger.md', source: 'ZQSRC-x' }, status: 'ZQSTATUS-x' },
    { type: 'assistant', 'ZQDATAKEY-x': 1, message: { content: [{ type: 'tool_use', name: 'ZQONCE-tool' }] } },
  ]);
  const probeOut = node(PROBE, ['--host', 'claude', '--home', probeHome]);
  check(probeOut.status === 0 && !/ZQ/.test(probeOut.stdout) && /type = user|type = assistant|<key>/.test(probeOut.stdout), 'probe prints no data-derived keys, file names or one-off values', probeOut.stdout.split('\n').filter(l => /ZQ/.test(l)).join(' / '));

  // Re-review of a3c0b72. Two machines with distinct OS ids that share a
  // hostname and home share the old key: they stay two machines.
  const writeSnaps = (dir, snaps, aggregateArgs = []) => {
    fs.mkdirSync(path.join(dir, 'snapshots'), { recursive: true });
    for (const sn of snaps) fs.writeFileSync(path.join(dir, 'snapshots', `${sn.device}.json`), JSON.stringify(sn));
    const res = node(AGGREGATE, ['--in', dir, '--today', TODAY, ...aggregateArgs]);
    return { res, summary: res.status === 0 ? JSON.parse(fs.readFileSync(path.join(dir, 'usage-summary.json'), 'utf8')) : null, md: res.status === 0 ? fs.readFileSync(path.join(dir, 'usage-report.md'), 'utf8') : '' };
  };
  const scanOn = (win) => ({ ...accSnap.sources, sessionScan: { enabled: true, state: 'complete', window: win, hosts: { claude: { state: 'ok', files: 1, errors: [], truncatedTails: 0, rowsRead: 1 } } } });
  const fullWin = { from: '2026-11-15', to: TODAY };
  const twinA = { ...accSnap, device: 'twin-a', hostKey: 'keyAAAAAAAAA', legacyHostKeys: ['sharedLLLLLL'], generatedAt: '2026-12-14T01:00:00.000Z', sources: scanOn(fullWin), skills: [{ date: TODAY, provider: 'claude', name: 'plan', via: 'tool', count: 2 }], mcp: [{ date: TODAY, provider: 'claude', server: 'gh', tool: 'pr', count: 1 }] };
  const twinB = { ...twinA, device: 'twin-b', hostKey: 'keyBBBBBBBBB', generatedAt: '2026-12-14T02:00:00.000Z', skills: [{ date: TODAY, provider: 'claude', name: 'plan', via: 'tool', count: 3 }], mcp: [{ date: TODAY, provider: 'claude', server: 'gh', tool: 'pr', count: 4 }] };
  const manySkills = { ...twinA, device: 'many-skills', skills: Array.from({ length: 12 }, (_, i) => ({ date: TODAY, provider: 'claude', name: `skill-${i + 1}`, via: 'tool', count: 12 - i })) };
  const topDefault = writeSnaps(path.join(temp, 'top-default'), [manySkills]);
  check(topDefault.summary.windows['30d'].skills.length === 12, 'aggregate default keeps all 12 distinct skills', String(topDefault.summary.windows['30d'].skills.length));
  const topThree = writeSnaps(path.join(temp, 'top-three'), [manySkills], ['--top', '3']);
  check(topThree.summary.windows['30d'].skills.length === 3, '--top 3 still limits the skill list to 3');
  const solo = writeSnaps(path.join(temp, 'twin-solo'), [twinA]).summary;
  const twins = writeSnaps(path.join(temp, 'twins'), [twinA, twinB]);
  const tw = twins.summary && twins.summary.windows['30d'];
  check(twins.summary && twins.summary.devices.length === 2 && Math.abs(tw.totals.cost - 2 * solo.windows['30d'].totals.cost) < 2e-4 && tw.totals.calls === 2 * solo.windows['30d'].totals.calls,
    'two machines with distinct ids and a shared old key stay two devices with an exact sum, even with no old snapshot', JSON.stringify(twins.summary && twins.summary.devices.map(d => d.device)));
  check(tw && tw.skills.find(k => k.name === 'plan').count === 5 && tw.mcpTools.find(t => t.tool === 'pr').count === 5, 'each twin keeps its own skill and MCP counts');
  const oldTwin = { ...accSnap, device: 'old-twin', hostKey: 'sharedLLLLLL', legacyHostKeys: undefined, generatedAt: '2026-12-13T00:00:00.000Z' };
  const amb = writeSnaps(path.join(temp, 'twins-legacy'), [twinA, twinB, oldTwin]);
  check(amb.summary && amb.summary.devices.map(d => d.device).sort().join() === 'twin-a,twin-b' && amb.summary.skipped.some(k => k.file === 'old-twin.json' && Array.isArray(k.unresolvedLegacy) && k.unresolvedLegacy.join() === 'twin-a,twin-b'),
    'an old snapshot two machines could claim does not merge them and is reported unresolved', JSON.stringify(amb.summary && amb.summary.skipped));
  check(Math.abs(amb.summary.windows['30d'].totals.cost - tw.totals.cost) < 1e-6 && /could have written: old-twin\.json \(twin-a or twin-b\)/.test(amb.md), 'the unresolved old snapshot is named in the report and adds nothing to the totals');
  const uniq = writeSnaps(path.join(temp, 'twins-unique'), [twinA, { ...oldTwin, hostKey: 'sharedLLLLLL' }]);
  check(uniq.summary && uniq.summary.devices.length === 1 && uniq.summary.devices[0].device === 'twin-a', 'an old snapshot with one claimant still joins that machine');
  const { ownership } = require(COLLECT);
  const legacyOnDisk = { hostKey: 'L', device: 'old' };
  check(ownership([legacyOnDisk], 'A', 'L').owns(legacyOnDisk) && !ownership([legacyOnDisk, { hostKey: 'B', legacyHostKeys: ['L'] }], 'A', 'L').owns(legacyOnDisk)
    && !ownership([{ hostKey: 'B', legacyHostKeys: ['L'] }], 'A', 'L').owns({ hostKey: 'B', legacyHostKeys: ['L'] }) && ownership([], 'A', 'L').owns({ hostKey: 'A', legacyHostKeys: ['L'] }),
    'collect takes an old snapshot as its own only when no other machine also claims the old key');
  // The label guard in collect: an old snapshot under this machine's old key, claimed by another machine, is not taken over.
  const guardDir = path.join(temp, 'guard');
  fs.mkdirSync(path.join(guardDir, 'snapshots'), { recursive: true });
  fs.writeFileSync(path.join(guardDir, 'snapshots', 'shared.json'), JSON.stringify({ ...accSnap, device: 'shared', hostKey: legacyHostKey(accHome), legacyHostKeys: undefined }));
  fs.writeFileSync(path.join(guardDir, 'snapshots', 'other.json'), JSON.stringify({ ...accSnap, device: 'other', hostKey: 'otherKEY0000', legacyHostKeys: [legacyHostKey(accHome)] }));
  const guardRes = node(COLLECT, ['--home', accHome, '--out', guardDir, '--timezone', 'UTC', '--today', TODAY, '--device', 'shared', '--no-scan', '--codeburn-json', EXPORT]);
  check(hostKey(accHome) === legacyHostKey(accHome) || (guardRes.status === 4 && /earlier version/.test(guardRes.stderr)), 'collect does not take over an old snapshot another machine also claims', `${guardRes.status} ${guardRes.stderr}`);

  // A scan that reached only part of a window: its rows are counted and the report says so.
  const shortScan = { ...accSnap, device: 'short-scan', hostKey: 'shortKEY0000', legacyHostKeys: [], sources: scanOn({ from: '2026-12-08', to: TODAY }), skills: [{ date: '2026-12-11', provider: 'claude', name: 'plan', via: 'tool', count: 7 }], mcp: [{ date: '2026-12-11', provider: 'claude', server: 'gh', tool: 'pr', count: 2 }] };
  const ss = writeSnaps(path.join(temp, 'short-scan'), [shortScan]);
  const ss30 = ss.summary.windows['30d'].coverage;
  check(ss.summary.windows['30d'].skills[0].count === 7 && ss30.scanWindowPartial.some(p => p.device === 'short-scan' && p.coveredFrom === '2026-12-08') && !ss30.scanMissing.includes('short-scan') && !ss30.complete,
    'a 7-day scan in the 30-day window keeps its counts and is listed as partly covered, not missing', JSON.stringify(ss30));
  check(/skill and MCP counts include short-scan for 2026-12-08\.\.2026-12-14 only/.test(ss.md) && !/no skill or MCP counts from them/.test(ss.md.split('## 30d')[1] || ''), 'the report says which days the skill and MCP counts cover');
  const offScan = writeSnaps(path.join(temp, 'off-scan'), [{ ...shortScan, device: 'off-scan', sources: { ...accSnap.sources, sessionScan: { enabled: false } }, skills: [], mcp: [] }]).summary;
  check(offScan.windows['30d'].coverage.scanMissing.includes('off-scan') && offScan.windows['30d'].coverage.scanWindowPartial.length === 0, 'a disabled scan is still missing, not partly covered');

  // Malformed rows and windows are left out and reported, never abort the report.
  const malformed = { ...accSnap, device: 'malformed', hostKey: 'malfKEY00000', legacyHostKeys: [], models: [...accSnap.models, { date: TODAY, provider: 123, model: 'm', calls: 1, cost: 1 }, { date: TODAY, model: 'n', calls: 1, cost: 1 }, { date: 'yesterday', provider: 'claude', model: 'm', calls: 1, cost: 1 }] };
  const otherDev = { ...accSnap, device: 'clean', hostKey: 'cleanKEY0000', legacyHostKeys: [], models: accSnap.models.map(m => ({ ...m, provider: 'codex' })) };
  const mal = writeSnaps(path.join(temp, 'malformed'), [malformed, otherDev]);
  const cleanOnly = writeSnaps(path.join(temp, 'malformed-ref'), [{ ...malformed, models: accSnap.models }, otherDev]).summary;
  check(mal.res.status === 0 && mal.summary && Math.abs(mal.summary.windows['30d'].totals.cost - cleanOnly.windows['30d'].totals.cost) < 1e-6,
    'malformed model rows beside normal same-day rows do not abort the report or change valid totals', mal.res.stderr);
  check(mal.summary.windows['30d'].coverage.invalid.some(i => i.device === 'malformed' && i.rows === 3) && !mal.summary.windows['30d'].coverage.complete && /malformed snapshot data: 3 row\(s\) from malformed/.test(mal.md),
    'dropped malformed rows are counted and stop the window claiming complete coverage', JSON.stringify(mal.summary.windows['30d'].coverage.invalid));
  const badWin = writeSnaps(path.join(temp, 'bad-window'), [{ ...accSnap, device: 'bad-window', hostKey: 'badwKEY00000', legacyHostKeys: [], codeburnData: { ...accSnap.codeburnData, state: 'fresh', window: { from: 'x', to: TODAY } }, sources: scanOn({ from: TODAY, to: '2026-01-01' }) }]).summary;
  const bw = badWin.windows['30d'].coverage;
  check(bw.missing.includes('bad-window') && bw.scanMissing.includes('bad-window') && !bw.complete && badWin.windows['30d'].totals.calls === 0 && bw.invalid.some(i => i.windows.length === 2),
    'an invalid token or scan window cannot claim coverage and adds nothing', JSON.stringify(bw));

  // Re-review of 72f41e0: rows count only inside the window their source vouches for.
  const plan = n => [{ date: TODAY, provider: 'claude', name: 'plan', via: 'tool', count: n }];
  const gate = writeSnaps(path.join(temp, 'scan-gate'), [
    { ...accSnap, device: 'gate-invalid', hostKey: 'gateINV00000', legacyHostKeys: [], sources: scanOn({ from: 'x', to: TODAY }), skills: plan(11), mcp: [{ date: TODAY, provider: 'claude', server: 'gh', tool: 'pr', count: 11 }] },
    { ...accSnap, device: 'gate-off', hostKey: 'gateOFF00000', legacyHostKeys: [], sources: { ...accSnap.sources, sessionScan: { enabled: false } }, skills: plan(13) },
    { ...accSnap, device: 'gate-short', hostKey: 'gateSHT00000', legacyHostKeys: [], sources: scanOn({ from: '2026-12-08', to: TODAY }), skills: [...plan(7), { date: '2026-11-20', provider: 'claude', name: 'plan', via: 'tool', count: 5 }] },
    { ...twinA, device: 'gate-clean', hostKey: 'gateCLN00000' },
  ]).summary;
  const g30 = gate.windows['30d'];
  check(g30.skills.find(k => k.name === 'plan').count === 7 + 2 && !g30.mcpTools.some(t => t.count >= 11),
    'an invalid or disabled scan adds no rows, and a 7-day scan adds only its in-window rows; a clean device is unchanged', JSON.stringify(g30.skills));
  const outside = { ...accSnap, device: 'tok-out', hostKey: 'tokOUT000000', legacyHostKeys: [], codeburnData: { ...accSnap.codeburnData, state: 'fresh', window: { from: '2026-12-10', to: TODAY } },
    models: [...accSnap.models.filter(m => m.date >= '2026-12-10'), { date: '2026-11-20', provider: 'claude', model: 'outside-model', calls: 99, cost: 99 }] };
  const tokOut = writeSnaps(path.join(temp, 'tok-out'), [outside]).summary;
  check(!tokOut.windows['30d'].models.some(m => m.model === 'outside-model') && tokOut.windows['30d'].totals.calls < 99, 'a token row outside its trusted data window is not summed');

  // A relabel that preserves older token data keeps that data's malformed-row status.
  const relA = { ...accSnap, device: 'rel-a', hostKey: 'relKEY000000', legacyHostKeys: [], generatedAt: '2026-12-14T01:00:00.000Z', models: [...accSnap.models, { date: TODAY, provider: 7, model: 'm', calls: 1, cost: 1 }] };
  const relB = { ...accSnap, device: 'rel-b', hostKey: 'relKEY000000', legacyHostKeys: [], generatedAt: '2026-12-14T02:00:00.000Z',
    sources: { ...scanOn(fullWin), codeburn: { ok: false, status: 'failed', error: 'codeburn exited 1' } }, codeburnData: { state: 'none', asOf: null, window: null, timezone: null }, models: [], categories: [], sessions: [] };
  const relDirty = writeSnaps(path.join(temp, 'rel-dirty'), [relA, relB]).summary;
  const relClean = writeSnaps(path.join(temp, 'rel-clean'), [{ ...relA, models: accSnap.models }, relB]).summary;
  check(relDirty.devices.length === 1 && relDirty.devices[0].device === 'rel-b' && relDirty.devices[0].data.from === 'rel-a' && Math.abs(relDirty.windows['30d'].totals.cost - relClean.windows['30d'].totals.cost) < 1e-6,
    'a failed run under a new label keeps the older label\'s good token counts', JSON.stringify(relDirty.devices));
  check(relDirty.windows['30d'].coverage.invalid.some(i => i.device === 'rel-b' && i.rows === 1) && !relDirty.windows['30d'].coverage.complete,
    'the preserved token data\'s malformed rows stay reported, so the window is not complete', JSON.stringify(relDirty.windows['30d'].coverage));
  check(relClean.windows['30d'].coverage.invalid.length === 0, 'a clean relabel reports no malformed data');

  // Every summary this suite wrote, across fresh, preserved, partial, invalid-row,
  // scan and timezone cases, passes the console adapter's validation (#679).
  const summaries = [];
  const walk = dir => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) walk(f); else if (e.name === 'usage-summary.json') summaries.push(f); } };
  walk(temp);
  const { loadSummary } = require(path.join(ROOT, 'telemetry/usage/console-adapter.js'));
  const rejected = summaries.map(f => [f, loadSummary(f)]).filter(([, r]) => r.status !== 'ok').map(([f, r]) => `${path.relative(temp, f)}: ${r.status} ${r.problems.join(',')}`);
  check(summaries.length >= 5 && rejected.length === 0, `all ${summaries.length} summaries aggregate wrote pass the console adapter`, rejected.join('; '));

  fs.rmSync(temp, { recursive: true, force: true });

  // Console shell (#678) and usage adapter (#679) run in their own file.
  const shell = spawnSync(process.execPath, [path.join(ROOT, 'ci/usage-console-shell.test.js')], { encoding: 'utf8' });
  process.stdout.write(shell.stdout || '');
  process.stderr.write(shell.stderr || '');
  check(shell.status === 0, 'console shell and usage adapter checks pass (ci/usage-console-shell.test.js)');

  const launch = spawnSync(process.execPath, [path.join(ROOT, 'ci/usage-console-launch.test.js')], { encoding: 'utf8' });
  process.stdout.write(launch.stdout || '');
  process.stderr.write(launch.stderr || '');
  check(launch.status === 0, 'usage console launcher checks pass (ci/usage-console-launch.test.js)');

  if (failed) { console.error(`\n${failed} check(s) failed`); process.exit(1); }
  console.log('\nAll usage console checks passed');
}

main();

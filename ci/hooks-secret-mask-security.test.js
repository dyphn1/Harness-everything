'use strict';
// A secret in tool output is replaced before the model reads it. The three real leaks (2026-11-24, 12-24, 12-25)
// came from a process list and a dumped env object, so the check is on the output, not on the command.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { spawnWithInput } = require('../hooks/scripts/lib/child-input');

const ROOT = path.resolve(__dirname, '..');
const HOOK = path.join(ROOT, 'hooks', 'scripts', 'secret-mask.js');
// Made at run time, so no key-shaped text is stored in the repository.
const hex = n => crypto.createHash('sha512').update(`fixture-${n}`).digest('hex');
const OPENROUTER = ['sk', 'or', 'v1', hex(1).slice(0, 64)].join('-');
const NVIDIA = `nvapi-${Buffer.from(hex(2)).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 60)}`;
const UNKNOWN_SHAPE = hex(3).slice(0, 40);

function run(payload, { args = [], env = {} } = {}) {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/KEY|TOKEN|SECRET|PASS/i.test(name)));
  const r = spawnWithInput(process.execPath, [HOOK, ...args], {
    input: typeof payload === 'string' ? payload : JSON.stringify(payload), env: { ...clean, ...env }, encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim() ? JSON.parse(r.stdout) : null;
}
const bash = (stdout, stderr = '') => ({
  hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'x' },
  tool_response: { stdout, stderr, interrupted: false, isImage: false },
});

test('a process list with a key: only the key goes, the shape stays', () => {
  const out = run(bash(`812 node worker.js --api-key ${OPENROUTER} --fast\n813 node ok.js`)).hookSpecificOutput;
  assert.equal(out.hookEventName, 'PostToolUse');
  assert.deepEqual(Object.keys(out.updatedToolOutput), ['stdout', 'stderr', 'interrupted', 'isImage']);
  assert.match(out.updatedToolOutput.stdout, /^812 node worker\.js --api-key \[harness-hidden:[\w-]+\] --fast\n813 node ok\.js$/);
  assert.match(out.additionalContext, /1 secret value/);
  assert.ok(!JSON.stringify(out).includes(OPENROUTER));
});

test('a dumped env object: every value goes, also one whose shape is unknown', () => {
  const env = { MY_SERVICE_TOKEN: UNKNOWN_SHAPE, NVIDIA_API_KEY: NVIDIA };
  const out = JSON.stringify(run(bash(JSON.stringify([{ env }]), `failed with ${UNKNOWN_SHAPE}`), { env }));
  assert.ok(!out.includes(UNKNOWN_SHAPE) && !out.includes(NVIDIA));
  assert.match(out, /harness-hidden:MY_SERVICE_TOKEN/);
});

test('an env or shell file: the assigned value goes although this process does not have it', () => {
  const file = `export PATH=/usr/bin\nexport ACME_API_KEY="${UNKNOWN_SHAPE}"\nDB_PASSWORD=${hex(10).slice(0, 40)}\nDEBUG=true\n`;
  const read = { hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: { file_path: '/x/.env' },
    tool_response: { type: 'text', file: { filePath: '/x/.env', content: file, numLines: 4, startLine: 1, totalLines: 4 } } };
  const { updatedToolOutput } = run(read).hookSpecificOutput;
  assert.equal(updatedToolOutput.file.content,
    'export PATH=/usr/bin\nexport ACME_API_KEY="[harness-hidden:ACME_API_KEY]"\nDB_PASSWORD=[harness-hidden:DB_PASSWORD]\nDEBUG=true\n');
  assert.equal(updatedToolOutput.file.totalLines, 4);
});

test('a known format needs no digit', () => {
  const letters = hex(11).replace(/\d/g, d => 'ghijkmnpqr'[d]).slice(0, 64);
  assert.ok(!JSON.stringify(run(bash(['sk', 'proj', letters].join('-')))).includes(letters));
});

test('a private key block goes', () => {
  const block = ['-----BEGIN', 'PRIVATE KEY-----'].join(' ') + `\n${hex(4)}\n` + ['-----END', 'PRIVATE KEY-----'].join(' ');
  assert.ok(!JSON.stringify(run(bash(block))).includes(hex(4)));
});

test('a secret is found wherever it stands in the result', () => {
  let deep = OPENROUTER;
  for (let i = 0; i < 1000; i++) deep = [deep];
  const places = [{ data: OPENROUTER }, { [OPENROUTER]: 1 }, `x${OPENROUTER}`, [{ type: 'text', text: OPENROUTER }], { deep }, { first: OPENROUTER, deep }, { [OPENROUTER]: 1, [`${OPENROUTER}x`]: 2 }];
  for (const [i, place] of places.entries()) for (const args of [[], ['--codex']]) {
    const out = run({ hook_event_name: 'PostToolUse', tool_name: 'mcp__a__b', tool_input: {}, tool_response: place }, { args });
    assert.ok(out && !JSON.stringify(out).includes(OPENROUTER), `place ${i} ${args}`);
  }
  const named = run(bash(UNKNOWN_SHAPE), { env: { [`TOKEN_${OPENROUTER}`]: UNKNOWN_SHAPE } });
  assert.ok(named && !JSON.stringify(named).includes(OPENROUTER), 'the label itself holds no secret');
});

test('nested results keep their shape, and two secrets keep two names', () => {
  let deep = [OPENROUTER, 'x'];
  for (let i = 0; i < 150; i++) deep = [deep];
  let out = run({ ...bash(''), tool_response: { first: OPENROUTER, deep } }).hookSpecificOutput.updatedToolOutput.deep;
  for (let i = 0; i < 150; i++) out = out[0];
  assert.deepEqual(out, ['[harness-hidden:api-key]', 'x']);
  const keys = run({ ...bash(''), tool_response: { [OPENROUTER]: 1, [`${OPENROUTER}x`]: 2 } }).hookSpecificOutput.updatedToolOutput;
  assert.deepEqual(Object.values(keys), [1, 2]);
});

test('the whole value goes, with its punctuation', () => {
  const [a, b] = [hex(8).slice(0, 20), hex(9).slice(0, 20)];
  for (const line of [`DB_PASSWORD=${a.slice(0, 10)}!${b.slice(0, 10)}`, `DB_PASSWORD=${a}!${b}`, `DB_PASSWORD="${a} $${b}"`,
    `DB_PASSWORD='${a}"${b}'`, `{"DB_PASSWORD":"${a}#${b}"}`, `APP_PAT=${a}`, `API_KEY=${a}$abc`, `API_KEY=${a}sample`, `DB_PASSWORD="${a}\\${b}"`, `MY_TOKEN=${a.slice(0, 15)}`]) { // portability-lint: allow shell text, not a path
    const out = JSON.stringify(run(bash(line)));
    assert.ok(out !== 'null' && !out.includes(a.slice(0, 10)) && !out.includes(b.slice(0, 10)), line.replace(/[0-9a-f]{8,}/g, 'H'));
  }
  for (const value of [`${a} a`, `/${a}`, `https://user:${a}@host.example/x`]) {
    assert.ok(!JSON.stringify(run(bash(`got ${value}`), { env: { SOME_API_KEY: value } })).includes(a), 'a value of the environment, whatever it looks like');
  }
  const env = { MY_TOKEN: 'k3v9x2m7q1z', OTHER_TOKEN: 'correcthorsebatterystaple', DB_PASSWORD: 'aab1aab1' };
  assert.ok(!/k3v9x2m7q1z|correcthorse|aab1aab1/.test(JSON.stringify(run(bash('aab1aab1 a k3v9x2m7q1z b correcthorsebatterystaple c'), { env }))));
});

test('ordinary output is left alone', () => {
  const ordinary = [
    'const key = process.env.OPENAI_API_KEY;', 'OPENAI_API_KEY=$OPENAI_API_KEY', 'API_KEY=<your-api-key-goes-here>',
    'API_KEY=your-api-key-goes-here', `commit ${hex(5).slice(0, 40)}`, `"integrity": "sha512-${Buffer.from(hex(6)).toString('base64')}"`,
    `key: node-cache-macOS-arm64-npm-${hex(7).slice(0, 64)}`, 'ghp_abcdefghijklmnopqrstuvwxyz0123456789', 'ghp_' + 'x'.repeat(36),
    'API_KEY=example-token-1234567890', `const header = '${['-----BEGIN', 'PRIVATE KEY-----'].join(' ')}';`, 'return true;', 'task-implement-the-second-part-of-plan-2026',
    ROOT, 'npm_config_user_agent_and_more_words', 'max_tokens=200000', 'TOKEN=2026-12-25T10:30:00Z', 'TOKEN_LIMIT=2026-12-25T10:30:00Z', 'ACCESS_TOKEN_EXPIRES=2026-12-25T10:30:00Z', 'GITHUB_TOKEN=${{ secrets.GITHUB_TOKEN }}',
  ].join('\n');
  assert.equal(run(bash(ordinary), { env: { SSH_KEY_PATH: '/Users/someone/.ssh/id_ed25519', SIGNING_KEY: ROOT, TOKEN_LIMIT: '200000' } }), null);
  assert.equal(run({ hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: {},
    tool_response: { type: 'image', file: { base64: OPENROUTER, content: OPENROUTER, type: 'image/png' } } }), null, 'an image is never rewritten');
});

test('an image from a command is left alone', () => {
  assert.equal(run({ ...bash(''), tool_response: { stdout: OPENROUTER, stderr: '', interrupted: false, isImage: true } }), null);
});

test('a failed command cannot be rewritten on Claude Code, so the model is told', () => {
  const out = run({ hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: {}, error: `Exit code 1\n${OPENROUTER}` });
  assert.equal(out.hookSpecificOutput.hookEventName, 'PostToolUseFailure');
  assert.match(out.hookSpecificOutput.additionalContext, /shown/);
  assert.ok(!JSON.stringify(out).includes(OPENROUTER));
});

test('Codex gets the cleaned result in place of the original', () => {
  for (const response of [`a ${OPENROUTER} b`, { output: `a ${OPENROUTER} b`, exit_code: 0 }]) {
    const out = run({ ...bash(''), tool_response: response }, { args: ['--codex'] });
    assert.equal(out.decision, 'block');
    assert.match(out.reason, /a \[harness-hidden:[\w-]+\] b/);
    assert.ok(!JSON.stringify(out).includes(OPENROUTER));
  }
  assert.equal(run({ ...bash(''), tool_response: 'all good' }, { args: ['--codex'] }), null);
});

test('a placeholder is never written over the real value', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'secret-mask-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, '.env');
  fs.writeFileSync(file, `A_TOKEN=${UNKNOWN_SHAPE}\n`);
  const write = content => run({ hook_event_name: 'PreToolUse', tool_name: 'Write', cwd: dir, tool_input: { file_path: file, content } });
  assert.equal(write('A_TOKEN=[harness-hidden:A_TOKEN]\nB=1\n').hookSpecificOutput.permissionDecision, 'deny');
  assert.equal(write('B=1\n'), null);
  assert.equal(write('A_TOKEN=[harness-hidden:github-token]\n').hookSpecificOutput.permissionDecision, 'deny', 'a partial read can give another name');
  const edit = (old_string, new_string) => run({ hook_event_name: 'PreToolUse', tool_name: 'Edit', cwd: dir, tool_input: { file_path: file, old_string, new_string } });
  assert.equal(edit(`A_TOKEN=${UNKNOWN_SHAPE}`, 'A_TOKEN=[harness-hidden:A_TOKEN]').hookSpecificOutput.permissionDecision, 'deny');
  assert.equal(edit('A_TOKEN=', '# shown as [harness-hidden:A_TOKEN]\nA_TOKEN='), null, 'the value stays, so the text is fine');
  fs.writeFileSync(file, `# A_TOKEN=[harness-hidden:A_TOKEN]\nA_TOKEN=${UNKNOWN_SHAPE}\n`);
  assert.equal(write('A_TOKEN=[harness-hidden:A_TOKEN]\n').hookSpecificOutput.permissionDecision, 'deny', 'a comment with the placeholder does not open the file');
  fs.writeFileSync(file, 'intro\n');
  assert.equal(write('intro\ntext about [harness-hidden:NAME]\n'), null, 'a file without a secret may talk about the placeholder');
});

test('broken, empty and very large input stays silent and fast', () => {
  for (const input of ['', '{', 'null', '[]', '{"hook_event_name":"PostToolUse"}']) assert.equal(run(input), null);
  const started = Date.now();
  assert.equal(run(bash('API_KEY=a-'.repeat(400000))), null);
  assert.ok(Date.now() - started < 5000);
});

test('it is registered for every tool, on both hosts', () => {
  const claude = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks', 'hooks.json'), 'utf8')).hooks;
  const codex = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins', 'harness-everything', 'hooks', 'hooks.json'), 'utf8')).hooks;
  const matchers = (hooks, event) => (hooks[event] || []).filter(g => g.hooks.some(h => h.command.includes('secret-mask.js'))).map(g => g.matcher);
  // No matcher means every tool: a list of names always misses one.
  assert.deepEqual(matchers(claude, 'PostToolUse'), [undefined]);
  assert.deepEqual(matchers(claude, 'PostToolUseFailure'), [undefined]);
  assert.deepEqual(matchers(claude, 'PreToolUse'), ['Edit|Write|MultiEdit']);
  assert.deepEqual(matchers(codex, 'PostToolUse'), [undefined]);
});

test('a v2 hook event does not carry the environment', () => {
  const payload = { hook_event_name: 'SessionStart', session_id: 's', cwd: ROOT, source: 'startup' };
  for (const host of ['claude-code', 'codex']) {
    for (const event of require(`../v2/hooks/${host}.js`).events(payload)) assert.ok(!('env' in event), host);
  }
});

test('Codex refuses a patch that writes a placeholder into a file with a real secret', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-mask-patch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'sub'));
  fs.writeFileSync(path.join(dir, 'sub', 'conf.txt'), `API_TOKEN=${OPENROUTER}\nDEBUG=true\n`);
  fs.writeFileSync(path.join(dir, 'plain.md'), 'text\n');
  const patch = (head, ...lines) => ['*** Begin Patch', head, '@@', ...lines, '*** End Patch'].join('\n');
  const gate = (command, key = 'command') => spawnSync(process.execPath, [path.join(ROOT, 'hooks', 'scripts', 'codex-action-gate.js')], { encoding: 'utf8', cwd: dir,
    env: { ...process.env, HARNESS_STATE_HOME: path.join(dir, 'state') },
    input: JSON.stringify({ session_id: 'mask', hook_event_name: 'PreToolUse', tool_name: 'apply_patch', tool_input: { [key]: command }, cwd: dir }) });
  const hidden = '+API_TOKEN=[harness-hidden:API_TOKEN]';
  for (const head of ['*** Update File: sub/conf.txt', '*** Add File: sub/conf.txt']) {
    const r = gate(patch(head, ' DEBUG=true', hidden));
    assert.equal(r.status, 2, head);
    assert.match(r.stderr, /placeholder/);
    assert.ok(!r.stderr.includes(OPENROUTER));
  }
  assert.equal(gate(patch('*** Update File: sub/conf.txt', '-DEBUG=true', '+DEBUG=false')).status, 0, 'another line can be edited');
  assert.equal(gate(patch('*** Update File: plain.md', ' text', '+Harness shows [harness-hidden:NAME] here')).status, 0, 'a file without a secret');
  assert.equal(gate(`${patch('*** Update File: plain.md', ' text', '+a [harness-hidden:NAME]').replace('*** End Patch', '')}*** Update File: sub/conf.txt\n@@\n-DEBUG=true\n+DEBUG=false\n*** End Patch`).status, 0, 'each file for itself');
  assert.equal(gate(patch('*** Update File: plain.md\n*** Move to: sub/conf.txt', ' text', hidden)).status, 2, 'a file moved over the one with the secret');
  assert.equal(gate(patch('*** Update File: plain.md\n*** Move to: other.md', ' text', hidden)).status, 0, 'moved to a new file');
});

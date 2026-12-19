#!/usr/bin/env node
'use strict';

// Host project rules: every generated file parses in its host's format with the fields that host
// requires, the committed files equal the generator output, and --check catches drift and stale files.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const yaml = require('js-yaml');
const { expected, MARK } = require('../scripts/host-rules-sync');

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'host-rules-sync.js');
const want = expected();
const files = Object.keys(want);

function frontmatter(text, rel) {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
  assert.ok(m, `${rel}: frontmatter`);
  return yaml.load(m[1]);
}

// 1. Every role reaches all four hosts and every path rule reaches both hosts that support paths.
const roles = fs.readdirSync(path.join(ROOT, 'docs', 'roles')).filter((f) => f.endsWith('.md'));
const rules = fs.readdirSync(path.join(ROOT, 'docs', 'path-rules')).filter((f) => f.endsWith('.md'));
assert.equal(files.length, roles.length * 4 + rules.length * 2, 'output count = roles x 4 hosts + rules x 2 hosts');

// 2. Host-specific shapes.
for (const rel of files) {
  const text = want[rel];
  assert.ok(text.includes(MARK), `${rel}: generated marker`);
  if (rel.endsWith('.toml')) {
    // Codex subagent: name, description, developer_instructions.
    assert.match(text, /^name = "[a-z0-9-]+"$/m, `${rel}: name`);
    assert.match(text, /^description = ".+"$/m, `${rel}: description`);
    assert.match(text, /^developer_instructions = '''\n[\s\S]+'''\n$/m, `${rel}: developer_instructions`);
    continue;
  }
  const fm = frontmatter(text, rel);
  if (rel.startsWith('.claude/agents/')) {
    assert.ok(fm.name && fm.description, `${rel}: claude agent name + description`);
  } else if (rel.startsWith('.codex/')) {
    assert.fail(`${rel}: unexpected codex file`);
  } else if (rel.startsWith('.agents/agents/')) {
    assert.ok(fm.name && fm.description, `${rel}: agy name + description`);
    assert.ok(Array.isArray(fm.tools) && fm.tools.length, `${rel}: agy tools list (default is none)`);
    for (const t of fm.tools) assert.ok(['read_file', 'edit_file', 'write_file', 'run_command', 'send_message'].includes(t), `${rel}: documented agy tool ${t}`);
    assert.ok(fm.tools.includes('send_message'), `${rel}: agy subagent can reply to its parent`);
  } else if (rel.startsWith('.opencode/agents/')) {
    assert.equal(fm.mode, 'subagent', `${rel}: opencode mode`);
    assert.ok(fm.description, `${rel}: opencode description`);
  } else if (rel.startsWith('.claude/rules/')) {
    assert.ok(Array.isArray(fm.paths) && fm.paths.length, `${rel}: claude paths list`);
  } else if (rel.startsWith('.agents/rules/')) {
    assert.equal(fm.trigger, 'glob', `${rel}: agy trigger (camelCase or unknown values are dropped)`);
    assert.equal(typeof fm.globs, 'string', `${rel}: agy globs is a comma-separated string`);
  } else {
    assert.fail(`${rel}: unknown target`);
  }
}

// 3. Read-only roles stay read-only where the host lets a file say so.
for (const rel of files.filter((r) => /harness-(reviewer|advisor)\.md$/.test(r))) {
  const fm = frontmatter(want[rel], rel);
  if (rel.startsWith('.claude/')) assert.equal(fm.tools, 'Read, Grep, Glob, Bash', `${rel}: read-only claude tools`);
  if (rel.startsWith('.agents/')) assert.ok(!fm.tools.includes('edit_file') && !fm.tools.includes('write_file'), `${rel}: read-only agy tools`);
}

// 4. Committed files equal the generator output.
const check = spawnSync(process.execPath, [SCRIPT, '--check'], { cwd: ROOT, encoding: 'utf8' });
assert.equal(check.status, 0, `committed host rules drift:\n${check.stderr}`);

// 5. --check fails on drift and on a stale generated file (copy of the repo inputs in a temp root).
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'host rules '));
try {
  for (const dir of ['scripts', 'docs/roles', 'docs/path-rules']) fs.cpSync(path.join(ROOT, dir), path.join(temp, dir), { recursive: true });
  const run = (args) => spawnSync(process.execPath, [path.join(temp, 'scripts', 'host-rules-sync.js'), ...args], { cwd: temp, encoding: 'utf8' });
  assert.equal(run(['--check']).status, 1, 'missing outputs fail --check');
  assert.equal(run([]).status, 0, 'sync writes outputs');
  assert.equal(run(['--check']).status, 0, 'synced tree passes --check');
  fs.appendFileSync(path.join(temp, '.claude', 'agents', 'harness-worker.md'), 'hand edit\n');
  const drift = run(['--check']);
  assert.equal(drift.status, 1, 'hand edit fails --check');
  assert.match(drift.stderr, /drift: \.claude\/agents\/harness-worker\.md/);
  run([]);
  fs.rmSync(path.join(temp, 'docs', 'roles', 'advisor.md'));
  const old = run(['--check']);
  assert.equal(old.status, 1, 'removed source leaves stale outputs');
  assert.match(old.stderr, /stale: \.codex\/agents\/harness-advisor\.toml/);
  run([]);
  assert.ok(!fs.existsSync(path.join(temp, '.opencode', 'agents', 'harness-advisor.md')), 'sync removes stale outputs');
  fs.writeFileSync(path.join(temp, '.claude', 'agents', 'hand-written.md'), '---\nname: x\ndescription: y\n---\nmine\n');
  assert.equal(run(['--check']).status, 0, 'hand-written files without the marker are left alone');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

console.log(`PASS: host rules (${files.length} generated files, drift + stale controls)`);

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const script = path.join(root, 'skills/verification/security-review/scripts/audit-secrets.js');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-audit-secrets-'));
try {
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: dir }).status, 0);
  const put = (name, content) => {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };
  put('a.rs', 'password = "correcthorsebattery"\n');
  put('a.c', 'password = "correcthorsebattery"\n');
  put('a.sh', 'password = "correcthorsebattery"\n');
  put('a.yaml', 'password = "correcthorsebattery"\n');
  put('a.toml', 'password = "correcthorsebattery"\n');
  put('a.js', 'query = "SELECT x FROM y" + input\n');
  put('binary.dat', Buffer.from([0, 1, 2]));
  put('large.txt', 'x'.repeat(1024 * 1024 + 1));

  const run = () => spawnSync(process.execPath, [script], { cwd: dir, encoding: 'utf8' });
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  for (const name of ['a.rs', 'a.c', 'a.sh', 'a.yaml', 'a.toml', 'a.js']) assert.ok(result.stdout.includes(`${name}:1`), name);
  assert.match(result.stdout, /6 files read/);
  assert.match(result.stdout, /2 files skipped/);
  assert.match(result.stdout, /binary.*1/i);
  assert.match(result.stdout, /size.*1/i);
  assert.ok(result.stdout.includes('[Unescaped SQL Concatenation] a.js:1'));

  const empty = path.join(dir, 'empty');
  fs.mkdirSync(empty);
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: empty }).status, 0);
  const noFiles = spawnSync(process.execPath, [script], { cwd: empty, encoding: 'utf8' });
  assert.equal(noFiles.status, 0, noFiles.stderr);
  assert.match(noFiles.stdout, /No files read/);
  assert.doesNotMatch(noFiles.stdout, /No obvious hardcoded secrets/);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('PASS: audit-secrets scans text files and reports skipped files');

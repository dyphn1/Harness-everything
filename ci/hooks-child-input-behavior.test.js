#!/usr/bin/env node
'use strict';
// A child gets its whole input and the end of it, whatever the size (#392).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { spawnWithInput } = require('../hooks/scripts/lib/child-input');

const COUNT = "let n=0;process.stdin.on('data',c=>{n+=c.length}).on('end',()=>console.log(n))";
const own = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-child-input-'));
process.env.TMPDIR = own;
process.on('exit', () => fs.rmSync(own, { recursive: true, force: true }));

test('every byte and the end arrive, as text or bytes, and no copy stays', () => {
  for (const input of ['', 'small', 'é'.repeat(100000), Buffer.alloc(300000, 1)]) {
    const r = spawnWithInput(process.execPath, ['-e', COUNT], { input, encoding: 'utf8', timeout: 60000 });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(Number(r.stdout), Buffer.byteLength(input));
  }
  assert.deepEqual(fs.readdirSync(own), []);
});

test('options, output and a missing program behave as with spawnSync', () => {
  const input = 'x'.repeat(200000);
  const r = spawnWithInput(process.execPath, ['-e', "console.error(process.env.MARK);process.exitCode=3"], { input, encoding: 'utf8', env: { ...process.env, MARK: 'seen' }, timeout: 60000 });
  assert.equal(r.status, 3);
  assert.match(r.stderr, /seen/);
  assert.equal(spawnWithInput('no-such-program-here', [], { input }).error.code, 'ENOENT');
});

#!/usr/bin/env node
'use strict';
// The runner of the suites: one that hangs gets one more run, one that fails does not (#392).
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

function run(t, suites) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-runner-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  fs.cpSync(path.join(__dirname, 'lib'), path.join(dir, 'ci', 'lib'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'mechanism-test.js'), path.join(dir, 'ci', 'mechanism-test.js'));
  // Each suite notes its run and gets the number of it.
  for (const [name, body] of Object.entries(suites)) {
    fs.writeFileSync(path.join(dir, 'ci', `repo-${name}-behavior.test.js`), `const fs = require('fs'); const log = ${JSON.stringify(path.join(dir, name))}; fs.appendFileSync(log, 'x'); const run = fs.readFileSync(log, 'utf8').length;\n${body}\n`);
  }
  const env = { ...process.env, HARNESS_TEST_SUITE_LIMIT_MS: '3000' };
  delete env.GITHUB_ACTIONS; // no list of processes from here
  const r = spawnSync(process.execPath, [path.join(dir, 'ci', 'mechanism-test.js')], { encoding: 'utf8', env });
  return { status: r.status, text: r.stdout + r.stderr, runs: name => fs.readFileSync(path.join(dir, name), 'utf8').length };
}
const HANG = 'setInterval(() => {}, 1000);';

test('a suite that hangs once is run again, and the summary says so', t => {
  const r = run(t, { 'a-once': `if (run === 1) { ${HANG} }`, 'b-good': '' });
  assert.equal(r.status, 0, r.text);
  assert.equal(r.runs('a-once'), 2);
  assert.equal(r.runs('b-good'), 1);
  assert.match(r.text, /Hung once, see #392: repo-a-once-behavior\.test\.js/);
});

test('a suite that hangs twice or fails is a failure, and a failure is not repeated', t => {
  const r = run(t, { 'a-always': HANG, 'b-bad': 'process.exit(1);' });
  assert.equal(r.status, 1);
  assert.equal(r.runs('a-always'), 2);
  assert.equal(r.runs('b-bad'), 1);
  assert.match(r.text, /2 mechanism test suite\(s\) FAILED/);
});

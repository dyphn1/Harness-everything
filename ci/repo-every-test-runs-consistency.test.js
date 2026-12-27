'use strict';
// Six test files were in ci/ for weeks and nothing ran them, because the runner chose files by name.
// The runner now takes every file; the exceptions must really be started by the file they name.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const ELSEWHERE = JSON.parse(read('ci/lib/tests-run-elsewhere.json'));
const code = text => text.replace(/^\s*(?:\/\/|#).*$/gm, '');
const ci = code(read('.github/workflows/ci.yml'));

// Hosted CI starts self-regression.js through `npm test`, and npm scripts by their name.
function started(file, by) {
  if (by !== 'package.json') return code(read(by)).includes(file);
  return Object.entries(JSON.parse(read(by)).scripts).some(([name, command]) =>
    command.split(/\s+/).includes(`ci/${file}`) && new RegExp(`run: npm run ${name}\\s*$`, 'm').test(ci));
}

test('a test that hangs is stopped and named, and one that writes into the repository runs alone', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-runner-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const put = (file, text) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); };
  for (const file of ['ci/mechanism-test.js', 'ci/lib/isolated-test-process.js']) put(file, read(file));
  const log = JSON.stringify(path.join(dir, 'log'));
  const busy = name => `const fs = require('fs'); fs.appendFileSync(${log}, 'start ${name}\\n'); setTimeout(() => fs.appendFileSync(${log}, 'end ${name}\\n'), 700);`;
  put('ci/any-name.test.js', busy('a'));
  put('ci/b.test.js', busy('b'));
  put('ci/writer.test.js', busy('writer'));
  put('ci/hangs.test.js', 'setInterval(() => {}, 1000);');
  put('ci/lib/tests-run-alone.json', '["writer.test.js"]');
  const run = spawnSync(process.execPath, ['ci/mechanism-test.js'], { cwd: dir, encoding: 'utf8', env: { ...process.env, HARNESS_TEST_LIMIT_MS: '4000', HARNESS_TEST_JOBS: '3' } });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /Stopped after 4 seconds: hangs\.test\.js/);
  assert.match(run.stdout, /Discovered 4 /);
  assert.match(run.stdout, /1 mechanism|❌ {2}hangs/);
  assert.equal(run.stdout.match(/\[PASSED\]/g).length, 3);
  const steps = fs.readFileSync(path.join(dir, 'log'), 'utf8').trim().split('\n');
  assert.ok(steps.slice(0, 2).every(step => step.startsWith('start')), `two run side by side: ${steps}`);
  assert.deepEqual(steps.slice(-2), ['start writer', 'end writer']);
});

test('each test that the runner leaves out is started by the file it names', () => {
  for (const [file, by] of Object.entries(ELSEWHERE)) {
    assert.ok(fs.existsSync(path.join(ROOT, 'ci', file)), `${file} does not exist`);
    assert.ok(by === 'package.json' || by === '.github/workflows/ci.yml' || by.endsWith('self-regression.js') || Object.hasOwn(ELSEWHERE, path.basename(by)),
      `${by} is not run by CI itself`);
    assert.ok(started(file, by), `${file} is not started by ${by}`);
  }
  for (const file of JSON.parse(read('ci/lib/tests-run-alone.json'))) assert.ok(fs.existsSync(path.join(ROOT, 'ci', file)), `${file} does not exist`);
  assert.match(ci, /run: npm test$/m);
  assert.equal(started('action-gate-commands.test.js', 'package.json'), false, 'control: a file that nothing starts is noticed');
});

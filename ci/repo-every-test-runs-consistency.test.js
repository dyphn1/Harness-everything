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
const code = text => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*(?:\/\/|#).*$/gm, '');
const ci = code(read('.github/workflows/ci.yml'));

// A name in a text is not a start: the line has to run or load the file.
const START = /\b(?:runNode|require|spawnSync|spawn|execFileSync|node)\(|\brun: node /;
function started(file, by) {
  if (by !== 'package.json') return code(read(by)).split('\n').some(line => line.includes(file) && START.test(line));
  return Object.entries(JSON.parse(read(by)).scripts).some(([name, command]) =>
    command.split(/\s+/).includes(`ci/${file}`) && new RegExp(`run: npm run ${name}\\s*$`, 'm').test(ci));
}
// Follows the list up to a file that hosted CI starts itself: npm test runs self-regression.js.
function reached(file, list = ELSEWHERE, seen = new Set()) {
  const by = list[file];
  if (!by || seen.has(file) || !started(file, by)) return false;
  return ['package.json', '.github/workflows/ci.yml'].includes(by) || by.endsWith('self-regression.js') || reached(path.basename(by), list, seen.add(file));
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
  const late = path.join(dir, 'late');
  put('ci/hangs.test.js', `require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(`setTimeout(() => require('fs').writeFileSync(${JSON.stringify(late)}, ''), 6000)`)}], { stdio: 'ignore' }); setInterval(() => {}, 1000);`);
  // Ends well itself, but a child holds its output open past the limit. On Windows a child ends with its parent.
  const windows = process.platform === 'win32';
  put('ci/leaves.test.js', windows ? '' : "require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 8000)'], { stdio: 'inherit' }).unref();");
  // Ends well and at once, and leaves a silent child.
  const quiet = path.join(dir, 'quiet');
  put('ci/silent.test.js', `require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(`setTimeout(() => require('fs').writeFileSync(${JSON.stringify(quiet)}, ''), 3000)`)}], { stdio: 'ignore' }).unref();`);
  put('ci/lib/tests-run-alone.json', '["writer.test.js"]');
  const run = spawnSync(process.execPath, ['ci/mechanism-test.js'], { cwd: dir, encoding: 'utf8', env: { ...process.env, HARNESS_TEST_LIMIT_MS: '4000', HARNESS_TEST_JOBS: '3' } });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /Stopped after 4 seconds: hangs\.test\.js/);
  if (!windows) assert.match(run.stderr, /Stopped after 4 seconds: leaves\.test\.js/);
  assert.match(run.stdout, /Discovered 6 /);
  assert.equal(run.stdout.match(/\[FAILED\]/g).length, windows ? 1 : 2);
  assert.equal(run.stdout.match(/\[PASSED\]/g).length, windows ? 5 : 4);
  const steps = fs.readFileSync(path.join(dir, 'log'), 'utf8').trim().split('\n');
  assert.ok(steps.slice(0, 2).every(step => step.startsWith('start')), `two run side by side: ${steps}`);
  assert.deepEqual(steps.slice(-2), ['start writer', 'end writer']);
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2500);
  assert.ok(!fs.existsSync(late), 'a child of the stopped test does not go on');
  assert.ok(!fs.existsSync(quiet), 'nor one that a finished test left');
});

test('each test that the runner leaves out is started somewhere else', () => {
  assert.match(ci, /run: npm test$/m);
  for (const file of Object.keys(ELSEWHERE)) assert.ok(fs.existsSync(path.join(ROOT, 'ci', file)) && reached(file), `${file} is not started by ${ELSEWHERE[file]}`);
  for (const file of JSON.parse(read('ci/lib/tests-run-alone.json'))) assert.ok(fs.existsSync(path.join(ROOT, 'ci', file)), `${file} does not exist`);
  assert.equal(started('action-gate-commands.test.js', 'package.json'), false, 'control: nothing starts it');
  assert.equal(reached('repository-contract.test.js', { 'repository-contract.test.js': 'ci/mechanism-test.js' }), false, 'control: named in no command');
  assert.equal(reached('usage-console-shell.test.js', { 'usage-console-shell.test.js': 'ci/usage-console.test.js' }), false, 'control: its starter is not run by CI');
});

test('no test hides behind another kind of name', () => {
  const files = fs.readdirSync(path.join(ROOT, 'ci'));
  const starters = files.filter(file => /\.test\.m?js$/.test(file)).map(file => code(read(`ci/${file}`)));
  const odd = files.filter(file => /^test[-_].*\.[cm]?js$|[-_.]test\.(?:cjs|py|sh)$|[-_]test\.js$/.test(file) && !['test-helper.js', 'mechanism-test.js'].includes(file));
  assert.ok(odd.length >= 10, 'control: the tests in Python are found');
  for (const file of odd) assert.ok(starters.some(text => text.includes(file)), `${file} is started by no test; name it *.test.js or start it from one`);
});

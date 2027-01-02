'use strict';
// A perf-change step loads the perf loop from the package, and perf-compare.js, not the agent, says what is a gain.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const SCRIPTS = path.join(ROOT, 'skills', 'workflow', 'harness-everything', 'scripts');
const { compare } = require(path.join(SCRIPTS, 'perf-compare.js'));

function folder(t) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'perf-change-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return dir;
}

test('the step brings its loop, and verification stays a step of its own', t => {
  const base = folder(t), workspace = path.join(base, 'repo');
  fs.mkdirSync(workspace);
  const env = { ...process.env, HOME: base, USERPROFILE: base, HARNESS_STATE_HOME: path.join(base, 'state') };
  for (const key of ['CLAUDE_PLUGIN_ROOT', 'PLUGIN_ROOT', 'HARNESS_ROLE', 'HARNESS_WORKSPACE_ROOT']) delete env[key];
  const node = (file, args, input) => spawnSync(process.execPath, [file, ...args], { cwd: workspace, env, encoding: 'utf8', input });
  const routed = node(path.join(SCRIPTS, 'prompt-route.js'), [], JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 's', cwd: workspace, prompt: 'optimize the slow export' }));
  assert.match(routed.stdout, /perf-change/, 'the router names the step type');
  const control = (...args) => node(path.join(ROOT, 'hooks', 'scripts', 'workflow-control.js'), args);
  const plan = control('plan', '--session-id', 's', '--strategy', 'solo-iterate', '--evidence', 'hot path',
    '--requirement', 'req-1 :: perf-change :: Make the export faster :: measured gain and same output', '--requirement', 'req-verify :: verification :: Check it :: tests pass');
  assert.equal(plan.status, 0, plan.stderr + plan.stdout);
  const started = control('start', '--session-id', 's');
  assert.equal(started.status, 0, started.stderr + started.stdout);
  assert.match(started.stdout, /perf-iterate/);
  assert.doesNotMatch(started.stdout, /change-verify/, 'the binding of the next step stays hidden');
});

test('the binding is found in the package and nowhere else', () => {
  const { resolveBinding } = require('../hooks/scripts/lib/binding-resolver');
  const found = resolveBinding({ id: 'perf-iterate' }, os.tmpdir());
  assert.equal(found.availability, 'available');
  assert.equal(path.basename(found.file), 'perf-iterate.md');
  assert.equal(resolveBinding({ id: 'perf-iterate', owner: 'other' }, os.tmpdir()).availability, 'missing');
});

const noisy = (center, n = 20) => Array.from({ length: n }, (_, i) => center + ((i * 7) % 11) - 5);

test('the verdict follows the numbers', () => {
  assert.equal(compare(noisy(100), noisy(80)).verdict, 'gain');
  assert.equal(compare(noisy(80), noisy(100)).verdict, 'worse');
  assert.equal(compare(noisy(100), [...noisy(100)].reverse()).verdict, 'no-gain', 'noise alone is no gain');
  // One lucky run does not carry the others.
  assert.equal(compare(noisy(100), noisy(100).map((v, i) => i === 3 ? 1 : v)).verdict, 'no-gain');
});

test('the command line measures in turns, logs, and tells a failure from a result', t => {
  const dir = folder(t), log = path.join(dir, 'log.jsonl'), order = path.join(dir, 'order.txt');
  const script = path.join(dir, 'job.js');
  fs.writeFileSync(script, `require('fs').appendFileSync(${JSON.stringify(order)}, process.argv[2]); console.log('text'); console.log(process.argv[3]);`);
  const job = (side, value) => `"${process.execPath}" "${script}" ${side} ${value}`;
  const run = (...args) => spawnSync(process.execPath, [path.join(SCRIPTS, 'perf-compare.js'), ...args], { encoding: 'utf8' });
  const gain = run('--name', 'x', '--before', job('a', 50), '--after', job('b', 40), '-n', '6', '--metric', 'stdout', '--log', log);
  assert.equal(gain.status, 0, gain.stderr);
  assert.equal(fs.readFileSync(order, 'utf8'), 'ab' + 'abba'.repeat(3), 'one warm-up, then in turns');
  const [entry] = fs.readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual([entry.verdict, entry.before.median, entry.after.median, entry.runs[1].length], ['gain', 50, 40, 6]);
  assert.equal(run('--name', 'x', '--before', job('a', 40), '--after', job('b', 40), '-n', '5', '--metric', 'stdout').status, 1);
  const same = run('--name', 'noise', '--before', job('a', 40), '-n', '5', '--metric', 'stdout');
  assert.equal(same.status, 0, same.stderr);
  assert.match(same.stdout, /the same version twice: with n=5, a change below about 0\.0/);
  const broken = run('--name', 'x', '--before', job('a', 40), '--after', `"${process.execPath}" -e "process.exit(4)"`, '-n', '5', '--log', log);
  assert.equal(broken.status, 2);
  assert.match(broken.stderr, /exit code 4/);
  assert.equal(fs.readFileSync(log, 'utf8').trim().split('\n').length, 1, 'a failed run is no entry');
  assert.equal(run('--name', 'x', '--before', job('a', 1), '--after', job('b', 1), '-n', '2').status, 2);
});

'use strict';
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const path = require('node:path');
const { test } = require('node:test');
const { look, parse, wait } = require('../scripts/pr-wait');
const { find, programName } = require('../scripts/process-list');
const CLI = path.resolve(__dirname, '..', 'bin', 'cli.js');

const HEAD = 'a'.repeat(40);
const ok = { id: 1, name: 'CI', status: 'completed', conclusion: 'success', run_attempt: 1, html_url: 'u1' };
const bad = { ...ok, id: 2, conclusion: 'failure', html_url: 'u2' };
// Field values from run 51824888470, attempt 1 (2026-12-25): three jobs never got a macOS runner.
const lost = { name: 'consistency (macos-latest)', status: 'completed', conclusion: 'cancelled', steps: [], runner_id: 0, html_url: 'j1' };
const gate = { name: 'self-regression-gate', status: 'completed', conclusion: 'failure', steps: [1, 2, 3], html_url: 'j2' };
const broken = { name: 'self-regression (windows-latest)', status: 'completed', conclusion: 'failure', steps: [1], html_url: 'j3' };

function github({ view = {}, runs = [ok], jobs = {} }) {
  const calls = [];
  const run = args => {
    calls.push(args.join(' '));
    if (args[0] === 'pr') return JSON.stringify({ headRefOid: HEAD, mergeable: 'MERGEABLE', state: 'OPEN', url: 'https://github.com/o/r/pull/7', ...view });
    if (args[0] === 'run') return '';
    const id = /runs\/(\d+)\/jobs/.exec(args[1]);
    return JSON.stringify(id ? { jobs: jobs[id[1]] || [] } : { workflow_runs: typeof runs === 'function' ? runs() : runs });
  };
  return { run, calls };
}
const go = async (fake, options = {}) => {
  const lines = [];
  let clock = 0;
  const code = await wait({ pr: '7', minutes: 10, interval: 60, ...options },
    { run: fake.run, log: line => lines.push(line), sleep: async ms => { clock += ms; }, now: () => clock });
  return { code, text: lines.join('\n') };
};

test('green, on the current head commit', async () => {
  const fake = github({});
  assert.equal((await go(fake)).code, 0);
  assert.ok(fake.calls.some(c => c.includes(`head_sha=${HEAD}`)));
});

test('a workflow that registers late is not missed', async () => {
  let n = 0;
  const fake = github({ runs: () => (n++ ? [ok, bad] : [ok]), jobs: { 2: [broken] } });
  assert.equal((await go(fake)).code, 1);
});

test('a real failure ends the wait and names the job, also beside a job without a runner', async () => {
  const { code, text } = await go(github({ runs: [bad], jobs: { 2: [lost, broken, gate] } }));
  assert.equal(code, 1);
  assert.match(text, /self-regression \(windows-latest\): failure j3/);
});

test('jobs without a runner start again, then it is green', async () => {
  let rerun = false;
  const fake = github({ runs: () => (rerun ? [ok] : [{ ...bad }]), jobs: { 2: [lost, gate] } });
  const run = args => { if (args[0] === 'run') rerun = true; return fake.run(args); };
  assert.equal((await go({ run })).code, 0);
  assert.ok(fake.calls.includes('run rerun 2 --repo o/r --failed'));
  assert.equal((await go(github({ runs: [{ ...bad, run_attempt: 9 }], jobs: { 2: [lost] } }))).code, 2, 'it gives up in the end');
});

test('a failed gate alone is a failure', () => {
  assert.equal(look({ pr: '7' }, github({ runs: [bad], jobs: { 2: [gate] } }).run).state, 'failed');
});

test('a conflict, a closed pull request, no checks and a gh error each end the wait', async () => {
  assert.equal((await go(github({ view: { mergeable: 'CONFLICTING' } }))).code, 2);
  assert.equal((await go(github({ view: { state: 'MERGED' } }))).code, 2);
  assert.equal((await go(github({ runs: [] }))).code, 3);
  assert.equal((await go({ run: () => { throw new Error('no network'); } })).code, 2);
});

test('arguments', () => {
  assert.deepEqual(parse(['7', '--repo', 'o/r', '--minutes', '5']), { pr: '7', repo: 'o/r', minutes: 5, interval: 60 });
  for (const wrong of [[], ['--repo', 'o/r'], ['7', '--repo', 'o'], ['7', '--other']]) assert.equal(parse(wrong), null);
});

test('the process list leaves out itself, its parents and every command line', () => {
  const rows = [
    { pid: 10, ppid: 1, age: '1:00', command: '/bin/zsh -c harness ps worker' },
    { pid: 11, ppid: 10, age: '0:01', command: 'node process-list.js worker' },
    { pid: 20, ppid: 1, age: '5:00', command: '/opt/bin/codex exec Worker --api-key hunter2' },
    { pid: 21, ppid: 1, age: '5:00', command: 'API_KEY=hunter2 worker' },
  ];
  assert.deepEqual(find(rows, 'worker', 11), [{ pid: 20, age: '5:00', name: 'codex' }, { pid: 21, age: '5:00', name: '(other)' }]);
  assert.equal(programName('"C:\\Program Files\\nodejs\\node.exe" x'), 'node.exe');
});

test('the published command finds a real process and shows no argument', async t => {
  const mark = `fixed-command-${process.pid}`;
  const child = spawn(process.execPath, ['-e', 'console.log(1);setTimeout(() => {}, 60000)', mark, 'sample-argument'], { stdio: ['ignore', 'pipe', 'ignore'] });
  t.after(() => child.kill('SIGKILL'));
  await new Promise(resolve => child.stdout.once('data', resolve));
  const r = spawnSync(process.execPath, [CLI, 'ps', mark], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, new RegExp(`^${child.pid}\\t\\S+\\tnode(?:\\.exe)?$`, 'm'));
  assert.ok(!/sample-argument|fixed-command/.test(r.stdout));
  assert.equal(spawnSync(process.execPath, [CLI, 'ps', `${mark}-nobody`], { encoding: 'utf8' }).status, 1);
  assert.equal(spawnSync(process.execPath, [CLI, 'pr-wait'], { encoding: 'utf8' }).status, 2);
});

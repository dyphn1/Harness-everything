'use strict';
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const path = require('node:path');
const { test } = require('node:test');
const { look, parse, wait } = require('../scripts/pr-wait');
const { find } = require('../scripts/process-list');
const CLI = path.resolve(__dirname, '..', 'bin', 'cli.js');

const HEAD = 'a'.repeat(40);
// Field names and values as gh returned them for pull request 762 and run 51824888470 (2026-12-25), where
// three jobs never got a macOS runner and the gate job reported their loss 20 minutes later.
const check = (name, conclusion, id, startedAt = '2026-12-25T17:52:33Z', completedAt = '2026-12-25T18:07:54Z') => ({ __typename: 'CheckRun', name,
  status: conclusion ? 'COMPLETED' : 'IN_PROGRESS', conclusion: conclusion || '', startedAt, completedAt, workflowName: 'CI',
  detailsUrl: `https://github.com/o/r/actions/runs/2/job/${id}` });
const ok = check('build', 'SUCCESS', 1);
const lost = check('consistency (macos-latest)', 'CANCELLED', 90);
const gate = check('self-regression-gate', 'FAILURE', 3, '2026-12-25T18:28:10Z', '2026-12-25T18:28:13Z');
const broken = check('self-regression (windows-latest)', 'FAILURE', 4);

function github({ view = {}, checks = [ok], attempt = 1, rerun = () => '' }) {
  const calls = [];
  const run = args => {
    calls.push(args.join(' '));
    if (args[0] === 'pr') return JSON.stringify({ headRefOid: HEAD, mergeable: 'MERGEABLE', state: 'OPEN', url: 'https://github.com/o/r/pull/7',
      statusCheckRollup: typeof checks === 'function' ? checks() : checks, ...(typeof view === 'function' ? view() : view) });
    if (args[0] === 'run') return rerun();
    if (/\/jobs\/90$/.test(args[1])) return JSON.stringify({ steps: [], runner_id: 0 });
    return JSON.stringify(/\/jobs\//.test(args[1]) ? { steps: [1] } : { run_attempt: attempt });
  };
  return { run, calls, reruns: () => calls.filter(c => c.startsWith('run rerun')).length };
}
const go = async (fake, options = {}) => {
  const lines = [];
  let clock = 0;
  const code = await wait({ pr: '7', minutes: 10, interval: 60, ...options },
    { run: fake.run, log: line => lines.push(line), sleep: async ms => { clock += ms; }, now: () => clock });
  return { code, text: lines.join('\n'), clock };
};

test('a check that a person has to pass can be left out, and the result says so', async () => {
  const human = check('doc-governance', 'FAILURE', 8);
  assert.equal((await go(github({ checks: [ok, human] }))).code, 1);
  const without = await go(github({ checks: [ok, human] }), { except: ['doc-governance'] });
  assert.equal(without.code, 0);
  assert.match(without.text, /not looked at: doc-governance/);
  assert.deepEqual(parse(['7', '--except', 'a', '--except', 'b']).except, ['a', 'b']);
  assert.equal((await go(github({ checks: [human] }), { except: ['doc-governance'] })).code, 0, 'no other check is left');
  const other = { ...human, workflowName: 'Other' };
  const unclear = await go(github({ checks: [human, other] }), { except: ['doc-governance'] });
  assert.equal(unclear.code, 2);
  assert.match(unclear.text, /more than one check/);
  for (const name of ['doc-governance', 'CI / doc-governance']) assert.equal((await go(github({ checks: [ok, human, check('doc-governance', '', 9)] }), { except: [name] })).code, 2, 'two jobs of one workflow');
  assert.equal((await go(github({ checks: [human, other] }), { except: ['CI / doc-governance'] })).code, 1);
});

// Pull request 770, 2026-12-27: the U5 label started doc-governance again, and the failure before it stayed in the list.
test('only the newest run of a check counts, with all its jobs', async () => {
  const job = (run, conclusion, workflowName = 'CI') => ({ ...check('doc-governance', conclusion, run), workflowName, detailsUrl: `https://github.com/o/r/actions/runs/${run}/job/${run}1` });
  const code = async (...checks) => (await go(github({ checks: [ok, ...checks] }))).code;
  assert.equal(await code(job(41, 'FAILURE'), job(42, 'SUCCESS')), 0);
  assert.equal(await code(job(42, 'SUCCESS'), job(41, 'FAILURE')), 0);
  assert.equal(await code(job(41, 'SUCCESS'), job(42, 'FAILURE')), 1);
  assert.equal(await code(job(42, 'FAILURE'), job(42, 'SUCCESS')), 1, 'two jobs of one run can share a name');
  assert.equal(await code(job(41, 'FAILURE', 'Other'), job(42, 'SUCCESS')), 1, 'the same name in another workflow is another check');
  const app = conclusion => ({ ...check('build', conclusion, 5), workflowName: '', detailsUrl: 'https://ci.example/5' });
  assert.equal(await code(app('FAILURE'), app('SUCCESS')), 1, 'two apps can use one name');
  assert.equal(look({ pr: '7' }, github({ checks: [job(41, 'FAILURE'), job(42, '')] }).run).state, 'waiting');
});

test('green only when every check passed, also those of other apps', async () => {
  const status = state => ({ __typename: 'StatusContext', context: 'other/ci', state, targetUrl: 'https://ci.example/1' });
  assert.equal((await go(github({ checks: [ok, check('docs', 'SKIPPED', 5), status('SUCCESS')] }))).code, 0);
  assert.equal((await go(github({ checks: [ok, status('ERROR')] }))).code, 1);
  assert.equal((await go(github({ checks: [ok, status('PENDING')] }))).code, 3);
  assert.equal((await go(github({ checks: [ok, check('odd', 'STALE', 6)] }))).code, 1, 'a result it does not know is not green');
});

test('a workflow that registers late is not missed, and a new commit starts over', async () => {
  let n = 0;
  assert.equal((await go(github({ checks: () => (n++ ? [ok, broken] : [ok]) }))).code, 1);
  let looks = 0;
  const pushed = await go(github({ view: () => ({ headRefOid: (looks++ ? 'b' : 'a').repeat(40) }) }));
  assert.deepEqual([pushed.code, looks], [0, 3], 'green counts when the same commit was green twice');
});

test('a real failure ends the wait and starts nothing again', async () => {
  for (const checks of [[lost, broken, gate], [gate], [ok, lost, check('deploy-gate', 'FAILURE', 7)], [check('stopped', 'CANCELLED', 8)]]) {
    const fake = github({ checks });
    assert.equal((await go(fake)).code, 1);
    assert.equal(fake.reruns(), 0);
  }
  assert.match((await go(github({ checks: [broken] }))).text, /self-regression \(windows-latest\): failure https:/);
});

test('jobs without a runner start again, then it is green', async () => {
  let again = false;
  const fake = github({ checks: () => (again ? [ok] : [ok, lost, gate]), rerun: () => { again = true; return ''; } });
  assert.equal((await go(fake)).code, 0);
  assert.ok(fake.calls.includes('run rerun 2 --repo o/r --failed'));
  const tired = github({ checks: [lost], attempt: 9 });
  assert.equal((await go(tired)).code, 2, 'it gives up in the end');
  assert.equal(tired.reruns(), 0);
  const refused = github({ checks: [lost], rerun: () => { throw new Error('no'); } });
  assert.equal((await go(refused)).code, 2);
  assert.equal(refused.reruns(), 3);
});

test('a conflict, a closed pull request, no checks and gh errors each end the wait', async () => {
  assert.equal((await go(github({ view: { mergeable: 'CONFLICTING' } }))).code, 2);
  assert.equal((await go(github({ view: { state: 'MERGED' } }))).code, 2);
  assert.equal((await go({ run: () => { throw new Error('no network'); } })).code, 2);
  const none = await go(github({ checks: [] }), { minutes: 1.5 });
  assert.equal(none.code, 3);
  assert.equal(none.clock, 90000, 'it stops at the limit, not one interval later');
});

test('arguments', () => {
  assert.equal(parse(['7', '--minutes', 'Infinity']), null);
  assert.deepEqual(parse(['7', '--repo', 'o/r', '--minutes', '5']), { pr: '7', repo: 'o/r', minutes: 5, interval: 60 });
  for (const wrong of [[], ['--repo', 'o/r'], ['7', '--repo', 'o'], ['7', '--other']]) assert.equal(parse(wrong), null);
});

test('the process list leaves out itself, its parents and every command line', () => {
  const row = (pid, ppid, name, command) => ({ pid, ppid, age: '1:00', name, command });
  const rows = [row(10, 1, 'zsh', '/bin/zsh -c harness ps worker'), row(11, 10, 'node', 'node process-list.js worker'),
    row(20, 1, 'codex', '/opt/My App/codex exec Worker --api-key hunter2'), row(21, 1, 'sh', 'other')];
  assert.deepEqual(find(rows, 'worker', 11), [{ pid: 20, age: '1:00', name: 'codex' }]);
});

test('the published command finds a real process and shows no argument', async t => {
  const mark = `fixed-command-${process.pid}`;
  const child = spawn(process.execPath, ['-e', 'console.log(1);setTimeout(() => {}, 60000)', mark, 'sample-argument'], { stdio: ['ignore', 'pipe', 'ignore'] });
  t.after(() => child.kill('SIGKILL'));
  await new Promise(resolve => child.stdout.once('data', resolve));
  const r = spawnSync(process.execPath, [CLI, 'ps', mark], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, new RegExp(`^${child.pid}\\t\\S+\\tnode`, 'm'));
  assert.ok(!/sample-argument|fixed-command/.test(r.stdout));
  assert.equal(spawnSync(process.execPath, [CLI, 'ps', `${mark}-nobody`], { encoding: 'utf8' }).status, 1);
  assert.equal(spawnSync(process.execPath, [CLI, 'pr-wait'], { encoding: 'utf8' }).status, 2);
});

test('wait ends with the process or the file, and says when time is up', async () => {
  const { spawn } = require('node:child_process');
  const fs = require('node:fs');
  const os = require('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-wait-'));
  const file = path.join(dir, 'done.txt');
  const cli = args => new Promise(resolve => {
    const child = spawn(process.execPath, [CLI, 'wait', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { text += chunk; });
    child.on('close', code => resolve({ code, text }));
  });
  try {
    const job = spawn(process.execPath, ['-e', `setTimeout(() => require('node:fs').writeFileSync(${JSON.stringify(file)}, 'exit 0'), 300)`]);
    const [byPid, byFile] = await Promise.all([cli(['--pid', String(job.pid)]), cli(['--file', file, '--contains', 'exit 0'])]);
    assert.equal(byPid.code, 0, byPid.text);
    assert.equal(byFile.code, 0, byFile.text);
    const late = await cli(['--file', path.join(dir, 'never'), '--minutes', '0.005']);
    assert.equal(late.code, 3);
    assert.match(late.text, /Time is up/);
    for (const args of [[], ['--pid', 'x'], ['--pid', '1', '--file', 'a']]) assert.equal((await cli(args)).code, 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

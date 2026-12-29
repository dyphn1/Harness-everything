'use strict';

// Multi-writer serialized append regression matrix for shared System One history (#459).
// Verifies cross-process serialization, duplicate rejection, stale-lock recovery,
// bounded lock timeout, and single-writer/resume stability.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { clearPredictorEnv, withoutPredictor } = require('./lib/isolated-test-process');
clearPredictorEnv();

const ROOT = path.resolve(__dirname, '..');
const CURVES_CLI = path.join(ROOT, 'scripts', 'predictor-curves-build.js');
const COMMON_MODULE = path.join(ROOT, 'scripts', 'predictor-cycle', 'common.js');
const CHILD_DEADLINE_MS = 15000;
const BARRIER_TIMEOUT_MS = 8000;

function canonical(file) {
  return fs.realpathSync.native ? fs.realpathSync.native(file) : fs.realpathSync(file);
}

function makeTempRoot(t, prefix) {
  const dir = canonical(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function pidAlive(pid) {
  try { process.kill(pid, 0); return true; }
  catch (error) { return error.code === 'EPERM'; }
}

function getDeadPid() {
  for (let attempt = 0; attempt < 5; attempt++) {
    const child = spawnSync(process.execPath, ['-e', 'process.exit(0)'], { windowsHide: true });
    if (Number.isInteger(child.pid) && child.pid > 0 && !pidAlive(child.pid)) return child.pid;
  }
  throw new Error('unable to obtain an exited pid for stale-lock test');
}

function validityRows(probabilities) {
  return probabilities.map(([gold, p], i) => ({ id: `v${i}`, gold, scores: { invalid: p } }));
}

function writeVersionDir(dir, version) {
  const versionDir = path.join(dir, `version-${version}`);
  fs.mkdirSync(versionDir, { recursive: true });
  const catalogs = { validity: ['invalid'], intent: ['fix'], tier: ['tier1'] };
  const stages = Object.fromEntries(Object.entries(catalogs).map(([name, ids]) => {
    const weights = `${name}.bin`;
    const config = `${name}.json`;
    fs.writeFileSync(path.join(versionDir, weights), `weights-${version}-${name}`);
    fs.writeFileSync(path.join(versionDir, config), '{}\n');
    const thresholds = Object.fromEntries(ids.map(id => [id, 0.5]));
    return [name, { weights, config, sha256: '0'.repeat(64), options: ids, thresholds }];
  }));
  const manifest = {
    schemaVersion: 1,
    version,
    createdAt: '2026-12-04T00:00:00.000Z',
    stages,
    evaluation: null,
  };
  fs.writeFileSync(path.join(versionDir, 'manifest.json'), JSON.stringify(manifest));
  return versionDir;
}

function writeValFile(dir, name, rows) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, `${rows.map(row => JSON.stringify(row)).join('\n')}\n`);
  return file;
}

// One-shot cross-process barrier preload loaded via argv `--require` (never NODE_OPTIONS).
// Fires once per child right before either acquiring the history lock (fixed code) or
// calling appendFileSync on the history file (base unlocked code), whichever occurs first.
function writeBarrierPreload(dir, historyFile, barrierDir, total) {
  const preload = path.join(dir, 'barrier-preload.cjs');
  const normHistory = canonical(path.dirname(historyFile));
  const historyBase = path.basename(historyFile);
  const lockBase = `${historyBase}.lock`;
  fs.writeFileSync(preload, `'use strict';
const fs = require('node:fs');
const path = require('node:path');

const barrierDir = ${JSON.stringify(barrierDir)};
const expectedDir = ${JSON.stringify(normHistory)};
const historyBase = ${JSON.stringify(historyBase)};
const lockBase = ${JSON.stringify(lockBase)};
const total = ${total};
const timeoutMs = ${BARRIER_TIMEOUT_MS};
const slot = process.env.S1_459_BARRIER_SLOT;
const sleepCell = new Int32Array(new SharedArrayBuffer(4));
let fired = false;

function sameDir(file) {
  if (typeof file !== 'string') return false;
  const resolved = path.resolve(file);
  const parent = path.dirname(resolved);
  let realParent = parent;
  try { realParent = fs.realpathSync.native(parent); } catch {}
  if (process.platform === 'win32') return realParent.toLowerCase() === expectedDir.toLowerCase();
  return realParent === expectedDir;
}

function waitAtBarrier() {
  if (fired || !slot) return;
  fired = true;
  fs.writeFileSync(path.join(barrierDir, 'ready-' + slot), String(process.pid));
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    let arrived = 0;
    for (let i = 0; i < total; i++) {
      if (fs.existsSync(path.join(barrierDir, 'ready-' + i))) arrived++;
    }
    if (arrived >= total) return;
    Atomics.wait(sleepCell, 0, 0, 5);
  }
}

const origOpenSync = fs.openSync;
fs.openSync = function (file, flags, ...rest) {
  const isWx = typeof flags === 'string' && flags.includes('x');
  if (isWx && typeof file === 'string' && path.basename(file) === lockBase && sameDir(file)) {
    waitAtBarrier();
  }
  return origOpenSync.call(this, file, flags, ...rest);
};

const origAppendFileSync = fs.appendFileSync;
fs.appendFileSync = function (file, ...rest) {
  if (typeof file === 'string' && path.basename(file) === historyBase && sameDir(file)) {
    waitAtBarrier();
  }
  return origAppendFileSync.call(this, file, ...rest);
};
`, 'utf8');
  return preload;
}

function runChildrenBounded(t, specs, { deadlineMs = CHILD_DEADLINE_MS } = {}) {
  const children = [];
  const cleanup = () => {
    for (const child of children) {
      if (child.exitCode === null && child.signalCode === null) {
        try { child.kill(); } catch {}
      }
    }
  };
  t.after(cleanup);

  return new Promise((resolve, reject) => {
    let settled = false;
    const results = new Array(specs.length);
    let remaining = specs.length;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`concurrent child test exceeded ${deadlineMs}ms deadline`));
    }, deadlineMs);

    specs.forEach((spec, index) => {
      const child = spawn(process.execPath, spec.args, {
        cwd: ROOT,
        env: { ...withoutPredictor(process.env), ...spec.env },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      children.push(child);
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', chunk => { stdout += chunk.toString('utf8'); });
      child.stderr.on('data', chunk => { stderr += chunk.toString('utf8'); });
      child.on('error', err => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        cleanup();
        reject(err);
      });
      child.on('close', (code, signal) => {
        results[index] = { status: code, signal, stdout, stderr };
        remaining--;
        if (remaining === 0 && !settled) {
          settled = true;
          clearTimeout(timer);
          resolve(results);
        }
      });
    });
  });
}

function readHistoryRows(historyFile) {
  const raw = fs.readFileSync(historyFile, 'utf8');
  assert.ok(raw.endsWith('\n'), 'history must end with a newline');
  const lines = raw.split(/\r?\n/).filter(Boolean);
  return { raw, lines, rows: lines.map(line => JSON.parse(line)) };
}

function writeStageValFiles(dir, prefix, validityProbs) {
  const valValidity = writeValFile(dir, `${prefix}-validity.jsonl`, validityRows(validityProbs));
  const valIntent = writeValFile(dir, `${prefix}-intent.jsonl`, [{ id: 'i0', gold: ['fix'], scores: { fix: 0.8 } }]);
  const valTier = writeValFile(dir, `${prefix}-tier.jsonl`, [{ id: 't0', gold: 'tier1', scores: { tier1: 0.8 } }]);
  return [
    '--val-scores', `validity=${valValidity}`,
    '--val-scores', `intent=${valIntent}`,
    '--val-scores', `tier=${valTier}`,
  ];
}

function seedV0(dir, history) {
  const v0Dir = writeVersionDir(dir, 'v0');
  const stageArgs = writeStageValFiles(dir, 'v0', [['invalid', 0.8], ['actionable', 0.2]]);
  const out0 = path.join(dir, 'out-v0');
  const seeded = spawnSync(process.execPath, [
    CURVES_CLI, '--version', 'v0', '--version-dir', v0Dir,
    ...stageArgs, '--history', history, '--out', out0,
  ], { cwd: ROOT, encoding: 'utf8', env: { ...withoutPredictor(process.env), HARNESS_SYSTEM_ONE_HOME: dir }, windowsHide: true });
  assert.equal(seeded.status, 0, seeded.stderr || seeded.stdout);
}

test('459 multi-writer serialized append: row 1 same-version barrier race yields one row and explicit loser error', async t => {
  const dir = makeTempRoot(t, 'harness-459-same-');
  const history = path.join(dir, 'history.jsonl');
  seedV0(dir, history);

  const barrierDir = path.join(dir, 'barrier');
  fs.mkdirSync(barrierDir);
  const preload = writeBarrierPreload(dir, history, barrierDir, 2);

  const v1DirA = writeVersionDir(dir, 'v1');
  const stageArgsA = writeStageValFiles(dir, 'v1-a', [['invalid', 0.85], ['actionable', 0.15]]);
  const stageArgsB = writeStageValFiles(dir, 'v1-b', [['invalid', 0.75], ['actionable', 0.25]]);
  const outA = path.join(dir, 'out-a');
  const outB = path.join(dir, 'out-b');
  fs.mkdirSync(outA);
  fs.mkdirSync(outB);

  const results = await runChildrenBounded(t, [
    {
      args: ['--require', preload, CURVES_CLI, '--version', 'v1', '--version-dir', v1DirA,
        ...stageArgsA, '--history', history, '--out', outA],
      env: { HARNESS_SYSTEM_ONE_HOME: dir, S1_459_BARRIER_SLOT: '0' },
    },
    {
      args: ['--require', preload, CURVES_CLI, '--version', 'v1', '--version-dir', v1DirA,
        ...stageArgsB, '--history', history, '--out', outB],
      env: { HARNESS_SYSTEM_ONE_HOME: dir, S1_459_BARRIER_SLOT: '1' },
    },
  ]);

  const winners = results.map((res, idx) => ({ res, idx })).filter(({ res }) => res.status === 0);
  const losers = results.map((res, idx) => ({ res, idx })).filter(({ res }) => res.status !== 0);
  assert.equal(winners.length, 1, `expected exactly 1 winner; got statuses ${results.map(r => r.status).join(', ')}`);
  assert.equal(losers.length, 1, `expected exactly 1 loser; got statuses ${results.map(r => r.status).join(', ')}`);
  assert.match(losers[0].res.stderr, /version already recorded/);

  const loserOut = losers[0].idx === 0 ? outA : outB;
  const winnerOut = winners[0].idx === 0 ? outA : outB;
  assert.deepEqual(fs.readdirSync(loserOut), [], 'losing writer must not write curves or trend artifacts');

  const { rows } = readHistoryRows(history);
  assert.deepEqual(rows.map(row => row.version), ['v0', 'v1']);
  assert.deepEqual(rows[1], JSON.parse(fs.readFileSync(path.join(winnerOut, 'curves.json'), 'utf8')));
  assert.equal(fs.existsSync(`${history}.lock`), false, 'lock file must be released after completion');
});

test('459 multi-writer serialized append: row 2 different-version barrier race lands both valid rows and stays resumable', async t => {
  const dir = makeTempRoot(t, 'harness-459-diff-');
  const history = path.join(dir, 'history.jsonl');
  seedV0(dir, history);
  // Strip trailing LF to verify separator repair stays serialized across concurrent writers.
  const withoutLf = fs.readFileSync(history, 'utf8').replace(/\n$/, '');
  fs.writeFileSync(history, withoutLf);

  const barrierDir = path.join(dir, 'barrier');
  fs.mkdirSync(barrierDir);
  const preload = writeBarrierPreload(dir, history, barrierDir, 2);

  const v1Dir = writeVersionDir(dir, 'v1');
  const v2Dir = writeVersionDir(dir, 'v2');
  const stageArgs1 = writeStageValFiles(dir, 'v1', [['invalid', 0.85], ['actionable', 0.15]]);
  const stageArgs2 = writeStageValFiles(dir, 'v2', [['invalid', 0.72], ['actionable', 0.28]]);
  const out1 = path.join(dir, 'out-v1');
  const out2 = path.join(dir, 'out-v2');

  const results = await runChildrenBounded(t, [
    {
      args: ['--require', preload, CURVES_CLI, '--version', 'v1', '--version-dir', v1Dir,
        ...stageArgs1, '--history', history, '--out', out1],
      env: { HARNESS_SYSTEM_ONE_HOME: dir, S1_459_BARRIER_SLOT: '0' },
    },
    {
      args: ['--require', preload, CURVES_CLI, '--version', 'v2', '--version-dir', v2Dir,
        ...stageArgs2, '--history', history, '--out', out2],
      env: { HARNESS_SYSTEM_ONE_HOME: dir, S1_459_BARRIER_SLOT: '1' },
    },
  ]);

  assert.equal(results[0].status, 0, results[0].stderr || results[0].stdout);
  assert.equal(results[1].status, 0, results[1].stderr || results[1].stdout);

  const { raw, rows } = readHistoryRows(history);
  assert.equal(raw.includes('\n\n'), false, 'serialized append must not insert duplicate blank lines');
  assert.ok(raw.startsWith(`${withoutLf}\n{`), 'missing separator before first concurrent append must be repaired once');
  assert.equal(rows.length, 3);
  assert.equal(rows[0].version, 'v0');
  assert.deepEqual(rows.slice(1).map(row => row.version).sort(), ['v1', 'v2']);
  assert.equal(fs.existsSync(`${history}.lock`), false, 'lock file must be released');

  // Both concurrent versions must resume cleanly against the final history, proving
  // each writer computed its trend and baseline against the post-lock history state.
  for (const [version, versionDir, out] of [['v1', v1Dir, out1], ['v2', v2Dir, out2]]) {
    const resume = spawnSync(process.execPath, [
      CURVES_CLI, '--version', version, '--version-dir', versionDir,
      '--history', history, '--out', out, '--resume-curves', path.join(out, 'curves.json'),
    ], { cwd: ROOT, encoding: 'utf8', env: { ...withoutPredictor(process.env), HARNESS_SYSTEM_ONE_HOME: dir }, windowsHide: true });
    assert.equal(resume.status, 0, `resume ${version} failed: ${resume.stderr || resume.stdout}`);
    assert.deepEqual(JSON.parse(resume.stdout), { resumed: true, version });
  }
  assert.equal(fs.readFileSync(history, 'utf8'), raw, 'idempotent resume must leave history byte-identical');
});

test('459 multi-writer serialized append: direct appendPrivateHistory barrier race preserves separators and permissions', async t => {
  const dir = makeTempRoot(t, 'harness-459-common-');
  const history = path.join(dir, 'private-history.jsonl');
  const seed = JSON.stringify({ seq: 0, pad: 's'.repeat(64) });
  fs.writeFileSync(history, seed, { mode: 0o600 });

  const barrierDir = path.join(dir, 'barrier');
  fs.mkdirSync(barrierDir);
  const preload = writeBarrierPreload(dir, history, barrierDir, 2);

  const workerScript = path.join(dir, 'append-worker.cjs');
  fs.writeFileSync(workerScript, `'use strict';
const { appendPrivateHistory } = require(${JSON.stringify(COMMON_MODULE)});
const file = process.argv[2];
const seq = Number(process.argv[3]);
const line = JSON.stringify({ seq, pad: String(seq).repeat(4096) }) + '\\n';
appendPrivateHistory(file, line);
`, 'utf8');

  const results = await runChildrenBounded(t, [
    { args: ['--require', preload, workerScript, history, '1'], env: { S1_459_BARRIER_SLOT: '0' } },
    { args: ['--require', preload, workerScript, history, '2'], env: { S1_459_BARRIER_SLOT: '1' } },
  ]);

  assert.equal(results[0].status, 0, results[0].stderr || results[0].stdout);
  assert.equal(results[1].status, 0, results[1].stderr || results[1].stdout);

  const { raw, rows } = readHistoryRows(history);
  assert.equal(raw.includes('\n\n'), false, 'concurrent appendPrivateHistory must not double-insert separator newline');
  assert.equal(rows.length, 3);
  assert.equal(rows[0].seq, 0);
  assert.deepEqual(rows.slice(1).map(row => row.seq).sort((a, b) => a - b), [1, 2]);
  for (const row of rows.slice(1)) {
    assert.equal(row.pad, String(row.seq).repeat(4096), 'appended payload must not interleave or truncate');
  }
  assert.equal(fs.existsSync(`${history}.lock`), false);
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(history).mode & 0o777, 0o600, 'private history permissions must remain 0600');
  }
});

test('459 multi-writer serialized append: row 3 stale lock with dead pid is recovered and cleaned up', t => {
  const dir = makeTempRoot(t, 'harness-459-stale-');
  const history = path.join(dir, 'history.jsonl');
  const lockFile = `${history}.lock`;
  const dead = getDeadPid();
  fs.writeFileSync(lockFile, JSON.stringify({
    pid: dead,
    startedAt: '2026-12-01T00:00:00.000Z',
  }), { mode: 0o600 });

  const v1Dir = writeVersionDir(dir, 'v1');
  const val1 = writeValFile(dir, 'v1-val.jsonl', validityRows([['invalid', 0.8], ['actionable', 0.2]]));
  const out1 = path.join(dir, 'out-v1');

  const result = spawnSync(process.execPath, [
    CURVES_CLI, '--version', 'v1', '--version-dir', v1Dir,
    '--val-scores', `validity=${val1}`, '--history', history, '--out', out1,
  ], { cwd: ROOT, encoding: 'utf8', env: { ...withoutPredictor(process.env), HARNESS_SYSTEM_ONE_HOME: dir }, windowsHide: true });

  assert.equal(result.status, 0, result.stderr || result.stdout);
  const { rows } = readHistoryRows(history);
  assert.deepEqual(rows.map(row => row.version), ['v1']);
  assert.equal(fs.existsSync(lockFile), false, 'stale lock file must be recovered and removed after append');
});

test('459 multi-writer serialized append: live lock holder causes bounded timeout error without writing', async t => {
  const dir = makeTempRoot(t, 'harness-459-timeout-');
  const history = path.join(dir, 'history.jsonl');
  const lockFile = `${history}.lock`;
  const readyFile = path.join(dir, 'holder-ready');
  const stopFile = path.join(dir, 'holder-stop');

  const holderScript = path.join(dir, 'holder.cjs');
  fs.writeFileSync(holderScript, `'use strict';
const fs = require('node:fs');
const lockFile = process.argv[2];
const readyFile = process.argv[3];
const stopFile = process.argv[4];
const sleepCell = new Int32Array(new SharedArrayBuffer(4));
fs.writeFileSync(lockFile, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString(), token: 'holder' }), { mode: 0o600 });
fs.writeFileSync(readyFile, String(process.pid));
const deadline = Date.now() + 15000;
while (!fs.existsSync(stopFile) && Date.now() < deadline) Atomics.wait(sleepCell, 0, 0, 20);
`, 'utf8');

  const holder = spawn(process.execPath, [holderScript, lockFile, readyFile, stopFile], {
    cwd: ROOT, stdio: 'ignore', windowsHide: true,
  });
  t.after(() => {
    if (holder.exitCode === null && holder.signalCode === null) {
      try { holder.kill(); } catch {}
    }
  });

  const waitStart = Date.now();
  while (!fs.existsSync(readyFile) && Date.now() - waitStart < 5000) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
  }
  assert.equal(fs.existsSync(readyFile), true, 'live lock holder must start');

  const v1Dir = writeVersionDir(dir, 'v1');
  const val1 = writeValFile(dir, 'v1-val.jsonl', validityRows([['invalid', 0.8], ['actionable', 0.2]]));
  const out1 = path.join(dir, 'out-v1');
  fs.mkdirSync(out1);

  const timedOut = spawnSync(process.execPath, [
    CURVES_CLI, '--version', 'v1', '--version-dir', v1Dir,
    '--val-scores', `validity=${val1}`, '--history', history, '--out', out1,
  ], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...withoutPredictor(process.env), HARNESS_SYSTEM_ONE_HOME: dir, HARNESS_SYSTEM_ONE_HISTORY_LOCK_TIMEOUT_MS: '200' },
    windowsHide: true,
    timeout: 10000,
  });

  assert.notEqual(timedOut.status, 0, 'writer must exit nonzero on lock timeout');
  assert.match(timedOut.stderr, /timed out waiting for the history lock/);
  assert.equal(fs.existsSync(history), false, 'timed-out writer must not create or append history');
  assert.deepEqual(fs.readdirSync(out1), [], 'timed-out writer must not write evaluation artifacts');
  assert.equal(JSON.parse(fs.readFileSync(lockFile, 'utf8')).pid, holder.pid, 'live lock must stay intact');

  // Stop the holder WITHOUT unlinking the lock file (simulating a crashed holder), then verify next writer recovers it.
  fs.writeFileSync(stopFile, 'stop');
  await new Promise(resolve => holder.once('close', resolve));
  const recovered = spawnSync(process.execPath, [
    CURVES_CLI, '--version', 'v1', '--version-dir', v1Dir,
    '--val-scores', `validity=${val1}`, '--history', history, '--out', out1,
  ], { cwd: ROOT, encoding: 'utf8', env: { ...withoutPredictor(process.env), HARNESS_SYSTEM_ONE_HOME: dir }, windowsHide: true });
  assert.equal(recovered.status, 0, recovered.stderr || recovered.stdout);
  assert.deepEqual(readHistoryRows(history).rows.map(row => row.version), ['v1']);
  assert.equal(fs.existsSync(lockFile), false, 'recovered lock must be cleaned up');
});

test('459 multi-writer serialized append: row 4 single-writer and idempotent resume remain unchanged', t => {
  const dir = makeTempRoot(t, 'harness-459-single-');
  const history = path.join(dir, 'history.jsonl');
  const v1Dir = writeVersionDir(dir, 'v1');
  const stageArgs = writeStageValFiles(dir, 'v1', [['invalid', 0.8], ['actionable', 0.2]]);
  const out1 = path.join(dir, 'out-v1');

  const first = spawnSync(process.execPath, [
    CURVES_CLI, '--version', 'v1', '--version-dir', v1Dir,
    ...stageArgs, '--history', history, '--out', out1,
  ], { cwd: ROOT, encoding: 'utf8', env: { ...withoutPredictor(process.env), HARNESS_SYSTEM_ONE_HOME: dir }, windowsHide: true });
  assert.equal(first.status, 0, first.stderr || first.stdout);
  const before = fs.readFileSync(history, 'utf8');

  const resumed = spawnSync(process.execPath, [
    CURVES_CLI, '--version', 'v1', '--version-dir', v1Dir,
    '--history', history, '--out', out1, '--resume-curves', path.join(out1, 'curves.json'),
  ], { cwd: ROOT, encoding: 'utf8', env: { ...withoutPredictor(process.env), HARNESS_SYSTEM_ONE_HOME: dir }, windowsHide: true });
  assert.equal(resumed.status, 0, resumed.stderr || resumed.stdout);
  assert.deepEqual(JSON.parse(resumed.stdout), { resumed: true, version: 'v1' });
  assert.equal(fs.readFileSync(history, 'utf8'), before);
  assert.equal(fs.existsSync(`${history}.lock`), false);
});

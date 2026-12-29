'use strict';
const { skillPath } = require('../ci/lib/skill-paths');
const { clearPredictorEnv, withoutPredictor } = require('./lib/isolated-test-process');
clearPredictorEnv();
const { after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const install = require(skillPath('harness-everything', 'scripts/predictor/install'));
const resident = require(skillPath('harness-everything', 'scripts/predictor/resident'));
const provider = require(skillPath('harness-everything', 'scripts/predictor/provider'));
const { createRequest, decide } = require(skillPath('harness-everything', 'scripts/predictor/contract'));
const { TIER_OPTIONS } = require(skillPath('harness-everything', 'scripts/predictor/router'));
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const stub = path.join(__dirname, 'fixtures/system-one-resident-stub.py');
const request = createRequest('tier', 'fix a typo in README', TIER_OPTIONS);
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function fixture(modelId = 'stub', extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-s1-resident-'));
  const checkpoint = path.join(dir, 'model.safetensors');
  fs.writeFileSync(checkpoint, 'synthetic-not-real-weights');
  fs.writeFileSync(path.join(dir, 'model.json'), '{}');
  const manifest = { schemaVersion: 1, python, checkpoint, weightsSha256: sha(checkpoint), configSha256: sha(path.join(dir, 'model.json')),
    modelId, revision: 'v1', domain: 'harness-routing-v1', transport: 'resident', idleTimeoutMs: 60000, ...extra };
  const manifestPath = path.join(dir, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  const spawns = [];
  const deps = { command: m => { spawns.push(m.modelId); return [python, [stub, '--serve']]; } };
  return { dir, manifest, manifestPath, spawns, deps };
}
// State-file unlink precedes process exit. Windows cleanup must wait for the
// captured resident PID, not merely for the disappearance of its state file.
function pidAlive(pid) {
  try { process.kill(pid, 0); return true; }
  catch (err) { return err.code === 'EPERM'; }
}
// cleanup() runs in `finally`, where a throw would replace the failure of the test itself (#725).
// It records what went wrong, and the hook at the end of this file reports it.
const cleanupProblems = [];
function cleanup(f) {
  const { state } = resident.stateFiles(f.manifest, f.manifestPath);
  const server = resident.readState(state);
  try { resident.stop(f.manifest, f.manifestPath); } catch (_) { /* best effort after an assertion failure */ }
  const deadline = Date.now() + 7500;
  while ((fs.existsSync(state) || (process.platform === 'win32' && server && pidAlive(server.pid)))
      && Date.now() < deadline) sleep(25);
  if (fs.existsSync(state)) cleanupProblems.push(`resident state must disappear before fixture removal: ${f.dir}`);
  if (process.platform === 'win32' && server && pidAlive(server.pid)) cleanupProblems.push(`detached resident PID ${server.pid} survived shutdown`);
  try { fs.rmSync(f.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); } catch (error) { cleanupProblems.push(error.message); }
}
// Windows Node 23 (nodejs/node#56645) and Node 24 before the fix in
// 24.20.0 (nodejs/node#61999) can abort during libuv/process shutdown.
// Preserve RS13's actual evaluator subprocess on unaffected runtimes.
function windowsNodeShutdownIssue(platform, version) {
  const parts = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (platform !== 'win32' || !parts) return false;
  const major = Number(parts[1]);
  if (major === 23) {
    return 'Windows Node 23.x has a known process-shutdown assertion (nodejs/node#56645); use Node 22 or Node 24.20+';
  }
  if (major === 24 && Number(parts[2]) < 20) {
    return 'Windows Node 24 < 24.20.0 lacks upstream shutdown fix nodejs/node#61999; use Node 24.20+ or Node 22';
  }
  return false;
}
const nodeShutdownIssue = windowsNodeShutdownIssue(process.platform, process.versions.node);

test('S1-RS00 Windows Node 23 and 24 shutdown compatibility boundary', () => {
  for (const version of ['23.0.0', '23.4.0', '23.6.0', '23.11.1']) {
    assert.match(windowsNodeShutdownIssue('win32', version), /Node 23/);
    assert.equal(windowsNodeShutdownIssue('linux', version), false);
    assert.equal(windowsNodeShutdownIssue('darwin', version), false);
  }
  for (const version of ['24.0.0', '24.15.0', '24.18.0', '24.19.9']) {
    assert.match(windowsNodeShutdownIssue('win32', version), /Node 24/);
    assert.equal(windowsNodeShutdownIssue('linux', version), false);
  }
  for (const version of ['22.16.0', '24.20.0', '24.21.0', '25.0.0', '26.0.0', 'bogus']) {
    assert.equal(windowsNodeShutdownIssue('win32', version), false, version);
  }
});

// A client view whose state file names the live server with a wrong token. The server polls only its own
// state file and exits once that file stops naming it, so rewriting it would race the wrong-token request.
function wrongTokenView(f) {
  const good = JSON.parse(fs.readFileSync(resident.stateFiles(f.manifest, f.manifestPath).state, 'utf8'));
  const viewDir = fs.mkdtempSync(path.join(f.dir, 'client-view-'));
  const manifestPath = path.join(viewDir, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(f.manifest));
  fs.writeFileSync(resident.stateFiles(f.manifest, manifestPath).state, JSON.stringify({ ...good, token: 'b'.repeat(64) }));
  return manifestPath;
}

test('S1-RS01 manifest transport fields and digest-bound file names', () => {
  const f = fixture();
  try {
    assert.equal(provider.validateManifest(f.manifest), true);
    for (const change of [{ transport: 'oneshot' }, { idleTimeoutMs: 60000 }, { idleTimeoutMs: 14400000 }]) assert.equal(provider.validateManifest({ ...f.manifest, ...change }), true);
    for (const change of [{ transport: 'daemon' }, { transport: '' }, { idleTimeoutMs: 59999 }, { idleTimeoutMs: 14400001 }, { idleTimeoutMs: '60000' }]) {
      assert.throws(() => provider.validateManifest({ ...f.manifest, ...change }));
    }
    const files = resident.stateFiles(f.manifest, f.manifestPath);
    const digest = createHash('sha256').update(`${JSON.stringify(f.manifest)}\0${resident.program()}`).digest('hex').slice(0, 16);
    assert.equal(files.state, path.join(f.dir, `system-one-resident-${digest}.json`));
    assert.equal(files.lock, path.join(f.dir, `system-one-resident-${digest}.starting`));
    assert.notEqual(resident.stateFiles({ ...f.manifest, revision: 'v2' }, f.manifestPath).state, files.state);
    // Changed Python code is another server, so an update does not leave the old one in use.
    const code = path.join(f.dir, 'code');
    fs.mkdirSync(code);
    fs.writeFileSync(path.join(code, 'a.py'), 'x = 1\n');
    const before = resident.program(code);
    fs.writeFileSync(path.join(code, 'a.py'), 'x = 2\n');
    assert.notEqual(resident.program(code), before);
    const active = { pointerPath: path.join(f.dir, 'active.json'), fingerprint: 'f' };
    assert.notEqual(resident.activeStateFiles(active, before).state, resident.activeStateFiles(active, resident.program(code)).state);
    assert.equal(resident.activeStateFiles(active).state, resident.activeStateFiles(active, resident.program()).state);
  } finally { cleanup(f); }
});

test('active resident identity includes a verified layer and preserves the legacy identity', async () => {
  function version(home, withLayer) {
    const versionDir = path.join(home, 'versions', 'v1');
    fs.mkdirSync(versionDir, { recursive: true });
    const stages = {};
    for (const stage of ['validity', 'intent', 'tier']) {
      const options = stage === 'validity' ? ['invalid'] : stage === 'tier' ? ['tier1', 'tier2', 'tier3'] : ['fix'];
      const weights = Buffer.from(stage + '-weights');
      const config = Buffer.from(JSON.stringify({ metadata: { domain: 'harness-routing-v1', task: stage, loss: 'binary_cross_entropy' } }));
      fs.writeFileSync(path.join(versionDir, stage + '.safetensors'), weights);
      fs.writeFileSync(path.join(versionDir, stage + '.json'), config);
      stages[stage] = { weights: stage + '.safetensors', config: stage + '.json',
        sha256: createHash('sha256').update(weights).digest('hex'),
        options, thresholds: Object.fromEntries(options.map(id => [id, 0.5])) };
      if (stage === 'tier' && withLayer) {
        const layerBytes = Buffer.from(JSON.stringify({ schemaVersion: 1, kind: 'echl-h', stage, options,
          temperature: 1, bias: null, alpha: 0, k: 1, ngrams: [3], maxChars: 2000, index: [],
          fit: { candidate: 'H-temp', heldOutRows: 1, nll: 0.1, baseNll: 0.2, oof: true } }));
        fs.writeFileSync(path.join(versionDir, 'tier.layer.json'), layerBytes);
        stages[stage].layer = 'tier.layer.json';
        stages[stage].layerSha256 = createHash('sha256').update(layerBytes).digest('hex');
      }
    }
    fs.writeFileSync(path.join(versionDir, 'manifest.json'), JSON.stringify({ schemaVersion: 1, version: 'v1',
      createdAt: '2026-11-14T00:00:00Z', stages, evaluation: null }));
    fs.writeFileSync(path.join(home, 'active.json'), JSON.stringify({ schemaVersion: 1, version: 'v1',
      dir: versionDir, previous: null, activatedAt: '2026-11-14T00:00:00Z' }));
    return versionDir;
  }

  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-s1-active-layer-'));
  try {
    const legacyDir = version(home, false);
    const legacy = provider.readActive({ HARNESS_SYSTEM_ONE_HOME: home });
    const legacyInput = ['v1', legacyDir];
    for (const stage of ['validity', 'intent', 'tier']) {
      const entry = legacy.stages[stage];
      legacyInput.push(stage, entry.sha256, entry.configSha256);
    }
    assert.equal(legacy.fingerprint, createHash('sha256').update(legacyInput.join('\0')).digest('hex'));
    const layerDir = version(home, true);
    const layered = provider.readActive({ HARNESS_SYSTEM_ONE_HOME: home });
    assert.ok(layered.stages.tier.layerPath.endsWith('tier.layer.json'));
    assert.notEqual(layered.fingerprint, legacy.fingerprint);
    assert.notEqual(resident.activeStateFiles(layered).state, resident.activeStateFiles(legacy).state);
    const request = createRequest('tier', 'fix a typo in README', TIER_OPTIONS);
    const argsPath = path.join(home, 'active-start-args.json');
    const result = await resident.scoreActiveStage(layered, 'tier', request, {
      command: () => [process.execPath, ['-e', "require('node:fs').writeFileSync(process.argv[1], JSON.stringify(process.argv.slice(2)))", argsPath]],
    });
    assert.equal(result.reason, 'provider-starting');
    const deadline = Date.now() + 2000;
    while (!fs.existsSync(argsPath) && Date.now() < deadline) sleep(10);
    const startupArgs = JSON.parse(fs.readFileSync(argsPath, 'utf8'));
    assert.equal(startupArgs[0], layered.pointerPath);
    assert.equal(startupArgs.at(-1), layered.fingerprint);
    const badPath = path.join(layerDir, 'tier.layer.json');
    const largeFd = fs.openSync(badPath, 'w');
    fs.ftruncateSync(largeFd, 32 * 1024 * 1024 + 1);
    fs.closeSync(largeFd);
    assert.equal(provider.readActive({ HARNESS_SYSTEM_ONE_HOME: home }), null);
    fs.writeFileSync(badPath, 'tampered');
    assert.equal(provider.readActive({ HARNESS_SYSTEM_ONE_HOME: home }), null);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('S1-RS02 cold start never blocks, spawns once, then serves warm repeatable scores', () => {
  const f = fixture();
  try {
    assert.deepEqual(resident.score(request, f.manifest, f.manifestPath, f.deps), { status: 'unavailable', reason: 'provider-starting' });
    assert.deepEqual(resident.score(request, f.manifest, f.manifestPath, f.deps), { status: 'unavailable', reason: 'provider-starting' });
    assert.deepEqual(f.spawns, ['stub']);
    // The first Python of a Windows job took 20 s (#836). A start that failed is in the lock and ends the wait at once.
    assert.equal(resident.ensureReady(f.manifest, f.manifestPath, 60000, f.deps), true, JSON.stringify(resident.lockInfo(resident.stateFiles(f.manifest, f.manifestPath).lock)));
    assert.equal(f.spawns.length, 1);
    const one = resident.score(request, f.manifest, f.manifestPath, f.deps);
    const two = resident.score(request, f.manifest, f.manifestPath, f.deps);
    assert.equal(one.status, 'scored'); assert.deepEqual(one, two);
    assert.equal(decide(request, one.response).selectedId, 'tier1');
    assert.equal(resident.status(f.manifest, f.manifestPath).running, true);
    assert.equal(resident.stop(f.manifest, f.manifestPath), true);
    const deadline = Date.now() + 5000;
    while (fs.existsSync(resident.stateFiles(f.manifest, f.manifestPath).state) && Date.now() < deadline) sleep(50);
    assert.equal(resident.status(f.manifest, f.manifestPath).running, false);
  } finally { cleanup(f); }
});

test('S1-RS03 stale state is removed and replaced; a wrong token is rejected without respawn', () => {
  const f = fixture();
  try {
    const { state } = resident.stateFiles(f.manifest, f.manifestPath);
    const dead = spawnSync(process.execPath, ['-e', '0']).pid;
    fs.writeFileSync(state, JSON.stringify({ schemaVersion: 1, pid: dead, port: 9, token: 'a'.repeat(64), startedAt: 1 }));
    assert.deepEqual(resident.score(request, f.manifest, f.manifestPath, f.deps), { status: 'unavailable', reason: 'provider-starting' });
    assert.equal(f.spawns.length, 1);
    assert.equal(resident.ensureReady(f.manifest, f.manifestPath, 20000, f.deps), true);
    const good = JSON.parse(fs.readFileSync(state, 'utf8'));
    assert.deepEqual(resident.score(request, f.manifest, wrongTokenView(f), f.deps), { status: 'unavailable', reason: 'provider-unavailable' });
    assert.equal(f.spawns.length, 1);
    assert.equal(resident.status(f.manifest, f.manifestPath).running, true, 'a wrong token does not stop the server');
    for (const bad of ['not-json', JSON.stringify({ ...good, extra: 1 }), JSON.stringify({ ...good, token: 'short' })]) {
      fs.writeFileSync(state, bad);
      assert.equal(resident.status(f.manifest, f.manifestPath).running, false);
    }
    fs.writeFileSync(state, JSON.stringify(good));
  } finally { cleanup(f); }
});

test('a server that gets ready between the look at its state and at its lock is not started twice', async () => {
  const f = fixture();
  const read = fs.readFileSync;
  try {
    assert.equal(resident.ensureReady(f.manifest, f.manifestPath, 20000, f.deps), true);
    const { state, lock } = resident.stateFiles(f.manifest, f.manifestPath);
    for (const call of [resident.score, resident.scoreAsync]) {
      let early = true;
      fs.readFileSync = (file, ...rest) => {
        if (early && file === state) { early = false; throw Object.assign(new Error('not there yet'), { code: 'ENOENT' }); }
        return read(file, ...rest);
      };
      assert.deepEqual(await call(request, f.manifest, f.manifestPath, f.deps), { status: 'unavailable', reason: 'provider-starting' });
      assert.equal(early, false, 'control: the first look came too early');
      assert.equal(f.spawns.length, 1);
      assert.equal(fs.existsSync(lock), false);
      assert.equal((await call(request, f.manifest, f.manifestPath, f.deps)).status, 'scored');
    }
  } finally { fs.readFileSync = read; cleanup(f); }
});

test('S1-RS04 a slow server times out within the deadline and is not respawned', () => {
  const f = fixture('stub-slow');
  try {
    assert.equal(resident.ensureReady(f.manifest, f.manifestPath, 20000, f.deps), true);
    const start = Date.now();
    assert.deepEqual(resident.score(request, f.manifest, f.manifestPath, f.deps), { status: 'unavailable', reason: 'provider-timeout' });
    assert.ok(Date.now() - start < 2500);
    assert.equal(f.spawns.length, 1);
  } finally { cleanup(f); }
});

test('S1-RS05 startup failure is visible and throttled instead of respawning every prompt', () => {
  const f = fixture('stub-fail');
  try {
    assert.equal(resident.score(request, f.manifest, f.manifestPath, f.deps).reason, 'provider-starting');
    assert.equal(resident.ensureReady(f.manifest, f.manifestPath, 20000, f.deps), false);
    const lock = JSON.parse(fs.readFileSync(resident.stateFiles(f.manifest, f.manifestPath).lock, 'utf8'));
    assert.equal(lock.failed, 'load-failed');
    assert.deepEqual(resident.score(request, f.manifest, f.manifestPath, f.deps), { status: 'unavailable', reason: 'provider-unavailable' });
    assert.equal(f.spawns.length, 1);
  } finally { cleanup(f); }
});

test('S1-RS06 provider dispatch uses the real adapter and reports a missing ML runtime', () => {
  const f = fixture();
  try {
    assert.deepEqual(provider.score(request, f.manifestPath), { status: 'unavailable', reason: 'provider-starting' });
    const { lock } = resident.stateFiles(f.manifest, f.manifestPath);
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline && !(fs.existsSync(lock) && JSON.parse(fs.readFileSync(lock, 'utf8')).failed)) sleep(100);
    const probe = spawnSync(python, ['-c', 'import torch, cua_s1'], { encoding: 'utf8' });
    if (probe.status !== 0) {
      assert.equal(JSON.parse(fs.readFileSync(lock, 'utf8')).failed, 'load-failed');
      assert.deepEqual(provider.score(request, f.manifestPath), { status: 'unavailable', reason: 'provider-unavailable' });
    }
    const off = { ...f.manifest, transport: 'oneshot' };
    fs.writeFileSync(f.manifestPath, JSON.stringify(off));
    assert.notEqual(provider.score(request, f.manifestPath).reason, 'provider-starting');
  } finally { cleanup(f); }
});

test('S1-RS07 operator CLI reports status and stops a running server', () => {
  const f = fixture();
  try {
    const cli = args => spawnSync(process.execPath, [skillPath('harness-everything', 'scripts/predictor/resident.js'), ...args], { encoding: 'utf8', env: withoutPredictor(process.env) });
    assert.equal(JSON.parse(cli(['status', f.manifestPath]).stdout).running, false);
    assert.equal(resident.ensureReady(f.manifest, f.manifestPath, 20000, f.deps), true);
    const running = JSON.parse(cli(['status', f.manifestPath]).stdout);
    assert.equal(running.running, true); assert.ok(!JSON.stringify(running).includes('token'));
    assert.equal(cli(['stop', f.manifestPath]).status, 0);
    const deadline = Date.now() + 5000;
    while (JSON.parse(cli(['status', f.manifestPath]).stdout).running && Date.now() < deadline) sleep(50);
    assert.equal(JSON.parse(cli(['status', f.manifestPath]).stdout).running, false);
    assert.equal(cli(['bogus', f.manifestPath]).status, 2);
    assert.equal(cli(['status', 'relative.json']).status, 2);
  } finally { cleanup(f); }
});

test('S1-RS08 an executable that cannot spawn is recorded as a visible, throttled failure', () => {
  const f = fixture();
  try {
    const missing = path.join(f.dir, 'no-such-python.exe');
    const deps = { command: () => { f.spawns.push('missing'); return [missing, []]; } };
    assert.deepEqual(resident.score(request, f.manifest, f.manifestPath, deps), { status: 'unavailable', reason: 'provider-unavailable' });
    assert.equal(JSON.parse(fs.readFileSync(resident.stateFiles(f.manifest, f.manifestPath).lock, 'utf8')).failed, 'spawn-failed');
    assert.deepEqual(resident.score(request, f.manifest, f.manifestPath, deps), { status: 'unavailable', reason: 'provider-unavailable' });
    assert.equal(resident.ensureReady(f.manifest, f.manifestPath, 2000, deps), false);
    assert.deepEqual(f.spawns, ['missing']);
  } finally { cleanup(f); }
});

test('S1-RS09 a corrupted state file never leaves an orphan server behind', () => {
  const f = fixture();
  try {
    assert.equal(resident.ensureReady(f.manifest, f.manifestPath, 20000, f.deps), true);
    const { state } = resident.stateFiles(f.manifest, f.manifestPath);
    const old = JSON.parse(fs.readFileSync(state, 'utf8'));
    fs.writeFileSync(state, 'corrupt');
    assert.equal(resident.ensureReady(f.manifest, f.manifestPath, 20000, f.deps), true);
    const fresh = JSON.parse(fs.readFileSync(state, 'utf8'));
    assert.notEqual(fresh.pid, old.pid);
    // "Stopped serving" is the contract. On POSIX an exited child stays a zombie (kill(pid, 0) succeeds)
    // until this blocked test process reaps it, so a refused/failed ping also proves the server is gone.
    const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
    const serving = () => alive(old.pid) && resident.callSync(old.port, { token: old.token, op: 'ping' }).reply?.ok === true;
    const deadline = Date.now() + 5000;
    while (serving() && Date.now() < deadline) sleep(100);
    assert.equal(serving(), false);
    assert.equal(resident.status(f.manifest, f.manifestPath).pid, fresh.pid);
  } finally { cleanup(f); }
});

test('S1-RS10 scoreAsync matches the sync client and keeps every start/failure mapping', async () => {
  const f = fixture();
  try {
    assert.deepEqual(await resident.scoreAsync(request, f.manifest, f.manifestPath, f.deps), { status: 'unavailable', reason: 'provider-starting' });
    assert.deepEqual(await resident.scoreAsync(request, f.manifest, f.manifestPath, f.deps), { status: 'unavailable', reason: 'provider-starting' });
    assert.deepEqual(f.spawns, ['stub']);
    assert.equal(resident.ensureReady(f.manifest, f.manifestPath, 20000, f.deps), true);
    const sync = resident.score(request, f.manifest, f.manifestPath, f.deps);
    assert.equal(sync.status, 'scored');
    assert.deepEqual(await resident.scoreAsync(request, f.manifest, f.manifestPath, f.deps), sync);
    assert.deepEqual(await resident.scoreAsync(request, f.manifest, f.manifestPath, f.deps), sync);
    assert.deepEqual(await resident.scoreAsync(request, f.manifest, wrongTokenView(f), f.deps), { status: 'unavailable', reason: 'provider-unavailable' });
    await assert.rejects(resident.scoreAsync({ ...request, extra: 1 }, f.manifest, f.manifestPath, f.deps));
    assert.equal(f.spawns.length, 1);
  } finally { cleanup(f); }
});

test('S1-RS10b scoreAsync removes refused state, restarts once, and times out slow servers', async () => {
  const f = fixture();
  // A live PID that is not this test process: cleanup may kill whatever the state file names.
  const sleeper = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
  try {
    const net = require('node:net');
    const closed = net.createServer();
    await new Promise(resolve => closed.listen(0, '127.0.0.1', resolve));
    const port = closed.address().port;
    await new Promise(resolve => closed.close(resolve));
    const { state } = resident.stateFiles(f.manifest, f.manifestPath);
    fs.writeFileSync(state, JSON.stringify({ schemaVersion: 1, pid: sleeper.pid, port, token: 'a'.repeat(64), startedAt: 1 }));
    assert.deepEqual(await resident.scoreAsync(request, f.manifest, f.manifestPath, f.deps), { status: 'unavailable', reason: 'provider-starting' });
    assert.deepEqual(f.spawns, ['stub']);
  } finally { sleeper.kill(); cleanup(f); }
  const slow = fixture('stub-slow');
  try {
    assert.equal(resident.ensureReady(slow.manifest, slow.manifestPath, 20000, slow.deps), true);
    const start = Date.now();
    assert.deepEqual(await resident.scoreAsync(request, slow.manifest, slow.manifestPath, slow.deps), { status: 'unavailable', reason: 'provider-timeout' });
    assert.ok(Date.now() - start < 2500);
    assert.equal(slow.spawns.length, 1);
  } finally { cleanup(slow); }
});

test('S1-RS10c provider.scoreAsync dispatches by transport with the sync result shapes', async () => {
  const f = fixture();
  try {
    assert.deepEqual(await provider.scoreAsync(request, path.join(f.dir, 'missing.json')), { status: 'unavailable', reason: 'provider-config' });
    assert.deepEqual(await provider.scoreAsync(request, 'relative.json'), { status: 'unavailable', reason: 'provider-config' });
    assert.equal(resident.ensureReady(f.manifest, f.manifestPath, 20000, f.deps), true);
    assert.deepEqual(await provider.scoreAsync(request, f.manifestPath), provider.score(request, f.manifestPath));
    const oneshot = path.join(f.dir, 'oneshot.json');
    fs.writeFileSync(oneshot, JSON.stringify({ ...f.manifest, transport: 'oneshot' }));
    assert.deepEqual(await provider.scoreAsync(request, oneshot), provider.score(request, oneshot));
  } finally { cleanup(f); }
});

// The probe preload proves which client path ran inside a real child process.
const probeEnv = (mode, extra = {}) => ({ ...withoutPredictor(process.env),
  NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --require ./ci/fixtures/system-one-worker-probe.js`.trim(),
  HARNESS_TEST_WORKER_MODE: mode, ...extra });

test('S1-RS11 the hook entry pre-scores over async IPC: it still scores when worker threads cannot start', () => {
  assert.equal(Object.keys(probeEnv('deny')).some(key => /^HARNESS_(?:PREDICTOR|SYSTEM_ONE)_/i.test(key)), false);
  assert.equal(withoutPredictor({ HARNESS_PREDICTOR_MODE: 'live', HARNESS_SYSTEM_ONE_MODE: 'live', KEEP: '1' }).KEEP, '1');
  assert.deepEqual(withoutPredictor({ HARNESS_PREDICTOR_MODE: 'live', HARNESS_SYSTEM_ONE_CONFIG: '/x' }), {});
  const f = fixture();
  const root = path.resolve(__dirname, '..');
  try {
    assert.equal(resident.ensureReady(f.manifest, f.manifestPath, 20000, f.deps), true);
    const env = probeEnv('deny', { HARNESS_SYSTEM_ONE_MODE: 'shadow', HARNESS_SYSTEM_ONE_CONFIG: f.manifestPath });
    const kernel = skillPath('harness-everything', 'scripts/prompt-route-core.js');
    const diagnostic = out => JSON.parse(out.match(/=> PREDICTOR: (.*)/)[1]);
    const argv = spawnSync(process.execPath, [kernel, 'fix a typo in README'], { cwd: root, encoding: 'utf8', env });
    assert.equal(argv.status, 0, argv.stderr);
    assert.equal(diagnostic(argv.stdout).status, 'accepted');
    const hook = spawnSync(process.execPath, [kernel], { cwd: root, encoding: 'utf8', env, input: JSON.stringify({ prompt: 'fix a typo in README' }) });
    assert.equal(hook.status, 0, hook.stderr);
    assert.equal(diagnostic(hook.stdout).status, 'accepted');
    const off = spawnSync(process.execPath, [kernel, 'fix a typo in README'], { cwd: root, encoding: 'utf8', env: { ...env, HARNESS_SYSTEM_ONE_MODE: 'off' } });
    assert.equal(off.status, 0, off.stderr);
    assert.doesNotMatch(off.stdout, /PREDICTOR/);
    assert.equal(f.spawns.length, 1);
  } finally { cleanup(f); }
});

test('S1-RS12 the evaluator times the async path: no worker thread per warm score', () => {
  const f = fixture();
  const root = path.resolve(__dirname, '..');
  try {
    assert.equal(resident.ensureReady(f.manifest, f.manifestPath, 20000, f.deps), true);
    const countFile = path.join(f.dir, 'workers.txt');
    const output = path.join(f.dir, 'report.json');
    const corpus = path.join(root, 'benchmarks/fixtures/system-one-routing.json');
    const child = spawnSync(process.execPath, [path.join(root, 'scripts/predictor-evaluate.js'), corpus, f.manifestPath, output],
      { cwd: root, encoding: 'utf8', env: probeEnv('count', { HARNESS_TEST_WORKER_COUNT_FILE: countFile }) });
    assert.equal(child.status, 0, child.stderr);
    const report = JSON.parse(fs.readFileSync(output, 'utf8'));
    assert.equal(report.evidence.residentReady, true);
    // Every sample reached the warm server (the seed's one over-limit context is a declined provider-exit).
    const runs = report.records.flatMap(r => r.runs);
    assert.ok(runs.every(run => run.coldStart === false && ['accepted', 'provider-exit'].includes(run.decision.status === 'accepted' ? 'accepted' : run.decision.reason)));
    assert.ok(runs.filter(run => run.decision.status === 'accepted').length >= runs.length - 2);
    assert.ok(Number(fs.readFileSync(countFile, 'utf8')) < report.records.length * 2, 'warm scores must not start a worker thread each');
  } finally { cleanup(f); }
});

test('S1-RS13 manifest acceptance thresholds are validated, carried by scored results and applied by the evaluator', { skip: nodeShutdownIssue }, async () => {
  const acceptance = { minConfidence: 0.6, minMargin: 0.3 };
  const base = fixture();
  try {
    for (const ok of [acceptance, { minConfidence: 0.5, minMargin: 0 }, { minConfidence: 0.99, minMargin: 0.9 }]) assert.equal(provider.validateManifest({ ...base.manifest, acceptance: ok }), true);
    for (const bad of [{ minConfidence: 0.49, minMargin: 0.2 }, { minConfidence: 1, minMargin: 0.2 }, { minConfidence: 0.9, minMargin: 0.91 }, { minConfidence: 0.9 }, { minConfidence: 0.9, minMargin: 0.2, extra: 1 }, { minConfidence: '0.9', minMargin: 0.2 }, null, []]) {
      assert.throws(() => provider.validateManifest({ ...base.manifest, acceptance: bad }), JSON.stringify(bad));
    }
  } finally { cleanup(base); }
  const root = path.resolve(__dirname, '..');
  const corpus = path.join(root, 'benchmarks/fixtures/system-one-routing.json');
  const evaluateWith = f => {
    const output = path.join(f.dir, 'report.json');
    const child = spawnSync(process.execPath, [path.join(root, 'scripts/predictor-evaluate.js'), corpus, f.manifestPath, output], { cwd: root, encoding: 'utf8', env: withoutPredictor(process.env) });
    assert.equal(child.status, 0, child.stderr);
    return JSON.parse(fs.readFileSync(output, 'utf8')).records.flatMap(r => r.runs).filter(r => r.decision.reason !== 'provider-exit');
  };
  const soft = fixture('stub-soft', { acceptance });
  try {
    assert.equal(resident.ensureReady(soft.manifest, soft.manifestPath, 20000, soft.deps), true);
    const result = provider.score(request, soft.manifestPath);
    assert.equal(result.status, 'scored');
    assert.deepEqual(result.acceptance, acceptance);
    assert.deepEqual((await provider.scoreAsync(request, soft.manifestPath)).acceptance, acceptance);
    assert.ok(evaluateWith(soft).every(r => r.decision.status === 'accepted' && r.decision.selectedId === 'tier1'));
  } finally { cleanup(soft); }
  const strict = fixture('stub-soft');
  try {
    assert.equal(resident.ensureReady(strict.manifest, strict.manifestPath, 20000, strict.deps), true);
    assert.equal(provider.score(request, strict.manifestPath).acceptance, undefined);
    assert.ok(evaluateWith(strict).every(r => r.decision.status === 'abstain' && r.decision.reason === 'low-confidence'));
  } finally { cleanup(strict); }
});

test('S1-RS14 resident transport names its adapter and stays inside the scripts dir', () => {
  const f = fixture();
  try {
    assert.equal(provider.validateManifest({ ...f.manifest, adapter: 'dense_adapter.py' }), true);
    for (const bad of ['../evil.py', '/abs/evil.py', '', 'ADAPTER.PY', 'a'.repeat(65) + '.py']) {
      assert.throws(() => provider.validateManifest({ ...f.manifest, adapter: bad }), String(bad));
    }
    const [exe, prefix] = resident.defaultCommand(f.manifest);
    assert.equal(exe, f.manifest.python);
    assert.deepEqual(prefix, [path.join(__dirname, '..', 'skills', 'workflow', 'harness-everything', 'scripts', 'predictor', 'option_adapter.py'), '--serve']);
    const [, layaPrefix] = resident.defaultCommand({ ...f.manifest, adapter: 'dense_adapter.py' });
    assert.ok(layaPrefix[0].endsWith(path.join('predictor', 'dense_adapter.py')));
    // An installed model keeps the adapter name it was packaged with.
    for (const [old, now] of [['laya_adapter.py', 'dense_adapter.py'], ['cua_adapter.py', 'option_adapter.py']]) {
      assert.deepEqual(resident.defaultCommand({ ...f.manifest, adapter: old }), resident.defaultCommand({ ...f.manifest, adapter: now }));
      assert.ok(fs.existsSync(resident.defaultCommand({ ...f.manifest, adapter: old })[1][0]), old);
    }
    assert.throws(() => resident.defaultCommand({ ...f.manifest, adapter: '../evil.py' }));
  } finally { cleanup(f); }
});


// The test server keeps its PID alive for 500 ms after state-file unlink.
// A state-only teardown passes too early, whereas PID-aware cleanup cannot.
test('S1-RS15 repeated teardown waits for resident PID and removes every fixture', () => {
  for (let round = 0; round < 6; round++) {
    const f = fixture('stub-exit-linger');
    let pid;
    try {
      assert.equal(resident.ensureReady(f.manifest, f.manifestPath, 20000, f.deps), true);
      const state = resident.readState(resident.stateFiles(f.manifest, f.manifestPath).state);
      assert.ok(state && state.pid > 0);
      pid = state.pid;
    } finally { cleanup(f); }
    assert.equal(fs.existsSync(f.dir), false, `fixture remained after teardown ${round}`);
    if (process.platform === 'win32') {
      assert.equal(pidAlive(pid), false, `resident PID ${pid} leaked in teardown ${round}`);
    }
  }
});

// Windows: a hook run through PowerShell waits until stdout closes, so the detached server must not inherit it.
test('S1-RS16 cold start through PowerShell closes stdout while the resident server stays alive', {
  skip: process.platform !== 'win32' ? 'Windows PowerShell pipe inheritance test' : false,
}, async t => {
  const f = fixture();
  const childScript = path.join(f.dir, 'cold-start.js');
  const residentPath = skillPath('harness-everything', 'scripts/predictor/resident');
  fs.writeFileSync(childScript, [
    "'use strict';",
    `const resident = require(${JSON.stringify(residentPath)});`,
    `const manifest = ${JSON.stringify(f.manifest)};`,
    `const manifestPath = ${JSON.stringify(f.manifestPath)};`,
    `const request = ${JSON.stringify(request)};`,
    `const deps = { command: () => [${JSON.stringify(python)}, [${JSON.stringify(stub)}, '--serve']] };`,
    'process.stdout.write(JSON.stringify(resident.score(request, manifest, manifestPath, deps)));',
    '',
  ].join('\n'));
  const psQuote = value => value.replace(/'/g, "''");
  const command = `& '${psQuote(process.execPath)}' '${psQuote(childScript)}'`;
  const ps = spawn('powershell.exe', ['-NoProfile', '-Command', command], {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let stdout = '';
  let stderr = '';
  ps.stderr.on('data', chunk => { stderr += chunk; });
  ps.stdout.on('data', chunk => { stdout += chunk; });
  try {
    // PowerShell can take many seconds to start on a busy runner, and the short launcher holds the pipe until it ends.
    // A server that holds it keeps it open for good, so generous limits still find that. The times are printed.
    const beganMs = Date.now();
    const closing = new Promise(resolve => ps.stdout.once('close', () => resolve(true)));
    const within = (promise, ms) => { let timer; return Promise.race([promise, new Promise(resolve => { timer = setTimeout(() => resolve(false), ms); })]).finally(() => clearTimeout(timer)); };
    const answered = new Promise(resolve => ps.stdout.once('data', () => resolve(true)));
    assert.equal(await within(Promise.race([answered, closing]), 60000), true, `no answer from PowerShell in 60 s (stderr=${JSON.stringify(stderr)})`);
    const startMs = Date.now();
    const closed = await within(closing, 25000);
    const elapsedMs = Date.now() - startMs;
    t.diagnostic(`answer after ${startMs - beganMs} ms, stdout closed ${elapsedMs} ms later`);
    assert.equal(closed, true, `PowerShell stdout stayed open 25000 ms after the answer (elapsed ${elapsedMs} ms, stdout=${JSON.stringify(stdout)}, stderr=${JSON.stringify(stderr)})`);
    assert.deepEqual(JSON.parse(stdout), { status: 'unavailable', reason: 'provider-starting' }, stderr);
    const { state } = resident.stateFiles(f.manifest, f.manifestPath);
    const deadline = Date.now() + 20000;
    while (!fs.existsSync(state) && Date.now() < deadline) sleep(50);
    const server = resident.readState(state);
    assert.ok(server && pidAlive(server.pid), `resident server must stay alive after stdout closed (stderr=${JSON.stringify(stderr)})`);
  } finally {
    if (ps.exitCode === null) ps.kill();
    const { state } = resident.stateFiles(f.manifest, f.manifestPath);
    const waitDeadline = Date.now() + 3000;
    while (!fs.existsSync(state) && Date.now() < waitDeadline) sleep(25);
    cleanup(f);
  }
});

test('S1-RS17 a launcher that cannot start the server records it (#836)', () => {
  const f = fixture();
  try {
    const { lock } = resident.stateFiles(f.manifest, f.manifestPath);
    const launch = () => spawnSync(python, ['-I', '-S', '-c', resident.WIN_DETACH_LAUNCH, lock, path.join(f.dir, 'no-such-python.exe')], { encoding: 'utf8', windowsHide: true });
    launch();
    assert.equal(fs.existsSync(lock), false, 'a lock that is gone stays gone');
    fs.writeFileSync(lock, JSON.stringify({ createdAt: Date.now() }));
    const run = launch();
    assert.equal(run.status, 0, run.stderr);
    assert.equal(resident.lockInfo(lock).failed, 'spawn-failed');
    assert.deepEqual(resident.score(request, f.manifest, f.manifestPath, f.deps), { status: 'unavailable', reason: 'provider-unavailable' });
    assert.deepEqual(f.spawns, [], 'no new try while the failure is fresh');
  } finally { cleanup(f); }
});

test('S1-RS18 the launcher has no window: pythonw starts a server that runs in python (#838)', {
  skip: process.platform !== 'win32' ? 'Windows only' : false,
}, () => {
  const f = fixture();
  try {
    const exe = spawnSync(python, ['-c', 'import sys;print(sys.executable)'], { encoding: 'utf8', windowsHide: true }).stdout.trim();
    assert.match(resident.launcherOf(exe), /pythonw\.exe$/i);
    assert.equal(resident.launcherOf('python'), 'python', 'a bare name stays as it is');
    const deps = { command: () => [exe, [stub, '--serve']] };
    resident.score(request, f.manifest, f.manifestPath, deps);
    assert.equal(resident.ensureReady(f.manifest, f.manifestPath, 60000, deps), true, JSON.stringify(resident.lockInfo(resident.stateFiles(f.manifest, f.manifestPath).lock)));
    assert.equal(resident.score(request, f.manifest, f.manifestPath, deps).status, 'scored');
  } finally { cleanup(f); }
});

// A hook and not a test, so that a run filtered by test name checks it too.
after(() => {
  if (cleanupProblems.length) process.exitCode = 1;
  assert.deepEqual(cleanupProblems, []);
});

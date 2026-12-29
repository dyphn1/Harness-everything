#!/usr/bin/env node
'use strict';
// Resident predictor client: one verified model stays loaded in a loopback server.
// A score never blocks on model loading; a cold start returns provider-starting (lexical route wins).
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { Worker } = require('node:worker_threads');
const { validateRequest } = require('./contract');

const ADAPTER_PATTERN = /^[a-z][a-z0-9_-]{0,63}\.py$/;
const RENAMED_ADAPTERS = { 'cua_adapter.py': 'option_adapter.py', 'laya_adapter.py': 'dense_adapter.py' };
const adapterPath = manifest => {
  // An installed model may name its adapter by the old file name.
  const name = RENAMED_ADAPTERS[manifest.adapter] || manifest.adapter || 'option_adapter.py';
  if (!ADAPTER_PATTERN.test(name)) throw new TypeError('invalid-adapter');
  return path.join(__dirname, name);
};
const LOCK_TTL_MS = 60000;
const CALL_TIMEOUT_MS = 1000;
const MAX_REPLY_BYTES = 1024 * 1024;
const unavailable = reason => ({ status: 'unavailable', reason });
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k));
const defaultCommand = manifest => [manifest.python, [adapterPath(manifest), '--serve']];

// The program is part of the name: after an update a new server starts, and the old one ends when it is idle.
// Without this a server that is always in use would keep the old code for days.
let programHash = null;
function program(dir = __dirname) {
  if (dir === __dirname && programHash) return programHash;
  const hash = createHash('sha256');
  for (const name of fs.readdirSync(dir).filter(file => file.endsWith('.py')).sort()) hash.update(`${name}\0`).update(fs.readFileSync(path.join(dir, name)));
  const digest = hash.digest('hex');
  if (dir === __dirname) programHash = digest;
  return digest;
}
function stateFiles(manifest, manifestPath) {
  const digest = createHash('sha256').update(`${JSON.stringify(manifest)}\0${program()}`).digest('hex').slice(0, 16);
  const base = path.join(path.dirname(manifestPath), `system-one-resident-${digest}`);
  return { state: `${base}.json`, lock: `${base}.starting` };
}
function readState(file) {
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (exact(s, ['schemaVersion', 'pid', 'port', 'token', 'startedAt']) && s.schemaVersion === 1
      && Number.isInteger(s.pid) && s.pid > 0 && Number.isInteger(s.port) && s.port > 0 && s.port < 65536
      && typeof s.token === 'string' && /^[0-9a-f]{64}$/.test(s.token) && Number.isFinite(s.startedAt)) return s;
  } catch (_) { /* absent or unreadable state means no usable server */ }
  return null;
}
function lockInfo(file) {
  try {
    const ageMs = Date.now() - fs.statSync(file).mtimeMs;
    let failed = null;
    try { const body = JSON.parse(fs.readFileSync(file, 'utf8')); if (typeof body.failed === 'string') failed = body.failed; } catch (_) { /* partial write */ }
    return { ageMs, failed };
  } catch (_) { return null; }
}
function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (err) { return err.code === 'EPERM'; }
}
function removeIfSame(file, state) {
  const current = readState(file);
  if (current && current.pid === state.pid && current.token === state.token) { try { fs.unlinkSync(file); } catch (_) { /* raced */ } }
}

// One socket round trip on a worker thread; the caller blocks with Atomics.wait (router API is synchronous).
const WORKER = `
const net = require('node:net');
const { workerData } = require('node:worker_threads');
const { port, payload, signal, out } = workerData;
const view = new Uint8Array(out); const chunks = []; let size = 0; let done = false;
const finish = (code, buf) => {
  if (done) return; done = true;
  if (buf) { view.set(buf); Atomics.store(signal, 1, buf.length); }
  Atomics.store(signal, 0, code); Atomics.notify(signal, 0);
};
const socket = net.connect({ port, host: '127.0.0.1' }, () => socket.end(payload));
socket.on('data', c => { size += c.length; if (size > view.length) { finish(4); socket.destroy(); } else chunks.push(c); });
socket.on('end', () => finish(1, Buffer.concat(chunks)));
socket.on('error', e => finish(e.code === 'ECONNREFUSED' ? 2 : 3));
`;
function callSync(port, message, timeoutMs = CALL_TIMEOUT_MS) {
  const signal = new Int32Array(new SharedArrayBuffer(8));
  const out = new SharedArrayBuffer(MAX_REPLY_BYTES);
  let worker;
  try {
    worker = new Worker(WORKER, { eval: true, workerData: { port, payload: `${JSON.stringify(message)}\n`, signal, out } });
    worker.unref();
  } catch (_) { return { error: 'io' }; }
  Atomics.wait(signal, 0, 0, timeoutMs);
  const code = Atomics.load(signal, 0);
  worker.terminate();
  if (code === 0) return { error: 'timeout' };
  if (code !== 1) return { error: code === 2 ? 'refused' : code === 4 ? 'limit' : 'io' };
  try { return { reply: JSON.parse(Buffer.from(out, 0, Atomics.load(signal, 1)).toString('utf8')) }; }
  catch (_) { return { error: 'json' }; }
}
// The same round trip for async callers (the hook entry): no worker thread to bootstrap.
function callAsync(port, message, timeoutMs = CALL_TIMEOUT_MS) {
  return new Promise(resolve => {
    const chunks = []; let size = 0; let done = false; let socket = null;
    const finish = value => { if (done) return; done = true; clearTimeout(timer); if (socket) socket.destroy(); resolve(value); };
    const timer = setTimeout(() => finish({ error: 'timeout' }), timeoutMs);
    socket = net.connect({ port, host: '127.0.0.1' }, () => socket.end(`${JSON.stringify(message)}\n`));
    socket.on('data', c => { size += c.length; if (size > MAX_REPLY_BYTES) finish({ error: 'limit' }); else chunks.push(c); });
    socket.on('end', () => {
      try { finish({ reply: JSON.parse(Buffer.concat(chunks).toString('utf8')) }); } catch (_) { finish({ error: 'json' }); }
    });
    socket.on('error', e => finish({ error: e.code === 'ECONNREFUSED' ? 'refused' : 'io' }));
  });
}

// Takes the right to start a server. Returns why not, or null.
function claimStart(files) {
  const lock = lockInfo(files.lock);
  if (lock && lock.ageMs < LOCK_TTL_MS) return unavailable(lock.failed ? 'provider-unavailable' : 'provider-starting');
  if (lock) { try { fs.unlinkSync(files.lock); } catch (_) { /* another caller replaced it */ } }
  try { fs.writeFileSync(files.lock, JSON.stringify({ createdAt: Date.now() }), { flag: 'wx', mode: 0o600 }); }
  catch (_) { return unavailable('provider-starting'); }
  // The caller looked for the state before the lock. A server that got ready in between wrote its state and
  // then removed its lock, so look again: a second server would cost its memory for nothing.
  if (liveState(files)) {
    try { fs.unlinkSync(files.lock); } catch (_) { /* gone */ }
    return unavailable('provider-starting');
  }
  return null;
}
// Node on Windows inherits every inheritable handle; launch the server via Python Popen so it closes hook pipes.
// 0x8000200 = new process group, no window. A detached process (0x8) would show the console window of the venv python.
// The launcher itself is detached, so it runs in pythonw.exe, which never has a window. Its failure goes into the
// lock, if that is still there: a server that got ready has removed it.
const WIN_DETACH_LAUNCH = `import json,subprocess,sys,time
try:
    subprocess.Popen(sys.argv[2:],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,creationflags=0x8000200)
except Exception:
    with open(sys.argv[1],'r+') as lock: lock.truncate(); json.dump({'createdAt':int(time.time()*1000),'failed':'spawn-failed'},lock)`;
function launcherOf(exe) {
  const windowless = path.join(path.dirname(exe), 'pythonw.exe');
  return path.isAbsolute(exe) && fs.existsSync(windowless) ? windowless : exe;
}
function spawnDetached(exe, args, lock, env = process.env) {
  return process.platform === 'win32' && exe !== process.execPath
    ? spawn(launcherOf(exe), ['-I', '-S', '-c', WIN_DETACH_LAUNCH, lock, exe, ...args], { detached: true, stdio: 'ignore', windowsHide: true, shell: false, env })
    : spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: true, shell: false, env });
}
function start(manifest, files, deps) {
  const refused = claimStart(files);
  if (refused) return refused;
  let child = null;
  try {
    const [exe, prefix] = (deps.command || defaultCommand)(manifest);
    child = spawnDetached(exe, [...prefix, JSON.stringify(manifest), files.state, files.lock], files.lock);
    child.on('error', () => { /* recorded synchronously below: a failed spawn has no pid */ });
    child.unref();
  } catch (_) { child = null; }
  // The async 'error' event cannot run while callers block in Atomics.wait, so record the failure now.
  if (!child || !child.pid) {
    try { fs.writeFileSync(files.lock, JSON.stringify({ createdAt: Date.now(), failed: 'spawn-failed' })); } catch (_) { /* best effort */ }
    return unavailable('provider-unavailable');
  }
  return unavailable('provider-starting');
}
function activeStateFiles(active, code = program()) {
  const base = path.join(path.dirname(active.pointerPath), `system-one-active-resident-${createHash('sha256').update(`${active.fingerprint}\0${code}`).digest('hex').slice(0, 16)}`);
  return { state: `${base}.json`, lock: `${base}.starting` };
}
function defaultActiveCommand(active) {
  return [active.python, [adapterPath({}), '--serve-active']];
}
function startActive(active, files, deps) {
  const refused = claimStart(files);
  if (refused) return refused;
  let child = null;
  try {
    const [exe, prefix] = (deps.command || defaultActiveCommand)(active);
    child = spawnDetached(exe, [...prefix, active.pointerPath, files.state, files.lock, active.fingerprint], files.lock,
      { ...process.env, HARNESS_PREDICTOR_NODE: process.execPath });
    child.on('error', () => { /* recorded synchronously below: a failed spawn has no pid */ });
    child.unref();
  } catch (_) { child = null; }
  if (!child || !child.pid) {
    try { fs.writeFileSync(files.lock, JSON.stringify({ createdAt: Date.now(), failed: 'spawn-failed' })); } catch (_) { /* best effort */ }
    return unavailable('provider-unavailable');
  }
  return unavailable('provider-starting');
}
function activeOutcome(result, files, state, active, deps) {
  if (result.reply) {
    if (result.reply.ok === true && Object.hasOwn(result.reply, 'response')) return { status: 'scored', response: result.reply.response };
    if (result.reply.reason === 'artifact-changed') removeIfSame(files.state, state);
    return unavailable(result.reply.ok === false ? 'provider-unavailable' : 'provider-json');
  }
  if (result.error === 'refused') { removeIfSame(files.state, state); return startActive(active, files, deps); }
  return unavailable({ timeout: 'provider-timeout', limit: 'provider-output-limit', json: 'provider-json' }[result.error] || 'provider-unavailable');
}
async function scoreActiveStage(active, stage, request, deps = {}) {
  validateRequest(request);
  if (!['validity', 'intent', 'tier'].includes(stage)) return unavailable('provider-config');
  const files = activeStateFiles(active);
  const state = liveState(files);
  if (!state) return startActive(active, files, deps);
  return activeOutcome(await callAsync(state.port, { token: state.token, op: 'score', stage, request }), files, state, active, deps);
}
// Returns a live server state, or null after removing state that provably belongs to a dead server.
function liveState(files) {
  const state = readState(files.state);
  if (state && !pidAlive(state.pid)) { removeIfSame(files.state, state); return null; }
  return state;
}
function score(request, manifest, manifestPath, deps = {}) {
  validateRequest(request);
  const files = stateFiles(manifest, manifestPath);
  const state = liveState(files);
  if (!state) return start(manifest, files, deps);
  return outcome(callSync(state.port, { token: state.token, op: 'score', request }), files, state, manifest, deps);
}
async function scoreAsync(request, manifest, manifestPath, deps = {}) {
  validateRequest(request);
  const files = stateFiles(manifest, manifestPath);
  const state = liveState(files);
  if (!state) return start(manifest, files, deps);
  return outcome(await callAsync(state.port, { token: state.token, op: 'score', request }), files, state, manifest, deps);
}
function outcome(result, files, state, manifest, deps) {
  if (result.reply) {
    if (result.reply.ok === true && Object.hasOwn(result.reply, 'response')) return { status: 'scored', response: result.reply.response };
    if (result.reply.ok === false) return unavailable(result.reply.reason === 'unauthorized' ? 'provider-unavailable' : 'provider-exit');
    return unavailable('provider-json');
  }
  if (result.error === 'refused') { removeIfSame(files.state, state); return start(manifest, files, deps); }
  return unavailable({ timeout: 'provider-timeout', limit: 'provider-output-limit', json: 'provider-json' }[result.error] || 'provider-unavailable');
}
function ping(state) {
  const result = callSync(state.port, { token: state.token, op: 'ping' });
  return result.reply && result.reply.ok === true ? result.reply : null;
}
function ensureReady(manifest, manifestPath, waitMs, deps = {}) {
  const files = stateFiles(manifest, manifestPath);
  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline) {
    const state = liveState(files);
    if (state && ping(state)) return true;
    if (!state) {
      const lock = lockInfo(files.lock);
      if (lock && lock.failed && lock.ageMs < LOCK_TTL_MS) return false;
      if (!lock || lock.ageMs >= LOCK_TTL_MS) start(manifest, files, deps);
    }
    sleep(100);
  }
  return false;
}
function status(manifest, manifestPath) {
  const state = liveState(stateFiles(manifest, manifestPath));
  const reply = state && ping(state);
  return reply ? { running: true, pid: state.pid, port: state.port, startedAt: state.startedAt, model: reply.model } : { running: false };
}
function stop(manifest, manifestPath) {
  const files = stateFiles(manifest, manifestPath);
  const state = liveState(files);
  if (!state) return false;
  const result = callSync(state.port, { token: state.token, op: 'shutdown' });
  if (!(result.reply && result.reply.ok === true)) {
    try { process.kill(state.pid); } catch (_) { /* already exited */ }
    removeIfSame(files.state, state);
  }
  return true;
}

if (require.main === module) {
  const [op, manifestPath, extra] = process.argv.slice(2);
  let manifest = null;
  try {
    if (!['start', 'status', 'stop'].includes(op) || extra) throw new Error('usage');
    manifest = require('./provider').readManifest(manifestPath);
  } catch (_) {
    console.error('Usage: resident.js start|status|stop <absolute manifest path>');
    process.exit(2);
  }
  if (op === 'start') process.exitCode = ensureReady(manifest, manifestPath, 60000) ? 0 : 1;
  if (op === 'stop') stop(manifest, manifestPath);
  process.stdout.write(`${JSON.stringify(status(manifest, manifestPath))}\n`);
}
module.exports = { WIN_DETACH_LAUNCH, launcherOf, lockInfo, program, stateFiles, readState, callSync, callAsync, score, scoreAsync, scoreActiveStage,
  activeStateFiles, defaultActiveCommand, ensureReady, status, stop, defaultCommand, LOCK_TTL_MS, CALL_TIMEOUT_MS };

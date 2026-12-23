'use strict';

// Multi-writer serialized append lock for shared System One history (#459).
// Exclusive-create lock file next to the history with owner pid + start time;
// dead-owner stale locks are recovered, waiting is bounded with a clear timeout error.

const fs = require('node:fs');
const crypto = require('node:crypto');
const { readVariable } = require('../../hooks/scripts/lib/stored-names');

const LOCK_TIMEOUT_MESSAGE = 'private history is locked by another writer; timed out waiting for the history lock';
const DEFAULT_TIMEOUT_MS = 30000;
const POLL_MS = 15;
const UNREADABLE_GRACE_MS = 2000; // lock file exists with no readable owner yet (writer mid-create)
const RECLAIM_STALE_MS = 10000; // reclaim guard is held only for microseconds
const MAX_STALE_RECLAIMS = 8;

const sleepCell = new Int32Array(new SharedArrayBuffer(4));
const sleep = ms => { Atomics.wait(sleepCell, 0, 0, ms); };

function lockPath(target) { return `${target}.lock`; }

function timeoutMs(override) {
  if (override !== undefined) {
    const value = Number(override);
    if (Number.isFinite(value) && value >= 0) return value;
  }
  const raw = readVariable('HARNESS_PREDICTOR_HISTORY_LOCK_TIMEOUT_MS');
  const value = raw === undefined ? NaN : Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : DEFAULT_TIMEOUT_MS;
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (error) { return error.code === 'EPERM'; }
}

function isTransientLockError(error) {
  return !!error && (error.code === 'EBUSY'
    || (process.platform === 'win32' && (error.code === 'EPERM' || error.code === 'EACCES')));
}

function readOwner(file) {
  let stat;
  try { stat = fs.lstatSync(file); }
  catch (error) {
    if (error.code === 'ENOENT') return { gone: true };
    if (isTransientLockError(error)) return { busy: true };
    throw error;
  }
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new Error('private history lock path must be a regular file');
  }
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT') return { gone: true };
    if (isTransientLockError(error)) return { busy: true };
    throw error;
  }
  try {
    const owner = JSON.parse(raw);
    if (owner && typeof owner === 'object' && !Array.isArray(owner) && Number.isInteger(owner.pid)) {
      return { owner, raw };
    }
  } catch { /* fall through: unreadable owner */ }
  return { unreadable: true, ageMs: Date.now() - stat.mtimeMs, raw };
}

function isStale(info, unreadableGraceMs = UNREADABLE_GRACE_MS) {
  if (info.gone || info.busy) return false;
  if (info.unreadable) return info.ageMs > unreadableGraceMs;
  return !pidAlive(info.owner.pid);
}

// Remove a stale lock at most once. The reclaim guard prevents two recoverers from
// unlinking a fresh lock that a third writer acquired in between.
function reclaimStale(file, seenRaw) {
  const guard = `${file}.reclaim`;
  let fd;
  try {
    fd = fs.openSync(guard, 'wx', 0o600);
    fs.writeSync(fd, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
  } catch (error) {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
      try { fs.unlinkSync(guard); } catch {}
    }
    if (error.code !== 'EEXIST' && !isTransientLockError(error)) throw error;
    const guardInfo = readOwner(guard);
    if (isStale(guardInfo, RECLAIM_STALE_MS)) {
      try { fs.unlinkSync(guard); } catch (inner) {
        if (inner.code !== 'ENOENT' && !isTransientLockError(inner)) throw inner;
      }
    }
    return false;
  }
  try {
    const again = readOwner(file);
    if (again.gone) return true;
    if (isStale(again) && again.raw === seenRaw) {
      try { fs.unlinkSync(file); return true; }
      catch (error) {
        if (error.code === 'ENOENT') return true;
        if (isTransientLockError(error)) return false;
        throw error;
      }
    }
    return false;
  } finally {
    try { fs.closeSync(fd); } catch {}
    try { fs.unlinkSync(guard); } catch {}
  }
}

function acquire(file, limitMs) {
  const deadline = Date.now() + limitMs;
  const token = crypto.randomBytes(12).toString('hex');
  const record = JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString(), token });
  let staleReclaims = 0;
  for (;;) {
    let fd;
    try {
      fd = fs.openSync(file, 'wx', 0o600);
    } catch (error) {
      if (error.code !== 'EEXIST' && !(isTransientLockError(error) && fs.existsSync(file))) throw error;
    }
    if (fd !== undefined) {
      try {
        fs.writeSync(fd, record);
        fs.fsyncSync(fd);
      } catch (error) {
        try { fs.closeSync(fd); } catch {}
        try { fs.unlinkSync(file); } catch {}
        throw error;
      }
      fs.closeSync(fd);
      return token;
    }
    const info = readOwner(file);
    if (info.gone && Date.now() < deadline) continue;
    if (isStale(info) && staleReclaims < MAX_STALE_RECLAIMS) {
      if (reclaimStale(file, info.raw)) {
        staleReclaims++;
        continue;
      }
    }
    if (Date.now() >= deadline) {
      const err = new Error(LOCK_TIMEOUT_MESSAGE);
      err.code = 'S1_HISTORY_LOCK_TIMEOUT';
      throw err;
    }
    sleep(POLL_MS);
  }
}

function release(file, token) {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const info = readOwner(file);
      if (info.gone) return;
      if (info.busy) { sleep(10); continue; }
      if (info.owner && info.owner.token === token) fs.unlinkSync(file);
      return;
    } catch (error) {
      if (error.code === 'ENOENT') return;
      if (isTransientLockError(error) && attempt < 4) { sleep(10); continue; }
      throw error;
    }
  }
}

// Run fn() holding the exclusive history lock. The lock is always released in finally.
function withHistoryLock(target, fn, options) {
  const file = lockPath(target);
  const token = acquire(file, timeoutMs(options?.timeoutMs));
  try { return fn(); } finally { release(file, token); }
}

module.exports = { withHistoryLock, lockPath, LOCK_TIMEOUT_MESSAGE };

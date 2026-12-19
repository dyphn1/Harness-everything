'use strict';

// Phase 5: switching a host from the hand-written runtime to Harness OS. A switch is a host config,
// computed, never applied: the hand-written hooks the shadow comparison covers are removed, every
// other hand-written hook stays, and the compiled Harness OS hooks are added with their mode pinned
// (`--mode`). Writing that config into a live host is a human act (floor 4); nothing here touches
// hooks/hooks.json or a user's settings.
//
// A switch is `ready` only when the shadow exit bar passes on kept sessions. Until then it can still
// be built as a `pilot` for the live lab, and says so in its header.

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const MODES = Object.freeze(['shadow', 'advise', 'enforce']);

function load(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function defaultRetire() {
  return require('../lab/shadow').COVERED_V1.slice();
}

function pinMode(command, mode) {
  return / --mode /.test(command) ? command.replace(/ --mode \S+/, ` --mode ${mode}`) : `${command} --mode ${mode}`;
}

// v1, v2: hooks.json objects. Returns { config, removed, added, kept }.
function mergeConfig(v1, v2, { retire = defaultRetire(), mode = 'advise', status = 'pilot' } = {}) {
  if (!MODES.includes(mode)) throw new Error(`mode must be one of ${MODES.join(', ')}`);
  const retired = new Set(retire);
  const out = {};
  const removed = [];
  const added = [];
  const kept = [];
  for (const [hook, entries] of Object.entries((v1 && v1.hooks) || {})) {
    for (const entry of entries) {
      if (retired.has(entry.id)) { removed.push(entry.id); continue; }
      kept.push(entry.id);
      (out[hook] = out[hook] || []).push(entry);
    }
  }
  for (const [hook, entries] of Object.entries((v2 && v2.hooks) || {})) {
    for (const entry of entries) {
      added.push(entry.id);
      const pinned = { ...entry, hooks: entry.hooks.map(item => (item.type === 'command' ? { ...item, command: pinMode(item.command, mode) } : item)) };
      (out[hook] = out[hook] || []).push(pinned);
    }
  }
  const missing = [...retired].filter(id => !removed.includes(id));
  const config = {
    $comment: `Harness OS host switch (${status}, mode ${mode}). Retires: ${removed.join(', ') || 'nothing'}. Computed by hos switch; not registered anywhere. A maintainer applies it to one host at a time.`,
    hooks: out,
  };
  return { config, removed, added, kept, missing, status, mode };
}

// The gate for a real switch: the shadow report over kept sessions must pass.
function readiness(summaries) {
  const shadow = require('../lab/shadow');
  const check = shadow.exitCheck(summaries);
  return { ready: check.pass, check };
}

function buildSwitch({ root = ROOT, mode = 'advise', summaries = [], allowPilot = false } = {}) {
  const v1 = load(path.join(root, 'hooks', 'hooks.json'));
  const v2 = load(path.join(root, 'harness-os', 'generated', 'claude-code', 'hooks.json'));
  const { ready, check } = readiness(summaries);
  if (!ready && !allowPilot) {
    const err = new Error('shadow exit bar not met; build a pilot (--pilot) for the lab, or replay more sessions');
    err.code = 'HOS_SWITCH_NOT_READY';
    err.check = check;
    throw err;
  }
  return { ...mergeConfig(v1, v2, { mode, status: ready ? 'ready' : 'pilot' }), check };
}

module.exports = { MODES, mergeConfig, readiness, buildSwitch, pinMode };

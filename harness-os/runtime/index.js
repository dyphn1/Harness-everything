'use strict';

// Live runtime (phase 2). The same controller the replayer uses, now run inside a session:
//
//   - host hooks feed tool events into the ledger and get back at most one step card per turn;
//   - when a routed run does work while no step is active, the controller enters the next step
//     itself (decision 34). #687 C09 ("plan recorded, start never called") cannot happen here;
//   - the model resolves steps with closed choices (`hos step pass|skip <reason>|blocked`) and
//     ends the run with `hos run end`, which refuses `accepted` until the facts say so (floor 1).
//
// Everything is off unless HARNESS_OS_RUNTIME is set (decision 35):
//   shadow   record events and decisions, show the model nothing
//   advise   also deliver step cards on turn-context channels; Stop never blocks
//   enforce  also refuse to end a turn while the routed run is unfinished (stop-block hosts only)
//
// The pure part (onHook, resolveStep, startRun, endRun) takes events and returns events to append,
// so it is tested and replayed without a host or a disk.

const fs = require('fs');
const path = require('path');
const { fold, nextAction } = require('../controller');
const { loadSpec } = require('../sop/spec');
const { renderStepCard } = require('../sop/cards');
const { TERMINALS } = require('../core/enums');

const MODES = Object.freeze(['shadow', 'advise', 'enforce']);
const WORK_KINDS = Object.freeze(['tool.write', 'tool.check', 'tool.commit']);
const CURRENT_FILE = 'CURRENT';
const HOS_BIN = path.resolve(__dirname, '..', 'bin', 'hos.js');
const DEFAULT_HOS = `node "${HOS_BIN}"`;

function runtimeMode(env = process.env) {
  const value = env.HARNESS_OS_RUNTIME;
  return MODES.includes(value) ? value : 'off';
}

function routedSop(events) {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    if (events[i].kind === 'route') return events[i].sop && events[i].sop !== 'none' ? events[i].sop : null;
  }
  return null;
}

function runSlug(value) {
  return String(value || 'session').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[^a-z0-9]+/, '') || 'session';
}

function readCurrent(dir) {
  try { return fs.readFileSync(path.join(dir, CURRENT_FILE), 'utf8').trim() || null; } catch (_) { return null; }
}

function writeCurrent(dir, run) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, CURRENT_FILE), `${run}\n`);
}

function stateFor(events, specLoader = loadSpec) {
  const sop = routedSop(events);
  if (!sop) return { sop: null, spec: null, state: null, next: null };
  const spec = specLoader(sop);
  const state = fold(events, spec);
  return { sop, spec, state, next: nextAction(state, spec) };
}

// One host hook call. events: the run so far; normalized: what the adapter made of this payload.
// Returns { append: [event partials], card, channel, deliver: boolean, gate }.
function onHook({ host, hook, events, normalized = [], mode, stopHookActive = false, now, specLoader = loadSpec, hos = DEFAULT_HOS }) {
  const at = now();
  const append = [];
  if (!events.length) append.push({ at, kind: 'run.start', source: host, host });
  const before = stateFor(events, specLoader);
  if (!before.sop || before.state.terminal) {
    append.push(...normalized);
    return { append, card: null, channel: null, deliver: false, gate: null };
  }
  const { spec } = before;
  let entered = null;
  const doesWork = normalized.some(event => WORK_KINDS.includes(event.kind));
  if (doesWork && !before.state.current && before.next.action === 'enter') {
    const def = spec.steps.find(step => step.id === before.next.step);
    entered = { at, kind: 'step.enter', source: host, step: def.id, stepType: def.type, reason: 'controller-auto' };
    append.push(entered);
  }
  append.push(...normalized);
  const after = stateFor([...events, ...append], specLoader);
  const action = after.next;
  let card = null;
  let channel = 'context';
  let gate = null;
  if (hook === 'UserPromptSubmit' || hook === 'SessionStart') {
    card = renderStepCard({ spec, action, hos });
  } else if (hook === 'PostToolUse') {
    const escalated = action.action === 'escalate' && before.next.action !== 'escalate';
    if (entered || escalated) card = renderStepCard({ spec, action, hos });
  } else if (hook === 'Stop') {
    channel = 'stop-block';
    const unfinished = action.action !== 'terminal';
    const wouldBlock = unfinished && !stopHookActive;
    if (wouldBlock) card = renderStepCard({ spec, action, hos });
    gate = { at, kind: 'gate.decision', source: host, gate: mode === 'enforce' ? 'stop' : 'stop-shadow', decision: wouldBlock ? 'block' : 'allow' };
    append.push(gate);
  }
  const deliver = Boolean(card) && (channel === 'stop-block' ? mode === 'enforce' : mode !== 'shadow');
  return { append, card, channel, deliver, gate };
}

function refuse(message) {
  return { ok: false, append: [], message };
}

function startRun({ events, sop, host = 'claude-code', now, specLoader = loadSpec }) {
  specLoader(sop); // unknown SOP throws before anything is written
  const at = now();
  const append = [];
  if (!events.length) append.push({ at, kind: 'run.start', source: host, host });
  const current = routedSop(events);
  if (current === sop) return { ok: true, append, message: `run already follows ${sop}` };
  append.push({ at, kind: 'route', source: host, sop, reason: 'explicit' });
  return { ok: true, append, message: `run now follows ${sop}` };
}

// disposition: pass | skipped | blocked. Acts on the active step, or the step the controller would
// enter next (entering it first).
function resolveStep({ events, disposition, skipReason = null, host = 'claude-code', now, specLoader = loadSpec }) {
  const { sop, spec, state, next } = stateFor(events, specLoader);
  if (!sop) return refuse('no SOP is routed for this run; start one with: hos run start <sop>');
  if (state.terminal) return refuse(`the run already ended (${state.terminal})`);
  const stepId = state.current || (next.action === 'enter' ? next.step : null);
  if (!stepId) return refuse(`no step to resolve; next action is ${next.action}`);
  const def = spec.steps.find(step => step.id === stepId);
  if (disposition === 'skipped') {
    if (!def.skippable) return refuse(`${stepId} (${def.type}) cannot be skipped`);
    if (!(def.skipReasons || []).includes(skipReason)) return refuse(`skip reason must be one of: ${(def.skipReasons || []).join(', ')}`);
  }
  const at = now();
  const append = [];
  if (state.current !== stepId) append.push({ at, kind: 'step.enter', source: host, step: def.id, stepType: def.type, reason: 'explicit' });
  append.push({ at, kind: 'step.exit', source: host, step: def.id, disposition, ...(disposition === 'skipped' ? { skipReason } : {}) });
  const after = fold([...events, ...append], spec);
  const step = after.steps.find(item => item.id === stepId);
  if (disposition === 'pass' && step.status !== 'done') {
    const missing = Object.entries(step.predicates || {}).filter(([, value]) => value !== true).map(([id, value]) => `${id}=${value}`);
    return { ok: false, append, message: `${stepId} is not done: ${missing.join(', ') || 'predicates do not hold'}. The claim is recorded; the step stays active.` };
  }
  return { ok: true, append, message: `${stepId}: ${step.status}` };
}

function endRun({ events, terminal, host = 'claude-code', now, specLoader = loadSpec }) {
  if (!TERMINALS.includes(terminal)) return refuse(`terminal must be one of: ${TERMINALS.join(', ')}`);
  const { sop, state, next } = stateFor(events, specLoader);
  if (!sop) return refuse('no SOP is routed for this run');
  if (state.terminal) return refuse(`the run already ended (${state.terminal})`);
  if (terminal === 'accepted' && !(next.action === 'terminal-candidate' && next.terminal === 'accepted')) {
    return refuse(`not accepted: next action is ${next.action}${next.step ? ` ${next.step}` : ''}. Only facts end a run as accepted.`);
  }
  return { ok: true, append: [{ at: now(), kind: 'run.terminal', source: host, terminal }], message: `run ended: ${terminal}` };
}

function statusCard({ events, specLoader = loadSpec, hos = DEFAULT_HOS }) {
  const { sop, spec, next } = stateFor(events, specLoader);
  if (!sop) return null;
  return renderStepCard({ spec, action: next, hos });
}

module.exports = { MODES, WORK_KINDS, CURRENT_FILE, HOS_BIN, DEFAULT_HOS, runtimeMode, routedSop, runSlug, readCurrent, writeCurrent, stateFor, onHook, startRun, resolveStep, endRun, statusCard };

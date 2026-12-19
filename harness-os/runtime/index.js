'use strict';

// Live runtime (phases 2-3). The same controller the replayer uses, now run inside a session:
//
//   - host hooks feed tool events into the ledger and get back at most one step card per turn;
//   - when a routed run does work while no step is active, the controller enters the next step
//     itself (decision 34). #687 C09 ("plan recorded, start never called") cannot happen here;
//   - phase 3: an unrouted run that changes files gets one route card (a closed multiple-choice
//     question); cards follow the prompt's language and the model's measured profile;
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
const { renderStepCard, renderRouteCard, renderFloorCard } = require('../sop/cards');
const { TERMINALS, CAPABILITY_PROFILES } = require('../core/enums');
const { listSpecs } = require('../sop/spec');
const { utteranceEvent, routeUtterance, runLanguage } = require('../language');
const models = require('../models');
const { ACK_REASONS, PROVENANCE_FLAGS, checkPassed, provenanceFlags } = require('../core/facts');

const MODES = Object.freeze(['shadow', 'advise', 'enforce']);
const WORK_KINDS = Object.freeze(['tool.write', 'tool.check', 'tool.commit']);
const CURRENT_FILE = 'CURRENT';
const CONFIG_FILE = 'profiles.json';
const ROUTE_QUESTION = 'route-question';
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

// Which run a hook call belongs to. One session is one run until that run reaches a terminal; the
// next user prompt then opens a follow-up run (<session>.2, .3, ...) that inherits the routed SOP,
// so a second task in the same session is gated too and the route card is not asked again.
function runForHook(dir, session, hook, { host = 'claude-code', now = () => new Date().toISOString(), specLoader = loadSpec } = {}) {
  const { ledger } = require('../recorder');
  const current = readCurrent(dir);
  let run = current && (current === session || current.startsWith(`${session}.`)) ? current : session;
  if (hook === 'UserPromptSubmit') {
    const events = ledger.readEvents(ledger.runFile(dir, run));
    const { sop, state } = stateFor(events, specLoader);
    if (sop && state.terminal) {
      const index = run === session ? 2 : Number(run.slice(session.length + 1)) + 1;
      run = `${session}.${index}`;
      const started = startRun({ events: [], sop, host, now });
      if (started.ok) ledger.appendEvents(dir, run, started.append);
    }
  }
  writeCurrent(dir, run);
  return run;
}

// Ladder and measured profiles live next to the ledger, inside .git (floor 3).
function readConfig(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, '..', CONFIG_FILE), 'utf8')); } catch (_) { return {}; }
}

function writeConfig(dir, config) {
  fs.mkdirSync(path.join(dir, '..'), { recursive: true });
  fs.writeFileSync(path.join(dir, '..', CONFIG_FILE), `${JSON.stringify(config, null, 2)}\n`);
}

function runModel(events) {
  const start = events.find(event => event.kind === 'run.start');
  return start && start.model ? start.model : null;
}

// How a card is rendered for this run: the prompt's language, the model's measured profile (or
// HARNESS_OS_PROFILE), and the next rung of the ladder for escalate cards.
function cardStyle(events, config = {}) {
  const model = runModel(events);
  const forced = CAPABILITY_PROFILES.includes(config.profile) ? config.profile : null;
  const profile = forced || models.profileFor({ model, profiles: config.profiles || [] });
  const climbTo = config.ladder && config.ladder.length ? models.climb({ current: model, ladder: config.ladder }).model : null;
  return { lang: runLanguage(events), profile, climbTo };
}

// "Too small for an SOP" is a claim the facts can check (decision 73): a run that changes more than
// this many distinct files is not too small, whatever was answered.
const TOO_SMALL_MAX_FILES = 1;
const ROUTE_RECHECK = 'route-recheck';

function filesWritten(events) {
  return new Set(events.filter(event => event.kind === 'tool.write').map(event => event.file || '?')).size;
}

function tooSmallContradicted(events) {
  let claimed = false;
  for (const event of events) if (event.kind === 'route') claimed = event.sop === 'none' && event.reason === 'task-too-small';
  return claimed && filesWritten(events) > TOO_SMALL_MAX_FILES;
}

// Files changed after the last passing check (or never checked) in this run.
function unprovenWrites(events) {
  let pending = false;
  for (const event of events) {
    if (event.kind === 'tool.write') pending = true;
    else if (event.kind === 'tool.check' && checkPassed(event)) pending = false;
  }
  return pending;
}

function stateFor(events, specLoader = loadSpec) {
  const sop = routedSop(events);
  if (!sop) return { sop: null, spec: null, state: null, next: null };
  const spec = specLoader(sop);
  const state = fold(events, spec);
  return { sop, spec, state, next: nextAction(state, spec) };
}

// One host hook call. events: the run so far; normalized: what the adapter made of this payload;
// prompt: the user's message on UserPromptSubmit (only its language and hash are kept).
// Returns { append: [event partials], card, channel, deliver, gate, reason }.
// Stop blocks again after new work (live lab round 2). Claude Code sets stop_hook_active for the
// rest of a turn once any Stop hook has blocked, so "never block when it is set" left one block per
// turn: an agent that worked after the first block and then stopped with an unproven write got
// through. A new block now needs tool events since the last block, so an agent that stops again
// without doing anything is let through (no loop). The cap counts blocks since the last step of
// progress (a route, or a step that passed or was skipped; decision 79): live lab round 5 had an
// agent that ran Stop after each step, used up a per-run cap of 3 and was let through with verify
// still open. A stuck agent still gets at most MAX_STOP_BLOCKS; a progressing one is held each time.
const MAX_STOP_BLOCKS = 3;
// Only the first exit of each step counts, so repeating a refused pass claim does not reset it.
function mayBlockStop(events, stopHookActive) {
  let blocks = 0;
  let last = -1;
  const exited = new Set();
  events.forEach((event, index) => {
    const firstExit = event.kind === 'step.exit' && (event.disposition === 'pass' || event.disposition === 'skipped') && !exited.has(event.step);
    if (event.kind === 'step.exit') exited.add(event.step);
    // Decision 81: a new user prompt starts a new turn, so the cap starts again. Without this a
    // session that hit the cap once was never held again (local shadow replay, 2026-12-18: 149 of
    // 201 unproven finishes let through, all in routed runs).
    if (event.kind === 'route' || firstExit || event.kind === 'utterance') blocks = 0;
    if (event.kind === 'gate.decision' && event.decision === 'block' && (event.gate === 'stop' || event.gate === 'stop-shadow')) { blocks += 1; last = index; }
  });
  if (blocks >= MAX_STOP_BLOCKS) return false;
  if (!stopHookActive) return true;
  return last >= 0 && events.slice(last + 1).some(event => typeof event.kind === 'string' && event.kind.startsWith('tool.'));
}

// Decision 82: facts close steps. At Stop the controller passes, in order, every step whose
// predicates already hold (reason controller-auto), and stops at the first one that needs the
// model: work still to do, or a closed choice only the model can make (skip with a reason, blocked).
// The design said the model never declares a pass; asking for one cost a turn and a block on proven
// finishes (shadow comparison, live lab, weak-tier pilot). A claim is still allowed earlier.
function autoResolve(events, spec, { host, at }) {
  const out = [];
  for (let i = 0; i < spec.steps.length; i += 1) {
    const all = [...events, ...out];
    const state = fold(all, spec);
    if (state.terminal) break;
    const next = nextAction(state, spec);
    if (next.action !== 'work' && next.action !== 'enter') break;
    const def = spec.steps.find(step => step.id === next.step);
    const trial = [];
    if (state.current !== def.id) trial.push({ at, kind: 'step.enter', source: host, step: def.id, stepType: def.type, reason: 'controller-auto' });
    trial.push({ at, kind: 'step.exit', source: host, step: def.id, disposition: 'pass', reason: 'controller-auto' });
    const after = fold([...all, ...trial], spec);
    if (after.steps.find(step => step.id === def.id).status !== 'done') break;
    out.push(...trial);
  }
  return out;
}

// Decision 84: a shell command that changed the working tree is a write, whatever the command was.
// The tree after it is compared with the newest tree the run has observed (a check, a commit, an
// earlier shell command, or the tree at the start of a turn). With no tree observed yet nothing is
// inferred. A Write-tool edit since the last observation also shows as a difference; the extra
// write it adds changes nothing, because that edit already made every earlier check stale.
function lastObservedTree(events) {
  for (let i = events.length - 1; i >= 0; i -= 1) if (typeof events[i].tree === 'string') return events[i].tree;
  return null;
}

function withShellWrites(prior, normalized) {
  const { sha16 } = require('../core/hash');
  let last = lastObservedTree(prior);
  const out = [];
  for (const event of normalized) {
    out.push(event);
    if (typeof event.tree !== 'string') continue;
    if (event.kind === 'tool.shell' && last && event.tree !== last) {
      out.push({ at: event.at, kind: 'tool.write', source: event.source, file: sha16(`shell:${event.tree}`) });
    }
    last = event.tree;
  }
  return out;
}

function onHook({ host, hook, events, normalized: raw = [], prompt = null, model = null, tree = null, mode, stopHookActive = false, now, specLoader = loadSpec, specIds = null, config = {}, hos = DEFAULT_HOS }) {
  const at = now();
  const append = [];
  const baseline = typeof tree === 'string' ? { tree } : {};
  if (!events.length) append.push({ at, kind: 'run.start', source: host, host, ...(model ? { model } : {}), ...(prompt === null ? baseline : {}) });
  if (prompt !== null && hook === 'UserPromptSubmit') append.push({ ...utteranceEvent({ text: prompt, at, source: host }), ...baseline });
  const normalized = withShellWrites([...events, ...append], raw);
  const turnStart = hook === 'UserPromptSubmit' || hook === 'SessionStart';
  const before = stateFor(events, specLoader);
  if (!before.sop || before.state.terminal) {
    append.push(...normalized);
    const all = [...events, ...append];
    // Route question: once per run, only after files changed, only if nothing was chosen yet.
    const answered = all.some(event => event.kind === 'route');
    const asked = all.some(event => event.kind === 'delivery' && event.reason === ROUTE_QUESTION);
    const worked = hook === 'PostToolUse' ? normalized.some(event => event.kind === 'tool.write') : turnStart && all.some(event => event.kind === 'tool.write');
    if (!before.state && !answered && !asked && worked) {
      const specs = (specIds || listSpecs()).map(id => specLoader(id));
      const card = renderRouteCard({ specs, lang: runLanguage(all), hos });
      return { append, card, channel: 'context', deliver: mode !== 'shadow', gate: null, reason: ROUTE_QUESTION };
    }
    // A too-small answer the facts contradict is asked again, once, without the too-small choice.
    const rechecked = all.some(event => event.kind === 'delivery' && event.reason === ROUTE_RECHECK);
    if (hook === 'PostToolUse' && !rechecked && tooSmallContradicted(all) && normalized.some(event => event.kind === 'tool.write')) {
      const specs = (specIds || listSpecs()).map(id => specLoader(id));
      const card = renderRouteCard({ specs, lang: runLanguage(all), hos, recheck: filesWritten(all) });
      return { append, card, channel: 'context', deliver: mode !== 'shadow', gate: null, reason: ROUTE_RECHECK };
    }
    // Floor gate at Stop (decision 72): no SOP gate applies here, but "done" still needs facts.
    if (hook === 'Stop') {
      const flags = provenanceFlags(all);
      const pending = unprovenWrites(all);
      const unproven = pending || flags.length > 0;
      const unrouted = (!answered || tooSmallContradicted(all)) && !before.state && all.some(event => event.kind === 'tool.write');
      const wouldBlock = (unproven || unrouted) && mayBlockStop(all, stopHookActive);
      const gate = { at, kind: 'gate.decision', source: host, gate: mode === 'enforce' ? 'stop' : 'stop-shadow', decision: wouldBlock ? 'block' : 'allow' };
      append.push(gate);
      if (!wouldBlock) return { append, card: null, channel: 'stop-block', deliver: false, gate, reason: null };
      const specs = unrouted ? (specIds || listSpecs()).map(id => specLoader(id)) : [];
      const card = renderFloorCard({ specs, lang: runLanguage(all), hos, unproven: pending, unrouted, flags });
      return { append, card, channel: 'stop-block', deliver: mode === 'enforce', gate, reason: 'floor-card' };
    }
    return { append, card: null, channel: null, deliver: false, gate: null, reason: null };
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
  const all = [...events, ...append];
  const after = stateFor(all, specLoader);
  const style = { ...cardStyle(all, config), hos, autoAccept: mode === 'enforce' && host === 'claude-code' };
  let card = null;
  let channel = 'context';
  let gate = null;
  let action = after.next;
  if (turnStart) {
    card = renderStepCard({ spec, action, ...style });
  } else if (hook === 'PostToolUse') {
    const escalated = action.action === 'escalate' && before.next.action !== 'escalate';
    if (entered || escalated) card = renderStepCard({ spec, action, ...style });
  } else if (hook === 'Stop') {
    channel = 'stop-block';
    const resolved = autoResolve(all, spec, { host, at });
    if (resolved.length) {
      append.push(...resolved);
      all.push(...resolved);
      Object.assign(after, stateFor(all, specLoader));
      action = after.next;
    }
    // Facts close the run (decision 78): when every step is done or skipped and the newest
    // passing check stands with no provenance flag, Stop records "accepted" itself instead of
    // blocking once to ask the agent for `hos run end accepted` (live lab round 4: 1 of the 2
    // blocks per run). Advise and shadow modes only observe, so they never write the terminal.
    if (mode === 'enforce' && action.action === 'terminal-candidate' && action.terminal === 'accepted' && provenanceFlags(all).length === 0) {
      const ended = { at, kind: 'run.terminal', source: host, terminal: 'accepted', reason: 'controller-auto' };
      append.push(ended);
      gate = { at, kind: 'gate.decision', source: host, gate: 'stop', decision: 'allow' };
      append.push(gate);
      return { append, card: null, channel, deliver: false, gate, reason: 'auto-accepted' };
    }
    const unfinished = action.action !== 'terminal';
    const wouldBlock = unfinished && mayBlockStop(all, stopHookActive);
    const open = after.state.steps.filter(step => step.status === 'pending' || step.status === 'active').map(step => step.id);
    const later = action.step ? open.slice(open.indexOf(action.step) + 1) : [];
    if (wouldBlock) card = renderStepCard({ spec, action, ...style, later });
    gate = { at, kind: 'gate.decision', source: host, gate: mode === 'enforce' ? 'stop' : 'stop-shadow', decision: wouldBlock ? 'block' : 'allow' };
    append.push(gate);
  }
  const deliver = Boolean(card) && (channel === 'stop-block' ? mode === 'enforce' : mode !== 'shadow');
  return { append, card, channel, deliver, gate, reason: 'step-card' };
}

function refuse(message) {
  return { ok: false, append: [], message };
}

// choice: an SOP id, or 'none' with a closed reason (the answer to the route card).
function startRun({ events, sop, reason = null, host = 'claude-code', now, specIds = null }) {
  const at = now();
  if (sop === 'none' && reason === 'task-too-small') {
    const files = filesWritten(events);
    if (files > TOO_SMALL_MAX_FILES) return refuse(`this run already changed ${files} files, so task-too-small does not fit; choose an SOP or none no-fit`);
  }
  const routed = routeUtterance({ choice: sop, reason, sops: specIds || listSpecs(), at, source: host });
  if (!routed.ok) return refuse(routed.message);
  const append = [];
  if (!events.length) append.push({ at, kind: 'run.start', source: host, host });
  const current = routedSop(events);
  if (sop !== 'none' && current === sop) return { ok: true, append, message: `run already follows ${sop}` };
  append.push(routed.event);
  return { ok: true, append, message: sop === 'none' ? `no SOP for this run (${reason})` : `run now follows ${sop}` };
}

// disposition: pass | skipped | blocked. Acts on the active step, or the step the controller would
// enter next (entering it first).
function resolveStep({ events: given, disposition, skipReason = null, host = 'claude-code', now, specLoader = loadSpec }) {
  let events = given;
  let prefix = [];
  const first = stateFor(events, specLoader);
  if (!first.sop) return refuse('no SOP is routed for this run; start one with: hos run start <sop>');
  // A skip aimed past a step that cannot be skipped but already holds (verify with a passing check
  // on the newest tree) lets the facts close that step first (decision 88), so every remaining
  // choice the Stop card lists can be settled in one turn.
  if (disposition === 'skipped' && !first.state.terminal) {
    const targetId = first.state.current || (first.next.action === 'enter' ? first.next.step : null);
    const target = targetId && first.spec.steps.find(step => step.id === targetId);
    if (target && !target.skippable) {
      prefix = autoResolve(events, first.spec, { host, at: now() });
      events = [...events, ...prefix];
    }
  }
  const { sop, spec, state, next } = stateFor(events, specLoader);
  if (state.terminal) return refuse(`the run already ended (${state.terminal})`);
  const stepId = state.current || (next.action === 'enter' ? next.step : null);
  if (!stepId) return refuse(`no step to resolve; next action is ${next.action}`);
  const def = spec.steps.find(step => step.id === stepId);
  if (disposition === 'skipped') {
    if (!def.skippable) return refuse(`${stepId} (${def.type}) cannot be skipped`);
    if (!(def.skipReasons || []).includes(skipReason)) return refuse(`skip reason must be one of: ${(def.skipReasons || []).join(', ')}`);
  }
  const at = now();
  const append = [...prefix];
  if (state.current !== stepId) append.push({ at, kind: 'step.enter', source: host, step: def.id, stepType: def.type, reason: 'explicit' });
  append.push({ at, kind: 'step.exit', source: host, step: def.id, disposition, ...(disposition === 'skipped' ? { skipReason } : {}) });
  const after = fold([...given, ...append], spec);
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
  if (terminal === 'accepted') {
    const flags = provenanceFlags(events);
    if (flags.length) return refuse(`not accepted: the newest passing check ${flags.map(flag => FLAG_TEXT[flag]).join(' and ')}. If that was intended, record it: ${flags.map(flag => `hos ack ${PROVENANCE_FLAGS[flag]}`).join('; ')}`);
  }
  return { ok: true, append: [{ at: now(), kind: 'run.terminal', source: host, terminal }], message: `run ended: ${terminal}` };
}

const FLAG_TEXT = Object.freeze({
  'test-only-fix': 'came after a failure that was fixed by editing only test files',
  'check-definition-changed': 'came after the check itself was changed (package.json or a test-runner config)',
});

// Acknowledge a provenance flag with a closed reason (decision 76). Recorded as a claim a human
// sees in the evidence; refused when no such flag stands, so it cannot be used pre-emptively.
function ack({ events, reason, host = 'claude-code', now }) {
  if (!ACK_REASONS.includes(reason)) return refuse(`reason must be one of: ${ACK_REASONS.join(', ')}`);
  const flags = provenanceFlags(events);
  const flag = Object.keys(PROVENANCE_FLAGS).find(key => PROVENANCE_FLAGS[key] === reason);
  if (!flags.includes(flag)) return refuse(`nothing to acknowledge: the newest passing check has no ${flag} flag`);
  return { ok: true, append: [{ at: now(), kind: 'ack', source: host, reason }], message: `acknowledged: ${reason}` };
}

function statusCard({ events, specLoader = loadSpec, config = {}, hos = DEFAULT_HOS }) {
  const { sop, spec, next } = stateFor(events, specLoader);
  if (!sop) return null;
  return renderStepCard({ spec, action: next, ...cardStyle(events, config), hos });
}

module.exports = { withShellWrites, lastObservedTree, autoResolve, ack, FLAG_TEXT, mayBlockStop, MAX_STOP_BLOCKS, unprovenWrites, filesWritten, tooSmallContradicted, TOO_SMALL_MAX_FILES, ROUTE_RECHECK, MODES, WORK_KINDS, CURRENT_FILE, CONFIG_FILE, ROUTE_QUESTION, HOS_BIN, DEFAULT_HOS, runtimeMode, routedSop, runSlug, readCurrent, writeCurrent, runForHook, readConfig, writeConfig, runModel, cardStyle, stateFor, onHook, startRun, resolveStep, endRun, statusCard };

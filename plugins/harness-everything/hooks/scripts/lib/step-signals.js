'use strict';

// Step signals for the iterative-single workflow (docs/iterative-single-step-signals.md).
//
// Two sources, never mixed:
//   observed — facts a hook records while the step is active (writes, checks,
//              commits, skill loads, other shell actions). The model fills nothing.
//   choice   — the one thing a hook cannot see: why a step was skipped. A closed
//              set of options, no free-text "other".
// A cross-check compares the two and marks a step `suspect` when they disagree.
// Signals are data for System One / Harness² training. They never block a tool,
// a step disposition or Stop.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const FACTS_FILE = 'step-facts.jsonl';
const SIGNALS_SCHEMA_VERSION = 1;
const STRATEGY = 'iterative-single';
const MAX_FACT_BYTES = 2 * 1024 * 1024;

// Closed choice set for `step --disposition skipped`. Order here is the order in help text;
// see the design doc for the bias controls around it.
const SKIP_REASONS = Object.freeze({
  'step-insufficient': 'The step as written does not fit this situation; something else was done instead.',
  'not-applicable': 'The step has nothing to act on in this task.',
  'covered-by-other-step': 'Another step in this workflow already produced what this step asks for.',
  'task-too-small': 'The task is too small for this step to change the result.',
});

// Step types whose skip would leave the workflow without its safety net.
const UNSKIPPABLE_STEP_TYPES = new Set(['verification']);

// Heuristic only: used to flag, never to block.
const SMALL_TASK_MAX_FILES = 3;

const WRITE_TOOLS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit']);
const SHELL_TOOLS = new Set(['Bash', 'PowerShell', 'shell', 'exec_command', 'local_shell', 'container.exec']);

function sha16(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, 16);
}

function factsPath(sessionDir) {
  return path.join(sessionDir, FACTS_FILE);
}

function appliesTo(workflow) {
  return Boolean(workflow && workflow.strategy === STRATEGY && workflow.state === 'running');
}

function toolFailed(payload) {
  const event = String(payload.hook_event_name || payload.hookEventName || '');
  if (event === 'PostToolUseFailure' || payload.error) return true;
  const response = payload.tool_response ?? payload.toolResponse;
  if (typeof response === 'string') return /^\s*(error|failed|failure|apply_patch verification failed)\b/i.test(response);
  if (!response || typeof response !== 'object') return false;
  if (response.is_error === true || response.isError === true || response.success === false || response.ok === false) return true;
  const code = response.exitCode ?? response.exit_code;
  return typeof code === 'number' && code !== 0;
}

function patchedFiles(text) {
  return [...String(text || '').matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm)].map(match => match[1].trim());
}

function shellSegments(command) {
  return String(command || '').split(/&&|\|\||;|\||\r?\n/).map(segment => segment.trim()).filter(Boolean);
}

function isGitCommitSegment(segment) {
  const tokens = segment.split(/\s+/).filter(token => !/^[A-Z_][A-Z0-9_]*=/.test(token));
  while (['sudo', 'env', 'time'].includes(tokens[0])) tokens.shift();
  if (tokens[0] !== 'git') return false;
  let i = 1;
  while (i < tokens.length && tokens[i].startsWith('-')) i += (['-C', '-c'].includes(tokens[i]) ? 2 : 1);
  return tokens[i] === 'commit';
}

const READ_ONLY_RE = /^(?:cat|head|tail|less|more|ls|dir|pwd|echo|printf|grep|rg|find|fd|wc|stat|file|which|type|tree|sed\s+-n|awk|jq|diff|git\s+(?:status|log|show|diff|branch|rev-parse|remote|ls-files|blame|grep))\b/;

// Turns one PostToolUse payload into zero or more content-free facts.
// No command text, file path or output is stored: files are hashed, commands are classed.
function classifyTool(payload, options = {}) {
  const tool = String(payload.tool_name || payload.toolName || '');
  const input = payload.tool_input || payload.toolInput || {};
  const failed = toolFailed(payload);
  const cwd = payload.cwd || options.root || process.cwd();
  const at = options.now || new Date().toISOString();
  const facts = [];
  const write = file => {
    if (!file || failed) return;
    const absolute = path.isAbsolute(file) ? file : path.resolve(cwd, file);
    facts.push({ at, kind: 'write', file: sha16(absolute) });
  };

  if (WRITE_TOOLS.has(tool)) {
    write(input.file_path || input.notebook_path || input.path);
  } else if (tool === 'apply_patch' || tool === 'ApplyPatch') {
    const text = typeof input === 'string' ? input : (input.command || input.input || input.patch || '');
    for (const file of patchedFiles(Array.isArray(text) ? text.join('\n') : text)) write(file);
  } else if (SHELL_TOOLS.has(tool)) {
    const raw = typeof input === 'string' ? input : (input.command || input.cmd || '');
    const command = Array.isArray(raw) ? raw.join(' ') : String(raw || '');
    // The workflow controller's own calls are bookkeeping, not work on the task.
    if (/workflow-disposition\.js/.test(command)) return facts;
    const patched = patchedFiles(command);
    if (patched.length) {
      for (const file of patched) write(file);
      return facts;
    }
    const verifies = options.isVerification ? options.isVerification(command, cwd) : false;
    const commits = shellSegments(command).some(isGitCommitSegment);
    if (verifies) facts.push({ at, kind: 'check', ok: !failed });
    if (commits) facts.push({ at, kind: 'commit', ok: !failed });
    if (!verifies && !commits) {
      const readOnly = shellSegments(command).every(segment => READ_ONLY_RE.test(segment) || /^cd\b/.test(segment));
      if (!readOnly) facts.push({ at, kind: 'shell', ok: !failed });
    }
  } else if (tool === 'Skill' && !failed) {
    const name = String(input.skill || input.name || input.command || '').trim();
    if (name) facts.push({ at, kind: 'skill', name: name.includes(':') ? name.slice(name.lastIndexOf(':') + 1) : name });
  } else if (tool === 'Read' && !failed) {
    const file = String(input.file_path || '');
    if (/[\\/]SKILL\.md$/.test(file)) facts.push({ at, kind: 'skill', name: path.basename(path.dirname(file)) });
  }
  return facts;
}

function defaultIsVerification(command, cwd) {
  try {
    const { isVerificationCommand } = require('../../../scripts/lib/verification-contract');
    return isVerificationCommand(command, { cwd });
  } catch (_) {
    return false;
  }
}

// Hook entry: fail-open, silent. Only writes while an iterative-single workflow is running.
function recordToolFacts(payload, options = {}) {
  if (!payload || typeof payload !== 'object') return [];
  const event = String(payload.hook_event_name || payload.hookEventName || '');
  if (event !== 'PostToolUse' && event !== 'PostToolUseFailure') return [];
  const { loadWorkflow } = options.runtime || require('./workflow-runtime');
  const context = loadWorkflow(payload);
  if (!appliesTo(context.workflow)) return [];
  const facts = classifyTool(payload, { root: context.root, isVerification: options.isVerification || defaultIsVerification });
  if (!facts.length) return [];
  const file = factsPath(context.sessionDir);
  try { if (fs.statSync(file).size > MAX_FACT_BYTES) return []; } catch (_) {}
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, facts.map(fact => JSON.stringify({ workflowId: context.workflow.workflowId, ...fact })).join('\n') + '\n', { mode: 0o600 });
  return facts;
}

function readFacts(sessionDir, workflowId) {
  let text;
  try { text = fs.readFileSync(factsPath(sessionDir), 'utf8'); }
  catch (_) { return null; }
  const facts = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const fact = JSON.parse(line);
      if (fact && fact.workflowId === workflowId && Number.isFinite(Date.parse(fact.at))) facts.push(fact);
    } catch (_) {}
  }
  return facts;
}

function between(facts, fromIso, toIso) {
  const from = Date.parse(fromIso || 0) || 0;
  const to = Date.parse(toIso) || Infinity;
  return facts.filter(fact => {
    const at = Date.parse(fact.at);
    return at >= from && at <= to;
  });
}

function summarize(facts) {
  const files = new Set();
  const skills = new Set();
  const summary = { writes: 0, filesWritten: 0, checks: 0, checksFailed: 0, commits: 0, otherShell: 0, skillsLoaded: [] };
  for (const fact of facts) {
    if (fact.kind === 'write') { summary.writes++; files.add(fact.file); }
    else if (fact.kind === 'check') { summary.checks++; if (!fact.ok) summary.checksFailed++; }
    else if (fact.kind === 'commit' && fact.ok) summary.commits++;
    else if (fact.kind === 'shell') summary.otherShell++;
    else if (fact.kind === 'skill') skills.add(fact.name);
  }
  summary.filesWritten = files.size;
  summary.skillsLoaded = [...skills].sort();
  return summary;
}

// A check counts as fresh only when it passed after the last write of the whole run.
function freshCheck(runFacts, untilIso) {
  const until = Date.parse(untilIso) || Infinity;
  const upTo = runFacts.filter(fact => Date.parse(fact.at) <= until);
  const lastWrite = Math.max(0, ...upTo.filter(fact => fact.kind === 'write').map(fact => Date.parse(fact.at)));
  const checksAfter = upTo.filter(fact => fact.kind === 'check' && Date.parse(fact.at) >= lastWrite);
  if (!checksAfter.length) return 'none';
  return checksAfter[checksAfter.length - 1].ok ? 'pass' : 'fail';
}

// The fact that shows a step type's own work happened.
const CHARACTERISTIC = Object.freeze({
  'behavior-change': summary => summary.filesWritten > 0,
  'doc-change': summary => summary.filesWritten > 0,
  commit: summary => summary.commits > 0,
  // A review leaves no trace a hook can see, so review skips are not cross-checked.
  review: null,
  verification: summary => summary.checks > 0,
});

function crossCheck(step, window, run, runFacts, untilIso) {
  const suspect = [];
  const acted = CHARACTERISTIC[step.stepType] || null;
  if (step.status === 'pass') {
    if (['behavior-change', 'doc-change'].includes(step.stepType) && window.filesWritten === 0) suspect.push('pass-without-writes');
    if (step.stepType === 'behavior-change' && window.checks === 0) suspect.push('behavior-change-without-check');
    if (step.stepType === 'commit' && window.commits === 0) suspect.push('pass-without-commit');
    if (step.stepType === 'review' && window.filesWritten > 0) suspect.push('review-with-writes');
    if (step.stepType === 'verification') {
      const fresh = freshCheck(runFacts, untilIso);
      if (fresh === 'none') suspect.push('verification-pass-without-fresh-check');
      if (fresh === 'fail') suspect.push('verification-pass-after-failed-check');
    }
    for (const binding of step.requiredBindings || []) {
      if (binding.status === 'loaded' && !run.skillsLoaded.includes(binding.id)) suspect.push(`binding-loaded-not-observed:${binding.id}`);
    }
  } else if (step.status === 'skipped') {
    const reason = step.skipReason;
    if (acted && (reason === 'not-applicable' || reason === 'task-too-small') && acted(window)) suspect.push('skipped-but-acted');
    if (reason === 'step-insufficient' && window.writes + window.checks + window.commits + window.otherShell === 0) {
      suspect.push('insufficient-without-alternative-action');
    }
    if (acted && reason === 'covered-by-other-step' && !acted(run)) suspect.push('covered-claim-unobserved');
    if (reason === 'task-too-small' && run.filesWritten > SMALL_TASK_MAX_FILES) suspect.push('task-too-small-but-wide-change');
  }
  return suspect;
}

// Builds the signal record stored on a step when it receives a disposition.
// `facts === null` means no ledger exists (hook absent on this host): the step is
// `unobserved`, which training must read as unknown rather than consistent.
function stepSignals(step, facts, nowIso) {
  const choice = step.status === 'skipped' ? { skipReason: step.skipReason } : null;
  if (facts === null) {
    return { v: SIGNALS_SCHEMA_VERSION, observed: null, choice, consistency: 'unobserved', suspect: [] };
  }
  const window = summarize(between(facts, step.activatedAt, nowIso));
  const run = summarize(between(facts, null, nowIso));
  const suspect = crossCheck(step, window, run, facts, nowIso);
  return {
    v: SIGNALS_SCHEMA_VERSION,
    window: { from: step.activatedAt || null, to: nowIso },
    observed: window,
    choice,
    consistency: suspect.length ? 'suspect' : 'consistent',
    suspect,
  };
}

// One row per step for export: what happened to every step, reached or not.
function workflowSignalSummary(set, facts) {
  const steps = (set?.requirements || []).filter(item => item && item.stepType);
  return {
    v: SIGNALS_SCHEMA_VERSION,
    strategy: set?.activeStrategy || null,
    ledger: facts === null ? 'absent' : 'present',
    steps: steps.map(step => ({
      id: step.id,
      order: step.order,
      stepType: step.stepType,
      outcome: ['pass', 'skipped', 'blocked'].includes(step.status) ? step.status
        : (step.activatedAt ? 'active' : 'not-reached'),
      choice: step.signals?.choice || null,
      consistency: step.signals?.consistency || null,
      suspect: step.signals?.suspect || [],
    })),
  };
}

function stampActivation(set, nowIso) {
  if (!set || set.activeStrategy !== STRATEGY || !set.activeStepId) return;
  const step = set.requirements.find(item => item.id === set.activeStepId);
  if (step && !step.activatedAt) step.activatedAt = nowIso;
}

module.exports = {
  FACTS_FILE,
  SIGNALS_SCHEMA_VERSION,
  STRATEGY,
  SKIP_REASONS,
  UNSKIPPABLE_STEP_TYPES,
  SMALL_TASK_MAX_FILES,
  appliesTo,
  classifyTool,
  recordToolFacts,
  readFacts,
  summarize,
  freshCheck,
  stepSignals,
  workflowSignalSummary,
  stampActivation,
};

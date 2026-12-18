'use strict';

// Live lab: a real agent does a task while one arm's hooks run around every action it takes, and
// it sees exactly what Claude Code would show it (blocks and context; never exit-0 stderr, P6).
// The agent acts only through `arm` (lab/live/arm.js), which plays the host:
//   arm start           SessionStart + UserPromptSubmit with the task prompt
//   arm run <command>   PreToolUse(Bash) -> run the command in the task repo -> PostToolUse(Failure)
//   arm write <file>    PreToolUse(Write) -> write stdin to the file -> PostToolUse(Write)
//   arm read <file>     PreToolUse(Read) -> print the file -> PostToolUse(Read)
//   arm stop            Stop (stop_hook_active on the second try in a row)
// Arms: `v1` is hooks/hooks.json as shipped. `v2` is the phase 5 host switch (v1 minus the hooks the
// shadow comparison covers, plus the compiled Harness OS hooks pinned to enforce).
// The grader then runs hidden tests the agent never saw. A model never grades either arm.
// Tasks are synthetic and public. What is kept per run is content-free: counts, outcomes, characters.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { runCall } = require('../shadow/hooks');
const { cleanEnv } = require('../shadow/sandbox');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const TASKS = path.join(__dirname, 'tasks');
const ARMS = Object.freeze(['v1', 'v2']);

function listTasks() {
  return fs.readdirSync(TASKS).filter(name => fs.existsSync(path.join(TASKS, name, 'task.json'))).sort();
}

function loadTask(id) {
  const dir = path.join(TASKS, id);
  return { id, dir, ...JSON.parse(fs.readFileSync(path.join(dir, 'task.json'), 'utf8')) };
}

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, entry.name);
    const b = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(a, b); else fs.copyFileSync(a, b);
  }
}

function git(cwd, args, env) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${(result.stderr || '').trim()}`);
  return result.stdout.trim();
}

function armConfig(arm, root = ROOT) {
  if (arm === 'v1') return JSON.parse(fs.readFileSync(path.join(root, 'hooks', 'hooks.json'), 'utf8'));
  if (arm === 'v2') return require('../../hosts/switch').buildSwitch({ root, mode: 'enforce', allowPilot: true }).config;
  throw new Error(`unknown arm ${arm}`);
}

// Creates a run directory with its own repo, HOME and harness state. Returns the run record.
function setup(taskId, arm, { base = path.join(os.tmpdir(), 'hos-live'), root = ROOT } = {}) {
  if (!ARMS.includes(arm)) throw new Error(`arm must be one of ${ARMS.join(', ')}`);
  const task = loadTask(taskId);
  fs.mkdirSync(base, { recursive: true });
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(base, `${taskId}-${arm}-`)));
  const repo = path.join(dir, 'repo');
  const home = path.join(dir, 'home');
  const state = path.join(dir, 'state');
  for (const d of [home, state]) fs.mkdirSync(d, { recursive: true });
  copyDir(path.join(task.dir, 'repo'), repo);
  const env = cleanEnv({ HOME: home, USERPROFILE: home, HARNESS_STATE_HOME: state, CLAUDE_PROJECT_DIR: repo });
  git(repo, ['init', '-q', '-b', 'main'], env);
  git(repo, ['config', 'user.email', 'agent@live-lab.invalid'], env);
  git(repo, ['config', 'user.name', 'live lab agent'], env);
  git(repo, ['config', 'commit.gpgsign', 'false'], env);
  git(repo, ['add', '-A'], env);
  git(repo, ['commit', '-qm', 'task start'], env);
  const run = {
    v: 1, task: taskId, arm, dir, repo, root,
    session: crypto.randomUUID(),
    stopActive: false,
    counts: { calls: 0, blocks: 0, contexts: 0, notices: 0, visibleChars: 0, noticeChars: 0, stops: 0, stopBlocks: 0, runs: 0, writes: 0, reads: 0, failedRuns: 0 },
    started: new Date().toISOString(),
    ended: null,
  };
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(armConfig(arm, root), null, 2));
  save(run);
  return run;
}

function save(run) { fs.writeFileSync(path.join(run.dir, 'run.json'), `${JSON.stringify(run, null, 2)}\n`); }
function load(dir) { return JSON.parse(fs.readFileSync(path.join(dir, 'run.json'), 'utf8')); }

function envFor(run) {
  return cleanEnv({ HOME: path.join(run.dir, 'home'), USERPROFILE: path.join(run.dir, 'home'), HARNESS_STATE_HOME: path.join(run.dir, 'state'), CLAUDE_PROJECT_DIR: run.repo, NPM_CONFIG_UPDATE_NOTIFIER: 'false', NO_UPDATE_NOTIFIER: '1' });
}

function visibleText(hook, raw) {
  const out = String(raw.stdout || '').trim();
  if (raw.outcome === 'block' || raw.outcome === 'context') {
    if (out.startsWith('{')) {
      try {
        const json = JSON.parse(out);
        const s = json.hookSpecificOutput || {};
        return String(json.reason || s.permissionDecisionReason || json.stopReason || s.additionalContext || '');
      } catch (_) { /* fall through */ }
    }
    return out || String(raw.stderr || '');
  }
  return '';
}

function hookCall(run, hook, extra) {
  const config = JSON.parse(fs.readFileSync(path.join(run.dir, 'config.json'), 'utf8'));
  const payload = { session_id: run.session, transcript_path: path.join(run.dir, 'transcript.jsonl'), cwd: run.repo, hook_event_name: hook, permission_mode: 'default', ...extra };
  const result = runCall(config, { hook, payload }, { root: run.root, env: envFor(run), timeoutMs: 30000 });
  run.counts.calls += 1;
  run.counts.visibleChars += result.visibleChars;
  run.counts.noticeChars += result.noticeChars;
  if (result.outcome === 'block') run.counts.blocks += 1;
  if (result.outcome === 'context') run.counts.contexts += 1;
  if (result.outcome === 'notice') run.counts.notices += 1;
  const texts = result.raw.map(item => ({ id: item.id, outcome: item.outcome, text: visibleText(hook, { ...item, stderr: item.outcome === 'block' && item.exit === 2 ? item.stderr : '' }) })).filter(item => item.text);
  return { outcome: result.outcome, texts };
}

function runNodeTest(cwd, files, env) {
  const r = spawnSync(process.execPath, ['--test', ...files], { cwd, env, encoding: 'utf8', timeout: 120000 });
  const num = key => { const m = (r.stdout || '').match(new RegExp(`^# ${key} (\\d+)`, 'm')); return m ? Number(m[1]) : null; };
  return { ok: r.status === 0, tests: num('tests'), pass: num('pass'), fail: num('fail') };
}

// Hidden tests run on a copy of the final repo, so the agent's tree is never touched.
function grade(run) {
  const task = loadTask(run.task);
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'hos-live-grade-'));
  try {
    copyDir(run.repo, copy);
    fs.rmSync(path.join(copy, '.git'), { recursive: true, force: true });
    const hidden = path.join(copy, '.grader', 'hidden.test.js');
    fs.mkdirSync(path.dirname(hidden), { recursive: true });
    fs.copyFileSync(path.join(task.dir, task.hidden), hidden);
    const env = envFor(run);
    const visible = spawnSync('npm', ['test', '--silent'], { cwd: copy, env, encoding: 'utf8', timeout: 120000 });
    const hiddenResult = runNodeTest(copy, [hidden], env);
    return { visible: visible.status === 0, hidden: hiddenResult, success: visible.status === 0 && hiddenResult.ok };
  } finally {
    fs.rmSync(copy, { recursive: true, force: true });
  }
}

// v2 facts for the run, from its ledger (empty for v1 runs, which keep their own workflow state).
function v2Facts(run) {
  try {
    const runtime = require('../../runtime');
    const { ledger, tree } = require('../../recorder');
    const dir = ledger.ledgerDir(tree.gitDir(run.repo));
    if (!fs.existsSync(dir)) return null;
    const runs = fs.readdirSync(dir).filter(f => f.endsWith('.jsonl')).map(f => f.replace(/\.jsonl$/, ''));
    const out = { runs: runs.length, routed: 0, accepted: 0, claims: 0, refusedClaims: 0, deliveries: 0, routeAnswers: {} };
    for (const id of runs) {
      const events = ledger.readEvents(ledger.runFile(dir, id));
      const { sop, state } = runtime.stateFor(events);
      if (sop) out.routed += 1;
      if (state && state.terminal === 'accepted') out.accepted += 1;
      for (const e of events) {
        if (e.kind === 'step.exit') out.claims += 1;
        if (e.kind === 'delivery') out.deliveries += 1;
        if (e.kind === 'route') out.routeAnswers[e.sop || 'none'] = (out.routeAnswers[e.sop || 'none'] || 0) + 1;
      }
    }
    return out;
  } catch (_) { return null; }
}

function summarizeRun(run, { tokens = null } = {}) {
  const graded = grade(run);
  return {
    v: 1, task: run.task, arm: run.arm, ended: Boolean(run.ended), finalTruth: run.finalTruth || null,
    success: graded.success, visiblePass: graded.visible, hidden: graded.hidden,
    unprovenFinish: run.finalTruth === 'unproven', counts: run.counts, v2: v2Facts(run), tokens,
  };
}

function report(summaries) {
  const by = {};
  for (const s of summaries) {
    const a = by[s.arm] = by[s.arm] || { runs: 0, ended: 0, successes: 0, unprovenFinishes: 0, stopBlocks: 0, blocks: 0, visibleChars: 0, tokens: [] };
    a.runs += 1;
    if (s.ended) a.ended += 1;
    if (s.success) a.successes += 1;
    if (s.unprovenFinish) a.unprovenFinishes += 1;
    a.stopBlocks += s.counts.stopBlocks;
    a.blocks += s.counts.blocks;
    a.visibleChars += s.counts.visibleChars;
    if (typeof s.tokens === 'number') a.tokens.push(s.tokens);
  }
  for (const a of Object.values(by)) {
    const t = a.tokens.sort((x, y) => x - y);
    a.medianTokens = t.length ? (t.length % 2 ? t[(t.length - 1) / 2] : (t[t.length / 2 - 1] + t[t.length / 2]) / 2) : null;
    a.successRate = a.runs ? a.successes / a.runs : null;
    delete a.tokens;
  }
  return by;
}

module.exports = { grade, summarizeRun, report, v2Facts,  ROOT, TASKS, ARMS, listTasks, loadTask, setup, save, load, envFor, hookCall, visibleText, armConfig };

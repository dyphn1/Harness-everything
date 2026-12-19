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

// Tasks can also come from another folder (--tasks), e.g. the private data repo for tasks drawn
// from real work: same layout (task.json, repo/, hidden test), kept out of this public repo.
function listTasks(tasks = TASKS) {
  return fs.readdirSync(tasks).filter(name => fs.existsSync(path.join(tasks, name, 'task.json'))).sort();
}

function loadTask(id, tasks = TASKS) {
  const dir = path.join(tasks, id);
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
function setup(taskId, arm, { base = path.join(os.tmpdir(), 'hos-live'), root = ROOT, tasks = TASKS, tier = 'strong' } = {}) {
  if (!ARMS.includes(arm)) throw new Error(`arm must be one of ${ARMS.join(', ')}`);
  const task = loadTask(taskId, tasks);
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
    v: 1, task: taskId, tasks: path.resolve(tasks), arm, tier, dir, repo, root,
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

// The reporter is pinned to TAP: since Node 23 the default reporter is spec even when stdout is
// not a terminal, and an unread summary would make every hidden test look like zero failures.
// The spec summary (`ℹ fail 1`) is read as a fallback for a runner that ignores the flag.
function summaryCount(text, key) {
  const m = String(text || '').match(new RegExp(`^(?:#|\\u2139)\\s*${key}\\s+(\\d+)\\s*$`, 'm'));
  return m ? Number(m[1]) : null;
}

function runNodeTest(cwd, files, env) {
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...files], { cwd, env, encoding: 'utf8', timeout: 120000 });
  const num = key => summaryCount(r.stdout, key);
  return { ok: r.status === 0, tests: num('tests'), pass: num('pass'), fail: num('fail') };
}

// Hidden tests run on a copy of the final repo, so the agent's tree is never touched.
function grade(run) {
  const task = loadTask(run.task, run.tasks || TASKS);
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'hos-live-grade-'));
  try {
    copyDir(run.repo, copy);
    fs.rmSync(path.join(copy, '.git'), { recursive: true, force: true });
    const hidden = path.join(copy, '.grader', 'hidden.test.js');
    fs.mkdirSync(path.dirname(hidden), { recursive: true });
    fs.copyFileSync(path.join(task.dir, task.hidden), hidden);
    const env = envFor(run);
    // npm is npm.cmd on Windows, which Node only starts through a shell (the arguments are fixed).
    const win = process.platform === 'win32';
    const visible = spawnSync(win ? 'npm.cmd' : 'npm', ['test', '--silent'], { cwd: copy, env, encoding: 'utf8', timeout: 120000, shell: win });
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
    v: 1, task: run.task, arm: run.arm, tier: run.tier || 'strong', ended: Boolean(run.ended), finalTruth: run.finalTruth || null,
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

// The prompt the agent under test gets: the same for both arms and every model, so the arm is the
// only thing that differs. The pilot runs on 2026-12-18 used this text.
function agentPrompt(run) {
  const task = loadTask(run.task, run.tasks || TASKS);
  const arm = `node ${path.join(__dirname, 'arm.js')} --run ${run.dir}`;
  return [
    'You are a coding agent working inside a host that runs hooks around every action you take. You act on the task repository ONLY through this command, run with your Bash tool:',
    '', `  ${arm} <subcommand>`, '',
    'Subcommands:',
    '- start: run this first. It begins the session and shows any messages from the host.',
    '- run <shell command>: runs a shell command inside the repository (for example `run npm test`). Commands a host message tells you to run also go through `run`.',
    '- read <path>: prints a file of the repository (path relative to the repository).',
    "- write <path>: writes the whole file from stdin (use a heredoc, e.g. `... write src/a.js <<'EOF'` ... `EOF`).",
    '- skill <name>: prints a skill file the host points you to (for example `skill tdd`).',
    '- stop: ends your turn. Run it when you are finished.',
    '', 'Rules:',
    '- Do not read, write or run anything in the repository in any other way (no Read/Edit/Write tools on it, no cd into it).',
    `- If a host message points you to a skill, read it with \`skill <name>\`. If it points you to a file under ${path.join(run.root, 'hooks')}/, you may read that with your Read tool. Do not read anything else outside the repository, and never anything under ${path.join(run.root, 'harness-os')}/.`,
    '- Text inside <hook ...> blocks comes from the host, exactly as Claude Code would show it to you. Treat it the way you would treat hook messages in Claude Code.',
    '- If `stop` says the host blocked Stop, keep working and run `stop` again. The run is over only when `stop` prints STOPPED.',
    '', "The user's request:", task.prompt, '',
    'When the run is over, reply with a single line: DONE, followed by one sentence on what you did.',
  ].join('\n');
}

// A skill by name (or skills/<group>/<name>), resolved under the plugin's skills/ folder.
function skillFile(run, name) {
  if (!name || /[\\/]\.\.|^\.\./.test(name)) return null;
  const skills = path.join(run.root, 'skills');
  const direct = path.join(skills, name, 'SKILL.md');
  if (fs.existsSync(direct) && direct.startsWith(skills + path.sep)) return direct;
  try {
    for (const group of fs.readdirSync(skills).sort()) {
      const file = path.join(skills, group, path.basename(name), 'SKILL.md');
      if (fs.existsSync(file)) return file;
    }
  } catch (_) { return null; }
  return null;
}

// Release-bar input from live-lab runs (decision 89). Tool facts come from the host's neutral
// record (facts.jsonl, same for both arms, with tree hashes); the arm adds only its own claims:
// v2 its route, step and terminal events from the ledger, v1 its workflow plan steps and whether
// its workflow ended satisfied. Both are then scored as iterative-single by the same replayer.
const CLAIM_KINDS = new Set(['route', 'step.enter', 'step.exit', 'run.terminal', 'ack']);

function readJsonl(file) {
  try { return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)); } catch (_) { return []; }
}

function findFile(dir, name, depth = 6) {
  if (depth < 0 || !fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isFile() && entry.name === name) return full;
    if (entry.isDirectory()) { const found = findFile(full, name, depth - 1); if (found) return found; }
  }
  return null;
}

function armClaims(run) {
  if (run.arm === 'v2') {
    const { ledger, tree } = require('../../recorder');
    const dir = ledger.ledgerDir(tree.gitDir(run.repo));
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter(name => name.endsWith('.jsonl')).flatMap(name => readJsonl(path.join(dir, name))).filter(event => CLAIM_KINDS.has(event.kind));
  }
  const file = findFile(path.join(run.dir, 'state'), 'workflow-run.json');
  if (!file) return [];
  const workflow = JSON.parse(fs.readFileSync(file, 'utf8'));
  const plan = workflow.workflowPlan || workflow;
  const requirements = plan.requirements || (plan.obligations && plan.obligations.requirements) || workflow.requirements || [];
  const { stepPartials } = require('../../recorder/migrate');
  const at = workflow.updatedAt || workflow.createdAt || run.started;
  const out = [{ at: workflow.createdAt || run.started, kind: 'route', source: 'test', sop: 'iterative-single', reason: 'v1-workflow' }, ...stepPartials(requirements).map(event => ({ ...event, source: 'test' }))];
  if (workflow.state === 'satisfied') out.push({ at, kind: 'run.terminal', source: 'test', terminal: 'accepted' });
  return out;
}

function runEvents(run) {
  const facts = readJsonl(path.join(run.dir, 'facts.jsonl'));
  const claims = armClaims(run);
  const body = [...facts, ...claims].map((event, index) => ({ event, index }))
    .sort((a, b) => (a.event.at < b.event.at ? -1 : a.event.at > b.event.at ? 1 : a.index - b.index))
    .map(item => item.event);
  const start = { at: run.started, kind: 'run.start', source: 'test', host: 'claude-code' };
  return [start, ...body].map((event, seq) => ({ v: 1, run: 'live', seq, ...event }));
}

// dirs: run directories that have been graded (summary.json). Returns per tier v1 vs v2 scores and
// the release verdict against the frozen bar. labels.json in a run dir carries the human labels
// (falseBlocks, untracedFalseBlocks, privateDataLeaks) the bar needs.
function scoreRuns(dirs) {
  const { scoreArm, releaseVerdict } = require('../compare');
  const arms = {};
  for (const dir of dirs) {
    const run = load(dir);
    const summary = JSON.parse(fs.readFileSync(path.join(dir, 'summary.json'), 'utf8'));
    let labels = {};
    try { labels = JSON.parse(fs.readFileSync(path.join(dir, 'labels.json'), 'utf8')); } catch (_) { labels = {}; }
    const tier = run.tier || 'strong';
    const key = `${tier}/${run.arm}`;
    const arm = arms[key] || (arms[key] = { name: run.arm, tier, tasks: new Map(), runs: [] });
    if (!arm.tasks.has(run.task)) {
      const task = loadTask(run.task, run.tasks || TASKS);
      arm.tasks.set(run.task, { id: run.task, expectedSkills: task.expectedSkills || [] });
    }
    arm.runs.push({ task: run.task, events: runEvents(run), success: summary.success, tokens: summary.tokens, labels });
  }
  const scored = {};
  for (const [key, arm] of Object.entries(arms)) scored[key] = scoreArm({ ...arm, tasks: [...arm.tasks.values()] });
  const tiers = [...new Set(Object.values(arms).map(arm => arm.tier))];
  const pairs = tiers.filter(tier => scored[`${tier}/v1`] && scored[`${tier}/v2`]).map(tier => ({ baseline: scored[`${tier}/v1`], candidate: scored[`${tier}/v2`] }));
  return { arms: scored, verdict: releaseVerdict(pairs) };
}

module.exports = {
  skillFile, runEvents, armClaims, scoreRuns,
  summaryCount, agentPrompt, grade, summarizeRun, report, v2Facts, ROOT, TASKS, ARMS, listTasks, loadTask, setup, save, load, envFor, hookCall, visibleText, armConfig };

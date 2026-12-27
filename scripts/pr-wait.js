#!/usr/bin/env node
'use strict';
// Waits for all checks of a pull request, always on its current head commit. A job that never got a
// runner is started again; a real failure ends the wait at once.
// Exit: 0 green, 1 a check failed, 2 the wait cannot go on (conflict, closed, gh errors), 3 time is up.

const { spawnSync } = require('node:child_process');

const USAGE = 'Usage: harness pr-wait <number> [--repo owner/name] [--except <check>] [--minutes 90] [--interval 60]';
const MAX_ATTEMPTS = 9;
const PASSED = new Set(['SUCCESS', 'SKIPPED', 'NEUTRAL']);

function parse(args) {
  const out = { minutes: 90, interval: 60 };
  for (let i = 0; i < args.length; i++) {
    if (/^\d+$/.test(args[i]) && !out.pr) out.pr = args[i];
    else if (args[i] === '--repo' && /^[\w.-]+\/[\w.-]+$/.test(args[i + 1] || '')) out.repo = args[++i];
    else if (args[i] === '--except' && args[i + 1]) (out.except ??= []).push(args[++i]);
    else if (['--minutes', '--interval'].includes(args[i]) && Number(args[i + 1]) > 0 && Number.isFinite(Number(args[i + 1]))) out[args[i].slice(2)] = Number(args[++i]);
    else return null;
  }
  return out.pr ? out : null;
}

function gh(args) {
  const r = spawnSync('gh', args, { encoding: 'utf8', timeout: 60000, killSignal: 'SIGKILL', maxBuffer: 32 * 1024 * 1024 });
  if (r.status !== 0) throw new Error((r.stderr || r.error?.message || 'gh failed').trim().split('\n')[0]);
  return r.stdout;
}

// Actions jobs, commit statuses and checks of other apps in one form.
const normal = c => ({ name: c.name || c.context, workflow: c.workflowName || '', url: c.detailsUrl || c.targetUrl || '', started: c.startedAt, completed: c.completedAt,
  result: c.status && c.status !== 'COMPLETED' ? 'PENDING' : c.conclusion || (c.state === 'EXPECTED' ? 'PENDING' : c.state) || 'PENDING' });

// A label or a new start of a workflow leaves the older run in the list. Of each check only the newest run
// counts, with all its jobs of that name. Checks without a run come from other apps and all count.
function newest(checks) {
  const runOf = check => Number(/\/actions\/runs\/(\d+)/.exec(check.url)?.[1] || 0);
  const last = new Map();
  const key = check => `${check.workflow}\n${check.name}`;
  for (const check of checks) last.set(key(check), Math.max(last.get(key(check)) || 0, runOf(check)));
  return checks.filter(check => !runOf(check) || runOf(check) === last.get(key(check)));
}

// One look at the pull request: { state, detail, rerun } with state green | failed | stop | waiting.
function look({ pr, repo, except = [] }, run = gh) {
  const view = JSON.parse(run(['pr', 'view', pr, ...(repo ? ['--repo', repo] : []), '--json', 'headRefOid,mergeable,state,url,statusCheckRollup']));
  if (view.state !== 'OPEN') return { state: 'stop', detail: `the pull request is ${view.state.toLowerCase()}` };
  if (view.mergeable === 'CONFLICTING') return { state: 'stop', detail: 'it conflicts with the base branch, so its checks do not start' };
  const slug = repo || new URL(view.url).pathname.split('/').slice(1, 3).join('/');
  const head = view.headRefOid;
  const all = newest((view.statusCheckRollup || []).map(normal));
  const named = (c, name) => c.name === name || `${c.workflow} / ${c.name}` === name;
  const unclear = except.find(name => all.filter(c => named(c, name)).length > 1);
  if (unclear) return { state: 'stop', detail: `"${unclear}" names more than one check, so a failure could be hidden; use "<workflow> / <check>", or wait without --except` };
  const checks = all.filter(c => !except.some(name => named(c, name)));
  if (!checks.length && !view.statusCheckRollup?.length) return { state: 'waiting', head, detail: 'no checks yet' };
  const pending = checks.filter(c => c.result === 'PENDING');
  let bad = checks.filter(c => c.result !== 'PENDING' && !PASSED.has(c.result));
  const lost = bad.filter(c => {
    const id = c.result === 'CANCELLED' && /\/job\/(\d+)/.exec(c.url);
    return id && !(JSON.parse(run(['api', `repos/${slug}/actions/jobs/${id[1]}`])).steps || []).length;
  });
  // A gate job that started after the lost jobs ended only reports their loss: judge it after the new run.
  // A gate that failed for its own reason costs one more run and is then reported.
  const lostEnd = lost.map(c => c.completed).sort().at(-1);
  bad = bad.filter(c => !lost.includes(c) && !(lostEnd && /gate$/.test(c.name) && c.started >= lostEnd));
  if (bad.length) return { state: 'failed', head, detail: bad.map(c => `${c.name}: ${c.result.toLowerCase()} ${c.url}`).join('\n') };
  if (pending.length) return { state: 'waiting', head, detail: `${pending.length} of ${checks.length} checks running` };
  if (lost.length) {
    const runs = [...new Set(lost.map(c => /\/runs\/(\d+)/.exec(c.url)[1]))];
    return { state: 'waiting', head, slug, rerun: runs, detail: `no runner for ${lost.map(c => c.name).join(', ')}` };
  }
  return { state: 'green', head, detail: `${checks.length} checks passed${except.length ? `; not looked at: ${except.join(', ')}` : ''}` };
}

async function wait(options, { run = gh, log = console.log, sleep = ms => new Promise(r => setTimeout(r, ms)), now = Date.now } = {}) {
  const end = now() + options.minutes * 60000;
  let last = '', errors = 0, greenHead;
  for (;;) {
    let seen;
    try {
      seen = look(options, run);
      for (const id of seen.rerun || []) {
        const attempt = JSON.parse(run(['api', `repos/${seen.slug}/actions/runs/${id}`])).run_attempt;
        if (attempt >= MAX_ATTEMPTS) { log(`stopped after ${attempt} attempts: ${seen.detail}`); return 2; }
        run(['run', 'rerun', id, '--repo', seen.slug, '--failed']);
        seen.detail += `; run ${id} started again, attempt ${attempt + 1}`;
      }
      errors = 0;
    } catch (error) {
      if (++errors >= 3) { log(`stopped: ${error.message}`); return 2; }
      seen = { state: 'waiting', detail: `gh: ${error.message}` };
    }
    const line = `${(seen.head || '').slice(0, 8)} ${seen.state}: ${seen.detail}`.trim();
    if (line !== last) log(line);
    last = line;
    if (seen.state === 'failed') return 1;
    if (seen.state === 'stop') return 2;
    // A workflow can register a moment after the others passed, so green must hold for two looks.
    if (seen.state === 'green' && greenHead === seen.head) return 0;
    greenHead = seen.state === 'green' ? seen.head : undefined;
    const left = end - now();
    if (left <= 0) { log('time is up'); return 3; }
    await sleep(Math.min(left, (greenHead ? Math.min(15, options.interval) : options.interval) * 1000));
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const options = parse(args);
  if (!options) { console.log(USAGE); process.exit(args.includes('--help') ? 0 : 2); }
  wait(options).then(code => { process.exitCode = code; });
}

module.exports = { look, parse, wait };

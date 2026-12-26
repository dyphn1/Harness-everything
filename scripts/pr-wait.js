#!/usr/bin/env node
'use strict';
// Waits for the checks of a pull request, always on its current head commit. A job that never got a
// runner is started again; a real failure ends the wait at once.
// Exit: 0 green, 1 a check failed, 2 the wait cannot go on (conflict, closed, gh error), 3 time is up.

const { spawnSync } = require('node:child_process');

const USAGE = 'Usage: harness pr-wait <number> [--repo owner/name] [--minutes 90] [--interval 60]';
const MAX_RERUNS = 8;
const BAD = new Set(['failure', 'timed_out', 'startup_failure', 'action_required']);
const neverStarted = job => job.conclusion === 'cancelled' && !(job.steps || []).length;

function parse(args) {
  const out = { minutes: 90, interval: 60 };
  for (let i = 0; i < args.length; i++) {
    if (/^\d+$/.test(args[i]) && !out.pr) out.pr = args[i];
    else if (args[i] === '--repo' && /^[\w.-]+\/[\w.-]+$/.test(args[i + 1] || '')) out.repo = args[++i];
    else if (['--minutes', '--interval'].includes(args[i]) && Number(args[i + 1]) > 0) out[args[i].slice(2)] = Number(args[++i]);
    else return null;
  }
  return out.pr ? out : null;
}

function gh(args) {
  const r = spawnSync('gh', args, { encoding: 'utf8', timeout: 60000, killSignal: 'SIGKILL', maxBuffer: 32 * 1024 * 1024 });
  if (r.status !== 0) throw new Error((r.stderr || r.error?.message || 'gh failed').trim().split('\n')[0]);
  return r.stdout;
}

// One look at the pull request: { state, detail, rerun } with state green | failed | stop | waiting.
function look({ pr, repo }, run = gh) {
  const view = JSON.parse(run(['pr', 'view', pr, ...(repo ? ['--repo', repo] : []), '--json', 'headRefOid,mergeable,state,url']));
  if (view.state !== 'OPEN') return { state: 'stop', detail: `the pull request is ${view.state.toLowerCase()}` };
  if (view.mergeable === 'CONFLICTING') return { state: 'stop', detail: 'it conflicts with the base branch, so its checks do not start' };
  const slug = repo || new URL(view.url).pathname.split('/').slice(1, 3).join('/');
  const head = view.headRefOid;
  const runs = JSON.parse(run(['api', `repos/${slug}/actions/runs?head_sha=${head}&event=pull_request&per_page=100`])).workflow_runs;
  if (!runs.length) return { state: 'waiting', head, detail: 'no checks yet' };
  const open = [], failed = [], rerun = [];
  for (const r of runs) {
    if (r.status === 'completed' && ['success', 'skipped', 'neutral'].includes(r.conclusion)) continue;
    const { jobs } = JSON.parse(run(['api', `repos/${slug}/actions/runs/${r.id}/jobs?per_page=100`]));
    const lost = jobs.filter(neverStarted);
    // With a lost job, a gate job that only sums up the others fails too: judge it after the new run.
    const bad = jobs.filter(j => (BAD.has(j.conclusion) || (j.conclusion === 'cancelled' && !neverStarted(j)))
      && !(lost.length && /gate$/.test(j.name)));
    if (bad.length) failed.push(...bad.map(j => `${j.name}: ${j.conclusion} ${j.html_url}`));
    else if (r.status !== 'completed') open.push(...jobs.filter(j => j.status !== 'completed').map(j => j.name));
    else if (lost.length) rerun.push({ id: r.id, attempt: r.run_attempt, names: lost.map(j => j.name) });
    else failed.push(`${r.name}: ${r.conclusion} ${r.html_url}`);
  }
  if (failed.length) return { state: 'failed', head, detail: failed.join('\n') };
  if (rerun.length) return { state: 'waiting', head, slug, rerun, detail: 'jobs without a runner' };
  if (open.length || runs.some(r => r.status !== 'completed')) return { state: 'waiting', head, detail: `${open.length || 'some'} jobs running` };
  return { state: 'green', head, detail: `${runs.length} workflow runs passed` };
}

async function wait(options, { run = gh, log = console.log, sleep = ms => new Promise(r => setTimeout(r, ms)), now = Date.now } = {}) {
  const end = now() + options.minutes * 60000;
  let last = '', errors = 0, greenHead;
  for (;;) {
    let seen;
    try { seen = look(options, run); errors = 0; } catch (error) {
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
    for (const { id, attempt, names } of seen.rerun || []) {
      if (attempt > MAX_RERUNS) { log(`stopped: no runner after ${attempt} attempts: ${names.join(', ')}`); return 2; }
      log(`starting again, no runner: ${names.join(', ')}`);
      try { run(['run', 'rerun', String(id), '--repo', seen.slug, '--failed']); } catch (error) { log(`gh: ${error.message}`); }
    }
    if (now() >= end) { log('time is up'); return 3; }
    await sleep((seen.state === 'green' ? Math.min(15, options.interval) : options.interval) * 1000);
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const options = parse(args);
  if (!options) { console.log(USAGE); process.exit(args.includes('--help') ? 0 : 2); }
  wait(options).then(code => { process.exitCode = code; });
}

module.exports = { look, parse, wait };

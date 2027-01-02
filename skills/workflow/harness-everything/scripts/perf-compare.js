#!/usr/bin/env node
'use strict';
// Measures two versions of one command in turns and decides whether the second is faster (references/perf-iterate.md).
// The verdict comes from the numbers, so an agent does not have to judge its own change.
//   node perf-compare.js --name <text> --before <command> [--after <command>] [-n 20] [--metric time|stdout] [--log <file.jsonl>]
// Without --after it runs the first version against itself and says how small a change this many runs can see.
// Exit code: 0 gain (or the noise was measured), 1 no-gain or worse, 2 it could not be measured.

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');

const median = values => {
  const v = [...values].sort((a, b) => a - b), half = v.length >> 1;
  return v.length % 2 ? v[half] : (v[half - 1] + v[half]) / 2;
};
const at = (values, p) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(p * values.length))];

// The 95% interval of the median difference, from resampled pairs. The seed is fixed: the same numbers give the same verdict.
function interval(differences, rounds = 4000) {
  let seed = 1;
  const next = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  const medians = Array.from({ length: rounds }, () => median(differences.map(() => differences[Math.floor(next() * differences.length)])));
  return [at(medians, 0.025), at(medians, 0.975)];
}

function compare(before, after) {
  const [low, high] = interval(after.map((value, i) => value - before[i]));
  const side = values => ({ median: median(values), p25: at(values, 0.25), p75: at(values, 0.75), p95: at(values, 0.95) });
  const from = side(before), to = side(after);
  return { verdict: high < 0 ? 'gain' : low > 0 ? 'worse' : 'no-gain', change: (to.median - from.median) / from.median, interval: [low, high], before: from, after: to };
}

function sample(command, metric) {
  const started = process.hrtime.bigint();
  const r = spawnSync(command, { shell: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28, windowsHide: true });
  const elapsed = Number(process.hrtime.bigint() - started) / 1e6;
  if (r.status !== 0) throw new Error(`exit code ${r.status} from: ${command}\n${String(r.stderr || r.error || '').slice(-500)}`);
  if (metric === 'time') return elapsed;
  const value = Number(r.stdout.trim().split(/\r?\n/).at(-1));
  if (!Number.isFinite(value) || value <= 0) throw new Error(`the last line is not a positive number: ${command}`);
  return value;
}

function main(args) {
  const option = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : args[i + 1]; };
  const name = option('--name'), noise = !args.includes('--after'), commands = [option('--before'), option(noise ? '--before' : '--after')], n = Number(option('-n', 20)), metric = option('--metric', 'time'), log = option('--log');
  if (!name || commands.some(c => !c) || !Number.isInteger(n) || n < 5 || !['time', 'stdout'].includes(metric)) {
    throw new Error('usage: perf-compare.js --name <text> --before <command> [--after <command>] [-n 20, at least 5] [--metric time|stdout] [--log <file.jsonl>]');
  }
  const runs = [[], []];
  for (const command of commands) sample(command, metric); // warm-up, not counted
  for (let i = 0; i < n; i++) for (const side of i % 2 ? [1, 0] : [0, 1]) runs[side].push(sample(commands[side], metric));
  const result = { name, ...(noise ? { noise } : {}), at: new Date().toISOString(), n, metric, ...compare(...runs), commands, runs };
  if (log) fs.appendFileSync(log, `${JSON.stringify(result)}\n`);
  const show = s => `${s.median.toFixed(1)} (p25 ${s.p25.toFixed(1)}, p75 ${s.p75.toFixed(1)}, p95 ${s.p95.toFixed(1)})`;
  console.log(`${result.verdict}: ${name}\n  before ${show(result.before)}\n  after  ${show(result.after)}\n  change ${(result.change * 100).toFixed(1)}%, 95% interval of the difference ${result.interval.map(v => v.toFixed(1)).join(' to ')}, n=${n}`);
  if (noise) {
    const smallest = (result.interval[1] - result.interval[0]) / 2;
    console.log(`  the same version twice: with n=${n}, a change below about ${smallest.toFixed(1)} (${(smallest / result.before.median * 100).toFixed(1)}%) cannot be seen`);
    return 0;
  }
  return result.verdict === 'gain' ? 0 : 1;
}

module.exports = { compare };
if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 2; }
}

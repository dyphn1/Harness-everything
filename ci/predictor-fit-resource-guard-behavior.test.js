// Refs #571
'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runGuarded, fitLayerStage, validateFitStage } = require('../scripts/predictor-cycle/train');
const { trainerCatalogs } = require('../scripts/predictor-cycle/package');
const { test } = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function makeFixture(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 's571b-fit-guard-'));
  const runDir = path.join(dataDir, 'training', 'runs', 'guarded', 'tier');
  const bundle = path.join(dataDir, 'training', 'v1');
  const runner = path.join(dataDir, 'fake-fitter.js');
  const sentinelDir = path.join(dataDir, 'guard-invocations');
  fs.mkdirSync(runDir, { recursive: true });
  fs.mkdirSync(bundle, { recursive: true });
  fs.mkdirSync(sentinelDir);
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

  const catalog = trainerCatalogs().tier;
  const prompts = path.join(bundle, 'prompts.jsonl');
  const labels = path.join(bundle, 'labels.jsonl');
  fs.writeFileSync(prompts, '{"id":"validation-tier","text":"fixture"}\n');
  fs.writeFileSync(labels, '{"id":"validation-tier","gold":"tier2"}\n');
  fs.writeFileSync(path.join(runDir, 'harness-routing-v1.safetensors'), 'fixture-weights');
  fs.writeFileSync(path.join(runDir, 'harness-routing-v1.json'), '{"context_tokens":1024}\n');
  fs.writeFileSync(path.join(runDir, 'val-scores.jsonl'), `${JSON.stringify({ id: 'validation-tier', gold: 'tier2',
    scores: Object.fromEntries(catalog.map(id => [id, id === 'tier2' ? 0.9 : 0.1])) })}\n`);
  const report = { schemaVersion: 1, task: 'tier', target: 'label', catalog, counts: { train: 1, validation: 1 },
    datasets: { 'prompts.jsonl': sha256(prompts), 'labels.jsonl': sha256(labels) }, config: { context_tokens: 1024 },
    bestEpoch: 1, history: [], device: 'cpu', torch: 'fixture' };
  fs.writeFileSync(path.join(runDir, 'train-report.json'), JSON.stringify(report));
  fs.writeFileSync(path.join(runDir, 'resource-guard.json'), JSON.stringify({ schemaVersion: 1, exitCode: 0,
    killedForLimit: false, monitorFailed: false, peakRssMb: 1, maxRssMb: 64, threads: 2 }));

  fs.writeFileSync(runner, `#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const value = name => args[args.indexOf(name) + 1];
const runDir = value('--run-dir');
const task = value('--task');
const dataDir = value('--data-dir');
const holdout = value('--holdout');
const marker = process.env.S571B_SENTINEL;
const mode = process.env.S571B_MODE;
if (!marker || !runDir || task !== 'tier' || !dataDir || !holdout) process.exit(21);
// Renamed into place: the guard may kill this process as soon as the marker exists.
fs.writeFileSync(marker + '.tmp', 'guard reached\\n');
fs.renameSync(marker + '.tmp', marker);
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const hash = file => require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const report = json(path.join(runDir, 'train-report.json'));
const scoreFile = path.join(runDir, 'val-scores.jsonl');
const outcome = { schemaVersion: 1, task, outcome: 'keep-base', oofScoreSpace: null,
  datasetSha256: report.datasets, trainerReportSha256: hash(path.join(runDir, 'train-report.json')),
  holdoutSha256: hash(holdout), checkpointSha256: hash(path.join(runDir, 'harness-routing-v1.safetensors')),
  checkpointConfigSha256: hash(path.join(runDir, 'harness-routing-v1.json')),
  validationIds: [JSON.parse(fs.readFileSync(scoreFile, 'utf8')).id], calibrationInput: 'val-scores.jsonl',
  calibrationInputSha256: hash(scoreFile), calibrationSha256: 'pending' };
fs.writeFileSync(path.join(runDir, 'layer-outcome.json'), JSON.stringify(outcome));
if (mode === 'exit') process.exit(7);
if (mode === 'limit' || mode === 'monitor') setInterval(() => {}, 1000);
`);
  fs.chmodSync(runner, 0o700);

  return { dataDir, runDir, runner, sentinelDir, outcomeFile: path.join(runDir, 'layer-outcome.json') };
}

test('fitLayerStage uses the RSS guard, removes failed outcomes, and permits guarded retries', async t => {
  const fixture = makeFixture(t);
  const priorPython = process.env.PYTHON;
  const priorMode = process.env.S571B_MODE;
  const priorSentinel = process.env.S571B_SENTINEL;
  process.env.PYTHON = process.execPath;
  const guardResults = [];
  let call = 0;
  const run = async (command, args, limits) => {
    assert.equal(command, process.execPath);
    assert.equal(args[0], path.join(ROOT, 'scripts', 'predictor-layer-fit.py'),
      'the fitter path must reach the existing guard call');
    assert.equal(limits.maxRssMb, 24);
    assert.equal(limits.threads, 2);
    const marker = path.join(fixture.sentinelDir, `${++call}.reached`);
    process.env.S571B_SENTINEL = marker;
    const result = await runGuarded(process.execPath, [fixture.runner, ...args.slice(1)], {
      ...limits,
      pollMs: 20,
      rssReader: () => {
        if (!fs.existsSync(marker)) return 0;
        if (process.env.S571B_MODE === 'monitor') throw new Error('fixture monitor failure');
        return process.env.S571B_MODE === 'limit' ? 25 : 0;
      },
    });
    guardResults.push(result);
    assert.equal(fs.readFileSync(marker, 'utf8'), 'guard reached\n', 'path-specific sentinel proves fake fitter ran');
    return result;
  };

  try {
    for (const [mode, expected] of [
      ['limit', /exceeded the 24 MB RSS limit/],
      ['monitor', /RSS monitoring failed/],
      ['exit', /predictor-layer-fit\.py failed \(7\)/],
    ]) {
      process.env.S571B_MODE = mode;
      fs.rmSync(fixture.outcomeFile, { force: true });
      const failedCall = call + 1;
      await assert.rejects(() => fitLayerStage({ dataDir: fixture.dataDir, runDir: fixture.runDir, task: 'tier',
        maxRssMb: 24, threads: 2, run }), expected);
      assert.ok(fs.existsSync(path.join(fixture.sentinelDir, `${failedCall}.reached`)), `${mode} reached the fake fitter`);
      assert.deepEqual(JSON.parse(fs.readFileSync(fixture.outcomeFile, 'utf8')),
        { schemaVersion: 0, task: 'tier', failedFit: true }, `${mode} must leave only an invalid failure marker`);
      assert.throws(() => validateFitStage({ dataDir: fixture.dataDir, runDir: fixture.runDir, task: 'tier' }), /fit outcome.*stale/i);
      const failedGuard = guardResults.at(-1);
      if (mode === 'limit') {
        assert.equal(failedGuard.killedForLimit, true);
        assert.ok(failedGuard.signal || failedGuard.exitCode !== 0, 'limit kill must be proven by process exit');
      } else if (mode === 'monitor') {
        assert.equal(failedGuard.monitorFailed, true);
        assert.ok(failedGuard.signal || failedGuard.exitCode !== 0, 'monitor kill must be proven by process exit');
      } else assert.equal(failedGuard.exitCode, 7);

      process.env.S571B_MODE = 'success';
      const retryCall = call + 1;
      const outcome = await fitLayerStage({ dataDir: fixture.dataDir, runDir: fixture.runDir, task: 'tier',
        maxRssMb: 24, threads: 2, run });
      assert.ok(fs.existsSync(path.join(fixture.sentinelDir, `${retryCall}.reached`)), 'retry must execute the fitter');
      assert.equal(outcome.outcome, 'keep-base');
      const retryGuard = guardResults.at(-1);
      assert.equal(retryGuard.exitCode, 0);
      assert.equal(retryGuard.killedForLimit, false);
      assert.equal(retryGuard.monitorFailed, false);
      assert.doesNotThrow(() => validateFitStage({ dataDir: fixture.dataDir, runDir: fixture.runDir, task: 'tier' }));
      fs.rmSync(fixture.outcomeFile);
    }

    process.env.S571B_MODE = 'success';
    await fitLayerStage({ dataDir: fixture.dataDir, runDir: fixture.runDir, task: 'tier', maxRssMb: 24, threads: 2, run });
    const stale = JSON.parse(fs.readFileSync(fixture.outcomeFile, 'utf8'));
    stale.checkpointConfigSha256 = '0'.repeat(64);
    fs.writeFileSync(fixture.outcomeFile, JSON.stringify(stale));
    process.env.S571B_MODE = 'exit';
    await assert.rejects(() => fitLayerStage({ dataDir: fixture.dataDir, runDir: fixture.runDir, task: 'tier',
      maxRssMb: 24, threads: 2, run }), /predictor-layer-fit\.py failed \(7\)/);
    assert.deepEqual(JSON.parse(fs.readFileSync(fixture.outcomeFile, 'utf8')),
      { schemaVersion: 0, task: 'tier', failedFit: true }, 'a failed refit must not restore an older stale outcome');
    assert.throws(() => validateFitStage({ dataDir: fixture.dataDir, runDir: fixture.runDir, task: 'tier' }), /fit outcome.*stale/i);
    process.env.S571B_MODE = 'success';
    const retryCall = call + 1;
    const retry = await fitLayerStage({ dataDir: fixture.dataDir, runDir: fixture.runDir, task: 'tier',
      maxRssMb: 24, threads: 2, run });
    assert.ok(fs.existsSync(path.join(fixture.sentinelDir, `${retryCall}.reached`)), 'stale-outcome retry must execute the fitter');
    assert.equal(retry.outcome, 'keep-base');
  } finally {
    if (priorPython === undefined) delete process.env.PYTHON; else process.env.PYTHON = priorPython;
    if (priorMode === undefined) delete process.env.S571B_MODE; else process.env.S571B_MODE = priorMode;
    if (priorSentinel === undefined) delete process.env.S571B_SENTINEL; else process.env.S571B_SENTINEL = priorSentinel;
  }
});

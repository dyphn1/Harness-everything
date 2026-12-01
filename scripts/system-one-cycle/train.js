'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { REPO, dataPath, writeJson, runNode, assertPrivateDataDir } = require('./common');

const TASKS = ['validity', 'intent', 'tier'];
const HOLDOUTS = { validity: 'system-one-holdout.json', tier: 'system-one-holdout.json', intent: 'system-one-intent-holdout.json' };

function processTreeRssMb(rootPid) {
  if (process.platform === 'win32') {
    const script = `$all=Get-CimInstance Win32_Process; $ids=New-Object 'System.Collections.Generic.HashSet[int]'; [void]$ids.Add(${Number(rootPid)}); do { $changed=$false; foreach($p in $all) { if($ids.Contains([int]$p.ParentProcessId) -and $ids.Add([int]$p.ProcessId)) { $changed=$true } } } while($changed); $total=($all | Where-Object { $ids.Contains([int]$_.ProcessId) } | Measure-Object WorkingSetSize -Sum).Sum; if($null -eq $total) { $total=0 }; [Console]::WriteLine($total)`;
    const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true });
    if (result.status !== 0) throw new Error('rss-sample-failed');
    const bytes = Number(result.stdout.trim());
    if (!Number.isFinite(bytes)) throw new Error('rss-sample-failed');
    return bytes / (1024 * 1024);
  }

  const result = spawnSync('ps', ['-axo', 'pid=,ppid=,rss='], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error('rss-sample-failed');
  const rows = result.stdout.split(/\r?\n/).map(line => line.trim().split(/\s+/).map(Number))
    .filter(row => row.length === 3 && row.every(Number.isFinite));
  const children = new Map();
  const rssByPid = new Map();
  for (const [pid, ppid, rssKb] of rows) {
    rssByPid.set(pid, rssKb);
    if (!children.has(ppid)) children.set(ppid, []);
    children.get(ppid).push([pid, rssKb]);
  }
  const pending = [Number(rootPid)];
  const found = new Set();
  let totalKb = 0;
  while (pending.length) {
    const pid = pending.pop();
    if (found.has(pid)) continue;
    found.add(pid);
    totalKb += rssByPid.get(pid) || 0;
    for (const [childPid, rssKb] of children.get(pid) || []) {
      pending.push(childPid);
    }
  }
  return totalKb / 1024;
}

function killTree(child) {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    const result = spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    if (result.status !== 0) { try { child.kill(); } catch { /* already exited */ } }
  } else {
    try { process.kill(-child.pid, 'SIGKILL'); }
    catch { try { child.kill('SIGKILL'); } catch { /* already exited */ } }
  }
}

function runGuarded(command, args, { maxRssMb = 6144, threads = 4, pollMs = 500, rssReader = processTreeRssMb } = {}) {
  if (!Number.isFinite(maxRssMb) || maxRssMb <= 0 || !Number.isInteger(threads) || threads < 1) {
    throw new Error('invalid resource guard limits');
  }
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'ignore', detached: process.platform !== 'win32', windowsHide: true });
    let peakRssMb = 0;
    let killedForLimit = false;
    let monitorFailed = false;
    let sampling = false;
    let timer;
    const sample = () => {
      if (sampling || !child.pid || child.exitCode !== null || child.signalCode !== null) return;
      sampling = true;
      try {
        const rss = rssReader(child.pid);
        if (!Number.isFinite(rss) || rss < 0) throw new Error('invalid-rss-sample');
        peakRssMb = Math.max(peakRssMb, rss);
        if (rss > maxRssMb && !killedForLimit) {
          killedForLimit = true;
          killTree(child);
        }
      } catch {
        monitorFailed = true;
        killTree(child);
      } finally { sampling = false; }
    };
    child.once('error', () => { clearInterval(timer); reject(new Error('training process could not start')); });
    child.once('close', (exitCode, signal) => {
      clearInterval(timer);
      resolve({ exitCode, signal, peakRssMb: Number(peakRssMb.toFixed(1)), maxRssMb, threads, killedForLimit, monitorFailed });
    });
    sample();
    timer = setInterval(sample, pollMs);
  });
}

function runGuardedSync(command, args, options) {
  const script = `const { runGuarded } = require(${JSON.stringify(__filename)});
runGuarded(process.argv[1], JSON.parse(process.argv[2]), JSON.parse(process.argv[3])).then(
  result => process.stdout.write(JSON.stringify(result)),
  error => { process.stderr.write(error.message); process.exitCode = 1; });`;
  const result = spawnSync(process.execPath, ['-e', script, command, JSON.stringify(args), JSON.stringify(options)], {
    cwd: REPO, encoding: 'utf8', windowsHide: true,
  });
  if (result.error || result.status !== 0) throw new Error(`resource guard failed${result.status === null ? '' : ` (${result.status})`}`);
  return JSON.parse(result.stdout);
}

function pythonExecutable() {
  return process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function reportLabelFile(task, target) {
  return task === 'intent' && target === 'scores' ? 'labels-intent-scores.jsonl'
    : task === 'intent' ? 'labels-intent.jsonl' : 'labels.jsonl';
}

function readTrainerReport(runDir, task) {
  try {
    const report = JSON.parse(fs.readFileSync(path.join(runDir, 'train-report.json'), 'utf8'));
    const datasets = report.datasets;
    return report.schemaVersion === 1 && report.task === task
      && (report.target === 'label' || (task === 'intent' && report.target === 'scores'))
      && Array.isArray(report.catalog) && report.catalog.length > 0
      && report.catalog.every(id => typeof id === 'string' && id.length > 0)
      && new Set(report.catalog).size === report.catalog.length
      && Number.isInteger(report.counts?.validation) && report.counts.validation > 0
      && Number.isInteger(report.counts?.train) && report.counts.train > 0
      && datasets && typeof datasets === 'object' && !Array.isArray(datasets)
      && Object.keys(datasets).sort().join(',') === ['prompts.jsonl', reportLabelFile(task, report.target)].sort().join(',')
      && Object.values(datasets).every(hash => /^[a-f0-9]{64}$/.test(hash))
      && report.config && typeof report.config === 'object' && !Array.isArray(report.config)
      && Number.isInteger(report.bestEpoch) && report.bestEpoch > 0
      && Array.isArray(report.history) && typeof report.device === 'string' && typeof report.torch === 'string'
      ? report : null;
  } catch { return null; }
}

function hasTrainerReport(runDir, task) {
  return Boolean(readTrainerReport(runDir, task));
}

function successfulGuard(runDir) {
  try {
    const guard = JSON.parse(fs.readFileSync(path.join(runDir, 'resource-guard.json'), 'utf8'));
    if (guard.schemaVersion !== 1 || guard.exitCode !== 0 || guard.killedForLimit || guard.monitorFailed) return false;
    if (guard.remote === undefined) return Number.isFinite(guard.peakRssMb) && guard.peakRssMb >= 0
      && Number.isFinite(guard.maxRssMb) && guard.maxRssMb > 0 && Number.isInteger(guard.threads) && guard.threads > 0;
    const remote = guard.remote;
    if (remote?.provider !== 'colab' || typeof remote.session !== 'string' || !remote.session.length
        || !(remote.gpu === null || ['T4', 'L4', 'A100'].includes(remote.gpu))
        || typeof remote.invocationId !== 'string' || !/^[a-f0-9-]{36}$/.test(remote.invocationId)
        || !/^[a-f0-9]{64}$/.test(remote.manifestSha256 || '') || !remote.files || typeof remote.files !== 'object') return false;
    const required = ['harness-routing-v1.safetensors', 'harness-routing-v1.json', 'val-scores.jsonl', 'train-report.json'];
    return required.every(file => /^[a-f0-9]{64}$/.test(remote.files[file] || '')
      && fs.existsSync(path.join(runDir, file)) && remote.files[file] === sha256(path.join(runDir, file)));
  } catch { return false; }
}

function validateFitStage({ runDir, task, dataDir, checkpointPath, checkpointConfigPath }) {
  const report = readTrainerReport(runDir, task);
  if (!report) throw new Error(`${task} trainer report is missing or invalid`);
  if (!successfulGuard(runDir)) {
    let detail = 'missing, failed, or lacks verified remote provenance';
    try {
      const guard = JSON.parse(fs.readFileSync(path.join(runDir, 'resource-guard.json'), 'utf8'));
      if (guard.remote?.files) detail = `remote file hash mismatch: ${Object.entries(guard.remote.files)
        .filter(([name, value]) => !fs.existsSync(path.join(runDir, name)) || sha256(path.join(runDir, name)) !== value)
        .map(([name]) => name).join(', ')}`;
    } catch { /* retain generic guard diagnostic */ }
    throw new Error(`${task} training guard is ${detail}`);
  }
  const files = Object.fromEntries(Object.entries(report.datasets).map(([name, expected]) => {
    const file = dataDir && path.join(dataDir, 'training', task === 'validity' ? 'v1-validity' : 'v1', name);
    if (file && (!fs.existsSync(file) || sha256(file) !== expected)) throw new Error(`${task} trainer dataset provenance is stale`);
    return [name, expected];
  }));
  const outcomePath = path.join(runDir, 'layer-outcome.json');
  const calibrationPath = path.join(runDir, 'calibration.json');
  let outcome;
  let calibration;
  try {
    outcome = JSON.parse(fs.readFileSync(outcomePath, 'utf8'));
    calibration = JSON.parse(fs.readFileSync(calibrationPath, 'utf8'));
  } catch { throw new Error(`${task} fit outcome or calibration is missing, invalid, or stale`); }
  const checkpoint = checkpointPath || path.join(runDir, 'harness-routing-v1.safetensors');
  const checkpointConfig = checkpointConfigPath || path.join(runDir, 'harness-routing-v1.json');
  const input = outcome.outcome === 'layer' ? 'val-scores-layered.jsonl' : 'val-scores.jsonl';
  const scorePath = path.join(runDir, input);
  const holdoutPath = path.join(REPO, 'benchmarks', 'fixtures', HOLDOUTS[task]);
  const hash = file => fs.existsSync(file) ? sha256(file) : null;
  if (outcome.schemaVersion !== 1 || outcome.task !== task || !['layer', 'keep-base'].includes(outcome.outcome)
      || JSON.stringify(outcome.datasetSha256) !== JSON.stringify(files)
      || outcome.trainerReportSha256 !== hash(path.join(runDir, 'train-report.json'))
      || outcome.holdoutSha256 !== hash(holdoutPath)
      || outcome.checkpointSha256 !== hash(checkpoint)
      || !/^[a-f0-9]{64}$/.test(outcome.checkpointConfigSha256 || '')
      || outcome.checkpointConfigSha256 !== hash(checkpointConfig)
      || outcome.calibrationInput !== input || outcome.calibrationInputSha256 !== hash(scorePath)
      || outcome.calibrationSha256 !== hash(calibrationPath)) {
    throw new Error(`${task} fit outcome, checkpoint, calibration, or selected score file is stale`);
  }
  if (!calibration.thresholds || Object.keys(calibration.thresholds).sort().join('\0') !== [...report.catalog].sort().join('\0')
      || Object.values(calibration.thresholds).some(value => value !== null && (!Number.isFinite(value) || value < 0 || value > 1))) {
    throw new Error(`${task} calibration has no finite per-option thresholds matching the trainer catalog`);
  }
  let rows;
  try { rows = fs.readFileSync(scorePath, 'utf8').trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line)); }
  catch { throw new Error(`${task} selected score file is invalid`); }
  const ids = rows.map(row => row.id);
  if (!rows.length || ids.some(id => typeof id !== 'string' || !id) || new Set(ids).size !== ids.length
      || !Array.isArray(outcome.validationIds) || outcome.validationIds.length !== ids.length
      || [...outcome.validationIds].sort().join('\0') !== [...ids].sort().join('\0')
      || rows.some(row => typeof row.gold !== 'string' || !row.scores
        || Object.keys(row.scores).sort().join('\0') !== [...report.catalog].sort().join('\0')
        || Object.values(row.scores).some(value => !Number.isFinite(value)))) {
    throw new Error(`${task} selected score file does not match the fit outcome`);
  }
  if (outcome.outcome === 'layer') {
    const layerPath = path.join(runDir, 'layer.json');
    if (outcome.oofScoreSpace !== 'h-transform-v2' || outcome.layerSha256 !== hash(layerPath))
      throw new Error(`${task} layered fit is stale or lacks corrected OOF score-space evidence`);
    const layer = JSON.parse(fs.readFileSync(layerPath, 'utf8'));
    if (layer.stage !== task || layer.kind !== 'echl-h' || layer.fit?.oof !== true
        || layer.options?.join('\0') !== report.catalog.join('\0')) throw new Error(`${task} layer does not match fit outcome`);
  } else if (outcome.oofScoreSpace !== null || fs.existsSync(path.join(runDir, 'layer.json'))
      || outcome.calibrationInput !== 'val-scores.jsonl') {
    throw new Error(`${task} keep-base fit outcome is inconsistent`);
  }
  return { report, outcome, calibration, scorePath };
}

function fitLayerStage({ dataDir, runDir, task, run, maxRssMb = 6144, threads = 4, pollMs = 500, rssReader }) {
  const fitter = path.join(REPO, 'scripts', 'system-one-fit-layer.py');
  const calibrator = path.join(REPO, 'scripts', 'system-one-calibrate.js');
  const bundle = dataPath(dataDir, 'training', task === 'validity' ? 'v1-validity' : 'v1');
  const holdout = path.join(REPO, 'benchmarks', 'fixtures', HOLDOUTS[task]);
  const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const outcomeFile = path.join(runDir, 'layer-outcome.json');
  if (fs.existsSync(outcomeFile)) {
    try {
      const outcome = JSON.parse(fs.readFileSync(outcomeFile, 'utf8'));
      const report = readTrainerReport(runDir, task);
      if (!report) throw new Error('invalid trainer report');
      const labelFile = reportLabelFile(task, report.target);
      const datasets = Object.fromEntries(['prompts.jsonl', labelFile].map(file => [file, sha256(path.join(bundle, file))]));
      const holdout = path.join(REPO, 'benchmarks', 'fixtures', HOLDOUTS[task]);
      const input = outcome.outcome === 'layer' ? 'val-scores-layered.jsonl' : 'val-scores.jsonl';
      const layerPath = path.join(runDir, 'layer.json');
      const current = outcome.schemaVersion === 1 && outcome.task === task && ['layer', 'keep-base'].includes(outcome.outcome)
        && (outcome.outcome === 'layer' ? outcome.oofScoreSpace === 'h-transform-v2' : outcome.oofScoreSpace === null)
        && JSON.stringify(outcome.datasetSha256) === JSON.stringify(datasets)
        && outcome.trainerReportSha256 === sha256(path.join(runDir, 'train-report.json'))
        && outcome.holdoutSha256 === sha256(holdout)
        && outcome.checkpointSha256 === sha256(path.join(runDir, 'harness-routing-v1.safetensors'))
        && /^[a-f0-9]{64}$/.test(outcome.checkpointConfigSha256 || '')
        && outcome.checkpointConfigSha256 === sha256(path.join(runDir, 'harness-routing-v1.json'))
        && outcome.calibrationInput === input && outcome.calibrationInputSha256 === sha256(path.join(runDir, input))
        && outcome.calibrationSha256 === sha256(path.join(runDir, 'calibration.json'))
        && (outcome.outcome === 'layer' ? fs.existsSync(layerPath) && outcome.layerSha256 === sha256(layerPath)
          : !fs.existsSync(layerPath));
      if (current) {
        validateFitStage({ runDir, task, dataDir });
        return outcome;
      }
    } catch { /* Refit incomplete or stale stage artifacts below. */ }
  }
  const finishFit = () => {
    const outcome = JSON.parse(fs.readFileSync(outcomeFile, 'utf8'));
    if (!['layer', 'keep-base'].includes(outcome.outcome)) throw new Error(`layer fit for ${task} has no explicit outcome`);
    const scores = outcome.outcome === 'layer' ? 'val-scores-layered.jsonl' : 'val-scores.jsonl';
    if (outcome.outcome === 'layer' && (!fs.existsSync(path.join(runDir, 'layer.json'))
        || !fs.existsSync(path.join(runDir, scores)))) throw new Error(`layer fit for ${task} is incomplete`);
    runNode(calibrator, [path.join(runDir, scores), path.join(runDir, 'calibration.json'), '--task', task,
      '--catalog', path.join(runDir, 'train-report.json')]);
    if (outcome.outcome === 'layer' && (!fs.existsSync(path.join(runDir, 'layer.json'))
        || !fs.existsSync(path.join(runDir, 'val-scores-layered.jsonl')))) throw new Error(`layer fit for ${task} is incomplete`);
    outcome.calibrationInput = scores;
    outcome.calibrationInputSha256 = sha256(path.join(runDir, scores));
    outcome.calibrationSha256 = sha256(path.join(runDir, 'calibration.json'));
    if (outcome.outcome === 'layer' && outcome.oofScoreSpace !== 'h-transform-v2')
      throw new Error(`layer fit for ${task} does not prove corrected OOF score space`);
    if (outcome.outcome === 'keep-base' && outcome.oofScoreSpace !== null)
      throw new Error(`layer fit for ${task} has an invalid keep-base score-space marker`);
    writeJson(outcomeFile, outcome);
    validateFitStage({ runDir, task, dataDir });
    return outcome;
  };

  const removeOutcome = () => fs.rmSync(outcomeFile, { force: true });
  const discardFailedFit = () => writeJson(outcomeFile, { schemaVersion: 0, task, failedFit: true });
  const completeGuardedFit = result => {
    if (result.killedForLimit) {
      discardFailedFit();
      throw new Error(`layer fit for ${task} exceeded the ${maxRssMb} MB RSS limit`);
    }
    if (result.monitorFailed) {
      discardFailedFit();
      throw new Error(`system-one-fit-layer.py failed (RSS monitoring failed)`);
    }
    if (result.exitCode !== 0) {
      discardFailedFit();
      throw new Error(`system-one-fit-layer.py failed${result.exitCode === null ? '' : ` (${result.exitCode})`}`);
    }
    try { return finishFit(); }
    catch (error) { discardFailedFit(); throw error; }
  };
  removeOutcome();
  let guarded;
  try {
    guarded = (run || runGuardedSync)(pythonExecutable(), [fitter, '--run-dir', runDir, '--data-dir', bundle,
      '--task', task, '--holdout', holdout], { maxRssMb, threads, pollMs, rssReader });
  } catch (error) {
    discardFailedFit();
    throw error;
  }
  if (guarded && typeof guarded.then === 'function')
    return guarded.then(completeGuardedFit, error => { discardFailedFit(); throw error; });
  return completeGuardedFit(guarded);
}

async function trainCycle({ dataDir, version, threads = 4, maxRssMb = 6144, run = runGuarded }) {
  const privateDir = assertPrivateDataDir(dataDir);
  const trainer = path.join(REPO, 'scripts', 'system-one-train.py');
  const outputs = [];
  let trained = 0;
  let skipped = 0;

  for (const task of TASKS) {
    const source = dataPath(privateDir, 'training', task === 'validity' ? 'v1-validity' : 'v1');
    const out = dataPath(privateDir, 'training', 'runs', version, task);
    fs.mkdirSync(out, { recursive: true, mode: 0o700 });
    const requiredFiles = ['harness-routing-v1.safetensors', 'harness-routing-v1.json', 'val-scores.jsonl', 'train-report.json'];
    const guardFile = path.join(out, 'resource-guard.json');
    let trainedThisTask = false;
    if (requiredFiles.every(file => fs.existsSync(path.join(out, file)))) {
      if (successfulGuard(out) && hasTrainerReport(out, task)) {
        skipped++;
      } else trainedThisTask = true;
    } else trainedThisTask = true;
    if (trainedThisTask) {
      const result = await run(pythonExecutable(), [trainer, '--data-dir', source, '--out', out, '--task', task, '--threads', String(threads)], {
        threads, maxRssMb,
      });
      const guard = { schemaVersion: 1, ...result, createdAt: new Date().toISOString() };
      writeJson(path.join(out, 'resource-guard.json'), guard);
      if (result.killedForLimit) throw new Error(`training ${task} exceeded the ${maxRssMb} MB RSS limit`);
      if (result.monitorFailed) throw new Error(`training ${task} RSS monitoring failed`);
      if (result.exitCode !== 0) throw new Error(`training ${task} failed`);
      if (!hasTrainerReport(out, task)) throw new Error(`training ${task} produced a missing or invalid trainer report`);
      trained++;
    }
    if (!hasTrainerReport(out, task)) throw new Error(`training ${task} has no valid trainer report`);
    const outcome = await fitLayerStage({ dataDir: privateDir, runDir: out, task, run, threads, maxRssMb });
    validateFitStage({ runDir: out, task, dataDir: privateDir });
    if (fs.existsSync(guardFile)) outputs.push(`training/runs/${version}/${task}/resource-guard.json`);
    if (outcome) {
      outputs.push(`training/runs/${version}/${task}/calibration.json`, `training/runs/${version}/${task}/layer-outcome.json`);
      if (outcome.outcome === 'layer') outputs.push(`training/runs/${version}/${task}/layer.json`,
        `training/runs/${version}/${task}/val-scores-layered.jsonl`);
    }
  }
  return { trained, skipped, threads, maxRssMb, outputs };
}

module.exports = { runGuarded, processTreeRssMb, trainCycle, fitLayerStage, hasTrainerReport, successfulGuard,
  validateFitStage, TASKS, HOLDOUTS };

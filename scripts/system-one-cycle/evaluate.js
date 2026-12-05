'use strict';
const { skillPath } = require('../system-one-skill-path');

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { REPO, dataPath, writeJson, assertPrivateDataDir, assertPrivateHistoryFile } = require('./common');
const { buildVersion } = require('./package');
const { TASKS, fitLayerStage, hasTrainerReport } = require('./train');
const { validateVersionManifest } = require(skillPath('harness-everything', 'scripts/system-one/manifest'));

const HOLDOUTS = { validity: 'system-one-holdout.json', tier: 'system-one-holdout.json', intent: 'system-one-intent-holdout.json' };

function runProcess(command, args, { includeError = false } = {}) {
  const result = spawnSync(command, args, { cwd: REPO, stdio: includeError ? ['ignore', 'ignore', 'pipe'] : 'ignore', windowsHide: true,
    env: { ...process.env, HARNESS_SYSTEM_ONE_NODE: process.execPath } });
  if (result.error || result.status !== 0) {
    const detail = includeError && result.stderr ? `: ${result.stderr.toString('utf8').trim()}` : '';
    throw new Error(`${path.basename(command)} failed${result.status === null ? '' : ` (${result.status})`}${detail}`);
  }
}

function pythonExecutable() {
  return process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
}

function recordEvaluation(manifestFile, version) {
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  validateVersionManifest(manifest, version);
  manifest.evaluation = 'evaluation/curves.json';
  validateVersionManifest(manifest, version);
  writeJson(manifestFile, manifest);
  return manifest;
}

function fitEvidenceMatches(layerFit, outcome) {
  const keys = ['fitNll', 'fitNllSource', 'baseFitNll', 'baseFitNllSource', 'oofNll', 'oofNllSource'];
  const hasOutcomeEvidence = keys.some(key => Object.hasOwn(outcome, key));
  if (!hasOutcomeEvidence) return true;
  return keys.every(key => Object.hasOwn(layerFit, key) && layerFit[key] === outcome[key]);
}

function verifyLayerPair(versionDir, sourceDir, outcomes) {
  const manifestFile = path.join(versionDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  validateVersionManifest(manifest);
  const digest = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  for (const task of TASKS) {
    const entry = manifest.stages[task];
    const outcome = outcomes[task];
    if (!outcome) throw new Error(`${task} candidate fit outcome is missing`);
    if (entry.weights !== `${task}.safetensors` || entry.config !== `${task}.json`)
      throw new Error(`${task} candidate manifest paths do not match the scorer checkpoint files`);
    const runDir = path.join(sourceDir, task);
    const calibration = JSON.parse(fs.readFileSync(path.join(runDir, 'calibration.json'), 'utf8'));
    const expectedThresholds = Object.fromEntries(entry.options.map(id => [id,
      calibration.thresholds?.[id] === null ? 1 : calibration.thresholds?.[id]]));
    if (JSON.stringify(expectedThresholds) !== JSON.stringify(entry.thresholds))
      throw new Error(`${task} candidate thresholds do not match the current validated calibration`);
    if (entry.sha256 !== outcome.checkpointSha256)
      throw new Error(`${task} candidate checkpoint does not match its fit outcome`);
    if (digest(path.join(versionDir, entry.weights)) !== outcome.checkpointSha256)
      throw new Error(`${task} candidate weights do not match its fit outcome`);
    if (!/^[a-f0-9]{64}$/.test(outcome.checkpointConfigSha256 || '')
        || digest(path.join(versionDir, entry.config)) !== outcome.checkpointConfigSha256)
      throw new Error(`${task} candidate checkpoint config does not match its fit outcome`);
    if (outcome.outcome === 'layer') {
      if (!entry.layer || entry.layerSha256 !== digest(path.join(sourceDir, task, 'layer.json'))
          || entry.layerSha256 !== outcome.layerSha256 || entry.sha256 !== outcome.checkpointSha256) {
        throw new Error(`${task} candidate layer does not match its fit`);
      }
      const layer = JSON.parse(fs.readFileSync(path.join(sourceDir, task, 'layer.json'), 'utf8'));
      if (!fitEvidenceMatches(layer.fit || {}, outcome)) throw new Error(`${task} candidate NLL evidence does not match its fit`);
    } else if (entry.layer || outcome.outcome !== 'keep-base') {
      throw new Error(`${task} candidate layer fit is missing or inconsistent`);
    }
  }
  return manifest;
}

function evaluateCycle({ dataDir, version, history: historyOption }) {
  const privateDir = assertPrivateDataDir(dataDir);
  const history = assertPrivateHistoryFile(historyOption === undefined
    ? dataPath(privateDir, 'training', 'history.jsonl') : historyOption);
  const source = dataPath(privateDir, 'training', 'runs', version);
  const versionDir = dataPath(privateDir, 'training', 'candidates', version);
  const evaluationDir = path.join(versionDir, 'evaluation');
  const curvesFile = path.join(evaluationDir, 'curves.json');
  const trendFile = path.join(evaluationDir, 'trend.json');
  const curvesScript = path.join(REPO, 'scripts', 'system-one-curves.js');
  if (!fs.existsSync(curvesScript)) throw new Error('contract C curves CLI is not available in this checkout');
  const outcomes = Object.fromEntries(TASKS.map(task => {
    const runDir = path.join(source, task);
    const hasFitInputs = hasTrainerReport(runDir, task);
    return [task, hasFitInputs ? fitLayerStage({ dataDir: privateDir, runDir, task }) : null];
  }));
  if (fs.existsSync(curvesFile) && fs.existsSync(trendFile)) {
    const candidate = verifyLayerPair(versionDir, source, outcomes);
    const resumeArgs = [curvesScript, '--version', version, '--version-dir', versionDir,
      '--history', history, '--out', evaluationDir, '--resume-curves', curvesFile, '--cycle-evidence'];
    for (const task of TASKS) {
      const validation = candidate.stages[task].layer ? 'val-scores-layered.jsonl' : 'val-scores.jsonl';
      resumeArgs.push('--val-scores', `${task}=${path.join(source, task, validation)}`);
      resumeArgs.push('--holdout-scores', `${task}=${path.join(evaluationDir, `${task}-holdout-scores.jsonl`)}`);
    }
    runProcess(process.execPath, resumeArgs, { includeError: true });
    const manifestFile = path.join(versionDir, 'manifest.json');
    recordEvaluation(manifestFile, version);
    const trend = JSON.parse(fs.readFileSync(trendFile, 'utf8'));
    return { version, verdict: trend.verdict, compared: trend.compared.length, resumed: true };
  }
  buildVersion({ dataDir: privateDir, version, sourceDir: source, versionDir });
  const candidate = verifyLayerPair(versionDir, source, outcomes);

  fs.mkdirSync(evaluationDir, { recursive: true, mode: 0o700 });
  const scoreScript = path.join(__dirname, 'score.py');
  const holdoutDir = path.join(REPO, 'benchmarks', 'fixtures');
  const curvesArgs = ['--version', version, '--version-dir', versionDir, '--cycle-evidence'];
  for (const task of TASKS) {
    const heldOut = path.join(holdoutDir, HOLDOUTS[task]);
    const scores = path.join(evaluationDir, `${task}-holdout-scores.jsonl`);
    runProcess(pythonExecutable(), [scoreScript, '--weights', path.join(versionDir, `${task}.safetensors`), '--holdout', heldOut, '--task', task, '--out', scores]);
    const validation = candidate.stages[task].layer ? 'val-scores-layered.jsonl' : 'val-scores.jsonl';
    curvesArgs.push('--val-scores', `${task}=${path.join(source, task, validation)}`);
    curvesArgs.push('--holdout-scores', `${task}=${scores}`);
  }
  curvesArgs.push('--history', history, '--out', evaluationDir);
  runProcess(process.execPath, [curvesScript, ...curvesArgs]);

  const manifestFile = path.join(versionDir, 'manifest.json');
  recordEvaluation(manifestFile, version);
  const trend = JSON.parse(fs.readFileSync(path.join(evaluationDir, 'trend.json'), 'utf8'));
  return { version, verdict: trend.verdict, compared: trend.compared.length };
}

module.exports = { evaluateCycle, fitEvidenceMatches, HOLDOUTS, verifyLayerPair };

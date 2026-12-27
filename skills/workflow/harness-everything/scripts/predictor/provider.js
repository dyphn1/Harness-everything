'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { createRequest, validateRequest, validateResponse } = require('./contract');
const { STAGES, validVersion, validateVersionManifest } = require('./manifest');
const { readVariable } = require('../lib/stored-names');
// Upstream cua_s1 source revision documented in docs/predictor/routing.md.
const PINNED_CUA_S1_REVISION = 'b7f7e2d8714609853a29c7d049140bc46aec0954';
const ADAPTER = path.join(__dirname, 'option_adapter.py');
const unavailable = reason => ({ status: 'unavailable', reason });
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k));
const label = value => typeof value === 'string' && value.length > 0 && value.length <= 128 && !/[\u0000-\u001f]/.test(value);
// Resident adapter selection: a basename inside the system-one scripts dir, never a path.
const adapterName = value => typeof value === 'string' && /^[a-z][a-z0-9_-]{0,63}\.py$/.test(value);
// Thresholds calibrated on validation for this checkpoint (docs/predictor/training.md).
const inRange = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const LIVE_STAGES = STAGES;
const sha256 = value => createHash('sha256').update(value).digest('hex');
// Every prompt checks the model files, about 13 MB. Read in pieces, they take 64 KB of memory.
function sha256File(file) {
  const hash = createHash('sha256'), piece = Buffer.allocUnsafe(65536), fd = fs.openSync(file, 'r');
  try { for (let size; (size = fs.readSync(fd, piece, 0, piece.length, null)) > 0;) hash.update(piece.subarray(0, size)); }
  finally { fs.closeSync(fd); }
  return hash.digest('hex');
}
const MAX_LAYER_BYTES = 32 * 1024 * 1024;
// secondaryThreshold is optional and belongs to intent checkpoints (docs/predictor/intent.md#scoring).
const validAcceptance = a => (exact(a, ['minConfidence', 'minMargin']) || (exact(a, ['minConfidence', 'minMargin', 'secondaryThreshold']) && inRange(a.secondaryThreshold, 0.05, 0.5)))
  && inRange(a.minConfidence, 0.5, 0.99) && inRange(a.minMargin, 0, 0.9);
// The part of the acceptance thresholds that contract.decide takes.
const decisionPolicy = acceptance => (acceptance ? { minConfidence: acceptance.minConfidence, minMargin: acceptance.minMargin } : {});
// A scored result carries the manifest's thresholds so every caller decides with them.
const withAcceptance = (result, manifest) => (result && result.status === 'scored' && manifest.acceptance
  ? { ...result, acceptance: { ...manifest.acceptance } } : result);
function validateManifest(m) {
  // The in-process ngram transport needs no Python and loads a .bin; the others run the CUA-S1 adapter.
  const ngram = !!m && m.transport === 'ngram';
  const required = ['schemaVersion', ...(ngram ? [] : ['python']), 'checkpoint', 'weightsSha256', 'configSha256', 'modelId', 'revision', 'domain'];
  const strings = ['modelId', 'revision', 'domain', ...(ngram && !Object.hasOwn(m, 'python') ? [] : ['python'])];
  if (!m || typeof m !== 'object' || Array.isArray(m) || required.some(k => !Object.hasOwn(m, k))
    || Object.keys(m).some(k => ![...required, 'python', 'timeoutMs', 'transport', 'idleTimeoutMs', 'acceptance', 'adapter'].includes(k)) || m.schemaVersion !== 1
    || (m.acceptance !== undefined && !validAcceptance(m.acceptance))
    || (m.adapter !== undefined && !adapterName(m.adapter))
    || strings.some(k => typeof m[k] !== 'string' || !m[k].trim() || m[k].length > 4096 || m[k].includes('\0'))
    || typeof m.checkpoint !== 'string' || !path.isAbsolute(m.checkpoint) || path.extname(m.checkpoint) !== (ngram ? '.bin' : '.safetensors')
    || ['weightsSha256', 'configSha256'].some(k => typeof m[k] !== 'string' || !/^[a-f0-9]{64}$/.test(m[k]))
    || (m.timeoutMs !== undefined && (!Number.isInteger(m.timeoutMs) || m.timeoutMs < 1 || m.timeoutMs > 10000))
    || (m.transport !== undefined && !['oneshot', 'resident', 'ngram'].includes(m.transport))
    || (m.idleTimeoutMs !== undefined && (!Number.isInteger(m.idleTimeoutMs) || m.idleTimeoutMs < 60000 || m.idleTimeoutMs > 14400000))
    || (m.modelId === 'cua-ai/cua-s1-forms' && m.domain !== 'forms-v1')) throw new TypeError('invalid-manifest');
  return true;
}
function readManifest(manifestPath) {
  if (typeof manifestPath !== 'string' || !path.isAbsolute(manifestPath) || fs.statSync(manifestPath).size > 65536) throw new Error();
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  validateManifest(manifest);
  return manifest;
}
function spawnJson(executable, args, input, timeoutMs) {
  let result;
  try {
    result = spawnSync(executable, args, { input, encoding: 'utf8', shell: false,
      timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: 1024 * 1024, windowsHide: true });
  } catch (_) { return unavailable('provider-unavailable'); }
  if (result.error) return unavailable(result.error.code === 'ETIMEDOUT' ? 'provider-timeout'
    : result.error.code === 'ENOBUFS' ? 'provider-output-limit' : 'provider-unavailable');
  if (result.status !== 0) return unavailable('provider-exit');
  try { return { status: 'ok', value: JSON.parse(result.stdout) }; }
  catch (_) { return unavailable('provider-json'); }
}
function runProvider(request, executable, args, timeoutMs = 2000) {
  validateRequest(request);
  const result = spawnJson(executable, args, JSON.stringify(request), timeoutMs);
  return result.status === 'ok' ? { status: 'scored', response: result.value } : result;
}
function score(request, manifestPath) {
  validateRequest(request);
  let manifest;
  try { manifest = readManifest(manifestPath); } catch (_) { return unavailable('provider-config'); }
  if (manifest.transport === 'ngram') return withAcceptance(inProcess(request, manifest), manifest);
  if (manifest.transport === 'resident') return withAcceptance(require('./resident').score({ ...request }, manifest, manifestPath), manifest);
  return withAcceptance(oneShot(request, manifest), manifest);
}
// The ngram transport scores in this process; an artifact mismatch is a configuration error, never a score.
function inProcess(request, manifest) {
  try { return { status: 'scored', response: require('./ngram').score({ ...request }, manifest) }; }
  catch (_) { return unavailable('provider-config'); }
}
// Async callers (the hook entry) reach a resident server without the sync worker bridge.
// One-shot has no server to overlap with, so it runs the same child synchronously.
async function scoreAsync(request, manifestPath) {
  validateRequest(request);
  let manifest;
  try { manifest = readManifest(manifestPath); } catch (_) { return unavailable('provider-config'); }
  if (manifest.transport === 'ngram') return withAcceptance(inProcess(request, manifest), manifest);
  if (manifest.transport === 'resident') return withAcceptance(await require('./resident').scoreAsync({ ...request }, manifest, manifestPath), manifest);
  return withAcceptance(oneShot(request, manifest), manifest);
}
// Send the exact validated manifest to the child on stdin: no config reread race.
function oneShot(request, manifest) {
  return runProvider({ ...request }, manifest.python, [ADAPTER, JSON.stringify(manifest)], manifest.timeoutMs || 2000);
}
// The probe reports what is installed; only a PEP 610 VCS commit counts as a source revision.
function validateProvenance(p) {
  if (!exact(p, ['schemaVersion', 'python', 'cuaS1', 'torch']) || p.schemaVersion !== 1
    || !exact(p.python, ['implementation', 'version']) || !label(p.python.implementation) || !label(p.python.version)
    || !exact(p.cuaS1, ['distribution', 'version', 'sourceRevision'])
    || ![p.cuaS1.distribution, p.cuaS1.version, p.torch].every(v => v === null || label(v))
    || (p.cuaS1.sourceRevision !== null && !(typeof p.cuaS1.sourceRevision === 'string' && /^[0-9a-f]{40}$/.test(p.cuaS1.sourceRevision)))) {
    throw new TypeError('invalid-provenance');
  }
  const revision = p.cuaS1.sourceRevision;
  return { python: { ...p.python }, torch: p.torch, cuaS1: { ...p.cuaS1, pinnedRevision: PINNED_CUA_S1_REVISION,
    sourceRevisionStatus: revision === null ? 'unavailable' : revision === PINNED_CUA_S1_REVISION ? 'pinned' : 'mismatch' } };
}
function provenance(manifestPath) {
  let manifest;
  try { manifest = readManifest(manifestPath); } catch (_) { return unavailable('provider-config'); }
  // Metadata scans can exceed the per-score budget; use the manifest cap. No model is loaded.
  const result = spawnJson(manifest.python, [ADAPTER, '--provenance'], '', 10000);
  if (result.status !== 'ok') return result;
  try { return { status: 'recorded', provenance: validateProvenance(result.value) }; }
  catch (_) { return unavailable('provider-json'); }
}

function liveHome(env) {
  return readVariable('HARNESS_PREDICTOR_HOME', env) || path.join(os.homedir(), '.agents', 'harness-everything', 'system-one');
}
function readableFile(dir, name, extension) {
  if (typeof name !== 'string' || !/^[A-Za-z0-9._-]+$/.test(name) || path.basename(name) !== name
    || name === '.' || name === '..' || path.extname(name) !== extension) return null;
  const file = path.join(dir, name);
  try {
    const stat = fs.lstatSync(file);
    return stat.isFile() && !stat.isSymbolicLink() ? file : null;
  } catch (_) { return null; }
}
function readActive(env = process.env) {
  try {
    const home = liveHome(env);
    if (!path.isAbsolute(home)) return null;
    const pointerPath = path.join(home, 'active.json');
    const pointerStat = fs.lstatSync(pointerPath);
    if (!pointerStat.isFile() || pointerStat.isSymbolicLink() || pointerStat.size > 65536) return null;
    const pointer = JSON.parse(fs.readFileSync(pointerPath, 'utf8'));
    if (!exact(pointer, ['schemaVersion', 'version', 'dir', 'previous', 'activatedAt']) || pointer.schemaVersion !== 1
      || !validVersion(pointer.version)
      || typeof pointer.dir !== 'string' || !path.isAbsolute(pointer.dir)
      || !(pointer.previous === null || validVersion(pointer.previous))
      || typeof pointer.activatedAt !== 'string' || !Number.isFinite(Date.parse(pointer.activatedAt))) return null;
    const dir = pointer.dir;
    const dirStat = fs.lstatSync(dir);
    if (!dirStat.isDirectory() || dirStat.isSymbolicLink()) return null;
    const manifestPath = path.join(dir, 'manifest.json');
    const manifestStat = fs.lstatSync(manifestPath);
    if (!manifestStat.isFile() || manifestStat.isSymbolicLink() || manifestStat.size > 131072) return null;
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    validateVersionManifest(manifest, pointer.version);
    const loadedStages = {};
    for (const stageName of LIVE_STAGES) {
      const stage = manifest.stages[stageName];
      const weightsPath = readableFile(dir, stage.weights, '.safetensors');
      const configPath = readableFile(dir, stage.config, '.json');
      if (!weightsPath || !configPath || sha256File(weightsPath) !== stage.sha256) return null;
      let layerPath;
      if (stage.layer !== undefined) {
        layerPath = readableFile(dir, stage.layer, '.json');
        if (!layerPath || !stage.layer.endsWith('.layer.json') || fs.statSync(layerPath).size > MAX_LAYER_BYTES
          || sha256File(layerPath) !== stage.layerSha256) return null;
      }
      loadedStages[stageName] = { ...stage, referenceOnly: stage.referenceOnly ?? [], weightsPath, configPath,
        ...(layerPath ? { layerPath } : {}), configSha256: sha256File(configPath) };
    }
    const fingerprint = sha256(`${pointer.version}\0${dir}\0${LIVE_STAGES.map(stage => {
      const entry = loadedStages[stage];
      return `${stage}\0${entry.sha256}\0${entry.configSha256}${entry.layerSha256 ? `\0${entry.layerSha256}` : ''}`;
    }).join('\0')}`);
    const python = readVariable('HARNESS_PREDICTOR_PYTHON', env) || env.PYTHON || path.join(home, 'venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
    return { home, pointerPath, pointer, version: pointer.version, dir, manifest, stages: loadedStages,
      fingerprint, python, sha256: loadedStages.tier.sha256.slice(0, 16) };
  } catch (_) { return null; }
}
async function scoreLive(prompt, env = process.env, catalogs, scoreStage = (stage, request, active) =>
  require('./resident').scoreActiveStage(active, stage, request)) {
  const active = readActive(env);
  if (!active || typeof prompt !== 'string' || !catalogs) return null;
  const stageScores = { validity: null, intent: null, tier: null };
  for (const stage of LIVE_STAGES) {
    const catalog = catalogs[stage];
    const ids = active.stages[stage].options;
    // A packaged intent checkpoint may omit the non-selectable unclassified option (cycle/package.js legacyOptions).
    const manifestIds = ids.filter(id => id !== 'unclassified');
    const expectedIds = Array.isArray(catalog) ? catalog.map(option => option?.id)
      .filter(id => !(stage === 'validity' && id === 'actionable')
        && !((stage === 'intent' || stage === 'tier') && id === 'unclassified')) : [];
    if (!Array.isArray(catalog) || manifestIds.length !== expectedIds.length
      || manifestIds.some((id, index) => id !== expectedIds[index])) return null;
    const options = ids.map(id => catalog.find(option => option?.id === id));
    let result;
    let request;
    try {
      request = createRequest(stage, prompt, options, stage === 'validity' ? { minOptions: 1 } : undefined);
      result = await scoreStage(stage, request, active);
    } catch (_) { result = null; }
    if (!result || result.status !== 'scored' || !validateResponse(request, result.response)) {
      if (stage === 'validity') break;
      continue;
    }
    stageScores[stage] = Object.fromEntries(result.response.scores
      .filter(score => !(stage === 'validity' && score.id === 'actionable'))
      .map(score => [score.id, score.probability]));
    if (stage === 'validity' && (active.stages.validity.referenceOnly.includes('invalid')
      || stageScores.validity.invalid >= active.stages.validity.thresholds.invalid)) break;
  }
  const current = readActive(env);
  if (!current || current.fingerprint !== active.fingerprint) return null;
  return { version: active.version, sha256: active.sha256, stageScores,
    thresholds: Object.fromEntries(LIVE_STAGES.map(stage => [stage, { ...active.stages[stage].thresholds }])),
    referenceOnly: Object.fromEntries(LIVE_STAGES.map(stage => [stage, [...active.stages[stage].referenceOnly]])) };
}
module.exports = { score, scoreAsync, runProvider, validateManifest, readManifest, provenance, validateProvenance,
  decisionPolicy, readActive, scoreLive, PINNED_CUA_S1_REVISION };

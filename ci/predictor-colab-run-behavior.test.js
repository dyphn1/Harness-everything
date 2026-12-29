'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');
const { clearPredictorEnv, withoutPredictor } = require('./lib/isolated-test-process');
clearPredictorEnv();
const { REPO } = require('../scripts/predictor-cycle/common');
const { TASKS, trainCycle } = require('../scripts/predictor-cycle/train');
const { remoteRunner } = require('../scripts/predictor-colab-run');

const skipNoColabCli = process.platform === 'win32' && 'google-colab-cli supports Linux and macOS only';
const launcher = path.join(REPO, 'scripts', 'predictor-colab-run.js');
const cycleCli = path.join(REPO, 'scripts', 'predictor-cycle-run.js');
const fitter = path.join(REPO, 'scripts', 'predictor-layer-fit.py');
const fitterFixture = path.join(__dirname, 'fixtures', 'system-one-colab-fit-layer-sitecustomize.py');
const allowed = [
  'training/v1/prompts.jsonl', 'training/v1/labels.jsonl', 'training/v1/labels-intent.jsonl',
  'training/v1-validity/prompts.jsonl', 'training/v1-validity/labels.jsonl',
  'scripts/predictor-train.py',
  'benchmarks/fixtures/system-one-holdout.json',
  'benchmarks/fixtures/system-one-intent-holdout.json',
];

function fixture(t) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'system-one-colab-')));
  const dataDir = path.join(root, 'private-cycle');
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  for (const relative of allowed.slice(0, 5)) {
    const file = path.join(dataDir, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const row = relative.endsWith('prompts.jsonl')
      ? { id: 'synthetic-row', family: 'synthetic-family', source: 'observation', split: 'train', text: 'synthetic prompt' }
      : relative.endsWith('labels-intent.jsonl')
        ? { id: 'synthetic-row', gold: 'feature', secondary: [] }
        : { id: 'synthetic-row', gold: 'tier2' };
    fs.writeFileSync(file, `${JSON.stringify(row)}\n`, { mode: 0o600 });
  }
  for (const relative of ['training/observed/prompts-observed.jsonl', 'training/relabel-luna/labels.jsonl',
    'training/adjudication/consensus.jsonl', 'training/history.jsonl']) {
    const file = path.join(dataDir, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, 'PRIVATE-SENTINEL\n', { mode: 0o600 });
  }
  const fakeRoot = path.join(root, 'fake-colab');
  const log = path.join(root, 'colab.jsonl');
  const fitterDir = path.join(root, 'python-fixture');
  const fitterLog = path.join(root, 'fit-layer.jsonl');
  fs.mkdirSync(fitterDir, { recursive: true, mode: 0o700 });
  const fitterSource = fs.readFileSync(fitterFixture, 'utf8').replace(
    "'schemaVersion': 1, 'task': task, 'outcome': 'layer', 'datasetSha256': datasets,",
    "'schemaVersion': 1, 'task': task, 'outcome': 'layer', 'oofScoreSpace': 'h-transform-v2', 'datasetSha256': datasets,");
  fs.writeFileSync(path.join(fitterDir, 'sitecustomize.py'), fitterSource, { mode: 0o600 });
  const bin = path.join(root, 'colab');
  fs.writeFileSync(bin, `#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const a = process.argv.slice(2);
const root = process.env.FAKE_COLAB_ROOT;
const log = process.env.FAKE_COLAB_LOG;
fs.mkdirSync(root, { recursive: true });
function record(extra = {}) { fs.appendFileSync(log, JSON.stringify({ argv: a, ...extra }) + '\\n'); }
function remotePath(value) { return path.join(root, value.replace(/^\\/content\\//, '')); }
if (a[0] === 'upload') {
  record();
  const source = a[3]; const target = remotePath(a[4]);
  if (!fs.existsSync(path.dirname(target))) { console.error('[colab] Upload failed: 500 Server Error'); process.exit(1); }
  fs.copyFileSync(source, target);
  if (a[4] === '/content/bundle-manifest.json') record({ uploadedManifestSha256: crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex') });
  if (process.env.FAKE_COLAB_CORRUPT_UPLOAD === '1' && a[4].endsWith('training/v1/prompts.jsonl')) fs.appendFileSync(target, 'tampered\\n');
} else if (a[0] === 'download') {
  record(); if (process.env.FAKE_COLAB_FAIL_DOWNLOAD === a[3] || !fs.existsSync(remotePath(a[3]))) { console.error('[colab] Download failed: File or directory not found'); process.exit(1); } fs.mkdirSync(path.dirname(a[4]), { recursive: true }); fs.copyFileSync(remotePath(a[3]), a[4]);
} else if (a[0] === 'exec') {
  const script = fs.readFileSync(a[4], 'utf8');
  if (script.includes('os.makedirs')) {
    const remotePaths = JSON.parse(script.match(/PATHS = (\\[[^\\n]+\\])/)[1]);
    record({ task: 'prepare' });
    for (const item of remotePaths) fs.mkdirSync(remotePath(item), { recursive: true });
    process.exit(0);
  }
  if (!script.includes('hashlib.sha256')) { record(); process.exit(0); }
  // Real colab exec gives up after 30 s without kernel output; the trainer subprocess emits none (s1-2026-11-29 run).
  const timeoutAt = a.indexOf('--timeout');
  if (timeoutAt < 0 || Number(a[timeoutAt + 1]) < 600) { record({ task: 'silence-timeout' }); console.error('TimeoutError: no message from the kernel for 30s'); process.exit(1); }
  const manifestBytes = fs.readFileSync(path.join(root, 'bundle-manifest.json'));
  const manifestSha256 = crypto.createHash('sha256').update(manifestBytes).digest('hex');
  const expectedManifestSha256 = script.match(/EXPECTED_MANIFEST_SHA256 = ["']([^"']+)/)?.[1] || manifestSha256;
  const invocationId = script.match(/INVOCATION_ID = ["']([^"']+)/)?.[1] || null;
  if (manifestSha256 !== expectedManifestSha256) { record({ task: script.match(/TASK = ["']([^"']+)/)?.[1] }); console.error('bundle-manifest-mismatch'); process.exit(0); }
  const manifest = JSON.parse(manifestBytes);
  for (const entry of manifest.files) {
    const actual = crypto.createHash('sha256').update(fs.readFileSync(remotePath('/content/' + entry.path))).digest('hex');
    if (actual !== entry.sha256) { record({ task: script.match(/TASK = [\"']([^\"']+)/)?.[1] }); console.error('manifest-mismatch'); process.exit(0); }
  }
  const task = script.match(/TASK = [\"']([^\"']+)/)?.[1];
  record({ task });
  if (process.env.FAKE_COLAB_FAIL_TASK === task) { console.error('trainer-failed'); process.exit(0); }
  const version = script.match(/VERSION = [\"']([^\"']+)/)?.[1];
  const holdout = task === 'intent' ? 'benchmarks/fixtures/system-one-intent-holdout.json' : 'benchmarks/fixtures/system-one-holdout.json';
  const catalog = task === 'validity' ? ['invalid'] : JSON.parse(fs.readFileSync(remotePath('/content/' + holdout), 'utf8')).cases[0].request.options.map(x => x.id).filter(id => task !== 'tier' || ['tier1','tier2','tier3'].includes(id));
  const out = path.join(root, 'runs', version, task); fs.mkdirSync(out, { recursive: true });
  const header = Buffer.from(JSON.stringify({ weight: { dtype: 'F32', shape: [1], data_offsets: [0, 4] } }));
  const paddedHeader = Buffer.concat([header, Buffer.alloc((8 - header.length % 8) % 8, 0x20)]);
  const headerLength = Buffer.alloc(8);
  headerLength.writeBigUInt64LE(BigInt(paddedHeader.length));
  fs.writeFileSync(path.join(out, 'harness-routing-v1.safetensors'), Buffer.concat([headerLength, paddedHeader, Buffer.alloc(4)]));
  fs.writeFileSync(path.join(out, 'harness-routing-v1.json'), JSON.stringify({ metadata: { domain: 'harness-routing-v1', task, loss: 'binary_cross_entropy', catalog } }));
  const validationGold = catalog[0];
  fs.writeFileSync(path.join(out, 'val-scores.jsonl'), JSON.stringify({ id: 'synthetic-validation', gold: validationGold,
    scores: Object.fromEntries(catalog.map(id => [id, id === validationGold ? 0.99 : 0.01])) }) + '\\n');
  const labelFile = task === 'intent' ? 'labels-intent.jsonl' : 'labels.jsonl';
  const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const trainReport = { schemaVersion: 1, task, target: 'label', catalog, config: {},
    counts: { train: 1, validation: 1, test: 0 }, bestEpoch: 1, history: [], device: 'cpu', torch: 'fixture', datasets: {
    'prompts.jsonl': sha256(remotePath('training/' + (task === 'validity' ? 'v1-validity' : 'v1') + '/prompts.jsonl')),
    [labelFile]: sha256(remotePath('training/' + (task === 'validity' ? 'v1-validity' : 'v1') + '/' + labelFile)),
  } };
  fs.writeFileSync(path.join(out, 'train-report.json'), process.env.FAKE_COLAB_BAD_CATALOG === task ? '{' : JSON.stringify(trainReport));
  const files = ['harness-routing-v1.safetensors','harness-routing-v1.json','val-scores.jsonl','train-report.json'];
  const status = { schemaVersion: 1, ok: true, task, version, invocationId,
    manifestSha256: process.env.FAKE_COLAB_STATUS_MANIFEST_SHA256 || expectedManifestSha256,
    files: Object.fromEntries(files.map(file => [file, crypto.createHash('sha256').update(fs.readFileSync(path.join(out, file))).digest('hex')])) };
  fs.writeFileSync(path.join(root, 'runs', version, task, 'remote-status.json'), JSON.stringify(status));
  if (process.env.FAKE_COLAB_TAMPER_STAGE === task + '/harness-routing-v1.json') fs.appendFileSync(path.join(out, 'harness-routing-v1.json'), 'tampered');
} else if (a[0] === 'stop') {
  record();
  if (process.env.FAKE_COLAB_FAIL_STOP === '1') { console.error('injected-stop-failure'); process.exit(1); }
} else { record(); }
`, { mode: 0o700 });
  const env = { ...withoutPredictor(process.env), FAKE_COLAB_ROOT: fakeRoot, FAKE_COLAB_LOG: log };
  env.PYTHON = process.platform === 'win32' ? 'python' : 'python3';
  env.PYTHONPATH = fitterDir;
  env.PYTHONNOUSERSITE = '1';
  env.PYTHONDONTWRITEBYTECODE = '1';
  env.S1_COLAB_FIT_LAYER_FIXTURE = '1';
  env.S1_COLAB_FIT_LAYER_SCRIPT = fitter;
  env.S1_COLAB_FIT_LAYER_LOG = fitterLog;
  delete env.PYTHONHOME;
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { dataDir, fakeRoot, log, fitterLog, bin, env };
}

function run(f, extra = []) {
  return spawnSync(process.execPath, [launcher, '--data-dir', f.dataDir, '--version', 'synthetic-v1',
    '--colab', f.bin, ...extra], { cwd: REPO, encoding: 'utf8', env: f.env, stdio: ['ignore', 'pipe', 'pipe'] });
}

function logRows(f) {
  return fs.readFileSync(f.log, 'utf8').trim().split(/\r?\n/).filter(Boolean).map(JSON.parse);
}

function stageDir(f, task) {
  return path.join(f.dataDir, 'training', 'runs', 'synthetic-v1', task);
}

function assertLayerOutcome(f, task) {
  const stage = stageDir(f, task);
  const outcome = JSON.parse(fs.readFileSync(path.join(stage, 'layer-outcome.json'), 'utf8'));
  assert.equal(outcome.task, task);
  assert.equal(outcome.outcome, 'layer');
  assert.equal(outcome.oofScoreSpace, 'h-transform-v2');
  assert.equal(outcome.checkpointConfigSha256,
    crypto.createHash('sha256').update(fs.readFileSync(path.join(stage, 'harness-routing-v1.json'))).digest('hex'));
  assert.equal(outcome.calibrationInput, 'val-scores-layered.jsonl');
  assert.equal(outcome.calibrationInputSha256,
    crypto.createHash('sha256').update(fs.readFileSync(path.join(stage, 'val-scores-layered.jsonl'))).digest('hex'));
  assert.equal(outcome.calibrationSha256,
    crypto.createHash('sha256').update(fs.readFileSync(path.join(stage, 'calibration.json'))).digest('hex'));
  assert.equal(JSON.parse(fs.readFileSync(path.join(stage, 'layer.json'), 'utf8')).stage, task);
  assert.equal(JSON.parse(fs.readFileSync(path.join(stage, 'calibration.json'), 'utf8')).task, task);
}

function fitLayerCalls(f) {
  return fs.readFileSync(f.fitterLog, 'utf8').trim().split(/\r?\n/).filter(Boolean).map(JSON.parse);
}

async function assertIntentRetryReachesTrainCycle(f) {
  const calls = [];
  await assert.rejects(trainCycle({ dataDir: f.dataDir, version: 'synthetic-v1', run: async (_bin, args) => {
    calls.push(args[args.indexOf('--task') + 1]);
    throw new Error('stopped-before-training');
  } }), /stopped-before-training/);
  assert.deepEqual(calls, ['intent']);
}

function makePublicationFailure(f) {
  const preload = path.join(path.dirname(f.bin), 'fail-publication.js');
  fs.writeFileSync(preload, `const fs = require('node:fs');
const path = require('node:path');
const rename = fs.renameSync;
fs.renameSync = function (source, target, ...args) {
  const name = path.basename(target);
  if (process.env.FAKE_COLAB_FAIL_PUBLISH === '1' && target.includes('/training/runs/synthetic-v1/intent/') &&
      ['harness-routing-v1.safetensors', 'harness-routing-v1.json'].includes(name)) {
    fs.appendFileSync(process.env.FAKE_COLAB_PUBLISH_LOG, name + '\\n');
    if (name === 'harness-routing-v1.json') throw new Error('injected-final-publication-failure');
  }
  return rename.call(this, source, target, ...args);
};
`);
  f.env.FAKE_COLAB_FAIL_PUBLISH = '1';
  f.env.FAKE_COLAB_PUBLISH_LOG = path.join(path.dirname(f.bin), 'publication.log');
  f.env.NODE_OPTIONS = `${f.env.NODE_OPTIONS || ''} --require=${preload.replace(/\\/g, '/')}`.trim();
}

function evaluatePackageAndVerifyArtifacts(f) {
  const scorerDir = path.join(path.dirname(f.bin), 'synthetic-scorer');
  const scoreScript = path.join(REPO, 'scripts', 'predictor-cycle', 'score.py');
  fs.mkdirSync(scorerDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(scorerDir, 'sitecustomize.py'), `import json, os, sys
_SCORE_SCRIPT = ${JSON.stringify(scoreScript)}
if sys.argv and os.path.realpath(sys.argv[0]) == os.path.realpath(_SCORE_SCRIPT):
    args = dict(zip(sys.argv[1::2], sys.argv[2::2]))
    task = args['--task']
    config = json.load(open(os.path.splitext(args['--weights'])[0] + '.json', encoding='utf-8'))
    ids = config['metadata']['catalog']
    holdout = json.load(open(args['--holdout'], encoding='utf-8'))
    rows = []
    for case in holdout['cases']:
        gold = 'actionable' if task == 'validity' else case.get('gold')
        if task == 'intent':
            gold = gold if isinstance(gold, list) else [gold]
            gold = [option for option in gold if option in ids]
            if not gold:
                continue
        elif task == 'tier' and gold not in ids:
            continue
        positives = set(gold if isinstance(gold, list) else [gold])
        scores = {option: (0.01 if option == 'invalid' else 0.99) if task == 'validity'
                  else (0.99 if option in positives else 0.01) for option in ids}
        rows.append({'id': case['id'], 'gold': gold, 'scores': scores})
    with open(args['--out'], 'w', encoding='utf-8') as output:
        output.writelines(json.dumps(row, separators=(',', ':')) + '\\n' for row in rows)
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(0)
`);
  fs.appendFileSync(path.join(scorerDir, 'sitecustomize.py'), `\n${fs.readFileSync(fitterFixture, 'utf8')}`);
  const env = { ...f.env, PYTHON: f.env.PYTHON, PYTHONPATH: scorerDir,
    PYTHONNOUSERSITE: '1', PYTHONDONTWRITEBYTECODE: '1' };
  const history = path.join(path.dirname(f.bin), 'synthetic-history.jsonl');
  for (const step of ['evaluate', 'package']) {
    const args = [cycleCli, step, '--data-dir', f.dataDir, '--version', 'synthetic-v1'];
    if (step === 'evaluate') args.push('--history', history);
    const result = spawnSync(process.execPath, args,
      { cwd: REPO, encoding: 'utf8', env });
    assert.equal(result.status, 0, `${step}: ${result.stderr || result.stdout}`);
  }
  const versionDir = path.join(f.dataDir, 'training', 'versions', 'synthetic-v1');
  const manifestFile = path.join(versionDir, 'manifest.json');
  const verify = `import hashlib,json,sys\nsys.path.insert(0, ${JSON.stringify(path.join(REPO, 'skills', 'workflow', 'harness-everything', 'scripts', 'predictor'))})\nfrom option_adapter import verify_artifacts\nroot=${JSON.stringify(versionDir)}\nmanifest=json.load(open(sys.argv[1], encoding='utf-8'))\nfor stage in manifest['stages'].values():\n weights=__import__('pathlib').Path(root, stage['weights']).resolve()\n config=__import__('pathlib').Path(root, stage['config']).resolve()\n verify_artifacts({'checkpoint':str(weights),'config':str(config),'weightsSha256':stage['sha256'],'configSha256':hashlib.sha256(config.read_bytes()).hexdigest()})\nprint('verified three packaged stages')\n`;
  const result = spawnSync(env.PYTHON, ['-c', verify, manifestFile], { cwd: REPO, encoding: 'utf8', env });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /verified three packaged stages/);
}

test('Colab launcher uploads only allow-listed data and produces stages trainCycle reuses', { skip: skipNoColabCli }, async t => {
  const f = fixture(t);
  const result = run(f, ['--gpu', 'T4', '--session', 'fake-session']);
  assert.equal(result.status, 0, result.stderr);
  const rows = logRows(f);
  const uploads = rows.filter(row => row.argv[0] === 'upload');
  assert.deepEqual(uploads.map(row => row.argv[4].replace(/^\/content\//, '')).filter(remote => remote !== 'bundle-manifest.json').sort(), [...allowed].sort());
  assert.ok(uploads.every(row => !/observed|relabel-luna|adjudication|history/.test(row.argv[4])));
  assert.equal(rows.filter(row => row.argv[0] === 'exec').length, 4);
  const manifestUpload = rows.find(row => row.uploadedManifestSha256);
  assert.equal(JSON.parse(result.stdout).manifestSha256, manifestUpload.uploadedManifestSha256);
  const execIndices = rows.map((row, index) => row.argv[0] === 'exec' && row.task !== 'prepare' ? index : -1).filter(index => index >= 0);
  assert.ok(rows.findIndex(row => row.argv[0] === 'exec' && row.task === 'prepare') < rows.findIndex(row => row.argv[0] === 'upload'));
  for (let i = 0; i < execIndices.length - 1; i++) {
    const downloads = rows.slice(execIndices[i] + 1, execIndices[i + 1]).filter(row => row.argv[0] === 'download');
    assert.equal(downloads.length, 5);
    assert.match(downloads[0].argv[3], /remote-status\.json$/);
  }
  assert.equal(rows.at(-1).argv[0], 'stop');
  for (const task of TASKS) {
    const status = JSON.parse(fs.readFileSync(path.join(f.fakeRoot, 'runs', 'synthetic-v1', task, 'remote-status.json'), 'utf8'));
    assert.match(status.invocationId, /^[0-9a-f-]{36}$/);
    assert.equal(status.manifestSha256, manifestUpload.uploadedManifestSha256);
    assertLayerOutcome(f, task);
  }
  assert.deepEqual(fitLayerCalls(f).map(row => row.task), TASKS);
  const skipped = await trainCycle({ dataDir: f.dataDir, version: 'synthetic-v1', run: () => { throw new Error('unexpected local training'); } });
  assert.equal(skipped.skipped, 3);
  for (const task of TASKS) {
    const stage = path.join(f.dataDir, 'training', 'runs', 'synthetic-v1', task);
    const remote = JSON.parse(fs.readFileSync(path.join(stage, 'resource-guard.json'), 'utf8')).remote;
    assert.equal(remote.provider, 'colab');
    assert.equal(remote.gpu, 'T4');
    assert.equal(remote.session, 'fake-session');
    assert.match(remote.invocationId, /^[a-f0-9-]{36}$/);
    assert.match(remote.manifestSha256, /^[a-f0-9]{64}$/);
    assert.deepEqual(Object.keys(remote.files).sort(), ['harness-routing-v1.json', 'harness-routing-v1.safetensors', 'train-report.json', 'val-scores.jsonl']);
  }
  const priorColabCalls = logRows(f).length;
  for (const task of TASKS) {
    const outcomeFile = path.join(stageDir(f, task), 'layer-outcome.json');
    const stale = JSON.parse(fs.readFileSync(outcomeFile, 'utf8'));
    delete stale.oofScoreSpace;
    fs.writeFileSync(outcomeFile, JSON.stringify(stale));
  }
  fs.writeFileSync(f.fitterLog, '');
  const reused = run(f, ['--session', 'fake-session']);
  assert.equal(reused.status, 0, reused.stderr);
  assert.match(reused.stdout, /"trained":0,"skipped":3/);
  assert.equal(logRows(f).length, priorColabCalls, 'complete stages should reuse without contacting Colab');
  assert.deepEqual(fitLayerCalls(f).map(row => row.task), TASKS);
  for (const task of TASKS) assertLayerOutcome(f, task);
  const intentOutcomeFile = path.join(stageDir(f, 'intent'), 'layer-outcome.json');
  const intentOutcome = JSON.parse(fs.readFileSync(intentOutcomeFile, 'utf8'));
  intentOutcome.checkpointConfigSha256 = '0'.repeat(64);
  fs.writeFileSync(intentOutcomeFile, JSON.stringify(intentOutcome));
  fs.writeFileSync(f.fitterLog, '');
  const refitted = run(f, ['--session', 'fake-session']);
  assert.equal(refitted.status, 0, refitted.stderr);
  assert.match(refitted.stdout, /"trained":0,"skipped":3/);
  assert.equal(logRows(f).length, priorColabCalls, 'a stale local fit digest must not contact Colab again');
  assert.deepEqual(fitLayerCalls(f).map(row => row.task), ['intent'], 'a digest mismatch refits through the shared local fitter');
  assertLayerOutcome(f, 'intent');
  assert.doesNotMatch(result.stdout, /synthetic"|PRIVATE-SENTINEL/);
});

test('manifest mismatch fails before training and still stops the session', { skip: skipNoColabCli }, t => {
  const f = fixture(t);
  f.env.FAKE_COLAB_CORRUPT_UPLOAD = '1';
  const result = run(f);
  assert.notEqual(result.status, 0);
  const rows = logRows(f);
  assert.equal(rows.filter(row => row.argv[0] === 'exec').length, 2);
  assert.equal(rows.at(-1).argv[0], 'stop');
  assert.equal(fs.existsSync(path.join(f.dataDir, 'training', 'runs', 'synthetic-v1', 'validity', 'train-report.json')), false);
});

test('failed intent stage has no status, keeps validity and writes no intent guard', { skip: skipNoColabCli }, t => {
  const f = fixture(t);
  f.env.FAKE_COLAB_FAIL_TASK = 'intent';
  const failed = run(f);
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /remote-status-missing|remote-training-failed/);
  assert.match(failed.stderr, /trainer-failed/);
  const rows = logRows(f);
  assert.equal(rows.at(-1).argv[0], 'stop');
  assert.equal(fs.existsSync(path.join(f.dataDir, 'training', 'runs', 'synthetic-v1', 'validity', 'train-report.json')), true);
  assert.equal(fs.existsSync(path.join(f.dataDir, 'training', 'runs', 'synthetic-v1', 'intent', 'train-report.json')), false);
  assert.equal(fs.existsSync(path.join(f.dataDir, 'training', 'runs', 'synthetic-v1', 'intent', 'resource-guard.json')), false);
});

test('tampered downloaded stage file fails its remote hash check and stops the session', { skip: skipNoColabCli }, t => {
  const f = fixture(t);
  f.env.FAKE_COLAB_TAMPER_STAGE = 'validity/harness-routing-v1.json';
  const result = run(f);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /stage-hash-mismatch/);
  assert.equal(fs.existsSync(path.join(f.dataDir, 'training', 'runs', 'synthetic-v1', 'validity', 'resource-guard.json')), false);
  assert.equal(logRows(f).at(-1).argv[0], 'stop');
});

test('tampered repair stays incomplete, retries intent, and reuses prior stages', { skip: skipNoColabCli }, async t => {
  const f = fixture(t);
  assert.equal(run(f, ['--session', 'fake-session']).status, 0);
  const intent = stageDir(f, 'intent');
  fs.rmSync(path.join(intent, 'harness-routing-v1.json'));
  f.env.FAKE_COLAB_TAMPER_STAGE = 'intent/harness-routing-v1.json';

  const failed = run(f, ['--session', 'fake-session']);
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /stage-hash-mismatch: intent\/harness-routing-v1\.json/);
  assert.equal(fs.existsSync(path.join(intent, 'harness-routing-v1.json')), false);
  assert.equal(fs.existsSync(path.join(intent, 'resource-guard.json')), true);
  assert.equal(fs.existsSync(path.join(stageDir(f, 'validity'), 'resource-guard.json')), true);
  await assertIntentRetryReachesTrainCycle(f);

  delete f.env.FAKE_COLAB_TAMPER_STAGE;
  const repaired = run(f, ['--session', 'fake-session']);
  assert.equal(repaired.status, 0, repaired.stderr);
  assert.match(repaired.stdout, /"trained":1,"skipped":2/);
  assert.equal((await trainCycle({ dataDir: f.dataDir, version: 'synthetic-v1' })).skipped, 3);
  evaluatePackageAndVerifyArtifacts(f);
});

test('calibration failure with stale calibration does not complete a damaged stage', { skip: skipNoColabCli }, async t => {
  const f = fixture(t);
  assert.equal(run(f, ['--session', 'fake-session']).status, 0);
  const intent = stageDir(f, 'intent');
  fs.rmSync(path.join(intent, 'harness-routing-v1.json'));
  f.env.FAKE_COLAB_BAD_CATALOG = 'intent';

  const failed = run(f, ['--session', 'fake-session']);
  assert.notEqual(failed.status, 0);
  assert.ok(failed.stderr.length);
  assert.equal(fs.existsSync(path.join(intent, 'calibration.json')), true);
  assert.equal(fs.existsSync(path.join(intent, 'harness-routing-v1.json')), false);
  await assertIntentRetryReachesTrainCycle(f);

  delete f.env.FAKE_COLAB_BAD_CATALOG;
  const repaired = run(f, ['--session', 'fake-session']);
  assert.equal(repaired.status, 0, repaired.stderr);
  assert.match(repaired.stdout, /"trained":1,"skipped":2/);
  assert.equal((await trainCycle({ dataDir: f.dataDir, version: 'synthetic-v1' })).skipped, 3);
});

test('stale remote status from a failed invocation is rejected despite matching old artifacts', { skip: skipNoColabCli }, t => {
  const f = fixture(t);
  const first = run(f, ['--session', 'fake-session']);
  assert.equal(first.status, 0, first.stderr);
  const statusFile = path.join(f.fakeRoot, 'runs', 'synthetic-v1', 'intent', 'remote-status.json');
  const prior = JSON.parse(fs.readFileSync(statusFile, 'utf8'));
  fs.rmSync(path.join(stageDir(f, 'intent'), 'harness-routing-v1.json'));
  f.env.FAKE_COLAB_FAIL_TASK = 'intent';

  const failed = run(f, ['--session', 'fake-session']);
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /status identity mismatch/);
  assert.equal(JSON.parse(fs.readFileSync(statusFile, 'utf8')).invocationId, prior.invocationId);
});

test('current invocation with a mismatched status manifest digest is rejected', { skip: skipNoColabCli }, t => {
  const f = fixture(t);
  f.env.FAKE_COLAB_STATUS_MANIFEST_SHA256 = '0'.repeat(64);
  const failed = run(f, ['--session', 'fake-session']);

  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /status identity mismatch/);
  const status = JSON.parse(fs.readFileSync(path.join(f.fakeRoot, 'runs', 'synthetic-v1', 'validity', 'remote-status.json'), 'utf8'));
  const uploadedManifestSha256 = logRows(f).find(row => row.uploadedManifestSha256).uploadedManifestSha256;
  assert.match(status.invocationId, /^[0-9a-f-]{36}$/);
  assert.notEqual(status.manifestSha256, uploadedManifestSha256);
  assert.equal(fs.existsSync(path.join(stageDir(f, 'validity'), 'resource-guard.json')), false);
});

test('remote runner rejects a self-consistent substituted manifest before starting training', { skip: skipNoColabCli }, t => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'system-one-colab-runner-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const inputs = path.join(root, 'training', 'v1', 'prompts.jsonl');
  fs.mkdirSync(path.dirname(inputs), { recursive: true });
  fs.writeFileSync(inputs, 'substituted input\n');
  const digest = body => crypto.createHash('sha256').update(body).digest('hex');
  const original = { schemaVersion: 1, files: [{ path: 'training/v1/prompts.jsonl', sha256: digest('original input\n') }] };
  const substituted = { schemaVersion: 1, files: [{ path: 'training/v1/prompts.jsonl', sha256: digest('substituted input\n') }] };
  const expectedManifestSha256 = digest(`${JSON.stringify(original, null, 2)}\n`);
  fs.writeFileSync(path.join(root, 'bundle-manifest.json'), `${JSON.stringify(substituted, null, 2)}\n`);
  const trainer = path.join(root, 'trainer.py');
  const marker = path.join(root, 'training-started');
  fs.writeFileSync(trainer, `from pathlib import Path\nPath(${JSON.stringify(marker)}).write_text('started')\n`);
  const script = remoteRunner({ version: 'synthetic-v1', task: 'intent', device: 'cpu', invocationId: 'new-call', expectedManifestSha256 })
    .replace("pathlib.Path('/content')", `pathlib.Path(${JSON.stringify(root)})`)
    .replace(JSON.stringify('/content/scripts/predictor-train.py'), JSON.stringify(trainer));
  const runner = path.join(root, 'runner.py');
  fs.writeFileSync(runner, script);

  const result = spawnSync('python3', [runner], { encoding: 'utf8' });
  assert.ifError(result.error);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /bundle-manifest-mismatch/);
  assert.equal(fs.existsSync(marker), false);
});

test('publication failure after replacement removes the stale success guard and permits retry', { skip: skipNoColabCli }, async t => {
  const f = fixture(t);
  assert.equal(run(f, ['--session', 'fake-session']).status, 0);
  const intent = stageDir(f, 'intent');
  fs.rmSync(path.join(intent, 'harness-routing-v1.json'));
  makePublicationFailure(f);

  const failed = run(f, ['--session', 'fake-session']);
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /injected-final-publication-failure/);
  assert.deepEqual(fs.readFileSync(f.env.FAKE_COLAB_PUBLISH_LOG, 'utf8').trim().split(/\r?\n/),
    ['harness-routing-v1.safetensors', 'harness-routing-v1.json']);
  assert.equal(fs.existsSync(path.join(intent, 'resource-guard.json')), false);
  assert.equal(fs.existsSync(path.join(stageDir(f, 'validity'), 'resource-guard.json')), true);
  await assertIntentRetryReachesTrainCycle(f);

  delete f.env.FAKE_COLAB_FAIL_PUBLISH;
  const repaired = run(f, ['--session', 'fake-session']);
  assert.equal(repaired.status, 0, repaired.stderr);
  assert.match(repaired.stdout, /"trained":1,"skipped":2/);
  assert.equal((await trainCycle({ dataDir: f.dataDir, version: 'synthetic-v1' })).skipped, 3);
});

test('download failure still stops the Colab session', { skip: skipNoColabCli }, t => {
  const f = fixture(t);
  f.env.FAKE_COLAB_FAIL_DOWNLOAD = '/content/runs/synthetic-v1/validity/harness-routing-v1.safetensors';
  const result = run(f);
  assert.notEqual(result.status, 0);
  const rows = logRows(f);
  assert.equal(rows.at(-1).argv[0], 'stop');
  assert.equal(rows.filter(row => row.argv[0] === 'exec').length, 2);
});

test('trainer and stop failures both reach the CLI with an actionable manual stop command', { skip: skipNoColabCli }, t => {
  const f = fixture(t);
  f.env.FAKE_COLAB_FAIL_TASK = 'validity';
  f.env.FAKE_COLAB_FAIL_STOP = '1';
  const result = run(f, ['--session', 'session-563']);

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /trainer-failed/);
  assert.match(result.stderr, /injected-stop-failure/);
  assert.match(result.stderr, /session id: session-563/i);
  assert.match(result.stderr, /colab stop -s session-563/);
  assert.equal(logRows(f).at(-1).argv.join(' '), 'stop -s session-563');
});

test('allow-listed input symlinks cannot redirect private raw data to the Colab bundle', t => {
  if (process.platform === 'win32') { t.skip('Windows symlink creation depends on host privileges'); return; }
  const f = fixture(t);
  const allowedPrompt = path.join(f.dataDir, 'training/v1/prompts.jsonl');
  fs.rmSync(allowedPrompt);
  fs.symlinkSync(path.join(f.dataDir, 'training/observed/prompts-observed.jsonl'), allowedPrompt);
  const result = run(f);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /invalid allow-listed file training\/v1\/prompts.jsonl/);
  assert.equal(fs.existsSync(f.log), false);
});

test('invalid GPU input is rejected before contacting Colab', t => {
  const f = fixture(t);
  const result = run(f, ['--gpu', 'H100']);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /--gpu must be T4, L4, or A100/);
  assert.equal(fs.existsSync(f.log), false);
});

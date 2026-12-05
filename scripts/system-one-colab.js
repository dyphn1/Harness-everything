#!/usr/bin/env node
'use strict';
const { skillPath } = require('./system-one-skill-path');

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { REPO, dataPath, writeJson, runNode, assertPrivateDataDir, parseFlags, flag, required } = require('./system-one-cycle/common');
const { TASKS, fitLayerStage, successfulGuard, hasTrainerReport } = require('./system-one-cycle/train');
const { validateVersion } = require('./system-one-cycle/package');
const { PINS } = require(skillPath('harness-everything', 'scripts/system-one/install'));

const DATA_FILES = [
  'training/v1/prompts.jsonl', 'training/v1/labels.jsonl', 'training/v1/labels-intent.jsonl',
  'training/v1-validity/prompts.jsonl', 'training/v1-validity/labels.jsonl',
];
const PUBLIC_FILES = [
  'scripts/system-one-train.py',
  'benchmarks/fixtures/system-one-holdout.json',
  'benchmarks/fixtures/system-one-intent-holdout.json',
];
const REQUIRED_STAGE_FILES = ['harness-routing-v1.safetensors', 'harness-routing-v1.json', 'val-scores.jsonl', 'train-report.json'];
const PUBLISH_STAGE_FILES = [...REQUIRED_STAGE_FILES, 'calibration.json'];
const TRAIN_SILENCE_SECONDS = 3600;
const REUSE_FILES = [...REQUIRED_STAGE_FILES, 'calibration.json', 'resource-guard.json'];
const USAGE = 'Usage: node scripts/system-one-colab.js --data-dir <private-cycle-dir> --version <id> [--gpu T4|L4|A100] [--session <name>] [--colab <bin>]';

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function allowListedFile(root, relative, optional = false) {
  let current = root;
  const parts = relative.split('/');
  for (let index = 0; index < parts.length; index++) {
    current = path.join(current, parts[index]);
    let stat;
    try { stat = fs.lstatSync(current); }
    catch (error) {
      if (optional && error.code === 'ENOENT') return null;
      throw new Error(`missing training input ${relative}`);
    }
    if (stat.isSymbolicLink() || (index === parts.length - 1 ? !stat.isFile() : !stat.isDirectory())) {
      throw new Error(`invalid allow-listed file ${relative}`);
    }
  }
  return current;
}

function completeStage(dir) {
  if (!REUSE_FILES.every(file => fs.existsSync(path.join(dir, file)))) return false;
  return successfulGuard(dir) && hasTrainerReport(dir, path.basename(dir));
}

function writeJsonAtomic(file, value) {
  const temporary = path.join(path.dirname(file), `.${path.basename(file)}.${crypto.randomUUID()}.tmp`);
  try {
    writeJson(temporary, value);
    fs.renameSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

function outputTail(result) {
  return `${result.stdout || ''}${result.stderr || ''}`.trim().split(/\r?\n/).slice(-20).join('\n');
}

function command(bin, args, { ignoreStatus = false } = {}) {
  const result = spawnSync(bin, args, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  if (result.error || (!ignoreStatus && result.status !== 0)) {
    const tail = outputTail(result);
    throw new Error(`colab ${args[0]} failed${tail ? `\n${tail}` : ''}`);
  }
  return result;
}

function remoteRunner({ version, task, device, invocationId, expectedManifestSha256 }) {
  const trainer = '/content/scripts/system-one-train.py';
  const source = task === 'validity' ? '/content/training/v1-validity' : '/content/training/v1';
  const output = `/content/runs/${version}/${task}`;
  const holdout = task === 'intent'
    ? '/content/benchmarks/fixtures/system-one-intent-holdout.json'
    : '/content/benchmarks/fixtures/system-one-holdout.json';
  const holdoutArgs = task === 'validity' ? '' : `, '--holdout', ${JSON.stringify(holdout)}`;
  return `import hashlib, json, pathlib, subprocess, sys\nROOT = pathlib.Path('/content')\nVERSION = ${JSON.stringify(version)}\nTASK = ${JSON.stringify(task)}\nDEVICE = ${JSON.stringify(device)}\nINVOCATION_ID = ${JSON.stringify(invocationId)}\nEXPECTED_MANIFEST_SHA256 = ${JSON.stringify(expectedManifestSha256)}\nmanifest_bytes = (ROOT / 'bundle-manifest.json').read_bytes()\nif hashlib.sha256(manifest_bytes).hexdigest() != EXPECTED_MANIFEST_SHA256:\n    raise SystemExit('bundle-manifest-mismatch')\nmanifest = json.loads(manifest_bytes.decode('utf-8'))\nfor item in manifest['files']:\n    target = ROOT / item['path']\n    digest = hashlib.sha256(target.read_bytes()).hexdigest()\n    if digest != item['sha256']:\n        raise SystemExit('bundle-manifest-mismatch')\nresult = subprocess.run([sys.executable, ${JSON.stringify(trainer)}, '--data-dir', ${JSON.stringify(source)}, '--out', ${JSON.stringify(output)}, '--task', TASK, '--threads', '4', '--device', DEVICE${holdoutArgs}])\nif result.returncode != 0:\n    raise SystemExit('remote-training-failed')\nout = pathlib.Path(${JSON.stringify(output)})\nfiles = ${JSON.stringify(REQUIRED_STAGE_FILES)}\nif not all((out / name).is_file() for name in files):\n    raise SystemExit('remote-training-failed')\nstatus = {'schemaVersion': 1, 'ok': True, 'task': TASK, 'version': VERSION, 'invocationId': INVOCATION_ID, 'manifestSha256': EXPECTED_MANIFEST_SHA256, 'files': {name: hashlib.sha256((out / name).read_bytes()).hexdigest() for name in files}}\n(out / 'remote-status.json').write_text(json.dumps(status), encoding='utf-8')\n`;
}

function prepareRunner(files, version) {
  const dirs = [...new Set([
    ...files.map(file => `/content/${path.posix.dirname(file)}`),
    `/content/runs/${version}`,
  ])];
  return `import os\nPATHS = ${JSON.stringify(dirs)}\nfor item in PATHS:\n    os.makedirs(item, exist_ok=True)\n`;
}

function main(argv) {
  const flags = parseFlags(argv);
  if (flag(flags, 'help') === true) { process.stdout.write(`${USAGE}\n`); return; }
  const allowedFlags = new Set(['data-dir', 'version', 'gpu', 'session', 'colab']);
  for (const key of Object.keys(flags)) if (!allowedFlags.has(key)) throw new Error(`unknown option --${key}`);
  const dataDir = assertPrivateDataDir(path.resolve(required(flags, 'data-dir')));
  const version = validateVersion(required(flags, 'version'));
  const gpu = flag(flags, 'gpu');
  if (gpu !== undefined && !['T4', 'L4', 'A100'].includes(gpu)) throw new Error('--gpu must be T4, L4, or A100');
  const device = gpu ? 'cuda' : 'cpu';
  const session = flag(flags, 'session', `system-one-${version}-${process.pid}`);
  if (typeof session !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(session)) throw new Error('--session must be a safe session name');
  const colab = flag(flags, 'colab', process.env.COLAB_BIN || 'colab');
  if (typeof colab !== 'string' || !colab.trim()) throw new Error('--colab must name a binary');
  const calibrator = path.join(REPO, 'scripts', 'system-one-calibrate.js');
  const stageDirs = Object.fromEntries(TASKS.map(task => [task, dataPath(dataDir, 'training', 'runs', version, task)]));
  const tasks = TASKS.filter(task => !completeStage(stageDirs[task]));
  if (!tasks.length) {
    for (const task of TASKS) fitLayerStage({ dataDir, runDir: stageDirs[task], task });
    process.stdout.write(`${JSON.stringify({ version, trained: 0, skipped: TASKS.length, session: null })}\n`);
    return;
  }
  const invocationId = crypto.randomUUID();

  const localFiles = new Map();
  for (const file of DATA_FILES) {
    const local = allowListedFile(dataDir, file, true);
    if (local) localFiles.set(file, local);
  }
  const requiredInputs = ['training/v1/prompts.jsonl', 'training/v1/labels.jsonl', 'training/v1/labels-intent.jsonl',
    'training/v1-validity/prompts.jsonl', 'training/v1-validity/labels.jsonl'];
  for (const file of requiredInputs) if (!localFiles.has(file)) throw new Error(`missing training input ${file}`);
  for (const file of PUBLIC_FILES) localFiles.set(file, allowListedFile(REPO, file));
  const files = [...localFiles.keys()];
  const manifest = { schemaVersion: 1, files: files.map(file => {
    const local = localFiles.get(file);
    return { path: file, sha256: sha256(local) };
  }) };
  const manifestBytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  const manifestDigest = crypto.createHash('sha256').update(manifestBytes).digest('hex');
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'system-one-colab-'));
  const manifestFile = path.join(tempDir, 'bundle-manifest.json');
  const runnerFile = path.join(tempDir, 'runner.py');
  fs.writeFileSync(manifestFile, manifestBytes, { mode: 0o600 });
  let interrupted = null;
  const signalHandlers = {};
  let failure = null;
  for (const signal of ['SIGINT', 'SIGTERM']) {
    signalHandlers[signal] = () => { interrupted = signal; };
    process.on(signal, signalHandlers[signal]);
  }
  const runColab = (args, options) => {
    const result = command(colab, args, options);
    if (interrupted) throw new Error(`interrupted by ${interrupted}`);
    return result;
  };
  try {
    runColab(['new', '-s', session, ...(gpu ? ['--gpu', gpu] : [])]);
    runColab(['install', '-s', session, PINS.cuaS1Spec]);
    fs.writeFileSync(runnerFile, prepareRunner(files, version), { mode: 0o600 });
    runColab(['exec', '-s', session, '-f', runnerFile], { ignoreStatus: true });
    for (const file of files) {
      runColab(['upload', '-s', session, localFiles.get(file), `/content/${file}`]);
    }
    runColab(['upload', '-s', session, manifestFile, '/content/bundle-manifest.json']);
    for (const task of tasks) {
      fs.writeFileSync(runnerFile, remoteRunner({ version, task, device, invocationId, expectedManifestSha256: manifestDigest }), { mode: 0o600 });
      // The trainer subprocess sends no kernel output, so colab's default 30 s silence limit aborts the exec.
      const execution = runColab(['exec', '-s', session, '-f', runnerFile, '--timeout', String(TRAIN_SILENCE_SECONDS)], { ignoreStatus: true });
      const out = stageDirs[task];
      const parent = path.dirname(out);
      fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
      const staging = fs.mkdtempSync(path.join(parent, `.${task}-colab-stage-`));
      fs.chmodSync(staging, 0o700);
      try {
        const statusFile = path.join(tempDir, `${task}-remote-status.json`);
        try {
          runColab(['download', '-s', session, `/content/runs/${version}/${task}/remote-status.json`, statusFile]);
        } catch (error) {
          throw new Error(`remote-status-missing: ${error.message}\n${outputTail(execution)}`);
        }
        let status;
        try { status = JSON.parse(fs.readFileSync(statusFile, 'utf8')); }
        catch { throw new Error(`remote-status-missing: invalid status JSON\n${outputTail(execution)}`); }
        if (status?.ok !== true) throw new Error(`remote-training-failed: ${status?.reason || 'trainer did not complete'}\n${outputTail(execution)}`);
        if (status.schemaVersion !== 1 || status.task !== task || status.version !== version
          || status.invocationId !== invocationId || status.manifestSha256 !== manifestDigest) {
          throw new Error(`remote-training-failed: status identity mismatch\n${outputTail(execution)}`);
        }
        if (!status.files || typeof status.files !== 'object') {
          throw new Error(`remote-status-missing: stage file hashes missing\n${outputTail(execution)}`);
        }
        for (const file of REQUIRED_STAGE_FILES) {
          const local = path.join(staging, file);
          try {
            runColab(['download', '-s', session, `/content/runs/${version}/${task}/${file}`, local]);
          } catch (error) {
            throw new Error(`remote-training-failed: missing ${task}/${file}\n${error.message}\n${outputTail(execution)}`);
          }
          if (!/^[a-f0-9]{64}$/.test(status.files[file] || '') || sha256(local) !== status.files[file]) {
            throw new Error(`stage-hash-mismatch: ${task}/${file}\n${outputTail(execution)}`);
          }
        }
        const guard = { schemaVersion: 1, exitCode: 0, killedForLimit: false, monitorFailed: false,
          createdAt: new Date().toISOString(), remote: { provider: 'colab', gpu: gpu || null, session,
            invocationId, manifestSha256: manifestDigest, files: status.files } };
        runNode(calibrator, [path.join(staging, 'val-scores.jsonl'), path.join(staging, 'calibration.json'), '--task', task,
          '--catalog', path.join(staging, 'train-report.json')]);
        fs.mkdirSync(out, { recursive: true, mode: 0o700 });
        fs.rmSync(path.join(out, 'resource-guard.json'), { force: true });
        for (const file of PUBLISH_STAGE_FILES) fs.renameSync(path.join(staging, file), path.join(out, file));
        writeJsonAtomic(path.join(out, 'resource-guard.json'), guard);
        if (interrupted) throw new Error(`interrupted by ${interrupted}`);
      } finally {
        fs.rmSync(staging, { recursive: true, force: true });
      }
    }
  } catch (error) {
    failure = error;
  } finally {
    try { command(colab, ['stop', '-s', session]); }
    catch (error) {
      const cleanup = `Colab stop failed: ${error.message}\nSession ID: ${session}\nManual stop command: colab stop -s ${session}`;
      failure = failure ? new Error(`${failure.message}\n${cleanup}`) : new Error(cleanup);
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
    for (const signal of ['SIGINT', 'SIGTERM']) {
      process.removeListener(signal, signalHandlers[signal]);
    }
  }
  if (failure) throw failure;
  for (const task of TASKS) fitLayerStage({ dataDir, runDir: stageDirs[task], task });
  const hashes = manifest.files.map(({ path: file, sha256: hash }) => ({ path: file, sha256: hash }));
  process.stdout.write(`${JSON.stringify({ version, trained: tasks.length, skipped: TASKS.length - tasks.length,
    gpu: gpu || null, device, session, uploaded: files.length + 1, manifestSha256: manifestDigest, files: hashes })}\n`);
}

if (require.main === module) {
  try { main(process.argv.slice(2)); }
  catch (error) { process.stderr.write(`system-one-colab: ${error.message}\n`); process.exitCode = 1; }
}

module.exports = { main, remoteRunner, completeStage };

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');
const { REPO } = require('../scripts/system-one-cycle/common');
const { TASKS, trainCycle } = require('../scripts/system-one-cycle/train');

const skipNoColabCli = process.platform === 'win32' && 'google-colab-cli supports Linux and macOS only';
const launcher = path.join(REPO, 'scripts', 'system-one-colab.js');
const allowed = [
  'training/v1/prompts.jsonl', 'training/v1/labels.jsonl', 'training/v1/labels-intent.jsonl',
  'training/v1-validity/prompts.jsonl', 'training/v1-validity/labels.jsonl',
  'scripts/system-one-train.py',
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
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'bundle-manifest.json'), 'utf8'));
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
  for (const file of ['harness-routing-v1.safetensors','harness-routing-v1.json']) fs.writeFileSync(path.join(out, file), '{}');
  fs.writeFileSync(path.join(out, 'val-scores.jsonl'), '');
  fs.writeFileSync(path.join(out, 'train-report.json'), JSON.stringify({ task, catalog }));
  const files = ['harness-routing-v1.safetensors','harness-routing-v1.json','val-scores.jsonl','train-report.json'];
  const status = { schemaVersion: 1, ok: true, task, version, files: Object.fromEntries(files.map(file => [file, crypto.createHash('sha256').update(fs.readFileSync(path.join(out, file))).digest('hex')])) };
  fs.writeFileSync(path.join(root, 'runs', version, task, 'remote-status.json'), JSON.stringify(status));
  if (process.env.FAKE_COLAB_TAMPER_STAGE === task + '/harness-routing-v1.json') fs.appendFileSync(path.join(out, 'harness-routing-v1.json'), 'tampered');
} else { record(); }
`, { mode: 0o700 });
  const env = { ...process.env, FAKE_COLAB_ROOT: fakeRoot, FAKE_COLAB_LOG: log };
  delete env.HARNESS_SYSTEM_ONE_MODE;
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { dataDir, fakeRoot, log, bin, env };
}

function run(f, extra = []) {
  return spawnSync(process.execPath, [launcher, '--data-dir', f.dataDir, '--version', 'synthetic-v1',
    '--colab', f.bin, ...extra], { cwd: REPO, encoding: 'utf8', env: f.env, stdio: ['ignore', 'pipe', 'pipe'] });
}

function logRows(f) {
  return fs.readFileSync(f.log, 'utf8').trim().split(/\r?\n/).filter(Boolean).map(JSON.parse);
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
  const execIndices = rows.map((row, index) => row.argv[0] === 'exec' && row.task !== 'prepare' ? index : -1).filter(index => index >= 0);
  assert.ok(rows.findIndex(row => row.argv[0] === 'exec' && row.task === 'prepare') < rows.findIndex(row => row.argv[0] === 'upload'));
  for (let i = 0; i < execIndices.length - 1; i++) {
    const downloads = rows.slice(execIndices[i] + 1, execIndices[i + 1]).filter(row => row.argv[0] === 'download');
    assert.equal(downloads.length, 5);
    assert.match(downloads[0].argv[3], /remote-status\.json$/);
  }
  assert.equal(rows.at(-1).argv[0], 'stop');
  const skipped = await trainCycle({ dataDir: f.dataDir, version: 'synthetic-v1', run: () => { throw new Error('unexpected local training'); } });
  assert.equal(skipped.skipped, 3);
  for (const task of TASKS) {
    const stage = path.join(f.dataDir, 'training', 'runs', 'synthetic-v1', task);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(stage, 'resource-guard.json'), 'utf8')).remote,
      { provider: 'colab', gpu: 'T4', session: 'fake-session' });
  }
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

test('download failure still stops the Colab session', { skip: skipNoColabCli }, t => {
  const f = fixture(t);
  f.env.FAKE_COLAB_FAIL_DOWNLOAD = '/content/runs/synthetic-v1/validity/harness-routing-v1.safetensors';
  const result = run(f);
  assert.notEqual(result.status, 0);
  const rows = logRows(f);
  assert.equal(rows.at(-1).argv[0], 'stop');
  assert.equal(rows.filter(row => row.argv[0] === 'exec').length, 2);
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

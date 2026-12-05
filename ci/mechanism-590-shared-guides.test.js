'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-shared-guides-'));
const GUIDE_IDS = ['maintenance', 'writing-craft'];
const CONSUMERS = [
  'skills/documentation/grill-with-docs',
  'skills/documentation/repo-docs',
  'skills/documentation/to-spec',
  'skills/documentation/to-tickets',
];

function runSync() {
  const result = spawnSync(process.execPath, ['scripts/sync-openai-plugin.js'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return result.stdout.trim().split(/\r?\n/).slice(-3).join('\n');
}

function guidePaths() {
  return CONSUMERS.flatMap(consumer => GUIDE_IDS.map(id => path.join(ROOT, consumer, 'references/documentation/_shared', `${id}.md`)));
}

function runConsistencyCheck() {
  return spawnSync(process.execPath, ['ci/consistency-check.js'], { cwd: ROOT, encoding: 'utf8' });
}

test('shared guides sync deterministically, work copied alone, and stale or missing materializations fail parity', () => {
  const firstTail = runSync();
  const paths = guidePaths();
  const first = paths.map(file => fs.readFileSync(file));
  const secondTail = runSync();
  const second = paths.map(file => fs.readFileSync(file));
  assert.deepEqual(second, first, `sync output changed between runs:\n${firstTail}\n${secondTail}`);

  const canonical = GUIDE_IDS.map(id => fs.readFileSync(path.join(ROOT, 'skills/documentation/references', `${id}.md`)));
  for (let index = 0; index < paths.length; index++) {
    assert.deepEqual(second[index], canonical[index % GUIDE_IDS.length], `${paths[index]} differs from canonical guide`);
  }

  for (const consumer of CONSUMERS) {
    const copied = path.join(TEMP, path.basename(consumer), 'references/documentation/_shared');
    fs.mkdirSync(copied, { recursive: true });
    for (const id of GUIDE_IDS) fs.copyFileSync(path.join(ROOT, consumer, 'references/documentation/_shared', `${id}.md`), path.join(copied, `${id}.md`));
    const read = spawnSync(process.execPath, ['-e', `for (const name of ${JSON.stringify(GUIDE_IDS)}) { if (!require('node:fs').readFileSync(require('node:path').join(process.argv[1], name + '.md'), 'utf8').length) process.exit(2); }`, copied], {
      cwd: TEMP,
      encoding: 'utf8',
    });
    assert.equal(read.status, 0, `copied-alone guides failed from unrelated cwd: ${read.stderr}`);
  }

  const stalePath = path.join(ROOT, CONSUMERS[0], 'references/documentation/_shared/maintenance.md');
  const missingPath = path.join(ROOT, CONSUMERS[1], 'references/documentation/_shared/writing-craft.md');
  const staleBytes = fs.readFileSync(stalePath);
  const missingBytes = fs.readFileSync(missingPath);
  try {
    fs.appendFileSync(stalePath, 'stale\n');
    const stale = runConsistencyCheck();
    assert.notEqual(stale.status, 0);
    assert.match(`${stale.stdout}\n${stale.stderr}`, /grill-with-docs\/maintenance: source materialization is missing or stale/);
    fs.writeFileSync(stalePath, staleBytes);

    fs.unlinkSync(missingPath);
    const missing = runConsistencyCheck();
    assert.notEqual(missing.status, 0);
    assert.match(`${missing.stdout}\n${missing.stderr}`, /repo-docs\/writing-craft: source materialization is missing or stale/);
  } finally {
    fs.writeFileSync(stalePath, staleBytes);
    fs.writeFileSync(missingPath, missingBytes);
  }
});

test.after(() => fs.rmSync(TEMP, { recursive: true, force: true }));

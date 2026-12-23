// Refs #590
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const { classifyReference, checkSkillReferences } = require('./reference-check');

const ROOT = path.resolve(__dirname, '..');
const TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-shared-guides-'));
const GUIDE_IDS = ['maintenance', 'writing-craft'];
const DOC_CHECK_REFERENCE = '<skills-repo-root>/spec-write/references/doc-check.md';
const CONSUMERS = [
  'skills/documentation/plan-docs-challenge',
  'skills/documentation/repo-docs-write',
  'skills/documentation/spec-write',
  'skills/documentation/ticket-split',
];

function runSync() {
  const result = spawnSync(process.execPath, ['scripts/host-plugin-generate.js'], {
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
  const maintenance = canonical[GUIDE_IDS.indexOf('maintenance')].toString('utf8');
  assert.ok(maintenance.includes(DOC_CHECK_REFERENCE));
  assert.match(maintenance, /editorial command requires the `spec-write` skill/i);
  assert.match(maintenance, /D6\.5/);
  assert.match(maintenance, /D6\.6/);
  assert.ok(maintenance.includes('`doc-check.md` § Derived views'));

  const docCheckPaths = [
    path.join(ROOT, 'skills/documentation/spec-write/references/doc-check.md'),
    path.join(ROOT, 'plugins/harness-everything/skills/spec-write/references/doc-check.md'),
  ];
  const sourcePeer = classifyReference(ROOT, 'plan-docs-challenge', DOC_CHECK_REFERENCE, { layout: 'source' });
  const flatRoot = path.join(ROOT, 'plugins/harness-everything');
  const flatPeer = classifyReference(flatRoot, 'plan-docs-challenge', DOC_CHECK_REFERENCE, { layout: 'flat' });
  assert.equal(sourcePeer.target, docCheckPaths[0]);
  assert.equal(flatPeer.target, docCheckPaths[1]);
  assert.ok(fs.existsSync(sourcePeer.target));
  assert.ok(fs.existsSync(flatPeer.target));

  for (const file of docCheckPaths) {
    assert.ok(fs.existsSync(file), `${file} is missing`);
    const docCheck = fs.readFileSync(file, 'utf8');
    assert.match(docCheck, /node "<this-skill-dir>\/scripts\/doc-check\.js" check/);
    assert.match(docCheck, /Run the command from any cwd/);
    assert.match(docCheck, /ordinary command evidence, not a documentation-obligation PASS/);
    assert.doesNotMatch(docCheck, /\bF4\b/, 'retired F4 credit guidance must not read as current');
    assert.ok(docCheck.includes('[maintenance.md](documentation/_shared/maintenance.md)'));
    assert.ok(docCheck.includes('[writing-craft.md](documentation/_shared/writing-craft.md)'));
    for (const shared of ['documentation/_shared/maintenance.md', 'documentation/_shared/writing-craft.md']) {
      assert.ok(fs.existsSync(path.resolve(path.dirname(file), shared)), `${file} has no local ${shared}`);
    }
  }
  for (const consumer of CONSUMERS) {
    const skill = path.basename(consumer);
    const flatGuide = path.join(flatRoot, 'skills', skill, 'references/documentation/_shared/maintenance.md');
    assert.ok(fs.existsSync(flatGuide), `${flatGuide} is missing`);
    assert.ok(fs.readFileSync(flatGuide, 'utf8').includes(DOC_CHECK_REFERENCE), `${flatGuide} lacks the spec-write peer pointer`);
  }

  const missingPeerFixture = path.join(TEMP, 'missing-peer');
  fs.cpSync(path.join(ROOT, 'skills'), path.join(missingPeerFixture, 'skills'), { recursive: true });
  const fixtureEntry = path.join(missingPeerFixture, 'skills/documentation/plan-docs-challenge/SKILL.md');
  fs.appendFileSync(fixtureEntry, `\nEditorial check: \`${DOC_CHECK_REFERENCE}\`\n`);
  fs.rmSync(path.join(missingPeerFixture, 'skills/documentation/spec-write/references/doc-check.md'));
  const missingPeer = checkSkillReferences(missingPeerFixture, undefined, { layout: 'source' });
  assert.ok(missingPeer.failures.some(failure => failure.reference === DOC_CHECK_REFERENCE),
    'a missing peer page must fail the full reference witness');

  for (let index = 0; index < paths.length; index++) {
    assert.deepEqual(second[index], canonical[index % GUIDE_IDS.length], `${paths[index]} differs from canonical guide`);
    if (GUIDE_IDS[index % GUIDE_IDS.length] === 'maintenance') {
      assert.ok(second[index].toString('utf8').includes(DOC_CHECK_REFERENCE));
    }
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
    assert.match(`${stale.stdout}\n${stale.stderr}`, /plan-docs-challenge\/maintenance: source materialization is missing or stale/);
    fs.writeFileSync(stalePath, staleBytes);

    fs.unlinkSync(missingPath);
    const missing = runConsistencyCheck();
    assert.notEqual(missing.status, 0);
    assert.match(`${missing.stdout}\n${missing.stderr}`, /repo-docs-write\/writing-craft: source materialization is missing or stale/);
  } finally {
    fs.writeFileSync(stalePath, staleBytes);
    fs.writeFileSync(missingPath, missingBytes);
  }
});

test.after(() => fs.rmSync(TEMP, { recursive: true, force: true }));

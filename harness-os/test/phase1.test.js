'use strict';

// Phase 1: evidence packs in git notes, the CI evidence gate, the `ci` compiler target and the
// #687 museum cases.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const hos = require('..');
const { decideCi, ciGateMode, runCiGate } = require('../gates/ci-evidence');
const { buildPack, packSatisfies, packForCommit, writeNote, readNote } = require('../evidence');
const { recordCheck } = require('../recorder');
const { replay } = require('../replay');
const { loadSpec } = require('../sop');
const { tempRepo, GIT_ENV } = require('./helpers');

// git notes makes a commit on refs/notes/harness-os, so it needs an identity on any CI runner.
for (const key of ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL']) process.env[key] = GIT_ENV[key];

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const C1 = '0'.repeat(15) + '1';
const C2 = '0'.repeat(15) + '2';
const at = i => `2026-12-17T00:00:0${i}.000Z`;

test('packSatisfies: the newest result per check decides, and a pack needs at least one check', () => {
  const pack = checks => buildPack({ tree: A, events: checks.map((c, i) => ({ kind: 'tool.check', tree: c.tree || A, check: c.check, ok: c.ok, at: at(i) })), now: () => at(0) });
  assert.equal(packSatisfies(pack([])), false);
  assert.equal(packSatisfies(pack([{ check: C1, ok: true }])), true);
  assert.equal(packSatisfies(pack([{ check: C1, ok: false }, { check: C1, ok: true }])), true, 'a re-run that passes replaces the failure');
  assert.equal(packSatisfies(pack([{ check: C1, ok: true }, { check: C1, ok: false }])), false, 'a later failure wins');
  assert.equal(packSatisfies(pack([{ check: C1, ok: true }, { check: C2, ok: false }])), false, 'every distinct check must pass');
  assert.equal(pack([{ check: C1, ok: true, tree: B }]).checks.length, 0, 'checks on other trees never enter the pack');
});

test('decideCi: blocks code changes without a pack bound to the head tree', () => {
  const good = buildPack({ tree: A, events: [{ kind: 'tool.check', tree: A, check: C1, ok: true, at: at(1) }], now: () => at(2) });
  assert.equal(decideCi({ changedFiles: ['docs/a.md'], headTree: A, pack: null }).decision, 'allow', 'docs-only change is not gated');
  assert.equal(decideCi({ changedFiles: ['src/a.js'], headTree: A, pack: null }).reasons[0].code, 'no-evidence-pack');
  assert.equal(decideCi({ changedFiles: ['src/a.js'], headTree: B, pack: good }).reasons[0].code, 'pack-tree-mismatch');
  assert.equal(decideCi({ changedFiles: ['src/a.js'], headTree: A, pack: null, packError: 'note-not-json' }).reasons[0].code, 'pack-invalid');
  assert.equal(decideCi({ changedFiles: ['src/a.js'], headTree: A, pack: { ...good, checks: [] } }).reasons[0].code, 'pack-not-satisfied');
  assert.equal(decideCi({ changedFiles: ['src/a.js'], headTree: A, pack: good }).decision, 'allow');
  assert.equal(decideCi({ changedFiles: ['zh-routing-eval/x.jsonl'], headTree: A, pack: null, publicRepo: true }).reasons[0].code, 'private-data-in-public-repo');
});

test('ciGateMode: report by default, block only when a maintainer sets it', () => {
  assert.equal(ciGateMode({}), 'report');
  assert.equal(ciGateMode({ HARNESS_OS_CI_GATE: '' }), 'report');
  assert.equal(ciGateMode({ HARNESS_OS_CI_GATE: 'block' }), 'block');
});

test('evidence notes and CI gate end to end in a throwaway repo', () => {
  const repo = tempRepo();
  try {
    const base = repo.git('rev-parse', 'HEAD');
    repo.write('src/a.js', 'module.exports = 1;\n');
    repo.git('add', '-A'); repo.git('commit', '-q', '-m', 'code');
    const head = repo.git('rev-parse', 'HEAD');

    assert.deepEqual(readNote({ cwd: repo.work, commit: head }).pack, null, 'no note yet');
    const before = runCiGate({ cwd: repo.work, head, base, env: {} });
    assert.equal(before.decision, 'block');
    assert.equal(before.exitCode, 0, 'report mode never fails the build');
    assert.equal(runCiGate({ cwd: repo.work, head, base, env: { HARNESS_OS_CI_GATE: 'block' } }).exitCode, 1);

    recordCheck({ cwd: repo.work, runId: 'dev', allow: () => true, command: process.execPath, args: ['-e', 'process.exit(0)'] });
    const pack = packForCommit({ cwd: repo.work, commit: head });
    assert.equal(pack.checks.length, 1);
    writeNote({ cwd: repo.work, commit: head, pack });
    const read = readNote({ cwd: repo.work, commit: head });
    assert.equal(read.pack.tree, pack.tree);
    assert.ok(packSatisfies(read.pack));
    const after = runCiGate({ cwd: repo.work, head, base, env: { HARNESS_OS_CI_GATE: 'block' } });
    assert.equal(after.decision, 'allow');
    assert.equal(after.exitCode, 0);
    assert.match(after.summary, /evidence gate: allow/);

    // A pack moved onto another commit is refused at write time and rejected by CI.
    repo.write('src/a.js', 'module.exports = 2;\n');
    repo.git('commit', '-q', '-am', 'change');
    const next = repo.git('rev-parse', 'HEAD');
    assert.throws(() => writeNote({ cwd: repo.work, commit: next, pack }), /bound to tree/);
    repo.git('notes', '--ref=refs/notes/harness-os', 'add', '-f', '-m', JSON.stringify(pack), next);
    assert.equal(runCiGate({ cwd: repo.work, head: next, base, env: {} }).reasons[0].code, 'pack-tree-mismatch');
    repo.git('notes', '--ref=refs/notes/harness-os', 'add', '-f', '-m', 'not json', next);
    assert.equal(runCiGate({ cwd: repo.work, head: next, base, env: {} }).reasons[0].code, 'pack-invalid');
  } finally {
    repo.cleanup();
  }
});

test('the checked-in CI workflow is exactly the compiler output (no hand edits)', () => {
  const output = hos.sop.compile(loadSpec('iterative-single'), 'ci');
  for (const file of output.files) {
    const onDisk = fs.readFileSync(path.join(__dirname, '..', '..', file.path), 'utf8');
    assert.equal(onDisk, file.content, `${file.path} drifted; run: node harness-os/bin/hos.js compile iterative-single ci --write`);
  }
  assert.match(output.files[0].content, /HARNESS_OS_CI_GATE/);
  assert.match(output.files[0].content, /permissions:\n  contents: read/);
});

test('replay: work outside a step is one divergence per gap; undelivered messages are divergences', () => {
  const spec = loadSpec('iterative-single');
  let seq = 0;
  const ev = (kind, fields = {}) => ({ v: 1, run: 'r', seq: seq++, at: at(0), kind, source: 'test', ...fields });
  const events = [
    ev('run.start', { host: 'claude-code' }), ev('route', { sop: 'iterative-single', reason: 'test' }),
    ev('tool.write', { file: C1 }), ev('tool.write', { file: C2 }),
    ev('step.enter', { step: 'implement', stepType: 'behavior-change' }), ev('tool.write', { file: C1 }),
    ev('tool.check', { ok: true, tree: A, check: C1 }), ev('step.exit', { step: 'implement', disposition: 'pass' }),
    ev('tool.commit', { ok: true }), ev('delivery', { delivered: false }), ev('delivery', { delivered: true }),
  ];
  const types = replay(events, spec).divergences.map(item => item.type);
  assert.deepEqual(types, ['work-outside-step', 'work-outside-step', 'delivery-failed']);
  const unrouted = replay(events.filter(event => event.kind !== 'route'), spec).divergences.map(item => item.type);
  assert.deepEqual(unrouted, ['delivery-failed'], 'work is only out of step once the run chose this SOP');
});

test('#687 museum cases are present and replay to their outcomes', () => {
  const results = hos.museum.runMuseum();
  const ids = results.map(result => result.id);
  for (const id of ['i687-c09-start-never-called', 'i687-c02-skill-loaded-not-done', 'i687-665-complete-while-pending', 'i687-invisible-reminder']) {
    assert.ok(ids.includes(id), `${id} is in the museum`);
  }
  for (const result of results) assert.ok(result.ok, `${result.id}: ${result.failures.join('; ')}`);
});

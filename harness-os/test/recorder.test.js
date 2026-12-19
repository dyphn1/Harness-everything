'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { makeEvent, validateEvent, ledger, tree, migrateStepFacts, recordCheck } = require('../recorder');
const { tempRepo } = require('./helpers');

const FIXTURES = path.join(__dirname, '..', 'fixtures');
const AT = '2026-12-17T00:00:00.000Z';

test('per-kind required fields are enforced', () => {
  assert.throws(() => makeEvent({ run: 'r', seq: 0, at: AT, kind: 'tool.check', source: 'test', ok: true }), /requires tree/);
  assert.throws(() => makeEvent({ run: 'r', seq: 0, at: AT, kind: 'step.exit', source: 'test', step: 'verify', disposition: 'skipped' }), /requires skipReason/);
  assert.throws(() => makeEvent({ run: 'r', seq: 0, at: AT, kind: 'step.exit', source: 'test', step: 'verify', disposition: 'pass', skipReason: 'task-too-small' }), /only allowed on skipped/);
  assert.ok(makeEvent({ run: 'r', seq: 0, at: AT, kind: 'tool.check', source: 'test', ok: true, tree: null }));
});

test('ledger lives inside the git directory and assigns seq', () => {
  const repo = tempRepo();
  try {
    const dir = ledger.ledgerDir(tree.gitDir(repo.work));
    assert.ok(dir.startsWith(path.join(repo.work, '.git')), dir);
    ledger.appendEvents(dir, 'run-1', [{ at: AT, kind: 'run.start', source: 'test', host: 'claude-code' }]);
    ledger.appendEvents(dir, 'run-1', [{ at: AT, kind: 'tool.shell', source: 'test', ok: true }]);
    const events = ledger.readEvents(ledger.runFile(dir, 'run-1'));
    assert.deepEqual(events.map(event => event.seq), [0, 1]);
    assert.equal(repo.git('status', '--porcelain'), '', 'ledger never shows up as a change');
    assert.throws(() => ledger.runFile(dir, '../escape'), /invalid run id/);
  } finally { repo.cleanup(); }
});

test('working tree hash binds to content and never touches the real index', () => {
  const repo = tempRepo();
  try {
    const head = repo.git('rev-parse', 'HEAD^{tree}');
    assert.equal(tree.workingTreeHash(repo.work), head);
    repo.write('src/a.js', 'module.exports = 1;\n');
    const changed = tree.workingTreeHash(repo.work);
    assert.notEqual(changed, head);
    assert.equal(tree.workingTreeHash(repo.work), changed, 'stable for the same content');
    assert.equal(repo.git('diff', '--cached', '--name-only'), '', 'real index untouched');
    repo.git('add', '-A'); repo.git('commit', '-q', '-m', 'a');
    assert.equal(tree.commitTreeHash(repo.work, 'HEAD'), changed, 'committing the same content gives the same tree');
  } finally { repo.cleanup(); }
});

test('recordCheck binds a passing check to the tree it ran on; a tree-changing check binds nothing', () => {
  const repo = tempRepo();
  try {
    repo.write('src/a.js', 'module.exports = 1;\n');
    const ok = recordCheck({ cwd: repo.work, runId: 'r', allow: () => true, command: process.execPath, args: ['-e', 'process.exit(0)'] });
    assert.equal(ok.ok, true);
    assert.equal(ok.tree, tree.workingTreeHash(repo.work));
    const mutating = recordCheck({ cwd: repo.work, runId: 'r', allow: () => true, command: process.execPath, args: ['-e', "require('fs').writeFileSync('gen.js','1')"] });
    assert.equal(mutating.tree, null);
    const failing = recordCheck({ cwd: repo.work, runId: 'r', allow: () => true, command: process.execPath, args: ['-e', 'process.exit(3)'] });
    assert.equal(failing.ok, false);
    const events = ledger.readEvents(ledger.runFile(ledger.ledgerDir(tree.gitDir(repo.work)), 'r'));
    assert.deepEqual(events.map(event => [event.kind, event.ok, Boolean(event.tree)]), [['tool.check', true, true], ['tool.check', true, false], ['tool.check', false, true]]);
  } finally { repo.cleanup(); }
});

test('migration turns reference-branch facts into valid replayable events with null trees', () => {
  const factsText = fs.readFileSync(path.join(FIXTURES, 'step-facts.sample.jsonl'), 'utf8');
  const state = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'workflow-state.sample.json'), 'utf8'));
  const events = migrateStepFacts({ runId: 'migrated', factsText, requirements: state.requirements });
  assert.equal(events[0].kind, 'run.start');
  assert.equal(events[1].kind, 'route');
  for (const event of events) assert.equal(validateEvent(event).ok, true);
  assert.deepEqual(events.map(event => event.seq), events.map((_, index) => index));
  const checks = events.filter(event => event.kind === 'tool.check');
  assert.equal(checks.length, 3);
  assert.ok(checks.every(check => check.tree === null), 'old facts never claim a tree');
  const steps = events.filter(event => event.kind.startsWith('step.')).map(event => `${event.kind}:${event.step}`);
  assert.deepEqual(steps, ['step.enter:step-1', 'step.exit:step-1', 'step.enter:step-2', 'step.exit:step-2', 'step.enter:step-3', 'step.exit:step-3']);
});

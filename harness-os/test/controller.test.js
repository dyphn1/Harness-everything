'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { fold, nextAction, toRunRecord } = require('../controller');
const { replay } = require('../replay');
const { loadSpec } = require('../sop/spec');
const { validate } = require('../core/schema');
const { migrateStepFacts } = require('../recorder');
const fs = require('fs');
const path = require('path');

const spec = loadSpec('iterative-single');
const A = 'a'.repeat(40);
let seq = 0;
const ev = (kind, fields = {}) => ({ v: 1, run: 't', seq: seq++, at: `2026-12-17T00:00:${String(seq).padStart(2, '0')}.000Z`, kind, source: 'test', ...fields });

function happyRun() {
  seq = 0;
  return [
    ev('run.start', { host: 'codex' }),
    ev('step.enter', { step: 'implement', stepType: 'behavior-change' }),
    ev('tool.write', { file: '0123456789abcdef' }),
    ev('tool.check', { ok: true, tree: A }),
    ev('step.exit', { step: 'implement', disposition: 'pass' }),
    ev('step.enter', { step: 'verify', stepType: 'verification' }),
    ev('tool.check', { ok: true, tree: A }),
    ev('step.exit', { step: 'verify', disposition: 'pass' }),
  ];
}

test('fold is deterministic and does not mutate its input', () => {
  const events = happyRun();
  const frozen = JSON.stringify(events);
  const one = fold(events, spec);
  const two = fold(JSON.parse(frozen), spec);
  assert.deepEqual(one, two);
  assert.equal(JSON.stringify(events), frozen);
});

test('a pass claim is only a claim: predicates decide', () => {
  seq = 0;
  const state = fold([
    ev('step.enter', { step: 'implement', stepType: 'behavior-change' }),
    ev('step.exit', { step: 'implement', disposition: 'pass' }),
  ], spec);
  const step = state.steps.find(item => item.id === 'implement');
  assert.equal(step.recorded, 'pass');
  assert.equal(step.status, 'active');
  assert.deepEqual(step.predicates, { 'wrote-files': false, 'check-ran': false });
});

test('next action walks the spec and ends as an accepted candidate only when all required steps are proven', () => {
  const events = happyRun();
  const state = fold(events, spec);
  assert.deepEqual(nextAction(state, spec), { action: 'enter', step: 'document' });
  seq = events.length;
  const done = fold([...events,
    ev('step.enter', { step: 'document', stepType: 'doc-change' }), ev('step.exit', { step: 'document', disposition: 'skipped', skipReason: 'not-applicable' }),
    ev('step.enter', { step: 'commit', stepType: 'commit' }), ev('tool.commit', { ok: true }), ev('step.exit', { step: 'commit', disposition: 'pass' }),
  ], spec);
  assert.deepEqual(nextAction(done, spec), { action: 'terminal-candidate', terminal: 'accepted' });
});

test('skip reasons outside the spec do not count as a skip', () => {
  seq = 0;
  const state = fold([
    ev('step.enter', { step: 'document', stepType: 'doc-change' }),
    ev('step.exit', { step: 'document', disposition: 'skipped', skipReason: 'step-insufficient' }),
  ], spec);
  assert.equal(state.steps.find(item => item.id === 'document').status, 'active');
});

test('runtime step ids map onto spec steps by type', () => {
  seq = 0;
  const state = fold([
    ev('step.enter', { step: 'step-1', stepType: 'behavior-change' }),
    ev('tool.write', { file: '0123456789abcdef' }), ev('tool.check', { ok: true, tree: A }),
    ev('step.exit', { step: 'step-1', stepType: 'behavior-change', disposition: 'pass' }),
  ], spec);
  assert.equal(state.steps.find(item => item.id === 'implement').status, 'done');
});

test('run record derived from state is schema-valid', () => {
  const record = toRunRecord(fold(happyRun(), spec));
  const result = validate('run-record', record);
  assert.equal(result.ok, true, result.errors.join('; '));
});

test('replaying a migrated reference-branch run flags verification as unobserved, never as proven', () => {
  const dir = path.join(__dirname, '..', 'fixtures');
  const events = migrateStepFacts({
    runId: 'migrated',
    factsText: fs.readFileSync(path.join(dir, 'step-facts.sample.jsonl'), 'utf8'),
    requirements: JSON.parse(fs.readFileSync(path.join(dir, 'workflow-state.sample.json'), 'utf8')).requirements,
  });
  const result = replay(events, spec);
  assert.equal(result.state.steps.find(step => step.id === 'implement').status, 'done');
  assert.equal(result.state.steps.find(step => step.id === 'verify').status, 'active');
  assert.deepEqual(result.divergences.map(item => item.type), ['step-claimed-unobserved', 'entered-out-of-order']);
});

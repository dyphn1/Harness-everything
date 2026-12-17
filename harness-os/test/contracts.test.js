'use strict';

// Schema and enum contracts: the schemas, the closed enums and the existing runtime's own lists
// must agree, so a value can never be legal in one place and illegal in another.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const enums = require('../core/enums');
const { loadSchema, listSchemas, validate } = require('../core/schema');

const REPO = path.resolve(__dirname, '..', '..');

test('every schema loads and uses only supported keywords', () => {
  const names = listSchemas();
  assert.deepEqual(names, ['capability-profile', 'event', 'evidence-pack', 'replay-case', 'revision-proposal', 'run-contract', 'run-record', 'sop-spec', 'step-card']);
  for (const name of names) assert.ok(loadSchema(name).title, `${name} has a title`);
});

test('event schema enums match core enums', () => {
  const props = loadSchema('event').properties;
  assert.deepEqual(props.kind.enum, [...enums.EVENT_KINDS]);
  assert.deepEqual(props.terminal.enum, [...enums.TERMINALS]);
  assert.deepEqual(props.disposition.enum, [...enums.DISPOSITIONS]);
  assert.deepEqual(props.skipReason.enum, [...enums.SKIP_REASONS]);
  assert.deepEqual(props.stepType.enum, [...enums.STEP_TYPES]);
  assert.deepEqual(props.lang.enum, [...enums.LANGUAGES]);
  assert.deepEqual(props.verdict.enum, [...enums.REVIEW_VERDICTS]);
});

test('sop-spec predicates and topologies match core enums', () => {
  const schema = loadSchema('sop-spec');
  assert.deepEqual(schema.$defs.step.properties.done.items.enum, Object.keys(enums.PREDICATES));
  assert.deepEqual(schema.properties.topology.enum, [...enums.TOPOLOGIES]);
});

test('step types and skip reasons match the existing runtime (no silent drift)', () => {
  const registry = require(path.join(REPO, 'hooks/scripts/lib/step-types.json'));
  assert.deepEqual(registry.map(item => item.id).sort(), [...enums.STEP_TYPES].sort());
  const { SKIP_REASONS, UNSKIPPABLE_STEP_TYPES } = require(path.join(REPO, 'hooks/scripts/lib/step-signals.js'));
  assert.deepEqual(Object.keys(SKIP_REASONS), [...enums.SKIP_REASONS]);
  assert.deepEqual([...UNSKIPPABLE_STEP_TYPES], [...enums.UNSKIPPABLE_STEP_TYPES]);
});

test('events are content-free: free-text fields are rejected', () => {
  const base = { v: 1, run: 'r', seq: 0, at: '2026-12-17T00:00:00.000Z', kind: 'tool.shell', source: 'test', ok: true };
  assert.equal(validate('event', base).ok, true);
  for (const field of ['command', 'path', 'output', 'prompt', 'message', 'evidence']) {
    assert.equal(validate('event', { ...base, [field]: 'x' }).ok, false, `${field} must be rejected`);
  }
});

test('validator enforces types, enums, patterns and oneOf', () => {
  assert.equal(validate('evidence-pack', { v: 1, tree: 'nothex', checks: [], createdAt: '2026-12-17T00:00:00.000Z' }).ok, false);
  assert.equal(validate('evidence-pack', { v: 1, tree: 'a'.repeat(40), checks: [], createdAt: '2026-12-17T00:00:00.000Z', review: null }).ok, true);
  assert.equal(validate('run-contract', { v: 1, run: 'r', floor: ['made-up-invariant'] }).ok, false);
  assert.equal(validate('run-contract', { v: 1, run: 'r', floor: ['verification-unskippable'] }).ok, true);
});

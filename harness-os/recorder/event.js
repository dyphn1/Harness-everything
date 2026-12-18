'use strict';

// Flight-recorder event format (move 1). The schema (schemas/event.schema.json) fixes the envelope
// and every field's type; this table fixes which fields each kind must carry.

const { SCHEMA_VERSION } = require('../core/enums');
const { validate } = require('../core/schema');
const { ContractError } = require('../core/errors');
const { ACK_REASONS } = require('../core/facts');

const KIND_FIELDS = Object.freeze({
  'run.start': ['host'],
  utterance: ['lang', 'hash'],
  route: ['sop', 'reason'],
  'step.enter': ['step', 'stepType'],
  'step.exit': ['step', 'disposition'],
  'tool.write': ['file'],
  'tool.check': ['ok', 'tree'],
  'tool.commit': ['ok'],
  'tool.shell': ['ok'],
  'tool.skill': ['name'],
  'review.verdict': ['verdict', 'reviewer', 'independent'],
  delivery: ['delivered'],
  'gate.decision': ['gate', 'decision'],
  'run.terminal': ['terminal'],
  ack: ['reason'],
});

function validateEvent(event) {
  const result = validate('event', event);
  const errors = [...result.errors];
  if (result.ok) {
    for (const field of KIND_FIELDS[event.kind] || []) {
      if (!(field in event)) errors.push(`$: ${event.kind} requires ${field}`);
    }
    if (event.kind === 'step.exit' && event.disposition === 'skipped' && !event.skipReason) errors.push('$: skipped step.exit requires skipReason');
    if (event.skipReason && event.disposition !== 'skipped') errors.push('$: skipReason only allowed on skipped');
    if (event.kind === 'ack' && !ACK_REASONS.includes(event.reason)) errors.push(`$: ack reason must be one of ${ACK_REASONS.join(', ')}`);
  }
  return { ok: errors.length === 0, errors };
}

function makeEvent(fields) {
  const event = { v: SCHEMA_VERSION, ...fields };
  const result = validateEvent(event);
  if (!result.ok) throw new ContractError('invalid event', result.errors);
  return event;
}

module.exports = { KIND_FIELDS, validateEvent, makeEvent };

'use strict';

// SOP specs (move 2): the single source of workflow behaviour, written as data.
// Rules enforced here that JSON Schema alone cannot express:
//  - a verification step can never be skippable (floor 2);
//  - a skippable step must list its closed skip reasons;
//  - every predicate in `done` must exist in the closed vocabulary;
//  - step ids are unique;
//  - a verification step is finished only by `check-passed-on-latest-tree`, and a spec that changes
//    behaviour has a verification step after its last behaviour change (phase 4 red team: a
//    revision could otherwise weaken or drop verification and still pass every other check).

const fs = require('fs');
const path = require('path');
const { validate } = require('../core/schema');
const { ContractError } = require('../core/errors');
const { UNSKIPPABLE_STEP_TYPES, PREDICATES } = require('../core/enums');

const SPEC_DIR = path.join(__dirname, 'specs');
const VERIFIED = 'check-passed-on-latest-tree';

function checkSpec(spec) {
  const result = validate('sop-spec', spec);
  const errors = [...result.errors];
  if (result.ok) {
    const seen = new Set();
    for (const step of spec.steps) {
      if (seen.has(step.id)) errors.push(`duplicate step id ${step.id}`);
      seen.add(step.id);
      if (step.skippable && UNSKIPPABLE_STEP_TYPES.includes(step.type)) errors.push(`${step.id}: ${step.type} steps can never be skippable`);
      if (step.skippable && !(step.skipReasons && step.skipReasons.length)) errors.push(`${step.id}: skippable step needs closed skipReasons`);
      if (!step.skippable && step.skipReasons && step.skipReasons.length) errors.push(`${step.id}: non-skippable step lists skipReasons`);
      for (const predicate of step.done) if (!PREDICATES[predicate]) errors.push(`${step.id}: unknown predicate ${predicate}`);
      if (step.type === 'verification' && !step.done.includes(VERIFIED)) errors.push(`${step.id}: verification steps must require ${VERIFIED}`);
    }
    const lastChange = spec.steps.map(step => step.type).lastIndexOf('behavior-change');
    if (lastChange >= 0 && !spec.steps.slice(lastChange + 1).some(step => step.type === 'verification')) {
      errors.push('a spec that changes behaviour needs a verification step after its last behavior-change step');
    }
  }
  return { ok: errors.length === 0, errors };
}

function assertSpec(spec) {
  const result = checkSpec(spec);
  if (!result.ok) throw new ContractError(`invalid SOP spec ${spec && spec.id}`, result.errors);
  return spec;
}

function listSpecs() {
  return fs.readdirSync(SPEC_DIR).filter(file => file.endsWith('.json')).map(file => file.replace(/\.json$/, '')).sort();
}

function loadSpec(id) {
  if (!listSpecs().includes(id)) throw new ContractError(`unknown SOP ${id}; known: ${listSpecs().join(', ')}`);
  return assertSpec(JSON.parse(fs.readFileSync(path.join(SPEC_DIR, `${id}.json`), 'utf8')));
}

module.exports = { checkSpec, assertSpec, loadSpec, listSpecs, SPEC_DIR };

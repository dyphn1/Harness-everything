'use strict';

// Learning loop (Harness², phase 4) and self-hosting (phase 5). The nightly loop proposes SOP
// revisions (learning/nightly.js); floor 4 says a human approves every behaviour change, so the
// only state transition code makes is draft -> evaluated. apply() refuses anything unapproved.

const { assertValid } = require('../core/schema');
const { ContractError } = require('../core/errors');

const TRANSITIONS = Object.freeze({
  draft: ['evaluated', 'rejected'],
  evaluated: ['approved', 'rejected'],
  approved: ['applied'],
  rejected: [],
  applied: [],
});

function createProposal({ id, sop, baseVersion, ops }) {
  return assertValid('revision-proposal', { v: 1, id, sop, baseVersion, ops, evaluation: null, state: 'draft', approvedBy: null, approvedAt: null });
}

function transition(proposal, to, fields = {}) {
  if (!(TRANSITIONS[proposal.state] || []).includes(to)) throw new ContractError(`proposal ${proposal.id}: ${proposal.state} -> ${to} not allowed`);
  const next = { ...proposal, ...fields, state: to };
  if (to === 'evaluated' && !next.evaluation) throw new ContractError(`proposal ${proposal.id}: evaluated needs an evaluation`);
  if (to === 'approved' && (!next.approvedBy || !next.approvedAt)) throw new ContractError(`proposal ${proposal.id}: approval needs a human approver and time`);
  return assertValid('revision-proposal', next);
}

// Applies ops to a spec copy. Floor 4: only an approved proposal; the result must still be a
// valid spec (so a proposal can never make verification skippable or weaker) and may not have
// fewer verification steps than the base (phase 4 red team).
function apply(proposal, spec) {
  if (proposal.state !== 'approved') throw new ContractError(`proposal ${proposal.id} is ${proposal.state}; only approved proposals apply`);
  return preview(proposal, spec);
}

// The spec a proposal would produce, checked against every floor, whatever the proposal's state.
// Used to evaluate drafts; never written anywhere by this module.
function preview(proposal, spec) {
  if (proposal.sop !== spec.id || proposal.baseVersion !== spec.version) throw new ContractError(`proposal ${proposal.id} targets ${proposal.sop}@${proposal.baseVersion}, spec is ${spec.id}@${spec.version}`);
  const next = JSON.parse(JSON.stringify(spec));
  for (const op of proposal.ops) applyOp(next, op);
  next.version = spec.version + 1;
  const { assertSpec } = require('../sop/spec');
  assertSpec(next);
  const verifications = doc => doc.steps.filter(step => step.type === 'verification').length;
  if (verifications(next) < verifications(spec)) throw new ContractError(`proposal ${proposal.id} removes a verification step`);
  return next;
}

function applyOp(doc, op) {
  const parts = op.path.split('/').slice(1).map(part => part.replace(/~1/g, '/').replace(/~0/g, '~'));
  const last = parts.pop();
  let target = doc;
  for (const part of parts) {
    if (target == null || !(part in target)) throw new ContractError(`path ${op.path} does not exist`);
    target = target[part];
  }
  if (op.op === 'remove') {
    if (Array.isArray(target)) target.splice(Number(last), 1); else delete target[last];
  } else if (op.op === 'add' && Array.isArray(target)) {
    target.splice(last === '-' ? target.length : Number(last), 0, op.value);
  } else {
    target[last] = op.value;
  }
}

module.exports = { TRANSITIONS, createProposal, transition, apply, preview };

// Loaded after the exports above: nightly.js uses createProposal/transition/preview.
const { nightly, MIN_SIGNAL } = require('./nightly');
const { orphanSkillReport } = require('./orphans');

Object.assign(module.exports, { nightly, MIN_SIGNAL, orphanSkillReport });

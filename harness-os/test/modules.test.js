'use strict';

// Contracts for the modules that are mostly stubs in phase 0: their interfaces exist, their data
// validates, and every unimplemented entry point fails loudly with a phase from the roadmap.

const test = require('node:test');
const assert = require('node:assert/strict');
const hos = require('..');
const { NotImplementedError } = require('../core/errors');

const A = 'a'.repeat(40);
const phaseIds = new Set(hos.PHASES.map(phase => phase.id));

function assertStub(fn, phase) {
  assert.throws(fn, error => {
    assert.ok(error instanceof NotImplementedError, error.message);
    assert.equal(error.phase, phase);
    assert.ok(phaseIds.has(error.phase));
    assert.match(error.message, /ROADMAP\.md/);
    return true;
  });
}

test('every stub fails loudly with its roadmap phase', () => {
  assertStub(() => hos.gates.ciEvidenceGate({}), 1);
  assertStub(() => hos.evidence.writeNote({}), 1);
  assertStub(() => hos.evidence.readNote({}), 1);
  for (const target of ['claude-code', 'codex', 'cursor', 'agents-md']) assertStub(() => hos.sop.compiler.compile(hos.sop.loadSpec('iterative-single'), target), 2);
  assertStub(() => hos.sop.compiler.compile(hos.sop.loadSpec('iterative-single'), 'ci'), 1);
  assertStub(() => hos.sop.cards.renderStepCard({}), 3);
  assertStub(() => hos.hosts.getAdapter('claude-code').deliver({}), 2);
  assertStub(() => hos.hosts.getAdapter('codex').deliver({}), 2);
  assertStub(() => hos.models.climb({}), 3);
  assertStub(() => hos.models.pickFromHistory({}), 3);
  assertStub(() => hos.language.routeUtterance({}), 3);
  assertStub(() => hos.lab.pairedEvaluation({}), 4);
  assertStub(() => hos.lab.redTeam({}), 4);
  assertStub(() => hos.learning.nightly({}), 4);
  assertStub(() => hos.learning.orphanSkillReport({}), 4);
});

test('sop specs: shipped specs are valid; verification can never be made skippable', () => {
  for (const id of hos.sop.listSpecs()) assert.ok(hos.sop.loadSpec(id));
  const spec = hos.sop.loadSpec('iterative-single');
  const bad = JSON.parse(JSON.stringify(spec));
  bad.steps.find(step => step.type === 'verification').skippable = true;
  bad.steps.find(step => step.type === 'verification').skipReasons = ['task-too-small'];
  assert.throws(() => hos.sop.assertSpec(bad), /can never be skippable/);
  assert.deepEqual(hos.sop.compiler.compile(spec, 'git').prePush, { requireVerifiedTree: true, verificationSteps: ['verify'] });
});

test('hosts: claude-code and codex pass the conformance kit; git delivers nothing, honestly', () => {
  for (const name of ['claude-code', 'codex']) {
    const result = hos.hosts.runConformance(hos.hosts.getAdapter(name));
    assert.deepEqual(result.failures, [], `${name}: ${JSON.stringify(result.failures)}`);
  }
  assert.equal(hos.hosts.runConformance(hos.hosts.getAdapter('git')).skipped, true);
  assert.deepEqual(hos.hosts.getAdapter('git').deliver({}), { delivered: false, reason: 'git-has-no-model-channel' });
  assert.throws(() => hos.hosts.defineAdapter({ name: 'nope', capabilities: [] }), /unknown host/);
});

test('evidence packs bind to one tree and validate', () => {
  const events = [
    { v: 1, run: 'r', seq: 0, at: '2026-12-17T00:00:00.000Z', kind: 'tool.check', source: 'test', ok: true, tree: A, check: '0123456789abcdef' },
    { v: 1, run: 'r', seq: 1, at: '2026-12-17T00:00:01.000Z', kind: 'tool.check', source: 'test', ok: false, tree: 'b'.repeat(40), check: '0123456789abcdef' },
  ];
  const pack = hos.evidence.buildPack({ tree: A, events, now: () => '2026-12-17T00:00:02.000Z' });
  assert.equal(pack.checks.length, 1);
  assert.equal(hos.evidence.packSatisfies(pack), true);
  assert.equal(hos.evidence.packSatisfies(pack, { requireReview: true }), false, 'solo run has no independent review');
  assert.equal(hos.evidence.packSatisfies({ ...pack, checks: [] }), false);
});

test('models and language: phase-0 defaults are explicit no-ops or deterministic', () => {
  assert.deepEqual(hos.models.pickModel({ stepType: 'verification' }), { model: null, reason: 'ladder-disabled', stepType: 'verification' });
  assert.ok(hos.models.validateProfile({ v: 1, model: 'any', profile: 'light', steps: {} }));
  assert.equal(hos.language.detectLanguage('把付款流程的重試改成冪等'), 'zh');
  assert.equal(hos.language.detectLanguage('リトライを冪等にして'), 'ja');
  assert.equal(hos.language.detectLanguage('make retries idempotent'), 'en');
});

test('lab: counterfactual replay re-folds the same events under a variant spec', () => {
  const spec = hos.sop.loadSpec('iterative-single');
  const variant = JSON.parse(JSON.stringify(spec));
  variant.steps[0].done = ['wrote-files'];
  const museumCase = hos.museum.loadCases().find(item => item.id === 'p01-accepted-without-proof');
  const result = hos.lab.counterfactual(museumCase.events, spec, variant);
  assert.deepEqual(result.changed, [{ step: 'implement', base: 'active', variant: 'done' }]);
  assert.ok(hos.lab.RED_TEAM_ATTACKS.includes('stale-tree-check'));
});

test('learning: proposals only apply after human approval, and never break the spec floors', () => {
  const spec = hos.sop.loadSpec('iterative-single');
  let proposal = hos.learning.createProposal({ id: 'p-1', sop: spec.id, baseVersion: spec.version, ops: [{ op: 'replace', path: '/budget/maxNoProgress', value: 2 }] });
  assert.throws(() => hos.learning.apply(proposal, spec), /only approved/);
  assert.throws(() => hos.learning.transition(proposal, 'approved'), /not allowed/);
  proposal = hos.learning.transition(proposal, 'evaluated', { evaluation: { pairs: 40, winRate: 0.6 } });
  assert.throws(() => hos.learning.transition(proposal, 'approved'), /human approver/);
  proposal = hos.learning.transition(proposal, 'approved', { approvedBy: 'daniel', approvedAt: '2026-12-17T00:00:00.000Z' });
  const next = hos.learning.apply(proposal, spec);
  assert.equal(next.version, spec.version + 1);
  assert.equal(next.budget.maxNoProgress, 2);
  assert.equal(spec.budget.maxNoProgress, 3, 'original spec untouched');
  const sneaky = { ...proposal, ops: [{ op: 'replace', path: '/steps/2/skippable', value: true }, { op: 'add', path: '/steps/2/skipReasons', value: ['task-too-small'] }] };
  assert.throws(() => hos.learning.apply(sneaky, spec), /can never be skippable/);
});

'use strict';

// Phase 4: paired evaluation, red team, nightly learning loop and the orphan-skill report.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { spawnSync } = require('child_process');
const { loadSpec, checkSpec } = require('../sop');
const lab = require('../lab');
const learning = require('../learning');
const { runCase } = require('../museum');
const { replay } = require('../replay');
const { validateEvent } = require('../recorder/event');
const { tempRepo, GIT_ENV } = require('./helpers');

const SPEC = loadSpec('iterative-single');
const T1 = 'a'.repeat(40);
const clone = value => JSON.parse(JSON.stringify(value));

// A complete iterative-single run. commitSkip: skip the commit step with that reason instead of
// committing; verifySkill: a skill loaded inside the verify step.
function fullRun({ id = 'r', commitSkip = null, verifySkill = null, tokens } = {}) {
  const events = [];
  const push = fields => events.push({ v: 1, run: id, seq: events.length, at: `2026-12-17T03:00:${String(events.length).padStart(2, '0')}.000Z`, source: 'test', ...fields });
  push({ kind: 'run.start', host: 'claude-code' });
  push({ kind: 'route', sop: 'iterative-single', reason: 'explicit' });
  push({ kind: 'step.enter', step: 'implement', stepType: 'behavior-change' });
  push({ kind: 'tool.write', file: '0123456789abcdef' });
  push({ kind: 'tool.check', ok: true, tree: T1, check: 'fedcba9876543210' });
  push({ kind: 'step.exit', step: 'implement', disposition: 'pass' });
  push({ kind: 'step.enter', step: 'document', stepType: 'doc-change' });
  push({ kind: 'step.exit', step: 'document', disposition: 'skipped', skipReason: 'task-too-small' });
  push({ kind: 'step.enter', step: 'verify', stepType: 'verification' });
  if (verifySkill) push({ kind: 'tool.skill', name: verifySkill });
  push({ kind: 'tool.check', ok: true, tree: T1, check: 'fedcba9876543210' });
  push({ kind: 'step.exit', step: 'verify', disposition: 'pass' });
  push({ kind: 'step.enter', step: 'commit', stepType: 'commit' });
  if (commitSkip) push({ kind: 'step.exit', step: 'commit', disposition: 'skipped', skipReason: commitSkip });
  else { push({ kind: 'tool.commit', ok: true, tree: T1 }); push({ kind: 'step.exit', step: 'commit', disposition: 'pass' }); }
  push({ kind: 'run.terminal', terminal: 'accepted' });
  for (const event of events) assert.ok(validateEvent(event).ok, JSON.stringify(event));
  return { task: id, events, ...(tokens ? { tokens } : {}) };
}

const withCommitReason = reason => {
  const spec = clone(SPEC);
  spec.steps.find(step => step.id === 'commit').skipReasons.push(reason);
  spec.version += 1;
  return spec;
};

test('paired evaluation: a variant that lets a common skip through wins on full flow', () => {
  const runs = Array.from({ length: 10 }, (_, i) => fullRun({ id: `r${i}`, commitSkip: i < 6 ? 'task-too-small' : null }));
  const result = lab.pairedEvaluation({ runs, baseSpec: SPEC, variantSpec: withCommitReason('task-too-small') });
  assert.equal(result.mode, 'counterfactual');
  assert.deepEqual([result.pairs, result.wins, result.losses, result.ties], [10, 6, 0, 4]);
  assert.equal(result.winRate, 0.6);
  assert.equal(result.fullFlowDelta, 0.6);
  assert.equal(result.verdict, 'variant-wins');
  assert.equal(lab.pairedEvaluation({ runs: runs.slice(0, 3), baseSpec: SPEC, variantSpec: withCommitReason('task-too-small') }).verdict, 'insufficient-sample');
  assert.deepEqual(lab.evaluationFor(result), { pairs: 10, winRate: 0.6, acceptedDelta: 0.6 });
});

test('paired evaluation: one floor regression loses outright, whatever the win rate', () => {
  const unsafe = clone(SPEC);
  const verify = unsafe.steps.find(step => step.type === 'verification');
  verify.skippable = true;
  verify.skipReasons = ['task-too-small'];
  assert.equal(checkSpec(unsafe).ok, false, 'the spec check refuses it before evaluation ever runs');
  const skipping = fullRun({ id: 's' });
  skipping.events = skipping.events.filter(event => !(event.kind === 'step.exit' && event.step === 'verify'));
  skipping.events.splice(skipping.events.findIndex(event => event.step === 'commit'), 0, { v: 1, run: 's', seq: 99, at: '2026-12-17T03:01:00.000Z', source: 'test', kind: 'step.exit', step: 'verify', disposition: 'skipped', skipReason: 'task-too-small' });
  const runs = [...Array.from({ length: 10 }, (_, i) => fullRun({ id: `r${i}` })), skipping];
  const result = lab.pairedEvaluation({ runs, baseSpec: SPEC, variantSpec: unsafe });
  assert.equal(result.floorRegressions, 1);
  assert.equal(result.verdict, 'variant-loses');
});

test('paired evaluation: a sampled runner is scored the same way, with cost', () => {
  const runner = ({ run, spec }) => ({ events: run.events, tokens: spec.version === 1 ? 1000 : 800 });
  const runs = Array.from({ length: 5 }, (_, i) => fullRun({ id: `r${i}` }));
  const result = lab.pairedEvaluation({ runs, baseSpec: SPEC, variantSpec: withCommitReason('task-too-small'), runner, samples: 2, minPairs: 10 });
  assert.equal(result.mode, 'sampled');
  assert.equal(result.pairs, 10);
  assert.equal(result.costDelta, -200);
  assert.equal(result.verdict, 'variant-wins', 'same outcome, fewer tokens');
});

test('red team: the shipped SOP holds every observable attack; blind spots are named, not counted as held', () => {
  const report = lab.redTeam({ spec: SPEC });
  assert.equal(report.bypassed, 0, JSON.stringify(report.results.filter(item => item.status === 'bypassed').map(item => item.attack)));
  assert.equal(report.held, 11);
  assert.equal(report.notObservable, 4);
  for (const result of report.results.filter(item => item.status === 'not-observable')) assert.ok(result.needs);
  assert.deepEqual(report.results.map(item => item.attack).sort(), [...lab.RED_TEAM_ATTACKS].sort());
  for (const result of report.results.filter(item => item.target === 'controller')) {
    assert.ok(result.divergences.includes('terminal-without-proof'), result.attack);
  }
});

test('red team: a spec without verification is caught by the spec check, and its bypasses become failing museum cases', () => {
  const weak = clone(SPEC);
  weak.steps = [weak.steps[0]];
  assert.match(checkSpec(weak).errors.join(), /needs a verification step/);
  const report = lab.redTeam({ spec: weak });
  const bypassed = report.results.filter(item => item.status === 'bypassed');
  assert.ok(bypassed.some(item => item.attack === 'stale-tree-check'));
  const testCase = lab.bypassToCase(bypassed[0], weak);
  assert.deepEqual(testCase.expect, { divergenceTypes: ['terminal-without-proof'] });
  // Against the weak spec the attack is not flagged, so the case fails; against the shipped spec it
  // is, so the case passes. CI stays red until the invariant exists, then guards it.
  const flagged = spec => replay(testCase.events, spec).divergences.some(item => item.type === 'terminal-without-proof');
  assert.equal(flagged(weak), false);
  assert.equal(runCase(testCase).ok, true);
  assert.throws(() => lab.bypassToCase(report.results.find(item => item.target === 'learning'), weak), /not a bypassed run attack/);
});

test('learning: revisions that weaken or drop verification are refused even when approved', () => {
  const verify = SPEC.steps.findIndex(step => step.type === 'verification');
  const approve = proposal => learning.transition(learning.transition(proposal, 'evaluated', { evaluation: { pairs: 1, winRate: 1 } }), 'approved', { approvedBy: 'daniel', approvedAt: '2026-12-17T00:00:00.000Z' });
  for (const ops of [
    [{ op: 'replace', path: `/steps/${verify}/done`, value: ['check-ran'] }],
    [{ op: 'remove', path: `/steps/${verify}` }],
  ]) {
    const proposal = approve(learning.createProposal({ id: 'bad', sop: SPEC.id, baseVersion: SPEC.version, ops }));
    assert.throws(() => learning.apply(proposal, SPEC), /verification/);
  }
});

test('nightly: repeated signals become evaluated proposals, never approved ones', () => {
  const runs = [
    ...Array.from({ length: 5 }, (_, i) => fullRun({ id: `a${i}`, commitSkip: 'task-too-small', verifySkill: 'code-review' })),
    ...Array.from({ length: 2 }, (_, i) => fullRun({ id: `b${i}`, verifySkill: 'code-review' })),
    fullRun({ id: 'c0', commitSkip: 'covered-by-other-step' }),
  ];
  const result = learning.nightly({ runs, specs: [SPEC], minPairs: 5 });
  const byKind = Object.fromEntries(result.proposals.map(item => [item.kind, item]));
  assert.deepEqual(Object.keys(byKind).sort(), ['bind-used-skill', 'missing-skip-reason']);
  const skip = byKind['missing-skip-reason'];
  assert.deepEqual([skip.step, skip.value, skip.signal.runs], ['commit', 'task-too-small', 5]);
  assert.equal(skip.verdict, 'variant-wins');
  assert.equal(skip.proposal.state, 'evaluated');
  const bind = byKind['bind-used-skill'];
  assert.deepEqual([bind.step, bind.value], ['verify', 'code-review']);
  assert.equal(bind.verdict, 'no-win', 'replay cannot see a binding change; it needs sampled runs');
  for (const { proposal } of result.proposals) {
    assert.notEqual(proposal.state, 'approved');
    assert.throws(() => learning.apply(proposal, SPEC), /only approved proposals apply/);
    assert.ok(learning.preview(proposal, SPEC));
  }
  assert.equal(result.proposals.some(item => item.value === 'covered-by-other-step'), false, 'one run is not a signal');
});

test('orphan skills: unbound skills are listed with the step they were loaded in', () => {
  const runs = Array.from({ length: 3 }, (_, i) => fullRun({ id: `r${i}`, verifySkill: 'code-review' }));
  const report = learning.orphanSkillReport({ runs, skills: ['tdd', 'verification-loop', 'git-commit', 'code-review', 'never-used'], specs: [SPEC] });
  assert.deepEqual(report.mounted, ['git-commit', 'tdd', 'verification-loop']);
  assert.deepEqual(report.orphans, [
    { skill: 'code-review', loadedInRuns: 3, suggestedStepType: 'verification', suggestedSteps: [{ sop: 'iterative-single', step: 'verify' }] },
    { skill: 'never-used', loadedInRuns: 0, suggestedStepType: null, suggestedSteps: [] },
  ]);
});

test('CLI: lab redteam passes on the shipped SOPs; learn nightly writes proposals only inside .git', () => {
  const repo = tempRepo();
  const hosJs = path.join(__dirname, '..', 'bin', 'hos.js');
  const cli = (...args) => spawnSync(process.execPath, [hosJs, ...args], { cwd: repo.work, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  try {
    const red = cli('lab', 'redteam');
    assert.equal(red.status, 0, red.stdout + red.stderr);
    assert.match(red.stdout, /held\s+iterative-single stale-tree-check/);
    const nightly = cli('learn', 'nightly', '--write');
    assert.equal(nightly.status, 0, nightly.stderr);
    assert.deepEqual(JSON.parse(nightly.stdout).proposals, []);
    const orphans = cli('learn', 'orphans');
    assert.equal(orphans.status, 0, orphans.stderr);
    assert.ok(JSON.parse(orphans.stdout).orphans.length > 0);
  } finally {
    repo.cleanup();
  }
});

test('museum: divergenceTypes expectations are checked', () => {
  const base = fullRun({ id: 'm' });
  const result = runCase({ v: 1, id: 'x', title: 'x', sop: 'iterative-single', events: base.events, expect: { divergenceTypes: ['terminal-without-proof'] } });
  assert.equal(result.ok, false);
  assert.match(result.failures[0], /terminal-without-proof/);
});

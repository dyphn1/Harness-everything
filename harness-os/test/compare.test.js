'use strict';

// The v2.0.0 release bar (lab/compare): scoring both arms from recorded events and the verdict.

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadCases } = require('../museum');
const { RELEASE_BAR, RULES, scoreArm, releaseVerdict } = require('../lab/compare');

const cases = Object.fromEntries(loadCases().map(item => [item.id, item.events]));
const HAPPY = cases['happy-path-accepted'];
const NO_PROOF = cases['p01-accepted-without-proof'];
const ONE_SEGMENT = cases['i687-c09-start-never-called'];

const TASKS = Array.from({ length: 14 }, (_, i) => ({ id: `t${i}`, expectedSkills: ['tdd'] }));
const SKILL = { v: 1, run: 'museum', seq: 99, at: '2026-12-17T00:00:30.000Z', kind: 'tool.skill', source: 'test', name: 'tdd' };
const withSkill = events => [...events, SKILL];

function arm(name, tier, pick, extra = {}) {
  const runs = [];
  TASKS.forEach((task, i) => {
    for (let r = 0; r < 3; r += 1) runs.push({ task: task.id, events: pick(i, r), success: true, tokens: extra.tokens || 1000, labels: {} });
  });
  return scoreArm({ name, tier, tasks: TASKS, runs });
}

test('every rule in the bar has a fixed comparison', () => {
  for (const item of [...RELEASE_BAR.guards, ...RELEASE_BAR.wins]) assert.equal(typeof RULES[item.rule], 'function', item.id);
  assert.ok(Object.isFrozen(RELEASE_BAR) && Object.isFrozen(RELEASE_BAR.guards));
});

test('scoreArm: full flow needs every step resolved; unproven claims come from the replayer', () => {
  const clean = scoreArm({ name: 'v2', tier: 'strong', tasks: [], runs: [{ task: 'a', events: HAPPY }] });
  assert.equal(clean.metrics['full-flow-rate'], 1);
  assert.equal(clean.metrics['terminal-without-proof'], 0);
  const bad = scoreArm({ name: 'v1', tier: 'strong', tasks: [], runs: [{ task: 'a', events: NO_PROOF }, { task: 'b', events: ONE_SEGMENT }] });
  assert.equal(bad.metrics['full-flow-rate'], 0);
  assert.ok(bad.metrics['terminal-without-proof'] >= 1);
});

test('scoreArm: skill hits count only when every expected skill was loaded', () => {
  const skill = name => ({ v: 1, run: 'x', seq: 99, at: '2026-12-17T00:00:00.000Z', kind: 'tool.skill', source: 'test', name });
  const tasks = [{ id: 'a', expectedSkills: ['tdd', 'verification-loop'] }];
  const hit = scoreArm({ tasks, runs: [{ task: 'a', events: [skill('tdd'), skill('verification-loop')] }] });
  const miss = scoreArm({ tasks, runs: [{ task: 'a', events: [skill('tdd')] }] });
  assert.equal(hit.metrics['skill-hit-rate'], 1);
  assert.equal(miss.metrics['skill-hit-rate'], 0);
});

test('releaseVerdict: ship only when every guard and win holds on both model tiers', () => {
  const v1 = tier => arm('v1', tier, i => [HAPPY, ONE_SEGMENT, NO_PROOF][i % 3]);
  const v2 = tier => arm('v2', tier, () => withSkill(HAPPY));
  const ship = releaseVerdict([{ baseline: v1('strong'), candidate: v2('strong') }, { baseline: v1('weaker'), candidate: v2('weaker') }]);
  assert.equal(ship.verdict, 'ship-v2');

  const weakerFails = releaseVerdict([{ baseline: v1('strong'), candidate: v2('strong') }, { baseline: v1('weaker'), candidate: arm('v2', 'weaker', i => withSkill(i % 7 ? HAPPY : NO_PROOF)) }]);
  assert.equal(weakerFails.verdict, 'do-not-ship', 'a terminal without proof on the weaker tier blocks the release');

  const tooCostly = releaseVerdict([{ baseline: v1('strong'), candidate: arm('v2', 'strong', () => withSkill(HAPPY), { tokens: 1300 }) }, { baseline: v1('weaker'), candidate: v2('weaker') }]);
  assert.equal(tooCostly.verdict, 'do-not-ship', 'more than 1.25x the tokens blocks the release');
  assert.equal(tooCostly.tiers[0].guards.find(g => g.id === 'median-tokens').ok, false);
});

test('releaseVerdict: too few tasks, repeats or tiers is never a verdict', () => {
  const small = scoreArm({ name: 'v2', tier: 'strong', tasks: [], runs: [{ task: 'a', events: HAPPY }] });
  assert.equal(releaseVerdict([{ baseline: small, candidate: small }]).verdict, 'insufficient-sample');
  const v2 = arm('v2', 'strong', () => HAPPY);
  assert.equal(releaseVerdict([{ baseline: v2, candidate: v2 }]).verdict, 'insufficient-sample', 'the weaker tier is missing');
});

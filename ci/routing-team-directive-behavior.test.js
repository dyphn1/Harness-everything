#!/usr/bin/env node
// Refs #332
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const { skillPath } = require('./lib/skill-paths');
const ROUTER = skillPath('harness-everything', 'scripts', 'prompt-route.js');
const PACKAGED_ROUTER = path.join(ROOT, 'plugins', 'harness-everything', 'skills', 'harness-everything', 'scripts', 'prompt-route.js');
const ROUTERS = [
  ['source', ROUTER],
  ['packaged', PACKAGED_ROUTER],
];

function routeInNewProcess(prompt, router = ROUTER) {
  const result = spawnSync(process.execPath, [router], {
    cwd: ROOT,
    encoding: 'utf8',
    input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt }),
    env: { ...process.env, HARNESS_SYSTEM_ONE_MODE: 'off' },
  });
  assert.equal(result.status, 0, `${prompt}: router exits successfully\n${result.stderr}`);
  const match = result.stdout.match(/ROUTER WORKFLOW PLAN \(JSON\): (\{[^\r\n]+\})/);
  assert.ok(match, `${prompt}: real kernel entry emits workflow plan`);
  return { ...JSON.parse(match[1]), routerOutput: result.stdout };
}

// The prompts below go to the router in this process; a new process for each of the 260 took 40 seconds.
// The loop at the end shows for each kind of answer that the real entry prints the same plan.
process.env.HARNESS_SYSTEM_ONE_MODE = 'off';
async function route(prompt, router = ROUTER) {
  const core = require(path.join(path.dirname(router), 'prompt-route-core.js'));
  const result = await core.route('', JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt }));
  return { ...result.contract.workflowPlan, routerOutput: result.sanitized };
}

(async () => {
const mention = await route('我記得有 fable-decision skill');
assert.notEqual(mention.strategy, 'team-staged', 'a Fable skill mention does not select Fable');

for (const prompt of [
  '不要用 fable，改 README 錯字',
  '不要改用 fable 修 README 錯字',
  'Do not use fable, fix a typo in README.md',
  'Could you not use fable to fix a typo in README.md',
]) {
  const plan = await route(prompt);
  assert.notEqual(plan.strategy, 'team-staged', `${prompt}: prohibition does not select Fable`);
  assert.notEqual(plan.fallback.disposition, 'blocked', `${prompt}: prohibition alone does not conflict`);
}

const englishTypo = await route('Fix a typo in README.md');
assert.equal(englishTypo.tier, 'tier1');
assert.equal(englishTypo.strategy, 'solo-direct');

const zhExplicit = await route('用 fable 跨專案實作這個功能');
assert.equal(zhExplicit.strategy, 'team-staged', 'explicit Chinese request selects Fable');

for (const prompt of [
  '改用 fable 修 README 錯字',
  '幫我改用 fable 修 README 錯字',
  '請改用 fable 修 README 錯字',
  '麻煩改用 fable 修 README 錯字',
  'Could you use fable to fix a typo in README.md',
  'Would you please use fable to fix a typo in README.md',
]) {
  const plan = await route(prompt);
  assert.equal(plan.strategy, 'team-staged', `${prompt}: explicit request selects Fable`);
  assert.ok(plan.reasonCodes.includes('explicit-strategy-request'), `${prompt}: explicit request is recorded`);
}

for (const prompt of [
  '改用 fable-staged 修 README 錯字',
  '改用 fable on sonnet 修 README 錯字',
]) {
  const plan = await route(prompt);
  assert.equal(plan.strategy, 'team-staged', `${prompt}: named strategy/profile remains selectable`);
  assert.ok(plan.reasonCodes.includes('explicit-strategy-request'), `${prompt}: named request is recorded`);
  if (prompt.includes('sonnet')) assert.ok(plan.routerOutput.includes('REQUESTED TEAM PROFILE: sonnet'));
}

const prohibitedMacro = await route('Do not use fable; redesign the architecture across the repository');
assert.equal(prohibitedMacro.tier, 'tier3', 'real macro workload keeps its structural tier');
assert.equal(prohibitedMacro.strategy, 'solo-iterate', 'prohibition downgrades to a single-agent topology');
assert.notEqual(prohibitedMacro.fallback.disposition, 'blocked', 'prohibition alone is not a conflict');

const prohibitedProfile = await route('Do not use fable on opus to audit the entire repository architecture');
assert.equal(prohibitedProfile.strategy, 'solo-iterate',
  'a negated profile invocation is not an explicit strategy request');
assert.ok(!prohibitedProfile.routerOutput.includes('REQUESTED TEAM PROFILE'),
  'a negated profile invocation is not treated as a requested model');
assert.ok(!prohibitedProfile.reasonCodes.includes('explicit-request-conflicts-with-prohibition'));

const contradiction = await route('Use fable to redesign the architecture. Do not use fable for this task.');
assert.equal(contradiction.fallback.disposition, 'blocked', 'contradictory clauses remain blocked');
assert.ok(contradiction.reasonCodes.includes('explicit-request-conflicts-with-prohibition'));

for (const [prompt, strategy] of [
  ['fable-staged audit the whole repository architecture', 'team-staged'],
  ['fable-parallel for independent read-only repository audits', 'team-parallel'],
]) {
  assert.equal((await route(prompt)).strategy, strategy, `${prompt}: named topology remains selectable`);
}
assert.notEqual((await route('Do not use fable-staged for this task')).strategy, 'team-staged',
  'negated named strategy is not an explicit request');

assert.equal((await route('What is fable on sonnet? Return only JSON.')).strategy, 'solo-direct',
  'profile lookup remains a lookup');
assert.equal((await route('改 README 錯字')).tier, 'unclassified', 'Chinese typo stays bounded without new Tier 1 recognition');

for (const prompt of [
  'Never use fable, fix a typo in README.md',
  'Never use fable-mode, fix a typo in README.md',
  'Never use team-run, fix a typo in README.md',
  'Cannot use fable, fix a typo in README.md',
  "Can't use fable, fix a typo in README.md",
  'Not use fable, fix a typo in README.md',
  '別用 fable，改 README 錯字',
  '別用 fable-mode，改 README 錯字',
  '別用 team-run，改 README 錯字',
  '請勿使用 fable，改 README 錯字',
  '勿用 fable，改 README 錯字',
  '避免用 fable，改 README 錯字',
  '停止使用 fable，改 README 錯字',
]) {
  const plan = await route(prompt);
  assert.notEqual(plan.strategy, 'team-staged', `${prompt}: prohibition is not a request`);
  assert.ok(!plan.reasonCodes.includes('explicit-strategy-request'), `${prompt}: no explicit request`);
  assert.notEqual(plan.fallback.disposition, 'blocked', `${prompt}: prohibition is not a conflict`);
}

for (const prefix of ['Please', "Let's", 'Now', 'Could you', 'Could you please', 'Would you', 'Would you please', '請', '幫我', '麻煩']) {
  for (const verb of ['use fable', 'run fable', 'enter fable', '使用 fable', '用 fable', '啟用 fable', '進入 fable', '執行 fable', '改用 fable']) {
    assert.equal((await route(`${prefix} ${verb} to redesign the repository architecture`)).strategy, 'team-staged',
      `${prefix} + ${verb}: clause-leading request selects Fable`);
  }
}

// Rename batch 4: the new mode and profile names work like the old ones.
for (const [now, next] of [
  ['Use fable-mode to refactor the parser module', 'Use team-run to refactor the parser module'],
  ['改用 fable-mode 重構 parser 模組', '改用 team-run 重構 parser 模組'],
  ['Use fable on opus to refactor the parser module', 'Use team-run on deep to refactor the parser module'],
]) {
  const before = await route(now);
  const after = await route(next);
  assert.equal(before.strategy, 'team-staged', now);
  assert.equal(after.strategy, 'team-staged', next);
}
assert.ok((await route('Use team-run on deep to refactor the parser module')).routerOutput.includes('REQUESTED TEAM PROFILE: deep'));

const englishNegationPrefixes = ['Do not', "Don't", 'Never', 'Cannot', "Can't", 'Not', 'No', 'Without'];
const englishNegationTargets = ['fable', 'fable-mode', 'team-run', 'use fable', 'use fable-mode', 'use team-run', 'fable to fix a typo'];
const chineseNegationPrefixes = ['不要', '不需要', '無需', '無須', '不必', '毋須', '不用', '不會', '別', '勿', '請勿', '避免', '停止'];
const chineseNegationTargets = ['fable', '使用 fable', '用 fable', '啟用 fable', '進入 fable', '執行 fable'];
const negationMatrix = [
  ...englishNegationPrefixes.flatMap(prefix => englishNegationTargets.map(target => `${prefix} ${target} to fix a typo in README.md`)),
  ...chineseNegationPrefixes.flatMap(prefix => chineseNegationTargets.map(target => `${prefix}${target} 修 README 錯字`)),
];
assert.equal(negationMatrix.length, 134, 'the class-level negation matrix covers 134 inputs');
for (const prompt of negationMatrix) {
  const plan = await route(prompt);
  assert.notEqual(plan.strategy, 'team-staged', `${prompt}: negation does not select Fable`);
  assert.ok(!plan.reasonCodes.includes('explicit-strategy-request'), `${prompt}: negation is not an explicit request`);
  assert.notEqual(plan.fallback.disposition, 'blocked', `${prompt}: negation alone is not a conflict`);
}

for (const prefix of ['please', "let's", 'now', '請', '幫我', '改用', '麻煩']) {
  const plan = await route(`${prefix} maybe use fable to fix a typo in README.md`);
  assert.ok(!plan.reasonCodes.includes('explicit-strategy-request'), `${prefix}: unknown modifier is not explicit`);
  assert.notEqual(plan.fallback.disposition, 'blocked', `${prefix}: unknown modifier is not a conflict`);
}

for (const prompt of [
  'Never use fable; redesign the architecture across the repository',
  '請勿使用 fable；重構整個 repository architecture',
]) {
  const plan = await route(prompt);
  assert.equal(plan.tier, 'tier3', `${prompt}: structural tier remains`);
  assert.equal(plan.strategy, 'solo-iterate', `${prompt}: prohibition downgrades topology`);
  assert.ok(plan.reasonCodes.includes('user-prohibited-team'), `${prompt}: prohibition reason is visible`);
}

for (const prompt of [
  'Redesign the architecture across the entire repository',
  '重構整個 repository architecture',
]) {
  const plan = await route(prompt);
  assert.equal(plan.tier, 'tier3', `${prompt}: structural tier remains without prohibition`);
  assert.equal(plan.strategy, 'team-staged', `${prompt}: positive control retains the Tier 3 default`);
}

for (const prompt of [
  'Do not use fable; use fable-parallel for this task',
  'Use fable-parallel; do not use fable for this task',
  'Cannot use fable on opus; fable on sonnet for this task',
  'Fable on sonnet; do not use fable for this task',
]) {
  const plan = await route(prompt);
  assert.equal(plan.fallback.disposition, 'blocked', `${prompt}: real contradiction remains blocked`);
}

assert.notEqual((await route('I remember fable-staged; fix a typo in README.md')).strategy, 'team-staged');
const laterProfile = await route('I remember fable on opus; use fable on sonnet for this task');
assert.equal(laterProfile.strategy, 'team-staged');
assert.ok(laterProfile.routerOutput.includes('REQUESTED TEAM PROFILE: sonnet'));
const quotedSeparator = await route('Use “fable; use fable on opus” as an example');
assert.notEqual(quotedSeparator.strategy, 'team-staged');
assert.ok(!quotedSeparator.reasonCodes.includes('explicit-strategy-request'));

const quotedFableExamples = [
  '用「fable; use fable on opus」當例子說明',
  '使用「fable; use fable on opus」作為範例',
  '用『fable; use fable on opus』當例子說明',
  'Use 「fable; use fable on opus」 as an example',
  'Use 《fable; use fable on opus》 as an example',
];
const polarityCases = [
  {
    prompt: '不要改用 fable 重構整個 repository architecture',
    tier: 'tier3',
    strategy: 'solo-iterate',
  },
  {
    prompt: 'Do not switch to fable; redesign the architecture across the repository',
    tier: 'tier3',
    strategy: 'solo-iterate',
  },
];
const contradictionCases = [
  '不要改用 fable；改用 fable-staged 做這個任務',
  '改用 fable-staged 做這個任務；不要改用 fable',
  'Do not switch to fable; use fable-staged for this task',
  'Use fable-staged for this task; do not switch to fable',
  'Do not use fable; use fable-staged for this task',
];

for (const [name, router] of ROUTERS) {
  const quotedProhibitionWithOuterRequest = await route('用「不要使用 fable」當例子說明；改用 fable-staged 重構整個 repository architecture', router);
  assert.equal(quotedProhibitionWithOuterRequest.strategy, 'team-staged', `${name}: quoted prohibition is data and the real outer request selects Fable`);
  assert.ok(quotedProhibitionWithOuterRequest.reasonCodes.includes('explicit-strategy-request'), `${name}: outer request is explicit`);
  assert.notEqual(quotedProhibitionWithOuterRequest.fallback.disposition, 'blocked', `${name}: quoted prohibition does not conflict with the outer request`);

  const quoteBoundaryDoesNotJoin = await route('Do not "example" fable; use fable-staged for this task', router);
  assert.equal(quoteBoundaryDoesNotJoin.strategy, 'team-staged', `${name}: excluding a quote does not join text into a false prohibition`);
  assert.notEqual(quoteBoundaryDoesNotJoin.fallback.disposition, 'blocked', `${name}: quote removal does not manufacture a conflict`);

  const unquotedContradiction = await route('不要使用 fable；改用 fable-staged 重構整個 repository architecture', router);
  assert.equal(unquotedContradiction.fallback.disposition, 'blocked', `${name}: unquoted prohibition still conflicts`);
  assert.ok(unquotedContradiction.reasonCodes.includes('explicit-request-conflicts-with-prohibition'), `${name}: unquoted conflict is recorded`);

  for (const prompt of quotedFableExamples) {
    const plan = await route(prompt, router);
    assert.ok(!String(plan.strategy).startsWith('fable-'), `${name}: ${prompt}: quoted text selects no Fable strategy`);
    assert.ok(!plan.reasonCodes.includes('explicit-strategy-request'), `${name}: ${prompt}: quoted text is not an explicit request`);
    assert.ok(!plan.routerOutput.includes('REQUESTED TEAM PROFILE'), `${name}: ${prompt}: quoted profile is not requested`);
  }

  const quotedAndUnquoted = await route('Use 「fable; use fable on opus」 as an example; use fable-staged for this task', router);
  assert.equal(quotedAndUnquoted.strategy, 'team-staged', `${name}: unquoted directive still selects Fable`);
  assert.ok(quotedAndUnquoted.reasonCodes.includes('explicit-strategy-request'), `${name}: unquoted directive is explicit`);
  assert.ok(!quotedAndUnquoted.routerOutput.includes('REQUESTED TEAM PROFILE'), `${name}: quoted profile stays data`);

  for (const verb of ['use', 'run', 'enter', 'switch to']) {
    const affirmative = await route(`${verb} fable for this task`, router);
    assert.equal(affirmative.strategy, 'team-staged', `${name}: ${verb} is an affirmative directive`);
    assert.ok(affirmative.reasonCodes.includes('explicit-strategy-request'), `${name}: ${verb} is recorded as explicit`);
    const prohibited = await route(`Do not ${verb} fable; redesign the repository architecture`, router);
    assert.equal(prohibited.strategy, 'solo-iterate', `${name}: do not ${verb} fable downgrades the topology`);
    assert.ok(prohibited.reasonCodes.includes('user-prohibited-team'), `${name}: do not ${verb} fable is a prohibition`);
  }

  for (const verb of ['使用', '用', '啟用', '進入', '執行', '改用']) {
    const affirmative = await route(`${verb} fable 做這個任務`, router);
    assert.equal(affirmative.strategy, 'team-staged', `${name}: ${verb} is an affirmative directive`);
    assert.ok(affirmative.reasonCodes.includes('explicit-strategy-request'), `${name}: ${verb} is recorded as explicit`);
    const prohibited = await route(`不要${verb} fable 重構整個 repository architecture`, router);
    assert.equal(prohibited.strategy, 'solo-iterate', `${name}: 不要${verb} fable downgrades the topology`);
    assert.ok(prohibited.reasonCodes.includes('user-prohibited-team'), `${name}: 不要${verb} fable is a prohibition`);
  }

  for (const { prompt, tier, strategy } of polarityCases) {
    const plan = await route(prompt, router);
    assert.equal(plan.tier, tier, `${name}: ${prompt}: structural tier remains`);
    assert.equal(plan.strategy, strategy, `${name}: ${prompt}: prohibition selects a single-agent topology`);
    assert.ok(plan.reasonCodes.includes('user-prohibited-team'), `${name}: ${prompt}: prohibition is recorded`);
  }

  for (const prompt of contradictionCases) {
    const plan = await route(prompt, router);
    assert.equal(plan.fallback.disposition, 'blocked', `${name}: ${prompt}: contradiction is blocked`);
    assert.ok(plan.reasonCodes.includes('explicit-request-conflicts-with-prohibition'), `${name}: ${prompt}: conflict is recorded`);
  }

  const existingChineseControl = await route('不要使用 fable 重構整個 repository architecture', router);
  assert.equal(existingChineseControl.strategy, 'solo-iterate', `${name}: existing prohibition control downgrades`);
  assert.ok(existingChineseControl.reasonCodes.includes('user-prohibited-team'));
  const quotedControl = await route('Use “fable; use fable on opus” as an example', router);
  assert.ok(!String(quotedControl.strategy).startsWith('fable-'), `${name}: paired curly-quote control stays non-Fable`);
}

for (const [name, router] of ROUTERS) {
  for (const prompt of [
    'Fix a typo in README.md',
    'Use team-run on deep to refactor the parser module',
    '不要使用 fable 重構整個 repository architecture',
    'Do not use fable; use fable-staged for this task',
    'Use 「fable; use fable on opus」 as an example',
  ]) {
    const { routerOutput, ...real } = routeInNewProcess(prompt, router);
    const { routerOutput: text, ...plan } = await route(prompt, router);
    for (const key of Object.keys(real)) assert.deepEqual(real[key], plan[key], `${name}: ${prompt}: the real entry gives the same ${key}`);
    assert.ok(routerOutput.includes(text.trim()), `${name}: ${prompt}: and prints the same text`);
  }
}

console.log('PASS: #332 Fable directive real-entry controls');
})();

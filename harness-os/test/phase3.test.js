'use strict';

// Phase 3: language edge, model ladder and capability-profile cards.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { loadSpec, listSpecs } = require('../sop');
const { renderStepCard, renderRouteCard, buildStepCard, CARD_BUDGET_CHARS } = require('../sop/cards');
const language = require('../language');
const models = require('../models');
const runtime = require('../runtime');
const { validateEvent } = require('../recorder/event');
const { scoreArm } = require('../lab/compare');
const { LANGUAGES, CAPABILITY_PROFILES } = require('../core/enums');
const { tempRepo, GIT_ENV } = require('./helpers');

const SPEC = loadSpec('iterative-single');
const HOS = 'node "/very/long/path/to/the/plugin/root/harness-os/bin/hos.js"';
let clock = 0;
const now = () => `2026-12-17T02:00:${String(clock++ % 60).padStart(2, '0')}.000Z`;
function seq(events, partials) {
  return [...events, ...partials.map((partial, i) => ({ v: 1, run: 'r1', seq: events.length + i, ...partial }))];
}
const write = () => ({ at: now(), kind: 'tool.write', source: 'claude-code', file: '0123456789abcdef' });

test('cards: every language x profile x step fits the budget and stays schema-valid', () => {
  const actions = [
    ...SPEC.steps.map(step => ({ action: 'enter', step: step.id })),
    ...SPEC.steps.map(step => ({ action: 'work', step: step.id })),
    { action: 'terminal-candidate', terminal: 'accepted' },
    { action: 'terminal-candidate', terminal: 'blocked' },
    { action: 'escalate', step: 'implement', options: [] },
  ];
  for (const lang of LANGUAGES) {
    for (const profile of CAPABILITY_PROFILES) {
      for (const action of actions) {
        const card = renderStepCard({ spec: SPEC, action, lang, profile, hos: HOS, climbTo: 'some-stronger-model' });
        assert.ok(card.length <= CARD_BUDGET_CHARS, `${lang}/${profile}/${action.step || action.action}: ${card.length}`);
        assert.ok(buildStepCard({ spec: SPEC, action, lang, profile, hos: HOS }));
      }
    }
  }
  assert.throws(() => renderStepCard({ spec: SPEC, action: { action: 'enter', step: 'verify' }, lang: 'fr' }), /no card template/);
  assert.throws(() => renderStepCard({ spec: SPEC, action: { action: 'enter', step: 'verify' }, profile: 'tiny' }), /unknown capability profile/);
});

test('cards: strong is the shortest, standard names the bound skill, light adds how; zh and ja are real templates', () => {
  const action = { action: 'enter', step: 'implement' };
  const strong = renderStepCard({ spec: SPEC, action, profile: 'strong' });
  const standard = renderStepCard({ spec: SPEC, action, profile: 'standard' });
  const light = renderStepCard({ spec: SPEC, action, profile: 'light' });
  assert.doesNotMatch(strong, /tdd/);
  assert.match(standard, /Use skill: tdd/);
  assert.ok(strong.length < standard.length && standard.length < light.length);
  const zh = renderStepCard({ spec: SPEC, action, lang: 'zh' });
  const ja = renderStepCard({ spec: SPEC, action, lang: 'ja' });
  assert.match(zh, /[\u4e00-\u9fff]/);
  assert.match(ja, /[\u3040-\u30ff]/);
  // Commands and ids never change with the language: the controller reads them, not prose.
  for (const card of [zh, ja]) {
    assert.match(card, /hos step pass/);
    assert.match(card, /implement \(behavior-change\)/);
  }
  const verifyZh = renderStepCard({ spec: SPEC, action: { action: 'enter', step: 'verify' }, lang: 'zh' });
  assert.doesNotMatch(verifyZh, /step skip/, 'verification stays unskippable in every language');
});

test('language: utterances keep only language and hash; routing is a closed choice', () => {
  assert.equal(language.detectLanguage('請幫我修這個 bug'), 'zh');
  assert.equal(language.detectLanguage('このバグを直して'), 'ja');
  assert.equal(language.detectLanguage('fix the login bug'), 'en');
  const event = language.utteranceEvent({ text: '請幫我修這個 bug', at: now(), source: 'claude-code' });
  assert.deepEqual(Object.keys(event).sort(), ['at', 'hash', 'kind', 'lang', 'source']);
  assert.ok(validateEvent({ v: 1, run: 'r1', seq: 0, ...event }).ok);
  assert.doesNotMatch(JSON.stringify(event), /bug/);
  const sops = listSpecs();
  assert.equal(language.routeUtterance({ choice: 'iterative-single', sops, at: now(), source: 'test' }).event.reason, 'explicit');
  assert.equal(language.routeUtterance({ choice: 'none', reason: 'task-too-small', sops, at: now(), source: 'test' }).event.sop, 'none');
  assert.equal(language.routeUtterance({ choice: 'none', sops, at: now(), source: 'test' }).ok, false, 'none needs a closed reason');
  assert.equal(language.routeUtterance({ choice: 'none', reason: 'because', sops, at: now(), source: 'test' }).ok, false);
  assert.equal(language.routeUtterance({ choice: 'made-up', sops, at: now(), source: 'test' }).ok, false);
});

test('runtime: an unrouted run is asked once, at the first file change, in the user language', () => {
  let events = [];
  let result = runtime.onHook({ host: 'claude-code', hook: 'UserPromptSubmit', events, prompt: '幫我把登入頁改成深色', mode: 'advise', now });
  assert.equal(result.card, null, 'chat turns stay free');
  events = seq(events, result.append);
  result = runtime.onHook({ host: 'claude-code', hook: 'PostToolUse', events, normalized: [write()], mode: 'advise', now });
  assert.equal(result.reason, runtime.ROUTE_QUESTION);
  assert.equal(result.deliver, true);
  assert.match(result.card, /run start iterative-single/);
  assert.match(result.card, /run none no-fit/);
  assert.match(result.card, /run none task-too-small/);
  assert.match(result.card, /[\u4e00-\u9fff]/);
  events = seq(events, [...result.append, { at: now(), kind: 'delivery', source: 'claude-code', delivered: true, reason: runtime.ROUTE_QUESTION }]);
  result = runtime.onHook({ host: 'claude-code', hook: 'PostToolUse', events, normalized: [write()], mode: 'advise', now });
  assert.equal(result.card, null, 'asked once per run');
  const none = runtime.startRun({ events, sop: 'none', reason: 'task-too-small', now });
  assert.equal(none.ok, true);
  assert.equal(runtime.startRun({ events, sop: 'none', reason: 'whatever', now }).ok, false);
  events = seq(events, none.append);
  assert.equal(runtime.onHook({ host: 'claude-code', hook: 'UserPromptSubmit', events, mode: 'advise', now }).card, null);
  for (const event of events) assert.ok(validateEvent(event).ok, JSON.stringify(event));
});

test('runtime: cards follow the newest prompt language and the model measured profile', () => {
  let events = [];
  let result = runtime.onHook({ host: 'claude-code', hook: 'SessionStart', events, model: 'small-model', mode: 'advise', now });
  events = seq(events, result.append);
  events = seq(events, runtime.startRun({ events, sop: 'iterative-single', now }).append);
  const config = { profiles: [{ v: 1, model: 'small-model', profile: 'light', steps: {} }], ladder: ['small-model', 'big-model'] };
  result = runtime.onHook({ host: 'claude-code', hook: 'UserPromptSubmit', events, prompt: 'ログイン画面を直して', config, mode: 'advise', now });
  assert.match(result.card, /[\u3040-\u30ff]/);
  assert.match(result.card, /tdd/, 'light keeps the skill line');
  const style = runtime.cardStyle(seq(events, result.append), config);
  assert.deepEqual(style, { lang: 'ja', profile: 'light', climbTo: 'big-model' });
  assert.equal(runtime.cardStyle(events, { ...config, profile: 'strong' }).profile, 'strong');
  assert.equal(runtime.cardStyle(events, { ...config, profile: 'nonsense' }).profile, 'light', 'a bad override is ignored');
});

test('models: profiles are measured from runs; the ladder picks the cheapest model above the bar', () => {
  const run = (model, pass) => {
    let events = seq([], [{ at: now(), kind: 'run.start', source: 'test', host: 'claude-code', model }, { at: now(), kind: 'route', source: 'test', sop: 'iterative-single', reason: 'explicit' }]);
    events = seq(events, [{ at: now(), kind: 'step.enter', source: 'test', step: 'implement', stepType: 'behavior-change' }, write()]);
    if (pass) events = seq(events, [{ at: now(), kind: 'tool.check', source: 'test', ok: true, tree: 'a'.repeat(40), check: 'fedcba9876543210' }, { at: now(), kind: 'step.exit', source: 'test', step: 'implement', disposition: 'pass' }]);
    return { events, spec: SPEC };
  };
  const runs = [];
  for (let i = 0; i < 6; i += 1) { runs.push(run('cheap', i < 2)); runs.push(run('mid', true)); runs.push(run('big', true)); }
  const ladder = ['cheap', 'mid', 'big'];
  const profiles = models.measureProfiles({ runs, ladder });
  assert.deepEqual(profiles.map(p => [p.model, p.profile]), [['big', 'strong'], ['cheap', 'light'], ['mid', 'strong']]);
  assert.equal(models.profileFor({ model: 'cheap', profiles }), 'light');
  assert.equal(models.profileFor({ model: 'unseen', profiles }), 'standard');
  const pick = models.pickFromHistory({ stepType: 'behavior-change', profiles, ladder });
  assert.deepEqual([pick.model, pick.reason], ['mid', 'cheapest-above-bar']);
  assert.equal(models.pickFromHistory({ stepType: 'review', profiles, ladder }).reason, 'always-strong');
  assert.equal(models.pickModel({ stepType: 'behavior-change', profiles }).reason, 'ladder-disabled');
  assert.equal(models.climb({ current: 'cheap', ladder }).model, 'mid');
  assert.equal(models.climb({ current: 'big', ladder }).model, null);
});

test('lab: the language gap is reported next to the release bar, not inside it', () => {
  const full = lang => {
    let events = seq([], [{ at: now(), kind: 'run.start', source: 'test', host: 'claude-code' }, language.utteranceEvent({ text: lang === 'zh' ? '修好它' : 'fix it', at: now(), source: 'test' }), { at: now(), kind: 'route', source: 'test', sop: 'iterative-single', reason: 'explicit' }]);
    return { task: lang, events };
  };
  const scored = scoreArm({ tasks: [], runs: [full('zh'), full('en')] });
  assert.deepEqual(Object.keys(scored.languages.fullFlowRate).sort(), ['en', 'zh']);
  assert.equal(scored.languages.gapPoints, 0);
  assert.equal('language-gap' in scored.metrics, false);
});

test('CLI: run none answers the route card; profiles are measured and kept inside .git', () => {
  const repo = tempRepo();
  const hookJs = path.join(__dirname, '..', 'hosts', 'runtime-hook.js');
  const hosJs = path.join(__dirname, '..', 'bin', 'hos.js');
  const env = { ...process.env, ...GIT_ENV, HARNESS_OS_RUNTIME: 'advise' };
  const runHook = (hook, payload) => spawnSync(process.execPath, [hookJs, '--host', 'claude-code', '--hook', hook], { cwd: repo.work, input: JSON.stringify({ session_id: 'S-3', cwd: repo.work, ...payload }), encoding: 'utf8', env });
  const cli = (...args) => spawnSync(process.execPath, [hosJs, ...args], { cwd: repo.work, encoding: 'utf8', env });
  try {
    assert.equal(runHook('UserPromptSubmit', { prompt: '把按鈕改成藍色' }).stdout, '');
    repo.write('src/b.js', 'module.exports = 2;\n');
    const asked = JSON.parse(runHook('PostToolUse', { tool_name: 'Write', tool_input: { file_path: path.join(repo.work, 'src/b.js') } }).stdout);
    assert.match(asked.hookSpecificOutput.additionalContext, /run none task-too-small/);
    assert.equal(cli('run', 'none', 'nope').status, 1);
    const none = cli('run', 'none', 'task-too-small');
    assert.equal(none.status, 0, none.stderr);
    const ledger = path.join(repo.work, '.git', 'harness-os', 'ledger', 's-3.jsonl');
    const lines = fs.readFileSync(ledger, 'utf8');
    assert.doesNotMatch(lines, /藍色|src\/b\.js/, 'content-free ledger');
    const kinds = lines.trim().split('\n').map(line => JSON.parse(line));
    assert.deepEqual(kinds.map(event => event.kind), ['run.start', 'utterance', 'tool.write', 'delivery', 'route']);
    assert.equal(kinds[3].reason, 'route-question');
    assert.equal(kinds[4].reason, 'task-too-small');
    const profiles = cli('profiles', '--ladder', 'a,b', '--write');
    assert.equal(profiles.status, 0, profiles.stderr);
    assert.deepEqual(JSON.parse(profiles.stdout).ladder, ['a', 'b']);
    assert.ok(fs.existsSync(path.join(repo.work, '.git', 'harness-os', 'profiles.json')));
  } finally {
    repo.cleanup();
  }
});

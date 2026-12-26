'use strict';

// Rename batch 1: state saved under an old or a new workflow, profile, prohibition or
// memory name loads the same way, and no reader decides by the "fable-" prefix.

const assert = require('assert');
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');
const { skillPath } = require('./lib/skill-paths');

const root = path.resolve(__dirname, '..');
const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stored-names-')));
test.after(() => fs.rmSync(temp, { recursive: true, force: true }));
const workspace = path.join(temp, 'workspace');
fs.mkdirSync(workspace);
fs.writeFileSync(path.join(workspace, 'app.js'), 'module.exports = 1;\n');
for (const args of [['init', '-q'], ['add', '-A'], ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'base']]) {
  assert.strictEqual(spawnSync('git', args, { cwd: workspace }).status, 0);
}
process.env.HARNESS_STATE_HOME = path.join(temp, 'state');
for (const name of ['HARNESS_SYSTEM_ONE_MODE', 'HARNESS_PREDICTOR_MODE', 'HARNESS_WORKSPACE_ROOT', 'FABLE_WORKSPACE_ROOT', 'CLAUDE_PROJECT_DIR', 'CODEX_PROJECT_DIR', 'CLAUDE_PLUGIN_ROOT', 'PLUGIN_ROOT']) delete process.env[name];

const canonical = path.join(root, 'hooks/scripts/lib/stored-names.js');
const { NAMES, currentPlan, isReviewer, isTeamWorkflow, readVariable } = require(canonical);
const map = JSON.parse(fs.readFileSync(skillPath('harness-everything', 'rename-map.json'), 'utf8'));
const runtime = require('../hooks/scripts/lib/workflow-runtime');
const contractApi = require(skillPath('harness-everything', 'scripts/route-plan-build.js'));
const consumer = require(skillPath('team-run', 'scripts/workflow-plan-consumer.js'));
const observations = require('../hooks/scripts/lib/observations');

// The same state under the names the code does not write: workflows are already renamed, the
// memory value is not. Swaps whole JSON string values, never parts of a longer word.
function otherNames(value) {
  let text = JSON.stringify(value);
  for (const [now, next] of Object.entries(NAMES.workflows)) text = text.replaceAll(`:"${next}"`, `:"${now}"`);
  for (const [now, next] of Object.entries(NAMES.memory)) text = text.replaceAll(`:"${now}"`, `:"${next}"`);
  return JSON.parse(text);
}

function node(args, input) {
  return spawnSync(process.execPath, args, { cwd: workspace, env: process.env, encoding: 'utf8', input });
}

function route(session, prompt) {
  const run = node([skillPath('harness-everything', 'scripts/prompt-route.js')], JSON.stringify({ session_id: session, cwd: workspace, prompt }));
  assert.strictEqual(run.status, 0, run.stderr);
  const context = runtime.loadWorkflow({ session_id: session, cwd: workspace });
  assert.ok(context.workflow, 'the router saved a workflow');
  return { context, stdout: run.stdout };
}

test('lists match the rename map and shipped copies match the source', () => {
  for (const [kind, names] of Object.entries(NAMES)) assert.deepStrictEqual(names, map[kind], kind);
  const source = fs.readFileSync(canonical, 'utf8').replace(/\r\n/g, '\n');
  for (const id of ['harness-everything', 'team-run', 'experience-review']) {
    assert.strictEqual(fs.readFileSync(skillPath(id, 'scripts/lib/stored-names.js'), 'utf8').replace(/\r\n/g, '\n'), source, `${id}: run npm run plugin:sync`);
  }
});

test('no reader checks the prefix of a workflow name', () => {
  const files = spawnSync('git', ['ls-files', '-z', '--', 'hooks', 'skills', 'scripts', 'opencode-plugin', 'v2'], { cwd: root, encoding: 'utf8' })
    .stdout.split('\0').filter(file => /\.(?:js|mjs)$/.test(file) && !file.endsWith('/stored-names.js'));
  assert.ok(files.length > 50);
  for (const file of files) {
    assert.doesNotMatch(fs.readFileSync(path.join(root, file), 'utf8'), /startsWith\(['"`](?:fable|team)-/, `${file}: use isTeamWorkflow`);
  }
  for (const name of ['fable-staged', 'team-staged', 'fable-parallel', 'team-parallel', 'fable-multi-agent-workspace', 'team-workspace']) assert.ok(isTeamWorkflow(name), name);
  for (const name of ['direct-single', 'solo-direct', 'solo-iterate', 'team', '', null, undefined]) assert.ok(!isTeamWorkflow(name), String(name));
});

test('requests with old and new names build the same contract', () => {
  const build = explicitRequest => contractApi.buildRouterContract({ routingStatus: 'ok', recommendedTier: 'Tier 3', signals: {}, explicitRequest });
  for (const [now, next] of Object.entries(NAMES.workflows)) {
    const contract = build({ strategy: now });
    assert.strictEqual(contract.taskShape.explicitRequest.strategy, next);
    assert.deepStrictEqual(build({ strategy: next }), contract);
  }
  for (const [now, next] of Object.entries(NAMES.profiles)) {
    assert.strictEqual(build({ profile: next }).workflowPlan.profileSelection.requested, next);
    for (const saved of [{ profile: now }, { fableProfile: now }, { fableAlias: next }]) assert.deepStrictEqual(build(saved), build({ profile: next }));
  }
  const prohibited = build({ strategy: 'fable-staged', prohibitions: ['fable'] });
  assert.notDeepStrictEqual(prohibited, build({ strategy: 'fable-staged' }), 'the prohibition has an effect');
  assert.deepStrictEqual(build({ strategy: 'team-staged', prohibitions: ['team'] }), prohibited);
});

test('a review counts under the old and the new agent name', () => {
  for (const name of ['fable-verifier', 'reviewer']) assert.ok(isReviewer(name), name);
  for (const name of ['fable-worker-sonnet', 'worker-standard', 'my-reviewer', '', null, undefined]) assert.ok(!isReviewer(name), String(name));
  const selector = require(skillPath('team-run', 'scripts/model-selector.js'));
  const select = availableAgents => selector.resolveMode({ requested: 'opus', availableAgents, stageBrief: 'b', passCondition: 'p', verificationCommand: 'v', verifierResult: 'pending' });
  assert.strictEqual(select('coordinator').agent, 'coordinator');
  assert.strictEqual(select('fable-orchestrator').agent, 'fable-orchestrator', 'an agent installed under the old name is launched by that name');
  assert.strictEqual(select('fable-verifier').agent, null);
});

test('a team workflow saved under the old name loads, matches its run and starts', () => {
  const { context } = route('team', 'Use fable-staged to refactor app.js across several dependent stages.');
  assert.strictEqual(context.workflow.strategy, 'team-staged');
  const saved = JSON.parse(fs.readFileSync(context.file, 'utf8'));
  const swapped = otherNames(saved);
  assert.strictEqual(swapped.strategy, 'fable-staged');
  assert.strictEqual(swapped.workflowPlan.strategy, 'fable-staged');
  fs.writeFileSync(context.file, JSON.stringify(swapped));
  const loaded = runtime.loadWorkflow({ session_id: 'team', cwd: workspace });
  assert.strictEqual(loaded.workflow.strategy, saved.strategy);
  assert.deepStrictEqual(loaded.workflow.workflowPlan, saved.workflowPlan);

  const contract = contractApi.buildRouterContract({ routingStatus: 'ok', recommendedTier: 'Tier 3', signals: {}, explicitRequest: { strategy: 'fable-staged' } });
  const stages = [{ stageId: 's1', agent: 'worker-standard', dependsOn: [], writeSet: ['app.js'], check: 'node --check app.js', acceptance: 'app.js parses' }];
  const run = consumer.prepareRun({ routerContract: otherNames(contract), stages, workspaceRoot: workspace, runId: 'r1', sessionId: 'team', workflowId: loaded.workflow.workflowId });
  const runFile = path.join(run.runRoot, 'run.json');
  const record = JSON.parse(fs.readFileSync(runFile, 'utf8'));
  assert.strictEqual(record.strategy, 'team-staged', 'the run is saved under the name in use');
  loaded.workflow.runId = 'r1';
  assert.ok(runtime.matchingRun(loaded));
  fs.writeFileSync(runFile, JSON.stringify(otherNames(record)));
  assert.ok(runtime.matchingRun(loaded), 'a run saved under the old name still matches');
  fs.writeFileSync(runFile, JSON.stringify({ ...record, strategy: 'team-parallel' }));
  assert.strictEqual(runtime.matchingRun(loaded), null, 'a different workflow does not match');
});

test('memory saved under the new value keeps its authority', () => {
  const request = 'Persist this lesson as memory after resolving the checkout regression.';
  const { context } = route('memory', request);
  const capability = node([skillPath('experience-review', 'scripts/persist-memory.js'), 'authorize', '--request', request])
    .stdout.match(/Memory capability \(single-use\): ([A-Za-z0-9_-]+)/)[1];
  const swapped = otherNames(JSON.parse(fs.readFileSync(context.file, 'utf8')));
  assert.strictEqual(swapped.workflowPlan.memory.write, 'persist-via-experience-review');
  fs.writeFileSync(context.file, JSON.stringify(swapped));
  const saved = node([skillPath('experience-review', 'scripts/persist-memory.js'),
    'Checkout totals regress when discounts are applied before tax; apply tax first and rerun the checkout test.',
    '--source', 'memory', '--authorization', capability, '--scope-task', 'checkout regression', '--scope-role', 'coordinator']);
  assert.match(saved.stdout, /\[Success\]/, saved.stdout + saved.stderr);
});

test('a prompt may name a workflow by its old or its new name', () => {
  for (const [now, next] of Object.entries(NAMES.workflows)) {
    const requested = name => {
      const run = node([skillPath('harness-everything', 'scripts/tier-classify.js'), `Use ${name} to update the parser module.`]);
      return run.stdout.match(/^=> WORKFLOW STRATEGY: (\S+)$/m)[1];
    };
    // Without proven independence a parallel request is serialized, under either name.
    const expected = next === 'team-parallel' ? 'team-staged' : next;
    assert.strictEqual(requested(next), expected, next);
    assert.strictEqual(requested(now), expected, now);
  }
});

test('labels keep one spelling in the store', () => {
  const label = workflow => observations.parseLabelLine(`<!-- harness-label ${JSON.stringify({ v: 1, validity: 'actionable', tier: 'tier3', intents: ['refactor'], workflow, skills: [] })} -->`);
  assert.strictEqual(label('fable-staged').label.workflow, 'team-staged');
  assert.deepStrictEqual(label('team-staged'), label('fable-staged'));
  assert.strictEqual(label(null).label.workflow, null);
  assert.strictEqual(label('team-unknown').reason, 'label-invalid');
  assert.strictEqual(currentPlan(null), null);
});

test('variables: new only, old only, both, neither', () => {
  const pairs = [['HARNESS_SYSTEM_ONE_MODE', 'HARNESS_PREDICTOR_MODE'], ...Object.entries(NAMES.variables)];
  for (const [now, next] of pairs) {
    assert.strictEqual(readVariable(next, { [next]: 'new' }), 'new', next);
    assert.strictEqual(readVariable(next, { [now]: 'old' }), 'old', now);
    assert.strictEqual(readVariable(next, { [next]: 'new', [now]: 'old' }), 'new', next);
    assert.strictEqual(readVariable(next, {}), undefined, next);
  }
});

test('the predictor installer follows either variable name', () => {
  const installer = skillPath('harness-everything', 'scripts/predictor/install.js');
  for (const name of ['HARNESS_SYSTEM_ONE_', 'HARNESS_PREDICTOR_']) {
    const env = { ...process.env, [`${name}HOME`]: path.join(temp, name), [`${name}MODE`]: 'live' };
    const run = spawnSync(process.execPath, [installer, 'status'], { env, encoding: 'utf8' });
    assert.strictEqual(JSON.parse(run.stdout).mode, 'live', `${name}: ${run.stderr}`);
  }
});

test('only the shared reader and the Python fallbacks name an old variable', () => {
  const files = spawnSync('git', ['ls-files', '-z', '--', 'hooks', 'skills', 'scripts', 'opencode-plugin', 'v2'], { cwd: root, encoding: 'utf8' })
    .stdout.split('\0').filter(file => /\.(?:js|mjs|py)$/.test(file) && !file.endsWith('/stored-names.js'));
  for (const file of files) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    if (file.endsWith('.py')) {
      const old = (text.match(/environ\.get\('HARNESS_SYSTEM_ONE_/g) || []).length;
      assert.strictEqual((text.match(/environ\.get\('HARNESS_PREDICTOR_/g) || []).length, old, `${file}: read the new name first`);
    } else assert.doesNotMatch(text, /env\.(?:HARNESS_SYSTEM_ONE_|FABLE_)/, `${file}: use readVariable`);
  }
});

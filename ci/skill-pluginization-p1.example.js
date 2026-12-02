#!/usr/bin/env node
'use strict';

// #590 P1 example only. Run explicitly: node ci/skill-pluginization-p1.example.js
// Operates on a temporary copy; never changes the user's checkout or installed plugins.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-'));
const source = path.join(temp, 'source');
const workspace = path.join(temp, 'workspace');
const home = path.join(temp, 'home');
const env = { ...process.env, HOME: home, USERPROFILE: home,
  HARNESS_STATE_HOME: path.join(temp, 'state'), HARNESS_WORKSPACE_ROOT: workspace };
delete env.CLAUDE_PLUGIN_ROOT;
delete env.PLUGIN_ROOT;
env.NODE_PATH = path.join(ROOT, 'node_modules');
const id = 'fixture-guidance';
const binding = { id, path: id + '/SKILL.md' };
const fixtureText = '---\nname: fixture-guidance\ndescription: Optional explicit-binding packaging fixture.\nlicense: Apache-2.0\nmetadata:\n  author: Miya Daniel\n  version: 0.1.0\n---\n\n# Fixture guidance\n\n## USE FOR:\n- Explicit P1 fixture binding.\n\n## DO NOT USE FOR:\n- Automatic routing or production use.\n';
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
function run(script, args = [], input, pluginRoot) {
  const childEnv = { ...env };
  if (pluginRoot) childEnv.PLUGIN_ROOT = pluginRoot;
  const result = spawnSync(process.execPath, [path.join(source, script), ...args], {
    cwd: workspace, env: childEnv, encoding: 'utf8',
    input: input === undefined ? undefined : JSON.stringify(input),
    maxBuffer: 8 * 1024 * 1024,
  });
  assert.equal(result.status, 0, script + '\n' + result.stdout + '\n' + result.stderr);
  return result.stdout;
}
function snapshot(root) {
  const hash = crypto.createHash('sha256');
  function visit(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name);
      hash.update(path.relative(root, full) + '\0');
      if (entry.isDirectory()) visit(full);
      else hash.update(fs.readFileSync(full));
    }
  }
  visit(root);
  return hash.digest('hex');
}
function expectedSource() {
  return fs.readdirSync(source, { withFileTypes: true })
    .filter(e => e.isDirectory() && !e.name.startsWith('.') &&
      !['bin', 'docs', 'hooks', 'scripts', 'node_modules'].includes(e.name) &&
      fs.existsSync(path.join(source, e.name, 'SKILL.md')))
    .map(e => e.name).sort();
}
const plugin = path.join(source, 'plugins', 'harness-everything');
const manifest = path.join(source, '.claude-plugin', 'plugin.json');
function syncAndCheck(present, phase) {
  run('scripts/sync-openai-plugin.js');
  const expected = expectedSource();
  assert.deepEqual(readJson(manifest).skills, expected.map(name => './' + name));
  assert.deepEqual(fs.readdirSync(path.join(plugin, 'skills')).sort(), expected);
  assert.equal(expected.includes(id), present);
  if (present) assert.equal(fs.readFileSync(path.join(plugin, 'skills', binding.path), 'utf8'), fixtureText);
  assert.equal(fs.existsSync(path.join(plugin, 'skills', binding.path)), present);
  const output = path.join(temp, phase + '.zip');
  run('scripts/build-openai-submission.js', ['--output', output]);
  const bundle = readJson(output.replace(/\.zip$/, '.manifest.json'));
  assert.equal(bundle.files.some(file => file.path === 'skills/' + binding.path), present);
  const before = snapshot(plugin);
  const beforeManifest = fs.readFileSync(manifest, 'utf8');
  run('scripts/sync-openai-plugin.js');
  assert.equal(snapshot(plugin), before, 'package sync must be idempotent');
  assert.equal(fs.readFileSync(manifest, 'utf8'), beforeManifest);
}
function checkBinding(present, packaged, phase) {
  const base = packaged ? 'plugins/harness-everything/' : '';
  const root = packaged ? plugin : source;
  const resolver = require(path.join(source, base, 'hooks/scripts/lib/binding-resolver.js'));
  const availability = present ? 'available' : 'missing';
  const resolved = resolver.resolveBinding(binding, workspace);
  assert.equal(resolved.availability, availability);
  assert.equal(resolved.file, present ? path.join(root, packaged ? 'skills' : '', binding.path) : null);
  assert.equal(resolver.resolveBinding({ id }, workspace).availability, 'unknown');

  const session = phase + '-' + (packaged ? 'packaged' : 'source');
  const kernel = base + (packaged ? 'skills/' : '') + 'harness-everything/scripts/kernel-router.js';
  const controller = base + 'hooks/scripts/workflow-disposition.js';
  run(kernel, [], { session_id: session, cwd: workspace, prompt: 'Fix the checkout bug and add a regression test.' }, root);
  const requirements = [
    { id: 'change', stepType: 'behavior-change', summary: 'Fix checkout', acceptance: 'checkout fixed', optionalBindings: [binding] },
    { id: 'verify', stepType: 'verification', summary: 'Verify', acceptance: 'evidence recorded' },
  ];
  run(controller, ['plan', '--session-id', session, '--requirements-json', JSON.stringify(requirements),
    '--strategy', 'iterative-single', '--evidence', 'isolated P1 fixture'], undefined, root);
  const start = JSON.parse(run(controller, ['start', '--session-id', session], undefined, root));
  const active = start.activeStep.optionalBindings.find(item => item.id === id);
  assert.equal(active.availability, availability);
  if (present) {
    run(controller, ['binding', '--session-id', session, '--step-id', 'change', '--binding-id', id,
      '--disposition', 'loaded', '--evidence', 'fixture SKILL.md read'], undefined, root);
  }

  const planFile = path.join(temp, session + '-plan.json');
  const stagesFile = path.join(temp, session + '-stages.json');
  fs.writeFileSync(planFile, JSON.stringify({ workflowPlan: { strategySelection: 'selected', strategy: 'fable-staged', tier: 'tier3' } }));
  fs.writeFileSync(stagesFile, JSON.stringify([{
    stageId: 'design', goal: 'design', agent: 'fable-worker-sonnet', task: 'read optional fixture',
    dependsOn: [], writeSet: [], inputs: [], expectedOutputs: ['notes'],
    optionalBindings: [binding], checkCommand: 'node check.js', passCondition: 'exit 0',
  }]));
  const fable = base + (packaged ? 'skills/' : '') + 'fable-mode/scripts/workflow-plan-consumer.js';
  const prepared = JSON.parse(run(fable, ['--plan-file', planFile, '--stages-file', stagesFile,
    '--root', workspace, '--run-id', session, '--session-id', session], undefined, root));
  assert.equal(prepared.activeStages[0].optionalBindings.find(item => item.id === id).availability, availability);
}
try {
  fs.mkdirSync(source);
  fs.mkdirSync(workspace);
  fs.mkdirSync(home);
  for (const entry of fs.readdirSync(ROOT)) {
    if (['.git', 'node_modules', 'dist', '.harness', '.agents', '.claude'].includes(entry)) continue;
    fs.cpSync(path.join(ROOT, entry), path.join(source, entry), { recursive: true });
  }
  assert.ok(!fs.existsSync(path.join(source, id)), 'fixture must not be present in canonical checkout');
  fs.mkdirSync(path.join(source, id));
  fs.writeFileSync(path.join(source, binding.path), fixtureText);
  syncAndCheck(true, 'added');
  checkBinding(true, false, 'added');
  checkBinding(true, true, 'added');
  fs.rmSync(path.join(source, id), { recursive: true });
  syncAndCheck(false, 'removed');
  checkBinding(false, false, 'removed');
  checkBinding(false, true, 'removed');
  console.log('PASS #590 P1 add/remove, package parity, deterministic sync, explicit workflow and Fable ready-stage availability');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

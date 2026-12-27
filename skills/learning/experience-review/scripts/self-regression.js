#!/usr/bin/env node
/**
 * Harness Self-Regression Test Suite.
 *
 * This is the free, deterministic gate. Model sessions remain on-demand;
 * their results must not be confused with a local tracker simulation.
 */

const path = require('path');
const fs = require('fs');
const { compileFunction } = require('vm');

let hasErrors = false;
const repoRequired = process.argv.includes('--repo-required');
let resolveSkillRoot;
try {
  ({ resolveSkillRoot } = require('./lib/skill-root'));
} catch (error) {
  console.error(`self-regression: skill-root helper is unavailable: ${error.message}`);
  process.exit(1);
}

const location = resolveSkillRoot(__filename);
if (location.kind === 'invalid') {
  console.error(`self-regression: cannot identify a valid skill installation: ${location.reason}`);
  process.exit(1);
}
if (location.kind !== 'source') {
  if (repoRequired) {
    console.error(`self-regression: repo-required mode needs a marked source checkout; found ${location.kind}`);
    process.exit(1);
  }
  console.log('self-regression: repo CI was not run (this is a standalone or packaged skill installation).');
  process.exit(0);
}

const projectRoot = location.root;
let packageJson;
try {
  packageJson = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
} catch (error) {
  console.error(`self-regression: source checkout package metadata is missing or invalid: ${error.message}`);
  process.exit(1);
}
if (!packageJson || packageJson.name !== 'harness-everything') {
  console.error(`self-regression: source checkout package metadata has unexpected name ${JSON.stringify(packageJson.name)}`);
  process.exit(1);
}

const testHarness = path.join(projectRoot, 'ci/lib/isolated-test-process.js');
if (!fs.existsSync(testHarness)) {
  console.error(`self-regression: required test harness is missing: ${testHarness}`);
  process.exit(1);
}
let spawnTestNode;
try {
  ({ spawnTestNode } = require(testHarness));
} catch (error) {
  console.error(`self-regression: required test harness could not be loaded: ${error.message}`);
  process.exit(1);
}
if (typeof spawnTestNode !== 'function') {
  console.error(`self-regression: required test harness has no spawnTestNode export: ${testHarness}`);
  process.exit(1);
}
const { getSkillInventory } = require(path.join(projectRoot, 'scripts/lib/skills.js'));

console.log('=================================================');
console.log('     Harness OS - Self-Regression Test Suite     ');
console.log('=================================================');

function runNode(label, script, args = [], options = {}) {
  const result = spawnTestNode([script, ...args], {
    cwd: projectRoot,
    stdio: 'inherit',
    ...options,
  });
  if (result.status !== 0) {
    console.error(`  FAIL ${label}`);
    hasErrors = true;
  } else {
    console.log(`  PASS ${label}`);
  }
  return result;
}

console.log('\n[Phase 1] Static Syntax Check...');
const inventory = getSkillInventory(projectRoot, { layout: 'source' });
if (!Array.isArray(inventory)) {
  console.error(`self-regression: canonical skill inventory is invalid: ${inventory.errors.map(error => error.message).join('; ')}`);
  process.exit(1);
}
const foldersToScan = ['hooks', 'ci', 'scripts', 'bin', 'opencode-plugin', ...inventory.map(skill => skill.dir)];
const jsFiles = [];
function walkDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const file of fs.readdirSync(dir)) {
    const filePath = path.join(dir, file);
    if (fs.statSync(filePath).isDirectory()) walkDir(filePath);
    else if (filePath.endsWith('.js')) jsFiles.push(filePath);
  }
}
for (const folder of foldersToScan) walkDir(path.join(projectRoot, folder));
// Compiled in this process, because a new one for each file is slow. What does not compile as
// CommonJS, such as an ES module, goes to node --check, which has the last word.
function compiles(file) {
  try { compileFunction(fs.readFileSync(file, 'utf8').replace(/^#!.*/, ''), ['exports', 'require', 'module', '__filename', '__dirname']); return true; }
  catch (_) { return false; }
}
for (const file of jsFiles) {
  if (compiles(file)) continue;
  const check = spawnTestNode(['--check', file]);
  if (check.status !== 0) {
    console.error(`  FAIL syntax: ${path.relative(projectRoot, file)}`);
    console.error(check.stderr.toString().trim());
    hasErrors = true;
  }
}
console.log(`  PASS syntax: ${jsFiles.length} JavaScript file(s)`);

console.log('\n[Phase 1b] CLI Command Smoke Test...');
const cliPath = path.join(projectRoot, 'bin', 'cli.js');
const nextCheck = spawnTestNode([cliPath, 'next', 'add a new login endpoint with tests'], { cwd: projectRoot });
if (nextCheck.status !== 0 || !nextCheck.stdout.toString().includes('RECOMMENDED TIER')) {
  console.error('  FAIL `harness next` did not produce a routing recommendation.');
  hasErrors = true;
} else if (!nextCheck.stdout.toString().includes('REQUIRED HARNESS INVARIANTS')) {
  console.error('  FAIL `harness next` did not establish the invariant-first kernel contract.');
  hasErrors = true;
} else console.log('  PASS `harness next` produced routing + invariant contract.');
const verifyCheck = spawnTestNode([cliPath, 'verify'], {
  cwd: projectRoot,
  env: { ...process.env, HARNESS_SKIP_PROJECT_CHECKS: '1' },
});
if (verifyCheck.status !== 0) {
  console.error('  FAIL `harness verify` exited non-zero on a skipped check.');
  hasErrors = true;
} else console.log('  PASS `harness verify` exited 0 on a skipped check.');

console.log('\n[Phase 2] Routing Verification Check...');
runNode('routing matrix', path.join(projectRoot, 'ci', 'runner.js'));
runNode('skill route coverage', path.join(projectRoot, 'ci', 'skill-routing-check.js'));
runNode('invariant-first routing contract', path.join(projectRoot, 'ci', 'invariant-routing.test.js'));
runNode('workflow-plan structured contract', path.join(projectRoot, 'ci', 'router-workflow-plan.test.js'));
runNode('workflow execution budget contract', path.join(projectRoot, 'ci', 'workflow-execution-contract.test.js'));
runNode('workflow-plan consumers', path.join(projectRoot, 'ci', 'workflow-plan-consumers.test.js'));
runNode('workflow-plan consumer edge contracts', path.join(projectRoot, 'ci', 'workflow-plan-consumers-edge.test.js'));
runNode('phase 5 pre-action gate', path.join(projectRoot, 'ci', 'action-gate.test.js'));
runNode('phase 5 platform evidence boundary', path.join(projectRoot, 'ci', 'action-gate-platform-doc.test.js'));
runNode('cross-agent telemetry', path.join(projectRoot, 'ci', 'telemetry.test.js'));
runNode('cross-agent usage console (#676)', path.join(projectRoot, 'ci', 'usage-console.test.js'));
runNode('contract integrity phase 1', path.join(projectRoot, 'ci', 'contract-integrity.test.js'));

console.log('\n[Phase 3] Skill Reference and Behavioral Case Checks...');
runNode('skill reference check', path.join(projectRoot, 'ci', 'reference-check.js'));
runNode('behavioral case validation', path.join(projectRoot, 'behavioral-evals', 'run.js'), ['validate']);
runNode('behavioral case filename/id validation', path.join(projectRoot, 'behavioral-evals', 'case-validator.js'), ['validate']);
console.log('\n[Phase 3b] Fable Model Mode Contract Tests...');

console.log('\n[Phase 4] Mechanism Test Suite (Claude Code hooks)...');
runNode('mechanism suite', path.join(projectRoot, 'ci', 'mechanism-test.js'));

console.log('\n=================================================');
if (hasErrors) {
  console.error(' FAIL: self-regression found one or more problems.');
  console.log('=================================================');
  process.exit(1);
}
console.log(' PASS: all deterministic self-regression checks passed.');
console.log('=================================================');

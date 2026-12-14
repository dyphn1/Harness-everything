#!/usr/bin/env node
/**
 * Harness Self-Regression Test Suite.
 *
 * This is the free, deterministic gate. Model sessions remain on-demand;
 * their results must not be confused with a local tracker simulation.
 */

const path = require('path');
const fs = require('fs');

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
for (const file of jsFiles) {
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
runNode('explicit parallel safety contract', path.join(projectRoot, 'ci', 'router-phase2-safety.test.js'));
runNode('workflow-plan consumers', path.join(projectRoot, 'ci', 'workflow-plan-consumers.test.js'));
runNode('workflow-plan consumer edge contracts', path.join(projectRoot, 'ci', 'workflow-plan-consumers-edge.test.js'));
runNode('phase 4 ensemble/memory evidence', path.join(projectRoot, 'ci', 'phase4-ensemble-memory.test.js'));
runNode('self-evolve closed loop phase 1-3', path.join(projectRoot, 'ci', 'self-evolve-loop.test.js'));
runNode('phase 5 pre-action gate', path.join(projectRoot, 'ci', 'action-gate.test.js'));
runNode('phase 5 platform evidence boundary', path.join(projectRoot, 'ci', 'action-gate-platform-doc.test.js'));
runNode('cross-agent telemetry', path.join(projectRoot, 'ci', 'telemetry.test.js'));
runNode('cross-agent usage console (#676)', path.join(projectRoot, 'ci', 'usage-console.test.js'));
runNode('contract integrity phase 1', path.join(projectRoot, 'ci', 'contract-integrity.test.js'));
runNode('issue #99 runtime correctness', path.join(projectRoot, 'ci', 'issue99-runtime.test.js'));

console.log('\n[Phase 3] Skill Reference and Behavioral Case Checks...');
runNode('skill reference check', path.join(projectRoot, 'ci', 'reference-check.js'));
runNode('behavioral case validation', path.join(projectRoot, 'behavioral-evals', 'run.js'), ['validate']);
runNode('behavioral case filename/id validation', path.join(projectRoot, 'behavioral-evals', 'case-validator.js'), ['validate']);
console.log('\n[Phase 3b] Fable Model Mode Contract Tests...');
const fableModeTestPath = path.join(projectRoot, 'ci', 'fable-mode-test.js');
if (fs.existsSync(fableModeTestPath)) {
  const fableModeCheck = spawnTestNode([fableModeTestPath], { stdio: 'inherit', cwd: projectRoot });
  if (fableModeCheck.status !== 0) {
    console.error("\n  ❌ Fable model mode contract suite failed!");
    hasErrors = true;
  } else {
    console.log("\n  ✅ Fable model mode contract suite 100% Passed!");
  }
} else {
  console.warn("  ⚠️  ci/fable-mode-test.js not found. Skipping Phase 3.");
}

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

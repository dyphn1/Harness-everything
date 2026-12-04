#!/usr/bin/env node
/**
 * Harness Self-Regression Test Suite.
 *
 * This is the free, deterministic gate. Model sessions remain on-demand;
 * their results must not be confused with a local tracker simulation.
 */

const path = require('path');
const fs = require('fs');

const projectRoot = path.resolve(__dirname, '..', '..');
let hasErrors = false;

let pkgName = null;
try {
  pkgName = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8')).name;
} catch (e) {}
if (pkgName !== 'harness-everything') {
  console.log('self-regression.js validates the Harness-everything repo\'s own CI; this workspace is not that repo, so there is nothing to check here. Skipping.');
  process.exit(0);
}

// This development-only helper is absent from installed skill packages.
const { spawnTestNode } = require('../../ci/lib/isolated-test-process');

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
const foldersToScan = ['harness-everything', 'hooks', 'environment-detection', 'self-evolve', 'telemetry', 'contract-integrity', 'ci', 'eval-harness', 'scripts', 'bin', 'to-spec', 'to-tickets', 'find-skills', 'fable-mode', 'multi-agent-workspace'];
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

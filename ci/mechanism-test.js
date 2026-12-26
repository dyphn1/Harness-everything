#!/usr/bin/env node
/**
 * Harness Mechanism Test Suite Runner (Claude Code hook contract)
 *
 * Dynamically discovers and executes all isolated mechanism test files under `ci/`: names that end with
 * a purpose (`<topic>-<component>-<purpose>.test.js`), and the older `mechanism-*.test.js` names. This allows clean tracking of which mechanism tests are implemented,
 * keeps the test code highly decoupled, and simplifies debugging and adding new test suites.
 */

const { spawnTestNode } = require('./lib/isolated-test-process');
const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');
const evalDir = path.join(projectRoot, 'ci');

console.log('=================================================');
console.log('=== 🔧 Harness Mechanism Test Suite (VERIFICATION.md §2) ===');
console.log('=================================================');

// 1. Discover all mechanism test files
const PURPOSE_NAME = /^(?:state|routing|skills|hooks|verify|experience|predictor|team|docs|hosts|eval|usage|repo)-.+-(?:behavior|security|portability|packaging|consistency)\.test\.js$/;
const files = fs.readdirSync(evalDir)
  .filter(file => PURPOSE_NAME.test(file) || (file.startsWith('mechanism-') && file.endsWith('.test.js')))
  .sort(); // Run them in sorting order (2a, 2b, 2c, etc.)

console.log(`\nDiscovered ${files.length} mechanism test suite(s):`);
files.forEach(f => console.log(`  - ${f}`));
console.log('\n-------------------------------------------------');

// Two hosted macOS runs hung for over an hour on one suite (#392). A stuck suite now fails by name.
// The slowest suites need a few minutes on Windows.
const SUITE_LIMIT_MS = 15 * 60 * 1000;

let failuresCount = 0;
const results = [];

// 2. Execute each test file sequentially
files.forEach(file => {
  const filePath = path.join(evalDir, file);
  console.log(`\n▶️  Running test suite: ${file}`);
  
  const testRun = spawnTestNode([filePath], {
    stdio: 'inherit',
    cwd: projectRoot,
    env: { ...process.env, CLAUDE: '1' },
    timeout: SUITE_LIMIT_MS,
    killSignal: 'SIGKILL'
  });
  if (testRun.error?.code === 'ETIMEDOUT') console.error(`⏱ Stopped after ${SUITE_LIMIT_MS / 60000} minutes: ${file}`);

  if (testRun.status !== 0) {
    console.error(`❌ Test suite failed: ${file}`);
    failuresCount++;
    results.push({ name: file, status: 'FAILED' });
  } else {
    results.push({ name: file, status: 'PASSED' });
  }
});

// 3. Summarize results
console.log('\n=================================================');
console.log('              Mechanism Test Summary             ');
console.log('=================================================');
results.forEach(res => {
  const icon = res.status === 'PASSED' ? '✅' : '❌';
  console.log(`  ${icon}  ${res.name.padEnd(45)} [${res.status}]`);
});
console.log('-------------------------------------------------');

if (failuresCount > 0) {
  console.error(` ❌ ${failuresCount} mechanism test suite(s) FAILED.`);
  console.log('=================================================');
  process.exit(1);
} else {
  console.log(' 🎉 All VERIFICATION.md §2 mechanism checks passed.');
  console.log('=================================================');
  process.exit(0);
}

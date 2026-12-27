#!/usr/bin/env node
/**
 * Harness Mechanism Test Suite Runner (Claude Code hook contract)
 *
 * Runs every test file in `ci/`, whatever its name, except those that `ci/lib/tests-run-elsewhere.json`
 * lists with the file that starts them. `repo-every-test-runs-consistency.test.js` checks that list.
 * Up to three run at the same time (HARNESS_TEST_JOBS changes that). A test that writes into the repository
 * is in `ci/lib/tests-run-alone.json` and runs after the others, because many tests read the whole tree.
 */

const { runTestNode } = require('./lib/isolated-test-process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');
const evalDir = path.join(projectRoot, 'ci');

console.log('=================================================');
console.log('=== 🔧 Harness Mechanism Test Suite (VERIFICATION.md §2) ===');
console.log('=================================================');

// 1. Discover all mechanism test files
const list = (name, none) => {
  const file = path.join(evalDir, 'lib', name);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : none;
};
const elsewhere = list('tests-run-elsewhere.json', {});
const alone = new Set(list('tests-run-alone.json', []));
const files = fs.readdirSync(evalDir)
  .filter(file => /\.test\.m?js$/.test(file) && !Object.hasOwn(elsewhere, file))
  .sort(); // Run them in sorting order (2a, 2b, 2c, etc.)

console.log(`\nDiscovered ${files.length} mechanism test suite(s):`);
files.forEach(f => console.log(`  - ${f}`));
console.log('\n-------------------------------------------------');

// Two hosted macOS runs hung for over an hour on one suite (#392). A stuck suite now fails by name.
// The slowest suites need a few minutes on Windows.
const SUITE_LIMIT_MS = Number(process.env.HARNESS_TEST_LIMIT_MS) || 15 * 60 * 1000;

const JOBS = Math.max(1, Number(process.env.HARNESS_TEST_JOBS) || Math.min(3, os.availableParallelism()));

const results = [];

async function runSuite(file) {
  const started = Date.now();
  const run = await runTestNode([path.join(evalDir, file)], {
    cwd: projectRoot, env: { ...process.env, CLAUDE: '1' }, timeout: SUITE_LIMIT_MS,
  });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  process.stdout.write(`\n▶️  Running test suite: ${file}\n`);
  process.stdout.write(run.output);
  if (run.timedOut) console.error(`⏱ Stopped after ${SUITE_LIMIT_MS / 1000} seconds: ${file}`);
  const passed = run.status === 0 && !run.timedOut;
  if (!passed) console.error(`❌ Test suite failed: ${file}`);
  results.push({ name: file, status: passed ? 'PASSED' : 'FAILED', seconds });
}

async function runAll(suites, jobs) {
  // The long ones first, so that none of them runs on its own at the end. Their size is a good guess.
  const waiting = [...suites].sort((a, b) => fs.statSync(path.join(evalDir, b)).size - fs.statSync(path.join(evalDir, a)).size);
  await Promise.all(Array.from({ length: jobs }, async () => { while (waiting.length) await runSuite(waiting.shift()); }));
}

(async () => {
await runAll(files.filter(file => !alone.has(file)), JOBS);
await runAll(files.filter(file => alone.has(file)), 1);
results.sort((a, b) => files.indexOf(a.name) - files.indexOf(b.name));
const failuresCount = results.filter(result => result.status === 'FAILED').length;

// 3. Summarize results
console.log('\n=================================================');
console.log('              Mechanism Test Summary             ');
console.log('=================================================');
results.forEach(res => {
  const icon = res.status === 'PASSED' ? '✅' : '❌';
  console.log(`  ${icon}  ${res.name.padEnd(45)} [${res.status}] ${res.seconds} s`);
});
console.log('-------------------------------------------------');

if (failuresCount > 0) {
  console.error(` ❌ ${failuresCount} mechanism test suite(s) FAILED.`);
  console.log('=================================================');
  process.exitCode = 1;
} else {
  console.log(' 🎉 All VERIFICATION.md §2 mechanism checks passed.');
  console.log('=================================================');
}
})();

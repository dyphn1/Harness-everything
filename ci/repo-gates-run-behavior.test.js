const assert = require('assert');
const childProcess = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const verifyAll = require(path.join(__dirname, '..', 'scripts', 'gates-run.js'));
const affectedSuites = require(path.join(__dirname, '..', 'scripts', 'suite-select.js'));

// --- launcher policy: git never through a shell, Windows shims do -------

assert.strictEqual(verifyAll.needsShell('git', 'darwin'), false, 'git stays shell-free on POSIX');
assert.strictEqual(verifyAll.needsShell('git', 'win32'), false, 'git stays shell-free on Windows (spaces survive)');
assert.strictEqual(verifyAll.needsShell('npm', 'win32'), true, 'npm may be a .cmd shim on Windows');
assert.strictEqual(verifyAll.needsShell('npx', 'win32'), true, 'npx may be a .cmd shim on Windows');
assert.strictEqual(verifyAll.needsShell('waza', 'win32'), true, 'waza may be a shim on Windows');
assert.strictEqual(verifyAll.needsShell('npm', 'darwin'), false, 'npm runs shell-free on POSIX');

// --- plan: every known gate is retained in every mode --------------------

const labels = (plan) => plan.map((entry) => entry.label);
const entryFor = (plan, label) => plan.find((entry) => entry.label === label);

const full = verifyAll.buildPlan({ fast: false, node22: false, waza: true });
for (const entry of verifyAll.FULL_PLAN) {
  assert.ok(labels(full).includes(entry.label), `full plan retains ${entry.label}`);
  assert.strictEqual(entryFor(full, entry.label).enabled, true, `${entry.label} runs by default`);
}
assert.strictEqual(full.length, verifyAll.FULL_PLAN.length + verifyAll.NODE22_PLAN.length + 2, 'full plan retains node22 + unverified + waza rows');

for (const entry of verifyAll.NODE22_PLAN) {
  const node22Row = entryFor(full, entry.label);
  assert.ok(node22Row, `full plan retains ${entry.label}`);
  assert.strictEqual(node22Row.enabled, false, 'node22 lane is opt-in');
  assert.strictEqual(node22Row.reason, 'not requested; add --node22', 'opt-out carries a reason');
}
const unverified = entryFor(full, verifyAll.NODE22_UNVERIFIED.label);
assert.ok(unverified, 'dependency-install row is always present');
assert.strictEqual(unverified.enabled, false, 'dependency-install row never runs locally');
assert.ok(/runtime-floor/.test(unverified.reason), 'dependency-install row names where it is covered');

const fast = verifyAll.buildPlan({ fast: true, node22: false, waza: true });
for (const entry of verifyAll.FULL_PLAN) {
  const row = entryFor(fast, entry.label);
  assert.strictEqual(row.enabled, entry.fast, `${entry.label} follows the fast subset`);
  if (!entry.fast) {
    assert.strictEqual(row.reason, 'not in the --fast subset', `${entry.label} explains why it is unchecked`);
  }
}
assert.ok(entryFor(fast, 'waza readiness (optional)').enabled, 'waza runs by default in fast mode too');

const noWaza = verifyAll.buildPlan({ fast: false, node22: false, waza: false });
const wazaRow = entryFor(noWaza, 'waza readiness (optional)');
assert.strictEqual(wazaRow.enabled, false, '--no-waza disables the row');
assert.strictEqual(wazaRow.reason, 'skipped by --no-waza', '--no-waza row explains itself');

// --- affected mode: selected consumer suites become named verifier rows ---

const affectedPaths = ['scripts/lib/skill-root.js'];
const selectedAffectedSuites = affectedSuites.selectAffectedSuites(affectedPaths);
assert.ok(selectedAffectedSuites.includes('ci/skills-root-packaging.test.js'),
  'the curated map selects the retained skill-root witness');
const affectedPlan = verifyAll.buildPlan({
  affected: true,
  affectedPaths,
  fast: false,
  node22: false,
  waza: true,
});
assert.deepStrictEqual(
  affectedPlan.map(entry => entry.command ? entry.command.join(' ') : entry.label),
  selectedAffectedSuites.map(suite => `node ${suite}`),
  'selected affected suites become focused verifier rows',
);

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-affected-test-'));

function runVerifier(args, node = []) {
  return childProcess.spawnSync(process.execPath, [
    ...node,
    path.join(__dirname, '..', 'scripts', 'gates-run.js'),
    ...args,
  ], { cwd: path.join(__dirname, '..'), encoding: 'utf8' });
}

// The public command with the real selection. npm test runs the selected suites already, so an empty
// stand-in with the same name takes their place here; running them again took 50 seconds.
const standIns = path.join(scratch, 'stand-ins.js');
fs.writeFileSync(standIns, `
  const fs = require('fs'), path = require('path');
  const selector = require(${JSON.stringify(path.join(__dirname, '..', 'scripts', 'suite-select.js'))});
  const select = selector.selectAffectedSuites;
  selector.selectAffectedSuites = paths => select(paths).map(suite => {
    const file = path.join(${JSON.stringify(scratch)}, path.basename(suite));
    fs.writeFileSync(file, '');
    return file;
  });
`);
for (const input of [
  'scripts/lib/skill-root.js',
  'plugins/harness-everything/hooks/scripts/lib/binding-resolver.js',
]) {
  const expectedRows = affectedSuites.selectAffectedSuites([input]);
  assert.ok(expectedRows.length > 0 && expectedRows.every(suite => fs.existsSync(path.join(__dirname, '..', suite))), `${input}: the selected suites exist`);
  const result = runVerifier(['--affected', '--', input], ['-r', standIns]);
  assert.strictEqual(result.status, 0, `affected command for ${input}: ${result.stderr}`);
  for (const suite of expectedRows) {
    assert.ok(result.stdout.includes(`| ${path.join(scratch, path.basename(suite))} | PASS |`), `public verifier reports ${suite} for ${input}`);
  }
}

// Test-owned consumer seam: a selected failing suite produces a named FAIL and nonzero result.
try {
  const failingSuite = path.join(scratch, 'consumer-fails.js');
  fs.writeFileSync(failingSuite, "process.stderr.write('controlled consumer failure\\n'); process.exit(7);\n");
  const childScript = [
    `const verifier = require(${JSON.stringify(path.join(__dirname, '..', 'scripts', 'gates-run.js'))});`,
    `const plan = verifier.buildAffectedPlan(['test-owned-path'], () => [${JSON.stringify(failingSuite)}]);`,
    'const rows = verifier.runEntries(plan, process.cwd());',
    "const report = verifier.renderReport(rows, { head: 'fixture', node: process.version, platform: process.platform, clean: false, mode: 'affected suites', flags: '--affected' });",
    'console.log(report.text);',
    'process.exitCode = report.failures > 0 ? 1 : 0;',
  ].join('\n');
  const result = childProcess.spawnSync(process.execPath, ['-e', childScript], {
    cwd: path.join(__dirname, '..'),
    encoding: 'utf8',
  });
  assert.strictEqual(result.status, 1, 'a selected failing consumer makes the verifier process fail');
  assert.ok(result.stdout.includes(`| ${failingSuite} | FAIL |`), 'the report identifies the failing suite row');
  // #703: a tail capture keeps the failed row's name and real exit status.
  const tail = result.stdout.trimEnd().split(/\r?\n/).slice(-2);
  assert.ok(/^Summary: 0 PASS, 1 FAIL, 0 UNCHECKED\.$/.test(tail[0]), 'summary is the second-to-last line');
  assert.strictEqual(tail[1], `Failed: #1 ${failingSuite} (rc 7)`, 'the last line names the failed row and its exit status');
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}

const unrelated = runVerifier(['--affected', '--', 'docs/unrelated.md']);
assert.strictEqual(unrelated.status, 0, 'an unrelated path passes with no affected coverage');
assert.ok(unrelated.stdout.includes('No mapped suites for the supplied paths'), 'unrelated input says no mapped suites');
assert.ok(unrelated.stdout.includes('Summary: 0 PASS, 0 FAIL, 0 UNCHECKED.'), 'no-match report is explicit');

for (const args of [
  ['--affected'],
  ['--fast', '--affected', '--', 'scripts/lib/skill-root.js'],
  ['--affected', '--', '../outside.js'],
]) {
  const result = runVerifier(args);
  assert.strictEqual(result.status, 2, `invalid affected invocation is a usage error: ${args.join(' ')}`);
  assert.ok(!result.stdout.includes('▶ ['), 'invalid input is rejected before any suite runs');
}

// --- report: self-describing, never overstating --------------------------

const rows = [
  { label: 'self-regression', status: 'PASS', seconds: 1.2 },
  { label: 'release consistency', status: 'FAIL', seconds: 0.4 },
  { label: 'references resolve', status: 'UNCHECKED', reason: 'not in the --fast subset', seconds: null },
];
const report = verifyAll.renderReport(rows, {
  head: 'abc123',
  node: 'v24.0.0',
  platform: 'darwin',
  clean: false,
  mode: verifyAll.formatMode({ fast: true }),
  flags: verifyAll.formatFlags({ fast: true, clean: false, node22: false, install: true, waza: true }),
});
assert.ok(/mode: fast subset/.test(report.text), 'report names the mode');
assert.ok(/flags: --fast/.test(report.text), 'report names the exact flags');
assert.ok(/HEAD `abc123`/.test(report.text), 'report names HEAD');
assert.ok(/node v24\.0\.0/.test(report.text), 'report names the runtime');
assert.ok(/darwin/.test(report.text), 'report names the OS');
assert.ok(report.text.includes('UNCHECKED (not in the --fast subset)'), 'unchecked rows carry their reason');
assert.ok(report.text.includes('| 2 | release consistency | FAIL |'), 'failed gates stay visible');
assert.ok(report.text.includes('Summary: 1 PASS, 1 FAIL, 1 UNCHECKED.'), 'summary counts all three statuses');
assert.strictEqual(report.failures, 1, 'renderReport returns the failure count for exit handling');
assert.ok(report.text.endsWith('Failed: #2 release consistency'), 'rows without exit details are still named after the summary');

// --- #703: failed rows survive a tail capture; signal kills name the signal --

const fakeResults = {
  'gate-a': { status: 0, signal: null, seconds: 0.1 },
  'gate-b': { status: null, signal: 'SIGKILL', seconds: 0.2 },
  'gate-c': { status: 3, signal: null, seconds: 0.3 },
  'gate-d': { status: null, signal: null, spawnError: true, seconds: 0 },
};
const fakePlan = Object.keys(fakeResults).map(label => ({ label, command: [label], enabled: true, reason: null }))
  .concat([{ label: 'gate-e', command: ['gate-e'], enabled: false, reason: 'not in the --fast subset' }]);
const fakeRows = verifyAll.runEntries(fakePlan, process.cwd(), command => fakeResults[command[0]]);
assert.deepStrictEqual(
  fakeRows.map(row => [row.status, row.exitStatus, row.signal]),
  [['PASS', 0, null], ['FAIL', null, 'SIGKILL'], ['FAIL', 3, null], ['FAIL', null, null], ['UNCHECKED', undefined, undefined]],
  'rows keep the exit status and signal of each run',
);
const killedReport = verifyAll.renderReport(fakeRows, {
  head: 'abc123', node: 'v24.0.0', platform: 'linux', clean: false, mode: 'full CI-order run', flags: '(defaults)',
});
assert.ok(killedReport.text.includes('| 2 | gate-b | FAIL (SIGKILL) |'), 'a signal kill shows its signal in the table');
assert.ok(killedReport.text.includes('| 3 | gate-c | FAIL |'), 'an ordinary failure keeps the plain FAIL cell');
const killedTail = killedReport.text.split('\n').slice(-2);
assert.strictEqual(killedTail[0], 'Summary: 1 PASS, 3 FAIL, 1 UNCHECKED.', 'summary counts are unchanged');
assert.strictEqual(
  killedTail[1],
  'Failed: #2 gate-b (SIGKILL); #3 gate-c (rc 3); #4 gate-d (spawn failed)',
  'one footer line lists every failed row by index, label and cause',
);
const passingReport = verifyAll.renderReport(fakeRows.slice(0, 1), {
  head: 'abc123', node: 'v24.0.0', platform: 'linux', clean: false, mode: 'full CI-order run', flags: '(defaults)',
});
assert.ok(!passingReport.text.includes('Failed:'), 'a run with no failures prints no footer');

const defaults = verifyAll.formatFlags({ fast: false, clean: false, node22: false, install: true, waza: true });
assert.strictEqual(defaults, '(defaults)', 'no flags prints (defaults)');
assert.ok(/--clean --node22 --no-waza/.test(
  verifyAll.formatFlags({ fast: false, clean: true, node22: true, install: true, waza: false })
), 'flags list every activated mode');

// --- git runner: worktree paths with spaces survive ----------------------

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-all-test-'));
try {
  const repo = path.join(base, 'repo');
  fs.mkdirSync(repo);
  assert.strictEqual(verifyAll.runGit(['init', '--quiet'], repo).status, 0, 'git init works');
  fs.writeFileSync(path.join(repo, 'seed.txt'), 'seed');
  assert.strictEqual(verifyAll.runGit(['add', 'seed.txt'], repo).status, 0, 'git add works');
  const commit = verifyAll.runGit(
    ['-c', 'user.name=Harness', '-c', 'user.email=harness@example.com', 'commit', '--quiet', '-m', 'seed'],
    repo,
  );
  assert.strictEqual(commit.status, 0, `git commit works: ${commit.stderr}`);

  const spaced = path.join(base, 'worktree with spaces');
  const add = verifyAll.runGit(['worktree', 'add', '--detach', spaced, 'HEAD'], repo);
  assert.strictEqual(add.status, 0, `git worktree add survives a spaced path: ${add.stderr}`);
  assert.ok(fs.existsSync(path.join(spaced, 'seed.txt')), 'spaced worktree has the checked-out tree');

  const remove = verifyAll.runGit(['worktree', 'remove', '--force', spaced], repo);
  assert.strictEqual(remove.status, 0, `git worktree remove survives a spaced path: ${remove.stderr}`);
} finally {
  fs.rmSync(base, { recursive: true, force: true });
}

console.log('repo-gates-run-behavior: launcher, plan, report, and spaced-path contracts hold');

// #707 review P2: a --clean worktree must generate the untracked host package
// (plugins/harness-everything) before any gate reads it.
{
  const { assertCompleteHostPackage } = require('../scripts/lib/host-package');
  const clean = verifyAll.prepareCleanRoot(false);
  try {
    assertCompleteHostPackage(require('path').join(clean.dir, 'plugins', 'harness-everything'));
  } finally {
    verifyAll.removeCleanRoot(clean.dir);
  }
  console.log('PASS verify:all --clean generates the host plugin package');
}


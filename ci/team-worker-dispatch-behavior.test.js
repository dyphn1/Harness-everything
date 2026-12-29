// Refs #468
'use strict';

const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const entry = path.join(root, 'scripts', 'worker-dispatch.js');
const fixtureRunner = path.join(__dirname, 'fixtures', '468-dispatch', 'runner.js');
const quotaFixtureDir = path.join(__dirname, 'fixtures', '468-dispatch');
const thirdPartyPair = fs.readFileSync(path.join(quotaFixtureDir, 'agy-quota-direct-third-party.stderr'), 'utf8');
const individualPair = fs.readFileSync(path.join(quotaFixtureDir, 'agy-quota-direct-individual.stderr'), 'utf8');
const truncatedIndividualPair = fs.readFileSync(path.join(quotaFixtureDir, 'agy-quota-exec-individual-truncated.stderr'), 'utf8');
const liveTruncatedThirdPartyPair = fs.readFileSync(path.join(quotaFixtureDir, 'agy-quota-direct-third-party-truncated.stderr'), 'utf8');
const execIndividualLog = fs.readFileSync(path.join(quotaFixtureDir, 'agy-quota-exec-individual.log'), 'utf8');
const execIndividualPair = execIndividualLog.replace(/^\[stderr\]\r?\n/, '');
assert.ok(thirdPartyPair.startsWith('error: Third-party quota reached.') && thirdPartyPair.includes('AGY_ERROR: '));
assert.ok(individualPair.startsWith('error: Individual quota reached.') && individualPair.includes('AGY_ERROR: '));
assert.ok(execIndividualPair.startsWith('error: Individual quota reached.') && execIndividualPair.includes('AGY_ERROR: '),
  'the managed execution fixture must retain the live Individual stderr shape');
const [individualErrorLine, individualJsonLine] = individualPair.trimEnd().split(/\r?\n/);
const [truncatedIndividualErrorLine, truncatedIndividualJsonLine] = truncatedIndividualPair.trimEnd().split(/\r?\n/);
const retiredAgyQuotaLine = '429 RESOURCE_EXHAUSTED: Quota exceeded for model claude-sonnet-5-5-medium. Resets in 2h 15m.\n';
const tempParent = process.env.TMPDIR || os.tmpdir();
const rootReal = fs.realpathSync.native(root);
const tempRelative = path.relative(rootReal, fs.realpathSync.native(path.resolve(tempParent)));
assert.ok(tempRelative === '..' || tempRelative.startsWith(`..${path.sep}`) || path.isAbsolute(tempRelative), 'test TMPDIR must be outside the repository');

function canonicalPath(file) {
  const resolved = fs.realpathSync.native(file);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function assertSameCanonicalPath(actual, expected, message) {
  assert.equal(canonicalPath(actual), canonicalPath(expected), message);
}

const fixtureRoot = fs.mkdtempSync(path.join(tempParent, '468-dispatch-p2-'));
const repositoryParent = path.join(fixtureRoot, 'repository parent');
const worktree = path.join(repositoryParent, 'worktree with spaces');
const linkedWorktree = path.join(repositoryParent, 'linked worktree');
const symlinkedParent = path.join(fixtureRoot, 'symlinked parent');
const reports = path.join(fixtureRoot, 'reports with spaces');
const runnerBin = path.join(fixtureRoot, 'runner bin');
const openCodeOnlyBin = path.join(fixtureRoot, 'opencode only bin');
const rawOverridePreload = path.join(fixtureRoot, 'raw-override.cjs');
const usagePreload = path.join(fixtureRoot, 'usage-preload.cjs');
const admissionPreload = path.join(fixtureRoot, 'admission-preload.cjs');
const agyStubScript = path.join(fixtureRoot, 'agy-stub.cjs');
const agyWinPreload = path.join(fixtureRoot, 'agy-win-preload.cjs');
const packet = path.join(worktree, 'packet with spaces.md');
const failures = [];
const passed = [];
let caseNumber = 0;

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options });
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result;
}

function makeRepository() {
  fs.mkdirSync(repositoryParent, { recursive: true });
  fs.mkdirSync(worktree);
  run('git', ['init', '--quiet', worktree]);
  run('git', ['-C', worktree, 'config', 'user.name', 'Dispatch Fixture']);
  run('git', ['-C', worktree, 'config', 'user.email', 'dispatch-fixture@example.invalid']);
  fs.writeFileSync(packet, 'P2 fixture packet\n');
  run('git', ['-C', worktree, 'add', 'packet with spaces.md']);
  run('git', ['-C', worktree, 'commit', '--quiet', '-m', 'fixture']);
  run('git', ['-C', worktree, 'worktree', 'add', '--quiet', '--detach', linkedWorktree, 'HEAD']);
}

function linkNodeExecutable(bin, name) {
  const executable = path.join(bin, process.platform === 'win32' ? `${name}.exe` : name);
  if (process.platform === 'win32') {
    try { fs.linkSync(process.execPath, executable); } catch { fs.copyFileSync(process.execPath, executable); }
  } else fs.symlinkSync(process.execPath, executable);
}

function makeRunnerPath() {
  fs.mkdirSync(runnerBin);
  fs.mkdirSync(openCodeOnlyBin);
  for (const name of ['codex', 'opencode']) linkNodeExecutable(runnerBin, name);
  linkNodeExecutable(openCodeOnlyBin, 'opencode');
  fs.copyFileSync(fixtureRunner, path.join(worktree, 'exec'));
  fs.copyFileSync(fixtureRunner, path.join(worktree, 'run'));
  fs.writeFileSync(agyStubScript, `'use strict';
const fs = require('node:fs');
const args = process.argv.slice(2);
const pIndex = args.indexOf('-p');
const prompt = pIndex >= 0 ? (args[pIndex + 1] || '') : '';
const phase = prompt === 'Reply with the single word READY' ? 'readiness' : 'execution';
const scenario = process.env['DISPATCH_FIXTURE_' + phase.toUpperCase()] || (phase === 'readiness' ? 'ready' : 'done');
const input = fs.readFileSync(0, 'utf8');
fs.appendFileSync(process.env.DISPATCH_FIXTURE_LOG, JSON.stringify({
  runner: 'agy',
  phase,
  scenario,
  args,
  cwd: process.cwd(),
  tmpdir: process.env.TMPDIR,
  role: process.env.HARNESS_ROLE,
  stdin: input,
  stdinIsCharacterDevice: fs.fstatSync(0).isCharacterDevice(),
  pid: process.pid,
}) + '\\n');
const quotaLine = '429 RESOURCE_EXHAUSTED: Quota exceeded for model claude-sonnet-5-5-medium. Resets in 2h 15m.\\n';
const pairStderr = process.env.DISPATCH_FIXTURE_STDERR || '';
const pairStdout = process.env.DISPATCH_FIXTURE_STDOUT || '';
function hang() { setInterval(() => {}, 1000); }
if (scenario === 'agy-quota-pair') {
  if (pairStdout) process.stdout.write(pairStdout);
  process.stderr.write(pairStderr);
  process.exitCode = 3;
} else if (scenario === 'agy-quota-pair-exit0') {
  if (pairStdout) process.stdout.write(pairStdout);
  process.stderr.write(pairStderr);
  process.exitCode = 0;
} else if (scenario === 'agy-quota-pair-exit1') {
  process.stderr.write(pairStderr);
  process.exitCode = 1;
} else if (scenario === 'agy-quota-pair-signal') {
  process.stderr.write(pairStderr);
  process.kill(process.pid, 'SIGTERM');
} else if (phase === 'readiness') {
  if (scenario === 'timeout') hang();
  else if (scenario === 'ready') process.stdout.write('READY\\n');
  else if (scenario === 'ready-period') process.stdout.write('READY.\\n');
  else if (scenario === 'ready-host-label') process.stdout.write('READY\\n<!-- harness-label {"v":1,"validity":"actionable","tier":"tier1","intents":[],"workflow":null,"skills":[]} -->\\n');
  else if (scenario === 'create-stale-report') {
    fs.writeFileSync(process.env.DISPATCH_FIXTURE_REPORT_PATH, 'Stale report.\\nSTATUS: DONE\\n');
    process.stdout.write('READY\\n');
  } else if (scenario === 'ready-failed') {
    process.stdout.write('READY\\n');
    process.exitCode = 1;
  } else if (scenario === 'agy-quota') {
    process.stderr.write('\\u001b[91m' + quotaLine + '\\u001b[0m');
    process.exitCode = 3;
  } else if (scenario === 'agy-exit3-generic') {
    process.stderr.write('Error: generic exit 3 failure\\n');
    process.exitCode = 3;
  } else if (scenario === 'agy-exit3-bare-429') {
    process.stderr.write('429 Too Many Requests\\n');
    process.exitCode = 3;
  } else if (scenario === 'agy-exit3-no-reset') {
    process.stderr.write('429 RESOURCE_EXHAUSTED: Quota exceeded.\\n');
    process.exitCode = 3;
  } else if (scenario === 'agy-exit3-quoted') {
    process.stderr.write('Quoted text: ' + quotaLine);
    process.exitCode = 3;
  } else if (scenario === 'agy-exit3-stdout') {
    process.stdout.write(quotaLine);
    process.exitCode = 3;
  } else if (scenario === 'agy-exit1-quota') {
    process.stderr.write(quotaLine);
    process.exitCode = 1;
  }
} else {
  if (scenario === 'timeout') {
    process.stdout.write('agy partial output before timeout\\n');
    hang();
  } else if (scenario === 'done') {
    fs.writeFileSync(process.env.DISPATCH_FIXTURE_REPORT_PATH, 'Fixture completed the packet.\\nSTATUS: DONE\\n');
    process.stdout.write('agy fixture child output\\n');
  } else if (scenario === 'plan-done') {
    process.stdout.write(JSON.stringify({
      status: 'SUCCESS',
      response: 'Fixture completed the packet.\\nSTATUS: DONE\\n',
      usage: { input_tokens: 10, output_tokens: 2, thinking_tokens: 1, cache_read_tokens: 8, total_tokens: 12 },
    }) + '\\n');
  } else if (scenario === 'plan-done-plain') {
    process.stdout.write('Fixture completed the packet.\\nSTATUS: DONE\\n');
  } else if (scenario === 'plan-denied-empty') {
    process.stdout.write(JSON.stringify({
      status: 'SUCCESS',
      response: '',
      denied_actions: ['command'],
      usage: { input_tokens: 10, output_tokens: 0, thinking_tokens: 0, cache_read_tokens: 0, total_tokens: 10 },
    }) + '\\n');
  } else if (scenario === 'plan-denied-no-status') {
    process.stdout.write(JSON.stringify({
      status: 'SUCCESS',
      response: 'Could not run command.',
      denied_actions: ['command'],
      usage: { input_tokens: 10, output_tokens: 2, thinking_tokens: 0, cache_read_tokens: 0, total_tokens: 12 },
    }) + '\\n');
  } else if (scenario === 'blocked') {
    fs.writeFileSync(process.env.DISPATCH_FIXTURE_REPORT_PATH, 'Fixture could not verify the packet.\\nSTATUS: BLOCKED: missing evidence\\n');
    process.stdout.write('agy fixture child output\\n');
  } else if (scenario === 'permission-denied') {
    process.stderr.write('jetski: no output produced — a tool required the "read_file" permission that headless mode cannot prompt for, so it was auto-denied.\\n');
  } else if (scenario === 'agy-quota') {
    process.stderr.write(quotaLine);
    process.exitCode = 3;
  } else if (scenario === 'agy-exit3-generic') {
    process.stderr.write('Error: generic exit 3 failure\\n');
    process.exitCode = 3;
  } else if (scenario === 'agy-exit3-no-reset') {
    process.stderr.write('429 RESOURCE_EXHAUSTED: Quota exceeded.\\n');
    process.exitCode = 3;
  } else if (scenario === 'agy-exit3-with-report') {
    fs.writeFileSync(process.env.DISPATCH_FIXTURE_REPORT_PATH, 'Fixture completed the packet.\\nSTATUS: DONE\\n');
    process.stderr.write(quotaLine);
    process.exitCode = 3;
  } else if (scenario === 'agy-exit1-quota') {
    process.stderr.write(quotaLine);
    process.exitCode = 1;
  } else if (scenario === 'exit-failure') {
    process.stderr.write('agy execution error\\n');
    process.exitCode = 7;
  }
}

`);
  if (process.platform === 'win32') {
    fs.writeFileSync(path.join(runnerBin, 'agy.cmd'), '@echo off\r\n');
    fs.writeFileSync(agyWinPreload, `'use strict';
const cp = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const origSpawnSync = cp.spawnSync;
const origSpawn = cp.spawn;
function isAgyFixture(command, options) {
  if (command !== 'agy') return false;
  const pathEnv = (options && options.env && (options.env.PATH || options.env.Path)) || '';
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  return dirs.some(dir => fs.existsSync(path.join(dir, 'agy.cmd')));
}
cp.spawnSync = function (command, args, options) {
  if (isAgyFixture(command, options)) {
    return origSpawnSync.call(this, process.execPath, [${JSON.stringify(agyStubScript)}, ...(args || [])], options);
  }
  return origSpawnSync.call(this, command, args, options);
};
cp.spawn = function (command, args, options) {
  if (isAgyFixture(command, options)) {
    return origSpawn.call(this, process.execPath, [${JSON.stringify(agyStubScript)}, ...(args || [])], options);
  }
  return origSpawn.call(this, command, args, options);
};
`);
  } else {
    const agyBin = path.join(runnerBin, 'agy');
    fs.writeFileSync(agyBin, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(agyStubScript)} "$@"\n`);
    fs.chmodSync(agyBin, 0o755);
  }
}

function writeLedgerAwareCodexStub() {
  fs.writeFileSync(path.join(worktree, 'exec'), `#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2);
const prompt = args.at(-1) || '';
if (prompt.includes('Generated error-ledger delivery')) {
  const index = /Index: (.+)/.exec(prompt)?.[1];
  const manifest = JSON.parse(fs.readFileSync(index, 'utf8'));
  const snapshot = path.dirname(index);
  const files = new Map();
  const pageCommands = [...prompt.matchAll(/^- node \"[^\"]+\" page \"[^\"]+\" \"(page-[0-9]+)\"$/gm)].map(match => match[1]);
  for (const pageId of pageCommands) {
    const page = manifest.pages.find(item => item.id === pageId);
    if (!page) throw new Error('generated command references unknown ledger page ' + pageId);
    if (process.env.DISPATCH_FIXTURE_LEDGER_FAIL_PAGE === page.id) fs.rmSync(path.join(snapshot, 'pages', page.id + '.bin'), { force: true });
    const read = spawnSync(process.execPath, [process.env.DISPATCH_FIXTURE_LEDGER_SCRIPT, 'page', snapshot, page.id], { encoding: 'utf8' });
    const begin = new RegExp('^PAGE ' + page.id + ' BEGIN ([a-f0-9]+)\\r?\\n').exec(read.stdout || '');
    const end = begin && 'PAGE ' + page.id + ' END ' + begin[1];
    const endStart = end ? (read.stdout || '').lastIndexOf('\\n' + end + '\\n') : -1;
    if (read.status !== 0 || !begin || endStart < 0) {
      const output = args[args.indexOf('-o') + 1];
      fs.appendFileSync(process.env.DISPATCH_FIXTURE_LOG, JSON.stringify({ runner: 'codex', phase: 'execution', args }) + '\\n');
      fs.writeFileSync(output, 'Ledger page read failed: ' + page.id + '.\\nSTATUS: BLOCKED: ledger page ' + page.id + ' could not be read completely\\n');
      process.exit(0);
    }
    const bytes = Buffer.from(read.stdout.slice(begin[0].length, endStart), 'utf8');
    if (bytes.length !== page.byteLength) throw new Error('incomplete ledger page ' + page.id);
    if (!files.has(page.filePath)) files.set(page.filePath, []);
    files.get(page.filePath).push(bytes);
  }
  for (const file of manifest.files) {
    const bytes = Buffer.concat(files.get(file.path));
    if (bytes.length !== file.byteLength || crypto.createHash('sha256').update(bytes).digest('hex') !== file.sha256) throw new Error('ledger reconstruction failed for ' + file.path);
  }
}
process.argv[1] = path.join(process.cwd(), 'exec');
require(process.env.DISPATCH_FIXTURE_BASE_RUNNER);
`);
}

function writeLedgerFixture() {
  const ledgerDir = path.join(worktree, '.agents', 'harness-everything', 'errors');
  fs.mkdirSync(ledgerDir, { recursive: true });
  fs.writeFileSync(path.join(ledgerDir, 'README.md'), '# Fixture ledger\n');
  const prefix = 'id: E-0001\n';
  const exactPage = prefix + 'x'.repeat(32768 - Buffer.byteLength(prefix) - Buffer.byteLength('小')) + '小';
  fs.writeFileSync(path.join(ledgerDir, 'E-0001-first.md'), exactPage + '😀\n' + '小記錄😀\n'.repeat(12000));
  fs.writeFileSync(path.join(ledgerDir, 'E-0002-last.md'), 'id: E-0002\nlast-record-marker\n');
  return ledgerDir;
}

function copyTrackedLedgerFixture() {
  const prefix = '.agents/harness-everything/errors/';
  const listed = run('git', ['ls-files', '--', `${prefix}README.md`, `${prefix}E-*.md`], { cwd: root }).stdout;
  const paths = listed.split(/\r?\n/).filter(file => file === `${prefix}README.md` || /^\.agents\/harness-everything\/errors\/E-[^/]+\.md$/.test(file));
  const expected = paths.map(file => ({
    path: file.slice(prefix.length),
    bytes: fs.readFileSync(path.join(root, file)),
  }));
  assert.ok(expected.some(file => file.path === 'README.md'), 'tracked public ledger includes its README');
  assert.ok(expected.some(file => /^E-[^/]+\.md$/.test(file.path)), 'tracked public ledger includes records');
  const ledgerDir = path.join(worktree, '.agents', 'harness-everything', 'errors');
  for (const file of expected) {
    const target = path.join(ledgerDir, file.path);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.bytes);
  }
  return { ledgerDir, expected };
}

function assertRealLedgerMatches(reconstructed, expected) {
  const expectedPaths = expected.map(file => file.path).sort();
  assert.deepEqual([...reconstructed.keys()].sort(), expectedPaths, 'real-corpus reconstructed inventory matches tracked input files');
  for (const file of expected) {
    assert.deepEqual(reconstructed.get(file.path), file.bytes, `real-corpus bytes match ${file.path}`);
  }
}

// Written out here on purpose: a worker in another project knows the end of the report only from this text.
const REPORT_CONTRACT = 'End the report with one line of its own, without bold and outside a code fence: STATUS: DONE when the work is done and its check passed, or STATUS: BLOCKED: <reason>.';
const CARD_CONTRACT = 'You have no network. If a work card asks for `harness verify --item` or `npx harness-everything`, run the check itself and report its result: whoever sent you closes the card, so this is no reason for BLOCKED.';

function makeCase(label) {
  caseNumber += 1;
  return {
    scratch: path.join(fixtureRoot, `scratch ${caseNumber} ${label}`),
    report: path.join(reports, `report ${caseNumber} ${label}.md`),
    log: path.join(fixtureRoot, `runner events ${caseNumber}.jsonl`),
  };
}

function argsFor(testCase, runner = 'codex', model = runner === 'codex' ? 'fixture/codex-model' : 'fixture/opencode-model') {
  return [
    '--runner', runner,
    '--model', model,
    '--packet', packet,
    '--worktree', worktree,
    '--scratch', testCase.scratch,
    '--report', testCase.report,
  ];
}

function cliEnv(testCase, config = {}) {
  const env = {
    ...process.env,
    PATH: config.path || runnerBin,
    TMPDIR: testCase.scratch,
    NODE_ENV: 'test',
    // macOS checks a new executable on its first run: 0.3 to 1.7 s. Rows that test a timeout set their own limit.
    DISPATCH_TEST_TIMEOUT_MS: String(config.testTimeoutMs || 10000),
    DISPATCH_FIXTURE_LOG: testCase.log,
    DISPATCH_FIXTURE_REPORT_PATH: testCase.report,
    DISPATCH_FIXTURE_READINESS: config.readiness || 'ready',
    DISPATCH_FIXTURE_EXECUTION: config.execution || 'done',
    DISPATCH_FIXTURE_BASE_RUNNER: fixtureRunner,
    DISPATCH_FIXTURE_LEDGER_SCRIPT: path.join(root, 'skills', 'workflow', 'harness-everything', 'scripts', 'dispatch-experience-load.js'),
  };
  const preloads = [];
  preloads.push(`--require "${usagePreload.replace(/\\/g, '/')}"`);
  if (process.platform === 'win32') preloads.push(`--require "${agyWinPreload.replace(/\\/g, '/')}"`);
  if (config.rawOverride !== undefined) {
    env.DISPATCH_FIXTURE_RAW_OVERRIDE = config.rawOverride;
    preloads.push(`--require "${rawOverridePreload.replace(/\\/g, '/')}"`);
  }
  if (config.admissionHook) {
    if (config.admissionHook.snapshotFile) env.DISPATCH_FIXTURE_SNAPSHOT_FILE = config.admissionHook.snapshotFile;
    if (config.admissionHook.snapshotDir) env.DISPATCH_FIXTURE_SNAPSHOT_DIR = config.admissionHook.snapshotDir;
    if (config.admissionHook.enteredFile) env.DISPATCH_FIXTURE_ENTERED_FILE = config.admissionHook.enteredFile;
    if (config.admissionHook.gateFile) env.DISPATCH_FIXTURE_GATE_FILE = config.admissionHook.gateFile;
    if (config.admissionHook.epermPid !== undefined) env.DISPATCH_FIXTURE_EPERM_PID = String(config.admissionHook.epermPid);
    preloads.push(`--require "${admissionPreload.replace(/\\/g, '/')}"`);
  }
  if (config.extraEnv) Object.assign(env, config.extraEnv);
  if (preloads.length) env.NODE_OPTIONS = `${process.env.NODE_OPTIONS || ''} ${preloads.join(' ')}`.trim();
  delete env.HARNESS_SYSTEM_ONE_MODE;
  return env;
}

function cli(args, testCase, config = {}) {
  const env = cliEnv(testCase, config);
  const result = spawnSync(process.execPath, [entry, ...args], {
    cwd: root,
    env,
    encoding: 'utf8',
    input: 'parent stdin must not reach the runner\n',
    timeout: config.outerTimeoutMs || 15000,
  });
  if (result.error?.code === 'ETIMEDOUT') {
    for (const event of events(testCase)) {
      try { process.kill(event.pid, 'SIGKILL'); } catch {}
    }
  }
  return result;
}

function jsonResponse(result, exitCode, code) {
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, exitCode, result.stderr || result.stdout);
  assert.equal(result.stderr, '');
  assert.equal(result.stdout.trim().split(/\r?\n/).length, 1, result.stdout);
  const response = JSON.parse(result.stdout);
  assert.equal(response.code, code);
  assert.equal(response.ok, exitCode === 0);
  return response;
}

function events(testCase) {
  if (!fs.existsSync(testCase.log)) return [];
  return fs.readFileSync(testCase.log, 'utf8').trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
}

function check(name, body) {
  try {
    body();
    passed.push(name);
  } catch (error) {
    failures.push(`${name}: ${error.message}`);
  }
}

function assertNoRunner(testCase) {
  assert.deepEqual(events(testCase), []);
}

function assertNoScratchOrReport(testCase) {
  assert.equal(fs.existsSync(testCase.scratch), false);
  assert.equal(fs.existsSync(testCase.report), false);
}

function assertEvent(event, testCase, runner, phase, model = runner === 'codex' ? 'fixture/codex-model' : 'fixture/opencode-model') {
  assert.equal(event.runner, runner);
  assert.equal(event.phase, phase);
  assertSameCanonicalPath(event.cwd, worktree, 'child cwd must resolve to the requested worktree');
  assert.equal(event.tmpdir, testCase.scratch);
  assert.equal(event.stdin, '');
  assert.equal(event.stdinIsCharacterDevice, true);
  assert.equal(event.args[event.args.indexOf('-m') + 1], model);
  assert.equal(event.args.at(-1), phase === 'readiness'
    ? 'Reply with the single word READY'
    : `Execute the packet at ${packet} and ${runner === 'codex' ? `return the complete report body.\n${REPORT_CONTRACT}\n${CARD_CONTRACT}` : `write the complete report to ${testCase.report}.\n${REPORT_CONTRACT}`}`);
}

function assertProcessExited(pid) {
  let error;
  try { process.kill(pid, 0); } catch (cause) { error = cause; }
  assert.equal(error?.code, 'ESRCH', `child process ${pid} is still running`);
}

function removeOption(args, option) {
  const index = args.indexOf(option);
  if (index >= 0) args.splice(index, 2);
  return args;
}

function assertNoExecutionAfterReadinessFailure(testCase, runner, response, model = runner === 'codex' ? 'fixture/codex-model' : 'fixture/opencode-model') {
  assert.equal(typeof response.code, 'string');
  assert.equal(typeof response.ok, 'boolean');
  assert.equal(response.phase, 'readiness');
  assert.equal(response.runner, runner);
  assert.equal(response.model, model);
  const expectedKeys = ['code', 'evidence', 'message', 'model', 'ok', 'phase', 'runner'];
  if (response.effort) expectedKeys.push('effort');
  assert.deepEqual(Object.keys(response).sort(), expectedKeys.sort());
  const actualEvents = events(testCase);
  assert.equal(actualEvents.length, 1, 'refusal must make one readiness call and no execution or fallback call');
  assertEvent(actualEvents[0], testCase, runner, 'readiness', model);
  assert.equal(fs.existsSync(testCase.report), false);
  assert.ok(response.evidence?.readinessLog, 'refusal should retain readiness evidence');
  for (const key of ['runLog', 'rawOutput', 'reportWriterLog']) {
    assert.equal(response.evidence[key], undefined, `${key} must not be created before a successful readiness check`);
  }
  const files = fs.readdirSync(testCase.scratch);
  assert.equal(files.some(file => /(?:raw\.txt|run\.log|report-write\.log)$/.test(file)), false);
}

function assertReadinessRefusal(testCase, runner, response, model = runner === 'codex' ? 'fixture/codex-model' : 'fixture/opencode-model') {
  assert.equal(response.message, 'Readiness failed. Keep the available child evidence.');
  assertNoExecutionAfterReadinessFailure(testCase, runner, response, model);
}

function assertReadinessAnswer(runner, response, answer) {
  const output = runner === 'codex' ? response.evidence.readinessOutput : response.evidence.readinessLog;
  const raw = fs.readFileSync(output, 'utf8');
  assert.equal(runner === 'codex' ? raw : raw.split('\n[stderr]\n')[0], answer);
}

function assertEffortArgs(args, effort) {
  const setting = args.indexOf('-c');
  if (effort) {
    assert.ok(setting >= 0);
    assert.equal(args[setting + 1], `model_reasoning_effort="${effort}"`);
  } else {
    assert.equal(setting, -1);
    assert.equal(args.some(arg => arg.startsWith('model_reasoning_effort=')), false);
  }
}

function runSuccessAndArgvMatch(runner, requestedModel = runner === 'codex' ? 'fixture/codex-model' : 'fixture/opencode-model', config = {}) {
  const testCase = makeCase(`${runner} success`);
  const model = requestedModel.trim();
  const args = argsFor(testCase, runner, requestedModel);
  const dryRun = jsonResponse(cli([...args, '--dry-run', '--json'], testCase), 0, 'DRY_RUN_OK');
  assert.equal(dryRun.model, model);
  assert.equal(dryRun.argv[dryRun.argv.indexOf('-m') + 1], model);
  assertSameCanonicalPath(dryRun.cwd, worktree, 'dry-run cwd must resolve to the requested worktree');
  assert.equal(dryRun.argv[0], runner);
  assertNoRunner(testCase);
  assertNoScratchOrReport(testCase);

  const result = jsonResponse(cli([...args, '--json'], testCase, config), 0, 'DONE');
  assert.equal(result.runner, runner);
  assert.equal(result.model, model);
  assert.ok(result.usage && Number.isSafeInteger(result.usage.totalTokens), 'successful structured runner telemetry is reported');
  assert.equal(fs.existsSync(testCase.scratch), true);
  assert.equal(fs.readFileSync(result.evidence.report, 'utf8'), 'Fixture completed the packet.\nSTATUS: DONE\n');
  const actualEvents = events(testCase);
  assert.equal(actualEvents.length, 2, 'one readiness and one execution; no retry or fallback');
  for (const event of actualEvents) assertEvent(event, testCase, runner, event.phase, model);
  const observedArgv = [actualEvents[1].runner, ...actualEvents[1].args];
  if (runner === 'codex') {
    const outputIndex = observedArgv.indexOf('-o') + 1;
    assert.ok(outputIndex > 0);
    assert.equal(path.dirname(observedArgv[outputIndex]), testCase.scratch);
    observedArgv[outputIndex] = dryRun.argv[outputIndex];
    assert.match(dryRun.argv[outputIndex], /<run-id>/);
  }
  assert.deepEqual(dryRun.argv, observedArgv);
  assertSameCanonicalPath(dryRun.cwd, actualEvents[1].cwd, 'dry-run and child cwd must identify the same directory');
  if (runner === 'codex') {
    const writerLog = fs.readFileSync(result.evidence.reportWriterLog, 'utf8');
    assert.ok(writerLog.includes(`Wrote ${testCase.report}`));
    assert.ok(writerLog.includes('valid (STATUS: DONE)'));
  } else {
    assert.match(fs.readFileSync(result.evidence.reportWriterLog, 'utf8'), /valid \(STATUS: DONE\)/);
  }
}

function runReportInvalidCase(runner, scenario) {
  const testCase = makeCase(`${runner} ${scenario}`);
  const response = jsonResponse(cli([...argsFor(testCase, runner), '--json'], testCase, { execution: scenario }), 16, 'REPORT_INVALID');
  assert.equal(events(testCase).length, 2, 'no execution retry or runner fallback');
  for (const event of events(testCase)) assert.equal(event.runner, runner);
  assert.equal(fs.existsSync(testCase.report), runner === 'opencode' && scenario !== 'missing-report');
  return response;
}

makeRepository();
makeRunnerPath();
fs.writeFileSync(rawOverridePreload, `'use strict';
const fs = require('node:fs');
const path = require('node:path');
if (
  path.basename(process.argv[1] || '') === 'exec' &&
  process.env.DISPATCH_FIXTURE_RAW_OVERRIDE !== undefined &&
  process.argv.at(-1) !== 'Reply with the single word READY'
) {
  const oIndex = process.argv.indexOf('-o');
  const outputPath = oIndex >= 0 ? process.argv[oIndex + 1] : null;
  const writeFileSync = fs.writeFileSync;
  fs.writeFileSync = function (file, data, ...rest) {
    if (outputPath && file === outputPath) {
      return writeFileSync.call(this, file, process.env.DISPATCH_FIXTURE_RAW_OVERRIDE, ...rest);
    }
    return writeFileSync.call(this, file, data, ...rest);
  };
}
`);
fs.writeFileSync(usagePreload, `'use strict';
const path = require('node:path');
const originalWrite = process.stdout.write.bind(process.stdout);
const script = path.basename(process.argv[1] || '');
const runner = script === 'exec' ? 'codex' : script === 'run' ? 'opencode' : script === path.basename(${JSON.stringify(agyStubScript)}) ? 'agy' : null;
const args = process.argv.slice(2);
const phase = args.includes('Reply with the single word READY') ? 'readiness' : 'execution';
if (runner && phase === 'execution') {
  const structured = runner === 'codex' ? args.includes('--json') : runner === 'opencode' ? args.includes('--format') : args.includes('--output-format');
  const option = runner === 'codex' ? null : args[args.indexOf(runner === 'opencode' ? '--format' : '--output-format') + 1];
  if (structured && (runner === 'codex' || option === (runner === 'opencode' ? 'json' : 'json'))) {
    const supplied = process.env.DISPATCH_FIXTURE_USAGE;
    let source = null;
    try { source = supplied ? JSON.parse(supplied) : null; } catch {}
    process.stdout.write = function (chunk, ...rest) {
      if (!String(chunk).includes('fixture child output')) return originalWrite(chunk, ...rest);
      if (supplied === 'missing') return originalWrite('', ...rest);
      if (typeof supplied === 'string' && supplied.startsWith('prose ')) return originalWrite(supplied.slice(6) + '\\n', ...rest);
      if (runner === 'codex') {
        const usage = source || { input_tokens: 10, cached_input_tokens: 8, output_tokens: 4 };
        return originalWrite(JSON.stringify({ type: 'turn.completed', usage }) + '\\n', ...rest);
      }
      if (runner === 'opencode') {
        const totals = source?.totals || [21, 14];
        const lines = totals.map((total, index) => {
          const cacheWrite = source?.cacheWrite || 0;
          return JSON.stringify({ type: 'step_finish', part: { id: 'fixture-step-' + index, reason: index === totals.length - 1 ? 'stop' : 'tool-calls', type: 'step-finish', tokens: { total, input: 1, output: 1, reasoning: 0, cache: { read: Math.max(0, total - 2 - cacheWrite), write: cacheWrite } } } });
        });
        return originalWrite(lines.join('\\n') + '\\n', ...rest);
      }
      const usage = source || { input_tokens: 10, output_tokens: 2, thinking_tokens: 1, cache_read_tokens: 8, total_tokens: 12 };
      return originalWrite(JSON.stringify({ status: 'SUCCESS', response: '', usage }) + '\\n', ...rest);
    };
  }
}
`);
fs.writeFileSync(admissionPreload, `'use strict';
const fs = require('node:fs');
const path = require('node:path');
const epermPid = process.env.DISPATCH_FIXTURE_EPERM_PID ? Number(process.env.DISPATCH_FIXTURE_EPERM_PID) : null;
if (Number.isSafeInteger(epermPid)) {
  const origKill = process.kill;
  process.kill = function (pid, signal) {
    if (Number(pid) === epermPid && (signal === 0 || signal === undefined)) {
      const err = new Error('operation not permitted');
      err.code = 'EPERM';
      throw err;
    }
    return origKill.call(this, pid, signal);
  };
}
const scriptBase = path.basename(process.argv[1] || '');
const isRunnerChild = scriptBase === 'exec' || scriptBase === 'run' || scriptBase === 'agy-stub.cjs';
const isReadiness = process.argv.at(-1) === 'Reply with the single word READY' || process.argv.includes('Reply with the single word READY');
if (isRunnerChild && isReadiness) {
  const snapDir = process.env.DISPATCH_FIXTURE_SNAPSHOT_DIR;
  const snapFile = process.env.DISPATCH_FIXTURE_SNAPSHOT_FILE;
  if (snapDir && snapFile && fs.existsSync(snapDir)) {
    const slots = fs.readdirSync(snapDir).sort().map(name => ({
      name,
      content: fs.readFileSync(path.join(snapDir, name), 'utf8'),
    }));
    fs.writeFileSync(snapFile, JSON.stringify({ childPid: process.pid, slots }));
  }
  if (process.env.DISPATCH_FIXTURE_ENTERED_FILE) {
    fs.writeFileSync(process.env.DISPATCH_FIXTURE_ENTERED_FILE, String(process.pid));
  }
  const gateFile = process.env.DISPATCH_FIXTURE_GATE_FILE;
  if (gateFile) {
    const wait = new Int32Array(new SharedArrayBuffer(4));
    const deadline = Date.now() + 10000;
    while (!fs.existsSync(gateFile) && Date.now() < deadline) Atomics.wait(wait, 0, 0, 20);
  }
}
`);
fs.mkdirSync(reports);
fs.mkdirSync(path.join(fixtureRoot, `${path.basename(worktree)}-sibling`));
fs.symlinkSync(repositoryParent, symlinkedParent, process.platform === 'win32' ? 'junction' : 'dir');

try {
  check('E-0032 Codex full ledger delivery, bounded page reads, missing chunks, and other-runner compatibility', () => {
    const ledgerDir = writeLedgerFixture();
    const originalExec = fs.readFileSync(fixtureRunner);
    try {
    writeLedgerAwareCodexStub();
    const ledgerScript = path.join(root, 'skills', 'workflow', 'harness-everything', 'scripts', 'dispatch-experience-load.js');
    const full = makeCase('codex full ledger delivery');
    const fullResponse = jsonResponse(cli([...argsFor(full), '--json'], full), 0, 'DONE');
    const manifestPath = fullResponse.evidence.ledgerManifest;
    assert.ok(manifestPath, 'DONE evidence retains the ledger manifest path');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const prompt = events(full)[1].args.at(-1);
    const promptManifestPath = /^Index: (.+)$/m.exec(prompt)?.[1];
    assert.ok(promptManifestPath && promptManifestPath.includes(full.scratch), 'worker index is staged in run scratch');
    assert.match(prompt, /read every page before the packet work/i);
    assert.match(prompt, /without its end marker.*re-read that page.*report BLOCKED naming it/i);
    assert.match(prompt, /Record the E-ids applied/);
    const snapshot = path.dirname(manifestPath);
    let previous = -1;
    for (const page of manifest.pages) {
      const command = `node "${ledgerScript}" page "${path.dirname(promptManifestPath)}" "${page.id}"`;
      const position = prompt.indexOf(command);
      assert.ok(position > previous, `prompt lists ${page.id} command in manifest order`);
      previous = position;
    }
    assert.ok(manifest.pages.length > 3, 'oversized multibyte record is split across several pages');
    assert.ok(manifest.pages.some(page => page.byteLength === manifest.pageBytes), 'an exact-limit page is complete');
    assert.ok(manifest.pages.at(-1).byteLength < manifest.pageBytes, 'the final short page is complete');
    const ledger = require(path.join(root, 'skills', 'workflow', 'harness-everything', 'scripts', 'dispatch-experience-load.js'));
    const rebuilt = ledger.reconstruct(snapshot);
    assert.deepEqual(rebuilt.get('README.md'), fs.readFileSync(path.join(ledgerDir, 'README.md')));
    assert.deepEqual(rebuilt.get('E-0001-first.md'), fs.readFileSync(path.join(ledgerDir, 'E-0001-first.md')));
    assert.deepEqual(rebuilt.get('E-0002-last.md'), fs.readFileSync(path.join(ledgerDir, 'E-0002-last.md')));
    assert.equal(fs.readFileSync(fullResponse.evidence.report, 'utf8'), 'Fixture completed the packet.\nSTATUS: DONE\n');
    assert.ok(path.join(full.scratch, 'retained') !== snapshot, 'managed evidence retention is exercised separately');

    const readFailure = makeCase('codex page read failure');
    const blocked = jsonResponse(cli([...argsFor(readFailure), '--json'], readFailure, {
      extraEnv: { DISPATCH_FIXTURE_LEDGER_FAIL_PAGE: manifest.pages[1].id },
    }), 17, 'WORKER_BLOCKED');
    assert.match(blocked.message, new RegExp(manifest.pages[1].id));
    assert.match(fs.readFileSync(readFailure.report, 'utf8'), new RegExp(`STATUS: BLOCKED: ledger page ${manifest.pages[1].id}`));
    assert.equal(events(readFailure).length, 2, 'execution stub records the blocked page read after readiness');

    const corruptBeforeLaunch = makeCase('codex corrupt page preflight');
    const corrupt = jsonResponse(cli([...argsFor(corruptBeforeLaunch), '--json'], corruptBeforeLaunch, {
      extraEnv: { DISPATCH_TEST_CORRUPT_LEDGER_PAGE: 'page-000001' },
    }), 14, 'LEDGER_SNAPSHOT_INVALID');
    assert.equal(corrupt.phase, 'ledger');
    assert.match(corrupt.message, /page-000001/);
    assert.deepEqual(events(corruptBeforeLaunch), [], 'a corrupt staged page is rejected before readiness or execution');

    runSuccessAndArgvMatch('opencode');
    const agyCase = makeCase('agy ledger compatibility');
    agyCase.report = path.join(worktree, '.w', 'ledger-compatibility.md');
    fs.mkdirSync(path.dirname(agyCase.report), { recursive: true });
    const agyArgs = argsFor(agyCase, 'agy');
    agyArgs[agyArgs.indexOf('--packet') + 1] = 'packet with spaces.md';
    agyArgs[agyArgs.indexOf('--report') + 1] = '.w/ledger-compatibility.md';
    const agyResult = jsonResponse(cli([...agyArgs, '--json'], agyCase), 0, 'DONE');
    assert.equal(events(agyCase)[1].args[events(agyCase)[1].args.indexOf('-p') + 1], 'Execute the packet at packet with spaces.md and write the complete report to .w/ledger-compatibility.md. Use only paths relative to the current directory.\n' + REPORT_CONTRACT);
    assert.equal(agyResult.evidence.ledgerManifest, undefined);
    } finally {
      fs.rmSync(ledgerDir, { recursive: true, force: true });
      fs.writeFileSync(path.join(worktree, 'exec'), originalExec);
    }
  });

  check('468 token usage counts cached input once and marks only totals strictly above 30M', () => {
    const runUsage = (telemetry, label) => {
      const testCase = makeCase(`usage ${label}`);
      const usageText = typeof telemetry === 'string' ? telemetry : JSON.stringify(telemetry);
      const result = jsonResponse(cli([...argsFor(testCase, 'codex'), '--json'], testCase, { extraEnv: { DISPATCH_FIXTURE_USAGE: usageText } }), 0, 'DONE');
      return { testCase, result };
    };
    assert.deepEqual(runUsage({ input_tokens: 29_999_999, cached_input_tokens: 12_000_000, output_tokens: 0 }, 'below').result.usage, { totalTokens: 29_999_999 });
    assert.deepEqual(runUsage({ input_tokens: 30_000_000, cached_input_tokens: 15_000_000, output_tokens: 0 }, 'exact').result.usage, { totalTokens: 30_000_000 });
    const above = runUsage({ input_tokens: 30_000_000, cached_input_tokens: 10_000_000, output_tokens: 1 }, 'above');
    assert.deepEqual(above.result.usage, { totalTokens: 30_000_001, mark: 'OVER-BUDGET' });
    assert.equal(runUsage('prose tokens used: 30000001', 'unknown').result.usage, null);
    assert.equal(runUsage('missing', 'missing').result.usage, null);
    assert.equal(runUsage({ input_tokens: 0, cached_input_tokens: 0, output_tokens: 0 }, 'codex default fallback').result.usage, null);
    assert.equal(events(above.testCase).length, 2, 'the advisory must not change lifecycle calls');
  });

  check('468 structured usage controls: Codex, OpenCode, malformed and prose telemetry', () => {
    const codex = makeCase('Codex cache-inclusive usage');
    assert.deepEqual(jsonResponse(cli([...argsFor(codex, 'codex'), '--json'], codex, { extraEnv: { DISPATCH_FIXTURE_USAGE: JSON.stringify({ input_tokens: 10, cached_input_tokens: 8, output_tokens: 4 }) } }), 0, 'DONE').usage, { totalTokens: 14 });
    const opencode = makeCase('OpenCode cache-inclusive usage');
    assert.deepEqual(jsonResponse(cli([...argsFor(opencode, 'opencode'), '--json'], opencode, { extraEnv: { DISPATCH_FIXTURE_USAGE: JSON.stringify({ totals: [21, 14] }) } }), 0, 'DONE').usage, { totalTokens: 35 });
    const opencodeCacheWrite = makeCase('OpenCode cache-write usage unknown');
    assert.equal(jsonResponse(cli([...argsFor(opencodeCacheWrite, 'opencode'), '--json'], opencodeCacheWrite, { extraEnv: { DISPATCH_FIXTURE_USAGE: JSON.stringify({ totals: [21], cacheWrite: 3 }) } }), 0, 'DONE').usage, null);
    const malformed = makeCase('malformed usage');
    assert.equal(jsonResponse(cli([...argsFor(malformed, 'codex'), '--json'], malformed, { extraEnv: { DISPATCH_FIXTURE_USAGE: '{"input_tokens":"30M"}' } }), 0, 'DONE').usage, null);
    const prose = makeCase('prose usage');
    assert.equal(jsonResponse(cli([...argsFor(prose, 'opencode'), '--json'], prose, { extraEnv: { DISPATCH_FIXTURE_USAGE: 'prose tokens used: 30000001' } }), 0, 'DONE').usage, null);
  });

  check('468 human DONE prints the cache-inclusive total without changing exit or report status', () => {
    const testCase = makeCase('human token usage');
    const result = cli(argsFor(testCase, 'codex'), testCase, { extraEnv: { DISPATCH_FIXTURE_USAGE: JSON.stringify({ input_tokens: 10, cached_input_tokens: 8, output_tokens: 4 }) } });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /total tokens incl\. cache: 14/);
    assert.ok(fs.readFileSync(testCase.report, 'utf8').endsWith('STATUS: DONE\n'));
  });
  check('466 human long diagnostic is capped while JSON and measured budget remain unchanged', () => {
    const reason = 'x'.repeat(1200);
    const telemetry = { input_tokens: 30_000_000, cached_input_tokens: 12_000_000, output_tokens: 1 };
    const usage = { totalTokens: 30_000_001, mark: 'OVER-BUDGET' };

    const humanCase = makeCase('human long diagnostic');
    const human = cli([...argsFor(humanCase, 'codex')], humanCase, {
      rawOverride: `Fixture blocked the packet.\nSTATUS: BLOCKED: ${reason}\n`,
      extraEnv: { DISPATCH_FIXTURE_USAGE: JSON.stringify(telemetry) },
    });
    const diagnostic = `dispatch: worker delivered a valid BLOCKED report: ${reason}`;
    assert.equal(human.status, 17, human.stdout);
    assert.equal(human.stdout, '');
    assert.equal(human.stderr.trimEnd(), `dispatch: ${diagnostic.slice('dispatch: '.length).slice(0, 1000)}`);

    const jsonCase = makeCase('JSON long diagnostic');
    const json = jsonResponse(cli([...argsFor(jsonCase, 'codex'), '--json'], jsonCase, {
      rawOverride: `Fixture blocked the packet.\nSTATUS: BLOCKED: ${reason}\n`,
      extraEnv: { DISPATCH_FIXTURE_USAGE: JSON.stringify(telemetry) },
    }), 17, 'WORKER_BLOCKED');
    assert.equal(json.message, diagnostic.slice('dispatch: '.length).slice(0, 1000));
    assert.deepEqual(json.usage, usage);
  });
  check('468 completed telemetry is retained when a valid BLOCKED report is delivered', () => {
    const telemetry = { input_tokens: 30_000_000, cached_input_tokens: 12_000_000, output_tokens: 1 };
    const doneCase = makeCase('done report with same usage');
    const done = jsonResponse(cli([...argsFor(doneCase, 'codex'), '--json'], doneCase, {
      extraEnv: { DISPATCH_FIXTURE_USAGE: JSON.stringify(telemetry) },
    }), 0, 'DONE');
    const testCase = makeCase('blocked report with usage');
    const response = jsonResponse(cli([...argsFor(testCase, 'codex'), '--json'], testCase, {
      execution: 'blocked',
      extraEnv: { DISPATCH_FIXTURE_USAGE: JSON.stringify(telemetry) },
    }), 17, 'WORKER_BLOCKED');
    assert.deepEqual(done.usage, { totalTokens: 30_000_001, mark: 'OVER-BUDGET' });
    assert.deepEqual(response.usage, done.usage);
    assert.match(response.message, /valid BLOCKED report/);
  });
  check('HELP human and JSON', () => {
    const testCase = makeCase('help');
    const human = cli(['--help'], testCase);
    assert.equal(human.status, 0, human.stderr);
    assert.match(human.stdout, /Usage:.*dispatch/);
    assert.equal(human.stderr, '');
    const json = jsonResponse(cli(['--json', '--help'], testCase), 0, 'HELP');
    assert.match(json.message, /--runner <codex\|opencode\|agy>/);
    assertNoRunner(testCase);
    assertNoScratchOrReport(testCase);
  });

  for (const args of [['--json', '--bad-option'], ['--bad-option', '--json']]) {
    check(`INVALID_INPUT JSON ordering ${args[0]}`, () => {
      const testCase = makeCase('invalid option');
      const response = jsonResponse(cli(args, testCase), 10, 'INVALID_INPUT');
      assert.equal(response.phase, 'input');
      assertNoRunner(testCase);
      assertNoScratchOrReport(testCase);
    });
  }

  for (const option of ['--runner', '--model', '--packet']) {
    check(`INVALID_INPUT missing ${option}`, () => {
      const testCase = makeCase(`missing ${option}`);
      const response = jsonResponse(cli([...removeOption(argsFor(testCase), option), '--json'], testCase), 10, 'INVALID_INPUT');
      assert.equal(response.phase, 'input');
      assertNoRunner(testCase);
      assertNoScratchOrReport(testCase);
    });
  }

  check('INVALID_INPUT rejects a report path that is already occupied', () => {
    const testCase = makeCase('preexisting report');
    fs.writeFileSync(testCase.report, 'Old report.\nSTATUS: DONE\n');
    jsonResponse(cli([...argsFor(testCase), '--json'], testCase), 10, 'INVALID_INPUT');
    assertNoRunner(testCase);
    assert.equal(fs.existsSync(testCase.scratch), false);
  });

  check('INVALID_INPUT rejects a non-Git worktree', () => {
    const testCase = makeCase('invalid worktree');
    const invalidWorktree = path.join(fixtureRoot, 'invalid worktree');
    fs.mkdirSync(path.join(invalidWorktree, '.git'), { recursive: true });
    const args = argsFor(testCase);
    args[args.indexOf('--worktree') + 1] = invalidWorktree;
    jsonResponse(cli([...args, '--json'], testCase), 10, 'INVALID_INPUT');
    assertNoRunner(testCase);
    assertNoScratchOrReport(testCase);
  });

  check('UNSAFE_SCRATCH refuses a repository descendant', () => {
    const testCase = makeCase('repo scratch');
    const scratch = path.join(worktree, 'scratch');
    const args = argsFor(testCase);
    args[args.indexOf('--scratch') + 1] = scratch;
    jsonResponse(cli([...args, '--json'], testCase), 11, 'UNSAFE_SCRATCH');
    assertNoRunner(testCase);
    assert.equal(fs.existsSync(scratch), false);
    assert.equal(fs.existsSync(testCase.report), false);
  });

  check('UNSAFE_SCRATCH refuses a linked-worktree .git file ancestor', () => {
    const testCase = makeCase('linked worktree scratch');
    assert.equal(fs.statSync(path.join(linkedWorktree, '.git')).isFile(), true);
    const args = argsFor(testCase);
    args[args.indexOf('--scratch') + 1] = path.join(linkedWorktree, 'scratch');
    jsonResponse(cli([...args, '--json'], testCase), 11, 'UNSAFE_SCRATCH');
    assertNoRunner(testCase);
    assert.equal(fs.existsSync(path.join(linkedWorktree, 'scratch')), false);
    assert.equal(fs.existsSync(testCase.report), false);
  });

  check('UNSAFE_SCRATCH resolves a symlinked ancestor before checking Git roots', () => {
    const testCase = makeCase('symlinked ancestor');
    const args = argsFor(testCase);
    args[args.indexOf('--scratch') + 1] = path.join(symlinkedParent, path.basename(worktree), 'scratch');
    jsonResponse(cli([...args, '--json'], testCase), 11, 'UNSAFE_SCRATCH');
    assertNoRunner(testCase);
    assert.equal(fs.existsSync(testCase.report), false);
  });

  check('external sibling-prefix scratch remains outside the worktree', () => {
    const testCase = makeCase('sibling prefix');
    const args = argsFor(testCase);
    const siblingScratch = path.join(fixtureRoot, `${path.basename(worktree)}-sibling`, 'scratch');
    args[args.indexOf('--scratch') + 1] = siblingScratch;
    const response = jsonResponse(cli([...args, '--dry-run', '--json'], testCase), 0, 'DRY_RUN_OK');
    assertSameCanonicalPath(response.cwd, worktree);
    assertNoRunner(testCase);
    assert.equal(fs.existsSync(siblingScratch), false);
    assert.equal(fs.existsSync(testCase.report), false);
  });

  check('path.win32 cross-drive control is exercised through the real entry', () => {
    const relative = path.win32.relative('C:\\repo', 'D:\\scratch\\dispatch');
    assert.equal(path.win32.isAbsolute(relative), true);
    assert.equal(path.win32.resolve('C:\\repo', relative), 'D:\\scratch\\dispatch');
    const testCase = makeCase('cross-drive scratch');
    const worktreeRoot = path.win32.parse(canonicalPath(worktree)).root;
    const currentDrive = /^([A-Za-z]:)/.exec(worktreeRoot)?.[1].toUpperCase() || 'C:';
    const otherDrive = currentDrive === 'C:' ? 'D:' : 'C:';
    const crossDriveScratch = `${otherDrive}\\468-dispatch-p2\\scratch`;
    const args = argsFor(testCase);
    args[args.indexOf('--scratch') + 1] = crossDriveScratch;
    const expected = process.platform === 'win32' ? ['0', 'DRY_RUN_OK'] : ['11', 'UNSAFE_SCRATCH'];
    const response = jsonResponse(cli([...args, '--dry-run', '--json'], testCase), Number(expected[0]), expected[1]);
    if (process.platform === 'win32') assertSameCanonicalPath(response.cwd, worktree);
    assertNoRunner(testCase);
    assert.equal(fs.existsSync(crossDriveScratch), false);
    assertNoScratchOrReport(testCase);
  });

  check('cwd oracle accepts the selected linked worktree and rejects a different directory', () => {
    const testCase = makeCase('different cwd control');
    const args = argsFor(testCase);
    args[args.indexOf('--packet') + 1] = 'packet with spaces.md';
    args[args.indexOf('--worktree') + 1] = linkedWorktree;
    const response = jsonResponse(cli([...args, '--dry-run', '--json'], testCase), 0, 'DRY_RUN_OK');
    assertSameCanonicalPath(response.cwd, linkedWorktree);
    assert.notEqual(canonicalPath(response.cwd), canonicalPath(worktree));
    assertNoRunner(testCase);
    assertNoScratchOrReport(testCase);
  });

  for (const runner of ['codex', 'opencode']) {
    check(`${runner} real entry succeeds and dry-run argv/cwd match execution`, () => runSuccessAndArgvMatch(runner));
    check(`${runner} reports one trimmed model across dry-run, both runner calls, and run JSON`, () => {
      runSuccessAndArgvMatch(runner, ` ${runner === 'codex' ? 'fixture/codex-model' : 'fixture/opencode-model'} `);
    });

    for (const { scenario, answer } of [
      { scenario: 'ready-period', answer: 'READY.\n' },
      { scenario: 'ready-padded-period', answer: ' \tREADY. \n' },
      // Advisor answer 3: the label object is an opaque wrapper; its fields are not validated here.
      { scenario: 'ready-bad-schema-label', answer: 'READY\n<!-- harness-label {"bad":true} -->\n' },
      { scenario: 'ready-host-label', answer: 'READY\n<!-- harness-label {"v":1,"validity":"actionable","tier":"tier1","intents":[],"workflow":"deferred","skills":[]} -->\n' },
    ]) {
      check(`${runner} accepts trimmed ${scenario} through the real entry and validates a fresh report`, () => {
        const testCase = makeCase(`${runner} ${scenario}`);
        const response = jsonResponse(cli([...argsFor(testCase, runner), '--json'], testCase, { readiness: scenario }), 0, 'DONE');
        assertReadinessAnswer(runner, response, answer);
        assert.equal(fs.readFileSync(response.evidence.report, 'utf8'), 'Fixture completed the packet.\nSTATUS: DONE\n');
        const actualEvents = events(testCase);
        assert.equal(actualEvents.length, 2, 'one readiness and one execution; no retry or fallback');
        assertEvent(actualEvents[0], testCase, runner, 'readiness');
        assertEvent(actualEvents[1], testCase, runner, 'execution');
      });
    }

    for (const scenario of ['ready-now', 'not-ready', 'ready-two-dots', 'ready-lowercase', 'ready-commentary', 'ready-bad-label', 'ready-label-then-text']) {
      check(`${runner} rejects readiness answer ${scenario}`, () => {
        const testCase = makeCase(`${runner} ${scenario}`);
        const response = jsonResponse(cli([...argsFor(testCase, runner), '--json'], testCase, { readiness: scenario }), 12, 'NOT_READY');
        assertReadinessRefusal(testCase, runner, response);
      });
    }

    check(`${runner} nonzero readiness refuses even when stdout or raw output says READY.`, () => {
      const testCase = makeCase(`${runner} READY period nonzero`);
      const response = jsonResponse(cli([...argsFor(testCase, runner), '--json'], testCase, { readiness: 'ready-period-failed' }), 12, 'NOT_READY');
      assertReadinessAnswer(runner, response, 'READY.\n');
      assertReadinessRefusal(testCase, runner, response);
    });

    check(`${runner} readiness timeout refuses after emitting READY.`, () => {
      const testCase = makeCase(`${runner} READY period timeout`);
      const response = jsonResponse(cli([...argsFor(testCase, runner), '--json'], testCase, {
        readiness: 'ready-period-timeout', testTimeoutMs: 3000, outerTimeoutMs: 15000,
      }), 12, 'NOT_READY');
      assertReadinessAnswer(runner, response, 'READY.\n');
      assertReadinessRefusal(testCase, runner, response);
      assertProcessExited(events(testCase)[0].pid);
    });

    if (process.platform !== 'win32') {
      check(`${runner} signaled readiness refuses even when it emits READY.`, () => {
        const testCase = makeCase(`${runner} READY period signal`);
        const response = jsonResponse(cli([...argsFor(testCase, runner), '--json'], testCase, { readiness: 'ready-period-signal' }), 12, 'NOT_READY');
        assertReadinessAnswer(runner, response, 'READY.\n');
        assertReadinessRefusal(testCase, runner, response);
        assertProcessExited(events(testCase)[0].pid);
      });
    }

    check(`${runner} supported provider text on successful READY does not refuse`, () => {
      const testCase = makeCase(`${runner} provider text on success`);
      const response = jsonResponse(cli([...argsFor(testCase, runner), '--json'], testCase, {
        readiness: 'ready-with-provider-rate', execution: 'done-with-quota-prose',
      }), 0, 'DONE');
      assert.match(fs.readFileSync(response.evidence.readinessLog, 'utf8'), /Provider request failed with HTTP 429/);
      const actualEvents = events(testCase);
      assert.equal(actualEvents.length, 2);
      assertEvent(actualEvents[0], testCase, runner, 'readiness');
      assertEvent(actualEvents[1], testCase, runner, 'execution');
    });

    for (const scenario of ['no-ready', 'ready-failed', 'stdout-provider-rate', 'wrong-envelope', 'quoted-provider-rate', 'local-http-429', 'invalid-quota', 'bare-429', 'provider-rate-with-extra-text', 'provider-timeout',
      // Windows has no POSIX signals: a self-SIGTERM reports exit 1 with signal null, so the signal row only exists off win32.
      ...(process.platform === 'win32' ? [] : ['signal-provider-rate'])]) {
      check(`${runner} readiness ${scenario} -> NOT_READY`, () => {
        const testCase = makeCase(`${runner} ${scenario}`);
        const response = jsonResponse(cli([...argsFor(testCase, runner), '--json'], testCase, { readiness: scenario }), 12, 'NOT_READY');
        assertReadinessRefusal(testCase, runner, response);
      });
    }

    for (const scenario of ['rate-limit-and-quota', 'quota-and-rate-limit']) {
      check(`${runner} readiness ${scenario} -> NOT_READY regardless of diagnostic order`, () => {
        const testCase = makeCase(`${runner} ${scenario}`);
        const response = jsonResponse(cli([...argsFor(testCase, runner), '--json'], testCase, { readiness: scenario }), 12, 'NOT_READY');
        const readinessLog = fs.readFileSync(response.evidence.readinessLog, 'utf8');
        assert.ok(readinessLog.includes('Provider request failed with HTTP 429'));
        assert.ok(readinessLog.includes('Free usage limit reached'));
        assertReadinessRefusal(testCase, runner, response);
      });
    }

    check(`${runner} validated padded model is retained in readiness failure JSON`, () => {
      const testCase = makeCase(`${runner} padded model refusal`);
      const model = runner === 'codex' ? 'fixture/codex-model' : 'fixture/opencode-model';
      const response = jsonResponse(cli([...argsFor(testCase, runner, ` ${model} `), '--json'], testCase, {
        readiness: 'invalid-quota',
      }), 12, 'NOT_READY');
      assert.equal(response.model, model);
      assertReadinessRefusal(testCase, runner, response, model);
    });

    check(`${runner} readiness timeout -> NOT_READY and child exited`, () => {
      const testCase = makeCase(`${runner} readiness timeout`);
      const response = jsonResponse(cli([...argsFor(testCase, runner), '--json'], testCase, {
        readiness: 'timeout', testTimeoutMs: 3000, outerTimeoutMs: 15000,
      }), 12, 'NOT_READY');
      const actualEvents = events(testCase);
      assertReadinessRefusal(testCase, runner, response);
      assertProcessExited(actualEvents[0].pid);
    });

    for (const { scenario, code, message, cause } of [
      { scenario: 'rate-limited', code: 'RUNNER_RATE_LIMITED', message: 'Reduce concurrency on the affected key or retry later.', cause: 'Provider request failed with HTTP 429: {"status":429,"title":"Too Many Requests"}' },
      { scenario: 'quota-exhausted', code: 'RUNNER_QUOTA', message: 'Select an authorized runner or model with available quota.', cause: 'Free usage limit reached. Free models work in OpenCode (https://opencode.ai); subscribe to OpenCode Go to keep going: https://opencode.ai/go' },
    ]) {
      const evidence = runner === 'codex' ? ' (fixture-only)' : ' (OpenCode envelope live-traced)';
      check(`${runner}${evidence} ${scenario} -> ${code} without fallback`, () => {
        const testCase = makeCase(`${runner} ${scenario}`);
        const response = jsonResponse(cli([...argsFor(testCase, runner), '--json'], testCase, { readiness: scenario }), 13, code);
        assert.equal(response.message, message);
        assert.match(fs.readFileSync(response.evidence.readinessLog, 'utf8'), /\u001b\[91m\u001b\[1m/);
        assert.ok(fs.readFileSync(response.evidence.readinessLog, 'utf8').includes(cause));
        assertNoExecutionAfterReadinessFailure(testCase, runner, response);
      });
    }

    check(`${runner} execution failure -> RUN_FAILED with no retry/fallback`, () => {
      const testCase = makeCase(`${runner} run failed`);
      const response = jsonResponse(cli([...argsFor(testCase, runner), '--json'], testCase, { execution: 'exit-failure' }), 15, 'RUN_FAILED');
      assert.equal(response.usage, null, 'failed telemetry is unknown');
      const actualEvents = events(testCase);
      assert.equal(actualEvents.length, 2);
      assert.ok(actualEvents.every(event => event.runner === runner));
      assert.equal(fs.existsSync(response.evidence.runLog), true);
      if (runner === 'codex') assert.equal(fs.existsSync(response.evidence.rawOutput), true);
    });

    check(`${runner} execution timeout -> RUN_TIMEOUT and child exited`, () => {
      const testCase = makeCase(`${runner} run timeout`);
      const response = jsonResponse(cli([...argsFor(testCase, runner), '--json'], testCase, {
        execution: 'timeout', testTimeoutMs: 3000, outerTimeoutMs: 15000,
      }), 15, 'RUN_TIMEOUT');
      assert.equal(response.usage, null, 'interrupted telemetry is unknown');
      const actualEvents = events(testCase);
      assert.equal(actualEvents.length, 2);
      assert.ok(actualEvents.every(event => event.runner === runner));
      assertProcessExited(actualEvents[1].pid);
    });

    check(`${runner} valid BLOCKED report -> WORKER_BLOCKED with reason`, () => {
      const testCase = makeCase(`${runner} blocked`);
      const response = jsonResponse(cli([...argsFor(testCase, runner), '--json'], testCase, { execution: 'blocked' }), 17, 'WORKER_BLOCKED');
      assert.match(response.message, /missing evidence/);
      assert.match(fs.readFileSync(testCase.report, 'utf8'), /STATUS: BLOCKED: missing evidence/);
      assert.match(fs.readFileSync(response.evidence.reportWriterLog, 'utf8'), /valid \(STATUS: BLOCKED: missing evidence\)/);
    });

    check(`${runner} report created during readiness is stale and rejected before run`, () => {
      const testCase = makeCase(`${runner} stale report`);
      jsonResponse(cli([...argsFor(testCase, runner), '--json'], testCase, { readiness: 'create-stale-report' }), 16, 'REPORT_INVALID');
      const actualEvents = events(testCase);
      assert.equal(actualEvents.length, 1, 'stale report must not be accepted as a fresh run result');
      assert.equal(actualEvents[0].phase, 'readiness');
      assert.equal(fs.readFileSync(testCase.report, 'utf8'), 'Stale report.\nSTATUS: DONE\n');
    });
  }

  for (const { label, runner, values } of [
    { label: 'invalid value', values: ['--effort', 'ultra'] },
    { label: 'missing value', values: ['--effort'] },
    { label: 'duplicate value', values: ['--effort', 'low', '--effort', 'high'] },
    { label: 'OpenCode runner', runner: 'opencode', values: ['--effort', 'low'] },
  ]) {
    check(`INVALID_INPUT effort ${label} refuses before spawn or writes`, () => {
      const testCase = makeCase(`invalid effort ${label}`);
      const argsForCase = [...argsFor(testCase, runner || 'codex'), ...values];
      const response = jsonResponse(cli([...argsForCase, '--json'], testCase), 10, 'INVALID_INPUT');
      assert.equal(response.phase, 'input');
      assertNoRunner(testCase);
      assertNoScratchOrReport(testCase);
    });
  }

  for (const effort of ['low', 'medium', 'high', 'xhigh']) {
    check(`Codex --effort ${effort} appears in dry-run JSON and both spawned argv arrays`, () => {
      const testCase = makeCase(`Codex effort ${effort}`);
      const args = [...argsFor(testCase), '--effort', effort];
      const dryRun = jsonResponse(cli([...args, '--dry-run', '--json'], testCase), 0, 'DRY_RUN_OK');
      assert.equal(dryRun.effort, effort);
      assertEffortArgs(dryRun.argv.slice(1), effort);
      assertNoRunner(testCase);
      assertNoScratchOrReport(testCase);

      const response = jsonResponse(cli([...args, '--json'], testCase), 0, 'DONE');
      assert.equal(response.effort, effort);
      const actualEvents = events(testCase);
      assert.equal(actualEvents.length, 2);
      for (const event of actualEvents) assertEffortArgs(event.args, effort);
      const executionArgv = [actualEvents[1].runner, ...actualEvents[1].args];
      const outputIndex = executionArgv.indexOf('-o') + 1;
      executionArgv[outputIndex] = dryRun.argv[outputIndex];
      assert.deepEqual(dryRun.argv, executionArgv);
      assert.equal(fs.readFileSync(response.evidence.report, 'utf8'), 'Fixture completed the packet.\nSTATUS: DONE\n');
    });
  }

  check('Codex omitted --effort leaves the default unoverridden and omits JSON effort', () => {
    const testCase = makeCase('Codex default effort');
    const args = argsFor(testCase);
    const dryRun = jsonResponse(cli([...args, '--dry-run', '--json'], testCase), 0, 'DRY_RUN_OK');
    assert.equal(dryRun.effort, undefined);
    assertEffortArgs(dryRun.argv.slice(1), undefined);
    const response = jsonResponse(cli([...args, '--json'], testCase), 0, 'DONE');
    assert.equal(response.effort, undefined);
    for (const event of events(testCase)) assertEffortArgs(event.args, undefined);
  });

  check('Codex validated effort remains in JSON when readiness refuses', () => {
    const testCase = makeCase('Codex effort readiness refusal');
    const response = jsonResponse(cli([...argsFor(testCase), '--effort', 'high', '--json'], testCase, { readiness: 'ready-failed' }), 12, 'NOT_READY');
    assert.equal(response.effort, 'high');
    assertReadinessAnswer('codex', response, 'READY\n');
    assertReadinessRefusal(testCase, 'codex', response);
    assertEffortArgs(events(testCase)[0].args, 'high');
  });

  check('missing selected Codex executable -> NOT_READY without OpenCode fallback', () => {
    const testCase = makeCase('missing codex executable');
    const response = jsonResponse(cli([...argsFor(testCase, 'codex'), '--json'], testCase, { path: openCodeOnlyBin }), 12, 'NOT_READY');
    assert.match(response.message, /^codex could not be started: .*ENOENT/);
    assertNoRunner(testCase);
    assert.equal(fs.existsSync(testCase.report), false);
  });

  check('Codex raw output with terminal host label is accepted and writer strips label', () => {
    const testCase = makeCase('Codex host label');
    const response = jsonResponse(cli([...argsFor(testCase), '--json'], testCase, { execution: 'raw-label' }), 0, 'DONE');
    assert.equal(fs.readFileSync(testCase.report, 'utf8'), 'Fixture completed the packet.\nSTATUS: DONE\n');
    assert.match(fs.readFileSync(response.evidence.reportWriterLog, 'utf8'), /stripped the terminal host label/);
  });

  check('every runner is told how the report ends, and Codex that it does not close the card', () => {
    for (const runner of ['codex', 'opencode']) {
      const tc = makeCase(`contract ${runner}`);
      jsonResponse(cli([...argsFor(tc, runner), '--json'], tc), 0, 'DONE');
      const prompt = events(tc).at(-1).args.at(-1);
      assert.match(prompt, /one line of its own.*STATUS: DONE.*STATUS: BLOCKED: <reason>/);
      assert.equal(/whoever sent you closes the card/.test(prompt), runner === 'codex');
    }
  });

  check('Codex that wrote its report and does not exit is ended, and the report counts', () => {
    const tc = makeCase('codex rests');
    const started = Date.now();
    jsonResponse(cli([...argsFor(tc), '--json'], tc, { execution: 'done-then-hang', testTimeoutMs: 12000, extraEnv: { DISPATCH_TEST_REPORT_REST_MS: '400' } }), 0, 'DONE');
    assert.ok(Date.now() - started < 11000, 'it does not wait for the time limit');
    assert.match(fs.readFileSync(tc.report, 'utf8'), /STATUS: DONE/);
    const pid = events(tc).at(-1).pid;
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  });

  for (const execution of ['slow-report', 'slow-report-fence', 'slow-report-twice']) check(`a report that rests before its own status line is not cut off: ${execution}`, () => {
    const tc = makeCase(`codex ${execution}`);
    jsonResponse(cli([...argsFor(tc), '--json'], tc, { execution, testTimeoutMs: 12000, extraEnv: { DISPATCH_TEST_REPORT_REST_MS: '200' } }), 0, 'DONE');
    assert.equal(fs.readFileSync(tc.report, 'utf8'), 'Fixture completed the packet.\nSTATUS: DONE\n');
  });

  check('497 Codex raw output with a blank line before the host label is accepted', () => {
    const testCase = makeCase('Codex host label after blank');
    jsonResponse(cli([...argsFor(testCase), '--json'], testCase, { execution: 'raw-label-blank' }), 0, 'DONE');
    assert.equal(fs.readFileSync(testCase.report, 'utf8'), 'Fixture completed the packet.\nSTATUS: DONE\n');
  });

  for (const { label, raw, expectedReport } of [
    {
      label: 'padded DONE spaces',
      raw: 'Fixture completed the packet.\nSTATUS: DONE  \n',
      expectedReport: 'Fixture completed the packet.\nSTATUS: DONE\n',
    },
    {
      label: 'DONE after the host label',
      raw: 'Fixture completed the packet.\n\n<!-- harness-label {"v":1,"validity":"actionable","tier":"tier3","intents":["review"],"workflow":null,"skills":[]} -->\nSTATUS: DONE\n',
      expectedReport: 'Fixture completed the packet.\n\nSTATUS: DONE\n',
    },
    {
      label: 'bold DONE with host label',
      raw: 'Fixture completed the packet.\n\n**STATUS: DONE**\n<!-- harness-label {"v":1,"validity":"actionable","tier":"tier3","intents":["review"],"workflow":"team-staged","skills":[]} -->\n',
      expectedReport: 'Fixture completed the packet.\n\nSTATUS: DONE\n',
    },
    {
      label: 'padded DONE tab with blank line and host label',
      raw: 'Fixture completed the packet.\nSTATUS: DONE\t\n\n<!-- harness-label {"v":1,"validity":"actionable","tier":"tier2","intents":["fix"],"workflow":"solo-iterate","skills":[]} -->\n',
      expectedReport: 'Fixture completed the packet.\nSTATUS: DONE\n',
    },
  ]) {
    check(`441-A Codex ${label} -> DONE with preserved raw bytes and canonical report`, () => {
      const testCase = makeCase(`Codex ${label}`);
      const response = jsonResponse(cli([...argsFor(testCase), '--json'], testCase, { rawOverride: raw }), 0, 'DONE');
      assert.equal(fs.readFileSync(response.evidence.rawOutput, 'utf8'), raw);
      assert.equal(fs.readFileSync(testCase.report, 'utf8'), expectedReport);
    });
  }

  for (const { label, raw, expectedReport } of [
    {
      label: 'padded BLOCKED spaces',
      raw: 'Fixture could not verify the packet.\nSTATUS: BLOCKED: missing evidence  \n',
      expectedReport: 'Fixture could not verify the packet.\nSTATUS: BLOCKED: missing evidence\n',
    },
    {
      label: 'padded BLOCKED tab with host label',
      raw: 'Fixture could not verify the packet.\nSTATUS: BLOCKED: missing evidence\t \n<!-- harness-label {"v":1,"validity":"actionable","tier":"tier2","intents":["fix"],"workflow":"solo-iterate","skills":[]} -->\n',
      expectedReport: 'Fixture could not verify the packet.\nSTATUS: BLOCKED: missing evidence\n',
    },
  ]) {
    check(`441-A Codex ${label} -> WORKER_BLOCKED with preserved raw bytes and canonical report`, () => {
      const testCase = makeCase(`Codex ${label}`);
      const response = jsonResponse(cli([...argsFor(testCase), '--json'], testCase, { rawOverride: raw }), 17, 'WORKER_BLOCKED');
      assert.equal(response.message, 'worker delivered a valid BLOCKED report: missing evidence');
      assert.equal(fs.readFileSync(response.evidence.rawOutput, 'utf8'), raw);
      assert.equal(fs.readFileSync(testCase.report, 'utf8'), expectedReport);
      assert.match(fs.readFileSync(response.evidence.reportWriterLog, 'utf8'), /valid \(STATUS: BLOCKED: missing evidence\)/);
    });
  }

  for (const { label, raw } of [
    { label: 'leading space DONE', raw: 'Fixture completed the packet.\n STATUS: DONE\n' },
    { label: 'leading space BLOCKED', raw: 'Fixture could not verify the packet.\n STATUS: BLOCKED: missing evidence\n' },
    { label: 'leading space BLOCKED reason', raw: 'Fixture could not verify the packet.\nSTATUS: BLOCKED:  missing evidence\n' },
    { label: 'non-ASCII trailing space DONE', raw: 'Fixture completed the packet.\nSTATUS: DONE\u00a0\n' },
    { label: 'non-ASCII trailing space BLOCKED', raw: 'Fixture could not verify the packet.\nSTATUS: BLOCKED: missing evidence\u00a0\n' },
    { label: 'nonterminal padded DONE', raw: 'Fixture completed the packet.\nSTATUS: DONE  \nextra line\n' },
    { label: 'duplicate padded DONE', raw: 'Fixture completed the packet.\nSTATUS: DONE  \nSTATUS: DONE\n' },
    { label: 'label without newline after padded STATUS', raw: 'Fixture completed the packet.\nSTATUS: DONE  <!-- harness-label {"v":1,"validity":"actionable","tier":"tier2","intents":["fix"],"workflow":"solo-iterate","skills":[]} -->\n' },
  ]) {
    check(`441-A Codex refusal control (${label}) -> REPORT_INVALID`, () => {
      const testCase = makeCase(`Codex refusal ${label}`);
      const response = jsonResponse(cli([...argsFor(testCase), '--json'], testCase, { rawOverride: raw }), 16, 'REPORT_INVALID');
      assert.equal(fs.readFileSync(response.evidence.rawOutput, 'utf8'), raw);
      assert.equal(fs.existsSync(testCase.report), false);
    });
  }

  for (const scenario of ['missing-raw', 'no-status', 'multiple-status', 'bad-label']) {
    check(`Codex ${scenario} -> REPORT_INVALID`, () => runReportInvalidCase('codex', scenario));
  }

  for (const scenario of ['missing-report', 'malformed-report']) {
    check(`OpenCode ${scenario} -> REPORT_INVALID`, () => runReportInvalidCase('opencode', scenario));
  }

  check('INTERNAL_ERROR is one terminal outcome when evidence storage fails', () => {
    const testCase = makeCase('internal error');
    const response = jsonResponse(cli([...argsFor(testCase), '--json'], testCase, { readiness: 'remove-scratch' }), 1, 'INTERNAL_ERROR');
    assert.equal(response.phase, 'application');
    assert.equal(events(testCase).length, 1);
  });

  check('entry usage mentions every option used by the CLI contract', () => {
    const testCase = makeCase('usage options');
    const response = jsonResponse(cli(['--help', '--json'], testCase), 0, 'HELP');
    for (const option of ['--runner', '--model', '--card', '--worktree', '--scratch', '--report', '--effort', '--codex-sandbox', '--skip-git-repo-check', '--agy-mode', '--standalone', '--assignment', '--admission-policy', '--dry-run', '--json', '--help']) {
      assert.ok(response.message.includes(option), `usage is missing ${option}`);
    }
  });

  // #466 D-gate: managed C8 structured gate assignment (rows G1-G7).
  const defaultAdmissionDir = path.join(fixtureRoot, 'shared-admission-default');
  const defaultAdmissionPolicy = path.join(fixtureRoot, 'default-admission-policy.json');
  fs.writeFileSync(defaultAdmissionPolicy, JSON.stringify({
    schemaVersion: 1,
    dir: defaultAdmissionDir,
    pools: {
      'codex-pilot': { cap: 2 },
      'opencode-pilot': { cap: 2 },
      'agy-shared': { cap: 2 },
    },
    routes: [
      { runner: 'codex', model: 'fixture/codex-model', pool: 'codex-pilot' },
      { runner: 'opencode', model: 'fixture/opencode-model', pool: 'opencode-pilot' },
      { runner: 'agy', model: 'gemini-4-neon-medium', pool: 'agy-shared' },
    ],
  }));
  function writeAssignment(testCase, value, raw) {
    const file = path.join(fixtureRoot, `assignment ${caseNumber}.json`);
    fs.writeFileSync(file, raw !== undefined ? raw : JSON.stringify(value));
    return file;
  }
  function managedArgs(testCase, assignment, runner = 'codex', admissionPolicy = defaultAdmissionPolicy) {
    return [...argsFor(testCase, runner), '--assignment', assignment, ...(admissionPolicy === null ? [] : ['--admission-policy', admissionPolicy])];
  }
  function assertRefusedBeforeSpawn(testCase) {
    assertNoRunner(testCase);
    assertNoScratchOrReport(testCase);
  }
  const focused = [
    { id: 'node --test ci/team-worker-dispatch-behavior.test.js', actor: 'worker' },
    { id: 'npm run test:consistency', actor: 'worker' },
  ];

  for (const gate of ['verify:all', 'verify:all --fast']) {
    check(`G1/G2 sandboxed codex worker gate "${gate}" -> GATE_REFUSED before probe/spawn`, () => {
      const testCase = makeCase('gate sandboxed refusal');
      const assignment = writeAssignment(testCase, { schemaVersion: 1, gates: [...focused, { id: gate, actor: 'worker' }] });
      const response = jsonResponse(cli([...managedArgs(testCase, assignment), '--json'], testCase), 18, 'GATE_REFUSED');
      assert.equal(response.phase, 'gate');
      assert.equal(response.evidence, undefined);
      assert.ok(response.message.includes(gate));
      assertRefusedBeforeSpawn(testCase);
      const dry = jsonResponse(cli([...managedArgs(testCase, assignment), '--dry-run', '--json'], testCase), 18, 'GATE_REFUSED');
      assert.equal(dry.phase, 'gate');
      assertRefusedBeforeSpawn(testCase);
    });
    check(`G1/G2 opencode (unsandboxed) worker gate "${gate}" is accepted by the profile`, () => {
      const testCase = makeCase('gate opencode accepted');
      const assignment = writeAssignment(testCase, { schemaVersion: 1, gates: [{ id: gate, actor: 'worker' }] });
      const response = jsonResponse(cli([...managedArgs(testCase, assignment, 'opencode'), '--dry-run', '--json'], testCase), 0, 'DRY_RUN_OK');
      assert.deepEqual(response.gates, { worker: [gate], coordinator: [] });
      assertRefusedBeforeSpawn(testCase);
    });
  }

  for (const [label, value, raw] of [
    ['not JSON', undefined, '{not json'],
    ['array root', [], undefined],
    ['wrong schemaVersion', { schemaVersion: 2, gates: [] }, undefined],
    ['unknown top-level key', { schemaVersion: 1, gates: [], extra: true }, undefined],
    ['missing gates', { schemaVersion: 1 }, undefined],
    ['gates not an array', { schemaVersion: 1, gates: 'verify:all' }, undefined],
    ['gate not an object', { schemaVersion: 1, gates: ['verify:all'] }, undefined],
    ['unknown gate key', { schemaVersion: 1, gates: [{ id: 'npm run test:consistency', actor: 'worker', note: 'x' }] }, undefined],
    ['unknown actor', { schemaVersion: 1, gates: [{ id: 'npm run test:consistency', actor: 'reviewer' }] }, undefined],
    ['duplicate gate id', { schemaVersion: 1, gates: [{ id: 'npm run test:consistency', actor: 'worker' }, { id: 'npm run test:consistency', actor: 'coordinator' }] }, undefined],
  ]) {
    check(`G3 malformed assignment (${label}) -> GATE_ASSIGNMENT_INVALID before spawn`, () => {
      const testCase = makeCase('gate malformed');
      const assignment = writeAssignment(testCase, value, raw);
      const response = jsonResponse(cli([...managedArgs(testCase, assignment), '--json'], testCase), 19, 'GATE_ASSIGNMENT_INVALID');
      assert.equal(response.phase, 'gate');
      assertRefusedBeforeSpawn(testCase);
    });
  }
  check('G3 missing assignment file -> GATE_ASSIGNMENT_INVALID before spawn', () => {
    const testCase = makeCase('gate missing file');
    const response = jsonResponse(cli([...managedArgs(testCase, path.join(fixtureRoot, 'no-such-assignment.json')), '--json'], testCase), 19, 'GATE_ASSIGNMENT_INVALID');
    assert.equal(response.phase, 'gate');
    assertRefusedBeforeSpawn(testCase);
  });

  for (const id of ['npm run verify:all', 'verify:all --slow', 'gh pr checks', 'npm run test:unknown', 'node --test']) {
    check(`G4 unknown gate id "${id}" -> GATE_ASSIGNMENT_INVALID before spawn (either actor)`, () => {
      for (const actor of ['worker', 'coordinator']) {
        const testCase = makeCase('gate unknown id');
        const assignment = writeAssignment(testCase, { schemaVersion: 1, gates: [{ id, actor }] });
        const response = jsonResponse(cli([...managedArgs(testCase, assignment), '--json'], testCase), 19, 'GATE_ASSIGNMENT_INVALID');
        assert.ok(response.message.includes(id));
        assertRefusedBeforeSpawn(testCase);
      }
    });
  }

  // #466 F4: focused node --test operand must be repo-relative and within the supported lexical path grammar.
  for (const [label, id] of [
    ['absolute POSIX', 'node --test /tmp/outside-repo.js'],
    ['POSIX UNC', 'node --test //server/share/outside.js'],
    ['Windows drive slash', 'node --test C:/outside/test.js'],
    ['Windows drive backslash', 'node --test C:\\outside\\test.js'],
    ['Windows UNC backslash', 'node --test \\\\server\\share\\outside.js'],
    ['leading traversal', 'node --test ../outside.js'],
    ['mid-path traversal', 'node --test ci/../outside.js'],
    ['dot segment', 'node --test ./ci/outside.js'],
    ['empty segment', 'node --test ci//outside.js'],
    ['bare extension', 'node --test .js'],
  ]) {
    check(`F4 invalid focused node-test operand (${label}) -> GATE_ASSIGNMENT_INVALID on dry-run and normal dispatch`, () => {
      for (const dryRun of [true, false]) {
        const testCase = makeCase(`f4 ${label} ${dryRun ? 'dry' : 'live'}`);
        const admissionDir = path.join(fixtureRoot, `f4-admission-${caseNumber}`);
        const policy = writeAdmissionPolicy({
          schemaVersion: 1,
          dir: admissionDir,
          pools: { 'codex-f4': { cap: 1 } },
          routes: [{ runner: 'codex', model: 'fixture/codex-model', pool: 'codex-f4' }],
        });
        const assignment = writeAssignment(testCase, { schemaVersion: 1, gates: [{ id, actor: 'worker' }] });
        const args = [...managedArgs(testCase, assignment, 'codex', policy), ...(dryRun ? ['--dry-run'] : []), '--json'];
        const response = jsonResponse(cli(args, testCase), 19, 'GATE_ASSIGNMENT_INVALID');
        assert.equal(response.phase, 'gate');
        assertRefusedBeforeSpawn(testCase);
        assert.equal(fs.existsSync(admissionDir), false, 'refusal must precede admission reservation');
      }
    });
  }

  check('F4 positive control: repo-relative focused node-test operands + coordinator verify:all accepted', () => {
    const testCase = makeCase('f4 positive');
    const assignment = writeAssignment(testCase, {
      schemaVersion: 1,
      gates: [
        { id: 'node --test ci/team-worker-dispatch-behavior.test.js', actor: 'worker' },
        { id: 'node --test root-test.js', actor: 'worker' },
        { id: 'verify:all', actor: 'coordinator' },
      ],
    });
    const dry = jsonResponse(cli([...managedArgs(testCase, assignment), '--dry-run', '--json'], testCase), 0, 'DRY_RUN_OK');
    assert.deepEqual(dry.gates, {
      worker: ['node --test ci/team-worker-dispatch-behavior.test.js', 'node --test root-test.js'],
      coordinator: ['verify:all'],
    });
    assertRefusedBeforeSpawn(testCase);
  });

  for (const gate of ['verify:all', 'verify:all --fast']) {
    check(`G5 coordinator "${gate}" + focused worker checks -> one C8 attempt, checked report, no coordinator gate run`, () => {
      const testCase = makeCase('gate coordinator');
      const assignment = writeAssignment(testCase, { schemaVersion: 1, gates: [...focused, { id: gate, actor: 'coordinator' }] });
      const result = jsonResponse(cli([...managedArgs(testCase, assignment), '--json'], testCase), 0, 'DONE');
      assert.deepEqual(result.gates, { worker: focused.map(item => item.id), coordinator: [gate] });
      assert.equal(fs.readFileSync(result.evidence.report, 'utf8'), 'Fixture completed the packet.\nSTATUS: DONE\n');
      assert.match(fs.readFileSync(result.evidence.reportWriterLog, 'utf8'), /valid \(STATUS: DONE\)/);
      assert.ok(result.evidence.readinessLog && result.evidence.runLog && result.evidence.rawOutput);
      const actualEvents = events(testCase);
      assert.equal(actualEvents.length, 2, 'one readiness and one execution; the coordinator gate is never run');
      assert.deepEqual(actualEvents.map(event => event.phase), ['readiness', 'execution']);
      for (const event of actualEvents) assert.notEqual(event.runner, 'npm');
    });
  }

  check('G6 managed --dry-run creates no files and spawns no child', () => {
    const testCase = makeCase('gate dry run');
    const assignment = writeAssignment(testCase, { schemaVersion: 1, gates: [...focused, { id: 'verify:all', actor: 'coordinator' }] });
    const response = jsonResponse(cli([...managedArgs(testCase, assignment), '--dry-run', '--json'], testCase), 0, 'DRY_RUN_OK');
    assert.deepEqual(response.gates, { worker: focused.map(item => item.id), coordinator: ['verify:all'] });
    assert.equal(response.evidence, undefined);
    assertRefusedBeforeSpawn(testCase);
  });

  check('G7 unmanaged invocation carries no gate fields', () => {
    const testCase = makeCase('gate unmanaged');
    const dry = jsonResponse(cli([...argsFor(testCase), '--dry-run', '--json'], testCase), 0, 'DRY_RUN_OK');
    assert.equal(dry.gates, undefined);
    assertRefusedBeforeSpawn(testCase);
  });

  // #466 D-scratch: managed C8 per-attempt TMPDIR + lifecycle (rows S1-S8).
  // In managed mode --scratch names the canonical external ROOT; each attempt gets attempt-* below it.
  function managedRoot(testCase) {
    fs.mkdirSync(testCase.scratch, { recursive: true });
    return testCase.scratch;
  }
  function attemptDirs(rootDir) {
    return fs.readdirSync(rootDir).filter(name => name.startsWith('attempt-'));
  }
  function managedAssignment(testCase) {
    return writeAssignment(testCase, { schemaVersion: 1, gates: [{ id: 'npm run test:consistency', actor: 'worker' }] });
  }
  function isInside(parent, child) {
    const parentReal = path.join(canonicalPath(path.dirname(parent)), path.basename(parent)); // parent may be removed already
    const rel = path.relative(parentReal, canonicalPath(child));
    return rel !== '' && !(rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel));
  }
  function runManaged(testCase, config = {}, runner = 'codex') {
    return cli([...managedArgs(testCase, managedAssignment(testCase), runner), '--json'], testCase, config);
  }

  check('E-0032 managed Codex ledger manifest and pages are retained with the DONE attempt', () => {
    const ledgerDir = writeLedgerFixture();
    const originalExec = fs.readFileSync(fixtureRunner);
    try {
      writeLedgerAwareCodexStub();
      const testCase = makeCase('managed codex ledger');
      managedRoot(testCase);
      const result = jsonResponse(runManaged(testCase), 0, 'DONE');
      const retainedManifest = result.evidence.ledgerManifest;
      assert.ok(retainedManifest.includes(`${path.sep}retained${path.sep}`));
      const manifest = JSON.parse(fs.readFileSync(retainedManifest, 'utf8'));
      const reconstructed = require(path.join(root, 'skills', 'workflow', 'harness-everything', 'scripts', 'dispatch-experience-load.js'))
        .reconstruct(path.dirname(retainedManifest));
      assert.deepEqual(reconstructed.get('E-0001-first.md'), fs.readFileSync(path.join(ledgerDir, 'E-0001-first.md')));
      const prompt = events(testCase)[1].args.at(-1);
      const stagedManifest = /^Index: (.+)$/m.exec(prompt)?.[1];
      assert.ok(stagedManifest.includes(`${path.sep}attempt-`));
      assert.equal(fs.existsSync(path.dirname(stagedManifest)), false, 'completed attempt scratch is removed after evidence retention');
      assert.ok(manifest.pages.length > 3);
    } finally {
      fs.rmSync(ledgerDir, { recursive: true, force: true });
      fs.writeFileSync(path.join(worktree, 'exec'), originalExec);
    }
  });

  check('E-0008 managed Codex dispatch delivers the tracked public ledger and detects an omitted record', () => {
    const { ledgerDir, expected } = copyTrackedLedgerFixture();
    const originalExec = fs.readFileSync(fixtureRunner);
    try {
      writeLedgerAwareCodexStub();
      const ledgerScript = path.join(root, 'skills', 'workflow', 'harness-everything', 'scripts', 'dispatch-experience-load.js');
      const full = makeCase('codex real ledger delivery');
      managedRoot(full);
      const ledgerRun = { testTimeoutMs: 30000, outerTimeoutMs: 60000 };
      const response = jsonResponse(runManaged(full, ledgerRun), 0, 'DONE');
      const retainedManifest = response.evidence.ledgerManifest;
      assert.ok(retainedManifest && retainedManifest.includes(`${path.sep}retained${path.sep}`), 'normal DONE retains the public-ledger manifest');
      assert.equal(fs.readFileSync(response.evidence.report, 'utf8'), 'Fixture completed the packet.\nSTATUS: DONE\n');
      const snapshot = path.dirname(retainedManifest);
      const manifest = JSON.parse(fs.readFileSync(retainedManifest, 'utf8'));
      const reconstructed = require(ledgerScript).reconstruct(snapshot);
      assertRealLedgerMatches(reconstructed, expected);

      const omitted = expected.find(file => /^E-[^/]+\.md$/.test(file.path));
      fs.rmSync(path.join(ledgerDir, omitted.path));
      const incomplete = makeCase('codex omitted real ledger record');
      managedRoot(incomplete);
      const incompleteResponse = jsonResponse(runManaged(incomplete, ledgerRun), 0, 'DONE');
      const incompleteSnapshot = path.dirname(incompleteResponse.evidence.ledgerManifest);
      const incompleteLedger = require(ledgerScript).reconstruct(incompleteSnapshot);
      assert.throws(
        () => assertRealLedgerMatches(incompleteLedger, expected),
        /real-corpus reconstructed inventory matches tracked input files/,
        'omitting a tracked real record fails the independent inventory assertion',
      );
      fs.writeFileSync(path.join(ledgerDir, omitted.path), omitted.bytes);
      assertRealLedgerMatches(reconstructed, expected);
      assert.ok(manifest.files.length === expected.length, 'retained manifest covers the dynamically enumerated public ledger');
    } finally {
      fs.rmSync(ledgerDir, { recursive: true, force: true });
      fs.writeFileSync(path.join(worktree, 'exec'), originalExec);
    }
  });

  check('S1 managed attempt -> unique attempt dir under external root; child TMPDIR is that dir', () => {
    const testCase = makeCase('scratch s1');
    const rootDir = managedRoot(testCase);
    const response = jsonResponse(runManaged(testCase), 0, 'DONE');
    const tmpdirs = events(testCase).map(event => event.tmpdir);
    assert.equal(tmpdirs.length, 2);
    assert.equal(tmpdirs[0], tmpdirs[1], 'readiness and execution share the attempt dir');
    assert.notEqual(path.resolve(tmpdirs[0]), path.resolve(rootDir), 'TMPDIR must not be the bare root');
    assert.equal(path.dirname(tmpdirs[0]), path.resolve(rootDir));
    assert.match(path.basename(tmpdirs[0]), /^attempt-/);
    assert.ok(response.evidence.report);
  });

  for (const [label, rootFor] of [
    ['git repo', () => path.join(worktree, 'managed-root')],
    ['linked worktree', () => path.join(linkedWorktree, 'managed-root')],
  ]) {
    check(`S2 managed root inside ${label} -> refused before child start; no directory`, () => {
      const testCase = makeCase('scratch s2');
      testCase.scratch = rootFor();
      const response = jsonResponse(runManaged(testCase), 11, 'UNSAFE_SCRATCH');
      assert.equal(response.phase, 'validation');
      assertNoRunner(testCase);
      assert.equal(fs.existsSync(testCase.scratch), false);
      assert.equal(fs.existsSync(testCase.report), false);
    });
  }

  check('S3 managed root symlink resolving into a repo -> refused before child start', () => {
    const testCase = makeCase('scratch s3');
    const link = path.join(fixtureRoot, `root link ${caseNumber}`);
    fs.symlinkSync(worktree, link, process.platform === 'win32' ? 'junction' : 'dir');
    testCase.scratch = path.join(link, 'managed-root');
    const response = jsonResponse(runManaged(testCase), 11, 'UNSAFE_SCRATCH');
    assert.equal(response.phase, 'validation');
    assertNoRunner(testCase);
    assert.equal(fs.existsSync(path.join(worktree, 'managed-root')), false);
    const direct = makeCase('scratch s3 link root');
    direct.scratch = link;
    jsonResponse(runManaged(direct), 11, 'UNSAFE_SCRATCH');
    assertNoRunner(direct);
  });

  // #466 F3: dangling symlink or unresolved symlink chain at root or ancestor refuses before any writes or slot creation.
  check('F3 dangling symlink and unresolved chain for --scratch and admission.dir -> refused in dry-run and normal dispatch', () => {
    const danglingIntoRepo = path.join(fixtureRoot, `f3-dangling-repo-${caseNumber}`);
    const danglingExternal = path.join(fixtureRoot, `f3-dangling-ext-${caseNumber}`);
    const chainHop2 = path.join(fixtureRoot, `f3-chain-hop2-${caseNumber}`);
    const chainHop1 = path.join(fixtureRoot, `f3-chain-hop1-${caseNumber}`);
    const linkType = process.platform === 'win32' ? 'junction' : 'dir';
    fs.symlinkSync(path.join(worktree, 'nonexistent-sub'), danglingIntoRepo, linkType);
    fs.symlinkSync(path.join(fixtureRoot, 'nonexistent-ext-target'), danglingExternal, linkType);
    fs.symlinkSync(path.join(worktree, 'nonexistent-chain-target'), chainHop2, linkType);
    fs.symlinkSync(chainHop2, chainHop1, linkType);

    const badRoots = [
      ['dangling-into-repo root', danglingIntoRepo],
      ['dangling-into-repo descendant', path.join(danglingIntoRepo, 'child')],
      ['dangling-external root', danglingExternal],
      ['dangling-external descendant', path.join(danglingExternal, 'child')],
      ['unresolved-chain root', chainHop1],
      ['unresolved-chain descendant', path.join(chainHop1, 'child')],
    ];

    for (const [label, badPath] of badRoots) {
      for (const dryRun of [true, false]) {
        // Scratch refusal: 11 UNSAFE_SCRATCH before admission slot, scratch, report, or child creation.
        const sc = makeCase(`f3 scratch ${label} ${dryRun ? 'dry' : 'live'}`);
        sc.scratch = badPath;
        const freshAdmissionDir = path.join(fixtureRoot, `f3-sc-adm-${caseNumber}`);
        const policy = writeAdmissionPolicy({
          schemaVersion: 1,
          dir: freshAdmissionDir,
          pools: { 'codex-f3': { cap: 1 } },
          routes: [{ runner: 'codex', model: 'fixture/codex-model', pool: 'codex-f3' }],
        });
        const scArgs = [...managedArgs(sc, managedAssignment(sc), 'codex', policy), ...(dryRun ? ['--dry-run'] : []), '--json'];
        const scRes = jsonResponse(cli(scArgs, sc), 11, 'UNSAFE_SCRATCH');
        assert.equal(scRes.phase, 'validation', `scratch ${label} dry=${dryRun}`);
        assertNoRunner(sc);
        assert.equal(fs.existsSync(sc.report), false);
        assert.equal(fs.existsSync(freshAdmissionDir), false, `scratch ${label} dry=${dryRun}: must not create admission dir`);

        // Admission dir refusal: 21 ADMISSION_POLICY_INVALID before slot, scratch, report, or child creation.
        const ac = makeCase(`f3 admission ${label} ${dryRun ? 'dry' : 'live'}`);
        const badPolicy = writeAdmissionPolicy({
          schemaVersion: 1,
          dir: badPath,
          pools: { 'codex-f3': { cap: 1 } },
          routes: [{ runner: 'codex', model: 'fixture/codex-model', pool: 'codex-f3' }],
        });
        const acArgs = [...managedArgs(ac, managedAssignment(ac), 'codex', badPolicy), ...(dryRun ? ['--dry-run'] : []), '--json'];
        const acRes = jsonResponse(cli(acArgs, ac), 21, 'ADMISSION_POLICY_INVALID');
        assert.equal(acRes.phase, 'admission', `admission ${label} dry=${dryRun}`);
        assertNoRunner(ac);
        assertNoScratchOrReport(ac);
      }
    }

    // Positive controls: safe external root and non-existing directory under a safe real parent.
    const safeParent = path.join(fixtureRoot, `f3-safe-parent-${caseNumber}`);
    fs.mkdirSync(safeParent, { recursive: true });
    const posCase = makeCase('f3 positive non-existing under safe parent');
    posCase.scratch = path.join(safeParent, 'new-scratch-child');
    const posAdmissionDir = path.join(safeParent, 'new-admission-child');
    const posPolicy = writeAdmissionPolicy({
      schemaVersion: 1,
      dir: posAdmissionDir,
      pools: { 'codex-f3': { cap: 1 } },
      routes: [{ runner: 'codex', model: 'fixture/codex-model', pool: 'codex-f3' }],
    });
    const posDry = jsonResponse(cli([...managedArgs(posCase, managedAssignment(posCase), 'codex', posPolicy), '--dry-run', '--json'], posCase), 0, 'DRY_RUN_OK');
    assert.deepEqual(posDry.admission, { pool: 'codex-f3', cap: 1 });
    assert.equal(fs.existsSync(posCase.scratch), false);
    assert.equal(fs.existsSync(posAdmissionDir), false);
    const posLive = jsonResponse(cli([...managedArgs(posCase, managedAssignment(posCase), 'codex', posPolicy), '--json'], posCase), 0, 'DONE');
    assert.deepEqual(posLive.admission, { pool: 'codex-f3', cap: 1, slot: 0 });
  });

  check('S4 two concurrent managed attempts on one root -> distinct attempt dirs', () => {
    const first = makeCase('scratch s4 a');
    const second = makeCase('scratch s4 b');
    second.scratch = first.scratch;
    const rootDir = managedRoot(first);
    const assignment = managedAssignment(first);
    const outputs = [first, second].map((testCase, index) => {
      const file = path.join(fixtureRoot, `s4 out ${caseNumber} ${index}.json`);
      const fd = fs.openSync(file, 'w');
      const child = spawn(process.execPath, [entry, ...managedArgs(testCase, assignment), '--json'], { cwd: root, env: cliEnv(testCase), stdio: ['ignore', fd, fd] });
      return { testCase, file, child, fd };
    });
    const deadline = Date.now() + 20000;
    const wait = new Int32Array(new SharedArrayBuffer(4));
    const done = item => { const text = fs.readFileSync(item.file, 'utf8'); return text.endsWith('\n') ? JSON.parse(text) : null; };
    while (outputs.some(item => !done(item)) && Date.now() < deadline) Atomics.wait(wait, 0, 0, 25);
    for (const item of outputs) { fs.closeSync(item.fd); item.child.kill('SIGKILL'); }
    for (const item of outputs) assert.equal(done(item)?.code, 'DONE', fs.readFileSync(item.file, 'utf8'));
    const dirs = outputs.flatMap(item => events(item.testCase).map(event => event.tmpdir));
    assert.equal(dirs.length, 4);
    assert.equal(new Set(dirs).size, 2, `attempts must not share a TMPDIR: ${dirs.join(', ')}`);
    for (const dir of dirs) assert.equal(path.dirname(dir), path.resolve(rootDir));
  });

  check('S5 checked DONE -> evidence retained at stable paths outside the run dir, then only its own dir removed', () => {
    const testCase = makeCase('scratch s5');
    const rootDir = managedRoot(testCase);
    const sibling = path.join(rootDir, 'attempt-someone-else');
    fs.mkdirSync(sibling);
    fs.writeFileSync(path.join(sibling, 'keep.txt'), 'another attempt\n');
    const response = jsonResponse(runManaged(testCase), 0, 'DONE');
    const attempt = events(testCase)[0].tmpdir;
    assert.equal(fs.existsSync(attempt), false, 'own attempt dir is removed');
    assert.equal(fs.readFileSync(path.join(sibling, 'keep.txt'), 'utf8'), 'another attempt\n', 'foreign attempt dir is untouched');
    assert.deepEqual(attemptDirs(rootDir), ['attempt-someone-else']);
    for (const key of ['readinessOutput', 'readinessLog', 'rawOutput', 'runLog', 'reportWriterLog', 'report']) {
      assert.ok(response.evidence[key], `evidence.${key} must be reported`);
      assert.ok(fs.existsSync(response.evidence[key]), `evidence.${key} must exist after cleanup`);
      assert.equal(isInside(attempt, response.evidence[key]), false, `evidence.${key} must be outside the removed dir`);
    }
    assert.match(fs.readFileSync(response.evidence.reportWriterLog, 'utf8'), /valid \(STATUS: DONE\)/);
    assert.match(fs.readFileSync(response.evidence.rawOutput, 'utf8'), /STATUS: DONE/);
    assert.equal(fs.readFileSync(response.evidence.report, 'utf8'), 'Fixture completed the packet.\nSTATUS: DONE\n');
  });

  for (const [label, config, exitCode, code, runner] of [
    ['BLOCKED report', { execution: 'blocked' }, 17, 'WORKER_BLOCKED', 'codex'],
    ['runner failure', { execution: 'exit-failure' }, 15, 'RUN_FAILED', 'codex'],
    ['invalid report', { execution: 'no-status' }, 16, 'REPORT_INVALID', 'codex'],
    ['readiness failure', { readiness: 'ready-failed' }, 12, 'NOT_READY', 'codex'],
    ['opencode BLOCKED report', { execution: 'blocked' }, 17, 'WORKER_BLOCKED', 'opencode'],
  ]) {
    check(`S6 ${label} -> attempt dir and evidence kept`, () => {
      const testCase = makeCase('scratch s6');
      const rootDir = managedRoot(testCase);
      const response = jsonResponse(runManaged(testCase, config, runner), exitCode, code);
      const dirs = attemptDirs(rootDir);
      assert.equal(dirs.length, 1, 'attempt dir is preserved');
      assert.ok(response.evidence.readinessLog, 'evidence reported');
      for (const value of Object.values(response.evidence)) assert.ok(fs.existsSync(value));
      assert.ok(isInside(path.join(rootDir, dirs[0]), response.evidence.readinessLog), 'evidence stays in the kept dir');
    });
  }

  check('S6 evidence-retention failure on a checked DONE -> attempt dir and evidence kept, nonzero exit', () => {
    const testCase = makeCase('scratch s6 retention');
    const rootDir = managedRoot(testCase);
    fs.writeFileSync(path.join(rootDir, 'retained'), 'a file blocks the retention directory\n');
    const response = jsonResponse(runManaged(testCase), 20, 'EVIDENCE_RETENTION_FAILED');
    assert.equal(response.phase, 'retention');
    const dirs = attemptDirs(rootDir);
    assert.equal(dirs.length, 1);
    assert.ok(isInside(path.join(rootDir, dirs[0]), response.evidence.runLog));
    assert.ok(isInside(path.join(rootDir, dirs[0]), response.evidence.rawOutput));
    assert.equal(fs.readFileSync(response.evidence.report, 'utf8'), 'Fixture completed the packet.\nSTATUS: DONE\n');
  });

  check('S7 managed --dry-run -> no root, no attempt dir, no child', () => {
    const testCase = makeCase('scratch s7');
    const response = jsonResponse(cli([...managedArgs(testCase, managedAssignment(testCase)), '--dry-run', '--json'], testCase), 0, 'DRY_RUN_OK');
    assert.equal(response.evidence, undefined);
    assertRefusedBeforeSpawn(testCase);
  });

  check('S8 unmanaged DONE is unchanged: TMPDIR is --scratch itself, evidence stays in it, nothing removed', () => {
    const testCase = makeCase('scratch s8');
    const response = jsonResponse(cli([...argsFor(testCase), '--json'], testCase), 0, 'DONE');
    for (const event of events(testCase)) assert.equal(event.tmpdir, testCase.scratch);
    assert.deepEqual(events(testCase).map(event => event.role), ['worker', 'worker'], 'both calls carry the role of a worker (#796)');
    assert.deepEqual(fs.readdirSync(testCase.scratch).filter(name => name.startsWith('attempt-') || name === 'retained'), []);
    for (const key of ['readinessLog', 'rawOutput', 'runLog', 'reportWriterLog']) assert.equal(path.dirname(response.evidence[key]), testCase.scratch);
    const failed = makeCase('scratch s8 failed');
    jsonResponse(cli([...argsFor(failed), '--json'], failed, { execution: 'blocked' }), 17, 'WORKER_BLOCKED');
    assert.equal(fs.existsSync(failed.scratch), true);
  });

  // #466 D-agy: managed C8 agy runner adapter (rows A1-A10).
  const agyWorkDir = path.join(worktree, '.w');
  fs.mkdirSync(agyWorkDir, { recursive: true });
  const agySettings = '{"permissions":{"allow":["command(*)","read_file(*)"]}}';
  function makeAgyCase(label) {
    caseNumber += 1;
    const reportRel = `.w/report-${caseNumber}-${label.replace(/[^A-Za-z0-9_-]+/g, '-')}.md`;
    return {
      scratch: path.join(fixtureRoot, `scratch ${caseNumber} ${label}`),
      report: path.join(worktree, reportRel),
      reportRel,
      packetRel: 'packet with spaces.md',
      log: path.join(fixtureRoot, `runner events ${caseNumber}.jsonl`),
    };
  }
  function agyArgsFor(testCase, model = 'gemini-4-neon-medium') {
    return [
      '--runner', 'agy',
      '--model', model,
      '--packet', testCase.packetRel,
      '--worktree', worktree,
      '--scratch', testCase.scratch,
      '--report', testCase.reportRel,
    ];
  }
  function assertAgyArgv(argv, model, prompt, timeoutSeconds, structured = false) {
    assert.deepEqual(argv, [
      '-p', prompt,
      '--model', model,
      '--mode', 'accept-edits',
      '--sandbox',
      '--settings', agySettings,
      '--print-timeout', `${timeoutSeconds}s`,
      ...(structured ? ['--output-format', 'json'] : []),
    ]);
  }
  function assertAgyEvent(event, testCase, phase, model = 'gemini-4-neon-medium') {
    assert.equal(event.runner, 'agy');
    assert.equal(event.phase, phase);
    assertSameCanonicalPath(event.cwd, worktree, 'agy child cwd must resolve to the selected clone');
    assert.equal(event.stdin, '');
    assert.equal(event.stdinIsCharacterDevice, true);
    const expectedPrompt = phase === 'readiness'
      ? 'Reply with the single word READY'
      : `Execute the packet at ${testCase.packetRel} and write the complete report to ${testCase.reportRel}. Use only paths relative to the current directory.\n${REPORT_CONTRACT}`;
    assertAgyArgv(event.args, model, expectedPrompt, phase === 'readiness' ? 120 : 2700, phase === 'execution');
    if (phase === 'execution') {
      assert.equal(expectedPrompt.includes(worktree), false, 'agy prompt must use cwd-relative paths');
    }
  }

  check('A1 agy DONE -> pinned headless argv, cwd = clone, stdin closed, cwd-relative paths, sandbox requested', () => {
    const testCase = makeAgyCase('agy a1');
    const args = agyArgsFor(testCase, 'gemini-4-neon-medium');
    const dryRun = jsonResponse(cli([...args, '--dry-run', '--json'], testCase), 0, 'DRY_RUN_OK');
    assert.equal(dryRun.runner, 'agy');
    assert.equal(dryRun.model, 'gemini-4-neon-medium');
    assert.equal(dryRun.sandbox, 'requested');
    assertSameCanonicalPath(dryRun.cwd, worktree);
    assert.equal(dryRun.argv[0], 'agy');
    const expectedPrompt = `Execute the packet at ${testCase.packetRel} and write the complete report to ${testCase.reportRel}. Use only paths relative to the current directory.\n${REPORT_CONTRACT}`;
    assertAgyArgv(dryRun.argv.slice(1), 'gemini-4-neon-medium', expectedPrompt, 2700, true);
    assertNoRunner(testCase);
    assertNoScratchOrReport(testCase);

    const assignment = managedAssignment(testCase);
    const response = jsonResponse(cli([...args, '--assignment', assignment, '--admission-policy', defaultAdmissionPolicy, '--json'], testCase, { readiness: 'ready-host-label' }), 0, 'DONE');
    assert.equal(response.runner, 'agy');
    assert.equal(response.model, 'gemini-4-neon-medium');
    assert.equal(response.sandbox, 'requested');
    assert.deepEqual(response.usage, { totalTokens: 12 });
    assert.equal(fs.readFileSync(response.evidence.report, 'utf8'), 'Fixture completed the packet.\nSTATUS: DONE\n');
    const actualEvents = events(testCase);
    assert.equal(actualEvents.length, 2, 'one readiness and one execution');
    assertAgyEvent(actualEvents[0], testCase, 'readiness', 'gemini-4-neon-medium');
    assertAgyEvent(actualEvents[1], testCase, 'execution', 'gemini-4-neon-medium');
    assert.deepEqual(dryRun.argv, ['agy', ...actualEvents[1].args]);
    assert.ok(fs.existsSync(response.evidence.runLog));
    assert.ok(fs.existsSync(response.evidence.readinessLog));
  });

  check('A1 agy rejects packet or report outside worktree (cwd-relative worker path guard)', () => {
    const testCase = makeAgyCase('agy outside report');
    const outsideReport = path.join(reports, `agy-outside-${caseNumber}.md`);
    const args = agyArgsFor(testCase);
    args[args.indexOf('--report') + 1] = outsideReport;
    const response = jsonResponse(cli([...args, '--json'], testCase), 10, 'INVALID_INPUT');
    assert.equal(response.phase, 'input');
    assert.match(response.message, /must be inside --worktree for agy/);
    assertNoRunner(testCase);
  });

  check('A2 agy valid BLOCKED report -> WORKER_BLOCKED with reason and kept evidence', () => {
    const testCase = makeAgyCase('agy a2');
    const assignment = managedAssignment(testCase);
    const response = jsonResponse(cli([...agyArgsFor(testCase), '--assignment', assignment, '--admission-policy', defaultAdmissionPolicy, '--json'], testCase, { execution: 'blocked' }), 17, 'WORKER_BLOCKED');
    assert.equal(response.runner, 'agy');
    assert.equal(response.sandbox, 'requested');
    assert.match(response.message, /missing evidence/);
    assert.match(fs.readFileSync(testCase.report, 'utf8'), /STATUS: BLOCKED: missing evidence/);
    assert.ok(fs.existsSync(response.evidence.runLog));
  });

  check('A3 agy exit 0 without report (permission-denied log line) -> REPORT_INVALID, log retained', () => {
    const testCase = makeAgyCase('agy a3');
    const response = jsonResponse(cli([...agyArgsFor(testCase), '--json'], testCase, { execution: 'permission-denied' }), 16, 'REPORT_INVALID');
    assert.equal(events(testCase).length, 2);
    assert.equal(fs.existsSync(testCase.report), false);
    assert.ok(response.evidence.runLog && fs.existsSync(response.evidence.runLog));
    assert.match(fs.readFileSync(response.evidence.runLog, 'utf8'), /jetski: no output produced/);
  });

  check('A4 agy stale/pre-existing report -> delivery failure (pre-existing and created-during-readiness)', () => {
    const pre = makeAgyCase('agy a4 pre');
    fs.writeFileSync(pre.report, 'Old report.\nSTATUS: DONE\n');
    jsonResponse(cli([...agyArgsFor(pre), '--json'], pre), 10, 'INVALID_INPUT');
    assertNoRunner(pre);

    const during = makeAgyCase('agy a4 readiness');
    jsonResponse(cli([...agyArgsFor(during), '--json'], during, { readiness: 'create-stale-report' }), 16, 'REPORT_INVALID');
    const actualEvents = events(during);
    assert.equal(actualEvents.length, 1, 'stale report during readiness must block execution');
    assert.equal(actualEvents[0].phase, 'readiness');
  });

  // I544: the retired single-line `429 RESOURCE_EXHAUSTED … Resets in …` positive is replaced by the
  // captured diagnostic pair. Live-backed stderr, fixture exit status; see agy-quota-PROVENANCE.md.
  check('A5 agy captured Third-party pair -> RUNNER_QUOTA at managed readiness with retained evidence', () => {
    const ready = makeAgyCase('agy a5 third-party readiness');
    const rq = jsonResponse(cli(
      [...agyArgsFor(ready), '--assignment', managedAssignment(ready), '--admission-policy', defaultAdmissionPolicy, '--json'],
      ready,
      { readiness: 'agy-quota-pair', extraEnv: { DISPATCH_FIXTURE_STDERR: thirdPartyPair } },
    ), 13, 'RUNNER_QUOTA');
    assert.equal(rq.phase, 'readiness');
    assert.equal(events(ready).length, 1, 'readiness quota starts no execution');
    assert.equal(rq.evidence.runLog, undefined);
    const readyLog = fs.readFileSync(rq.evidence.readinessLog, 'utf8');
    assert.ok(readyLog.includes('[stderr]'));
    assert.ok(readyLog.includes('error: Third-party quota reached.'));
    assert.ok(readyLog.includes('"status":"RESOURCE_EXHAUSTED"'));
    assert.ok(readyLog.includes('"error_code":429'));
    assert.equal(fs.existsSync(path.join(defaultAdmissionDir, 'agy-shared', 'slot-0.json')), false, 'slot released after readiness quota');
  });

  check('A5 agy captured Individual pair -> RUNNER_QUOTA at managed execution with retained evidence', () => {
    const exec = makeAgyCase('agy a5 individual execution');
    managedRoot(exec);
    const eq = jsonResponse(cli(
      [...agyArgsFor(exec), '--assignment', managedAssignment(exec), '--admission-policy', defaultAdmissionPolicy, '--json'],
      exec,
      { execution: 'agy-quota-pair', extraEnv: { DISPATCH_FIXTURE_STDERR: execIndividualPair } },
    ), 13, 'RUNNER_QUOTA');
    assert.equal(eq.phase, 'execution');
    assert.equal(events(exec).length, 2, 'one readiness and one execution; no retry');
    const attempt = events(exec)[0].tmpdir;
    assert.ok(fs.existsSync(attempt), 'attempt dir and evidence kept on quota failure');
    assert.ok(isInside(attempt, eq.evidence.runLog));
    const runLog = fs.readFileSync(eq.evidence.runLog, 'utf8');
    assert.ok(runLog.includes('[stderr]'));
    assert.ok(runLog.includes('error: Individual quota reached.'));
    assert.ok(runLog.includes('"status":"RESOURCE_EXHAUSTED"'));
    assert.equal(fs.existsSync(exec.report), false, 'quota execution created no fresh report');
    assert.equal(fs.existsSync(path.join(defaultAdmissionDir, 'agy-shared', 'slot-0.json')), false, 'slot released after execution quota');
  });

  check('A5 agy truncated Individual pair -> RUNNER_QUOTA at managed execution with retained evidence', () => {
    const exec = makeAgyCase('agy a5 truncated individual execution');
    managedRoot(exec);
    const result = jsonResponse(cli(
      [...agyArgsFor(exec), '--assignment', managedAssignment(exec), '--admission-policy', defaultAdmissionPolicy, '--json'],
      exec,
      { execution: 'agy-quota-pair', extraEnv: { DISPATCH_FIXTURE_STDERR: truncatedIndividualPair } },
    ), 13, 'RUNNER_QUOTA');
    assert.equal(result.phase, 'execution');
    assert.equal(events(exec).length, 2, 'readiness and one execution; no retry');
    const attempt = events(exec)[0].tmpdir;
    assert.ok(fs.existsSync(attempt), 'attempt dir retained after quota failure');
    assert.ok(isInside(attempt, result.evidence.runLog));
    const runLog = fs.readFileSync(result.evidence.runLog, 'utf8');
    assert.ok(runLog.includes(`[stderr]\n${truncatedIndividualErrorLine}\n${truncatedIndividualJsonLine}`), 'retained stderr preserves the suffixed pair');
    assert.equal(fs.existsSync(exec.report), false, 'quota execution created no fresh report');
    assert.equal(fs.existsSync(path.join(defaultAdmissionDir, 'agy-shared', 'slot-0.json')), false, 'slot released after execution quota');
  });

  check('A5 agy truncated Individual pair with wrong exit -> RUN_FAILED at managed execution', () => {
    const exec = makeAgyCase('agy a5 truncated individual wrong exit');
    managedRoot(exec);
    const result = jsonResponse(cli(
      [...agyArgsFor(exec), '--assignment', managedAssignment(exec), '--admission-policy', defaultAdmissionPolicy, '--json'],
      exec,
      { execution: 'agy-quota-pair-exit1', extraEnv: { DISPATCH_FIXTURE_STDERR: truncatedIndividualPair } },
    ), 15, 'RUN_FAILED');
    assert.equal(result.phase, 'execution');
    assert.equal(events(exec).length, 2, 'wrong child exit does not retry');
    assert.equal(fs.existsSync(exec.report), false, 'failed execution created no fresh report');
    assert.equal(fs.existsSync(path.join(defaultAdmissionDir, 'agy-shared', 'slot-0.json')), false, 'slot released after wrong-exit failure');
  });

  // I544 (2026-12-06 live run, agy 1.5.25, Third-party pool): a direct call that ran out of quota
  // mid-run exited 3 with progress on stdout, no report, and exactly this suffixed pair on stderr.
  // The stderr pair and exit status are live-backed; the stdout text is a stand-in (see PROVENANCE).
  const liveProgressStdout = 'Reading the design packet...\nWriting the design file...\n';
  check('A5 agy live Third-party truncated pair, exit 3 -> RUNNER_QUOTA at direct and managed execution', () => {
    const direct = makeAgyCase('agy a5 live third-party truncated direct');
    const dr = jsonResponse(cli([...agyArgsFor(direct), '--json'], direct, {
      execution: 'agy-quota-pair',
      extraEnv: { DISPATCH_FIXTURE_STDERR: liveTruncatedThirdPartyPair, DISPATCH_FIXTURE_STDOUT: liveProgressStdout },
    }), 13, 'RUNNER_QUOTA');
    assert.equal(dr.phase, 'execution');
    assert.equal(fs.existsSync(direct.report), false, 'quota execution created no fresh report');

    const managed = makeAgyCase('agy a5 live third-party truncated managed');
    managedRoot(managed);
    const mr = jsonResponse(cli(
      [...agyArgsFor(managed), '--assignment', managedAssignment(managed), '--admission-policy', defaultAdmissionPolicy, '--json'],
      managed,
      { execution: 'agy-quota-pair', extraEnv: { DISPATCH_FIXTURE_STDERR: liveTruncatedThirdPartyPair, DISPATCH_FIXTURE_STDOUT: liveProgressStdout } },
    ), 13, 'RUNNER_QUOTA');
    assert.equal(mr.phase, 'execution');
    assert.equal(events(managed).length, 2, 'readiness and one execution; no retry');
    const runLog = fs.readFileSync(mr.evidence.runLog, 'utf8');
    const [liveErrorLine, liveJsonLine] = liveTruncatedThirdPartyPair.trimEnd().split(/\r?\n/);
    assert.ok(runLog.includes(`${liveErrorLine}\n${liveJsonLine}`), 'retained stderr preserves the live suffixed pair');
    assert.equal(fs.existsSync(path.join(defaultAdmissionDir, 'agy-shared', 'slot-0.json')), false, 'slot released after execution quota');
  });

  // I544 stated limit: the 2026-11-26 agy 1.5.18 report of the same pair with exit 0 has not been
  // reproduced. An exit-0 run without a report stays REPORT_INVALID, not RUNNER_QUOTA.
  check('A5 agy live Third-party truncated pair with exit 0 -> REPORT_INVALID at direct execution', () => {
    const tc = makeAgyCase('agy a5 live third-party truncated exit0');
    const res = jsonResponse(cli([...agyArgsFor(tc), '--json'], tc, {
      execution: 'agy-quota-pair-exit0',
      extraEnv: { DISPATCH_FIXTURE_STDERR: liveTruncatedThirdPartyPair, DISPATCH_FIXTURE_STDOUT: liveProgressStdout },
    }), 16, 'REPORT_INVALID');
    assert.equal(res.phase, 'report', 'the run is judged by its missing report, not as a quota stop');
  });

  check('A5 agy direct Individual exit-3 pair -> RUNNER_QUOTA at both phases', () => {
    // Direct Individual exit 3 (live-backed status) is classified at both phases too.
    const directReady = makeAgyCase('agy a5 direct individual readiness');
    const dr = jsonResponse(cli([...agyArgsFor(directReady), '--json'], directReady, {
      readiness: 'agy-quota-pair', extraEnv: { DISPATCH_FIXTURE_STDERR: individualPair },
    }), 13, 'RUNNER_QUOTA');
    assert.equal(dr.phase, 'readiness');
    assert.equal(events(directReady).length, 1);
    const directExec = makeAgyCase('agy a5 direct individual execution');
    const de = jsonResponse(cli([...agyArgsFor(directExec), '--json'], directExec, {
      execution: 'agy-quota-pair', extraEnv: { DISPATCH_FIXTURE_STDERR: individualPair },
    }), 13, 'RUNNER_QUOTA');
    assert.equal(de.phase, 'execution');
    assert.equal(events(directExec).length, 2);
  });

  check('A5 agy ambiguous, malformed, partial or unsupported diagnostics keep 12/15', () => {
    const pair = (errorLine, jsonLine) => `${errorLine}\n${jsonLine}\n`;
    const businessError = individualErrorLine.replace('Individual quota reached', 'Business quota reached');
    const controls = [
      ['unsupported pool', pair(businessError, individualJsonLine.replace('Individual quota reached', 'Business quota reached'))],
      ['contradictory pools', pair(individualErrorLine, individualJsonLine.replace('Individual quota reached', 'Third-party quota reached'))],
      ['duplicate error line', `${individualErrorLine}\n${individualErrorLine}\n${individualJsonLine}\n`],
      ['duplicate envelope', `${individualErrorLine}\n${individualJsonLine}\n${individualJsonLine}\n`],
      ['duplicate malformed envelope', `${individualErrorLine}\nAGY_ERROR: not-json\n${individualJsonLine}\n`],
      ['malformed JSON', `${individualErrorLine}\nAGY_ERROR: {"status":"RESOURCE_EXHAUSTED"\n`],
      ['string error_code', pair(individualErrorLine, individualJsonLine.replace('"error_code":429', '"error_code":"429"'))],
      ['wrong status', pair(individualErrorLine, individualJsonLine.replace('"status":"RESOURCE_EXHAUSTED"', '"status":"QUOTA_EXCEEDED"'))],
      ['generic 429', pair('429 Too Many Requests', individualJsonLine)],
      ['quoted 429', pair('Quoted text: 429 RESOURCE_EXHAUSTED: Quota exceeded. Resets in 2h 15m.', individualJsonLine)],
      ['quoted truncation suffix', pair(`Quoted text: ${truncatedIndividualErrorLine}`, truncatedIndividualJsonLine)],
      ['truncation suffix on unrelated line', pair('Unrelated warning: (response may be truncated)', truncatedIndividualJsonLine)],
      ['arbitrary text between reset and suffix', pair(truncatedIndividualErrorLine.replace('Resets in 90h2m2s. (response may be truncated)', 'Resets in 90h2m2s. extra. (response may be truncated)'), truncatedIndividualJsonLine)],
      ['arbitrary text after suffix', pair(`${truncatedIndividualErrorLine} extra text`, truncatedIndividualJsonLine)],
      ['mixed suffixed and unsuffixed duplicate lines', `${truncatedIndividualErrorLine}\n${individualErrorLine}\n${truncatedIndividualJsonLine}\n`],
      ['retired single line', retiredAgyQuotaLine],
      ['partial error line', `${individualErrorLine}\n`],
      ['partial envelope', `${individualJsonLine}\n`],
      ['wrong stream', individualJsonLine + '\n'],
    ];
    for (const [label, stderr] of controls) {
      const readyTc = makeAgyCase(`agy a5 refusal ready ${label}`);
      const readyRes = jsonResponse(cli([...agyArgsFor(readyTc), '--json'], readyTc, {
        readiness: 'agy-quota-pair',
        extraEnv: {
          DISPATCH_FIXTURE_STDERR: stderr,
          ...(label === 'wrong stream' ? { DISPATCH_FIXTURE_STDOUT: `${individualErrorLine}\n` } : {}),
        },
      }), 12, 'NOT_READY');
      assert.equal(readyRes.phase, 'readiness', label);
      assert.equal(events(readyTc).length, 1, label);

      const execTc = makeAgyCase(`agy a5 refusal exec ${label}`);
      const execRes = jsonResponse(cli([...agyArgsFor(execTc), '--json'], execTc, {
        execution: 'agy-quota-pair',
        extraEnv: {
          DISPATCH_FIXTURE_STDERR: stderr,
          ...(label === 'wrong stream' ? { DISPATCH_FIXTURE_STDOUT: `${individualErrorLine}\n` } : {}),
        },
      }), 15, 'RUN_FAILED');
      assert.equal(execRes.phase, 'execution', label);
      assert.equal(events(execTc).length, 2, label);
    }

    for (const [label, scenario, exitCode, code] of [
      ['unsupported exit 1', 'agy-quota-pair-exit1', 12, 'NOT_READY'],
      // Windows has no POSIX signals (E-0028): a self-SIGTERM is exit 1 with signal null there.
      ...(process.platform === 'win32' ? [] : [['signalled child', 'agy-quota-pair-signal', 12, 'NOT_READY']]),
    ]) {
      const tc = makeAgyCase(`agy a5 ${label}`);
      const res = jsonResponse(cli([...agyArgsFor(tc), '--json'], tc, {
        readiness: scenario, extraEnv: { DISPATCH_FIXTURE_STDERR: thirdPartyPair },
      }), exitCode, code);
      assert.equal(res.phase, 'readiness', label);
      assert.equal(events(tc).length, 1, label);
    }

    for (const scenario of ['agy-exit3-generic', 'agy-exit3-bare-429', 'agy-exit3-no-reset', 'agy-exit3-quoted', 'agy-exit3-stdout', 'agy-exit1-quota']) {
      const tc = makeAgyCase(`agy a5 ready ${scenario}`);
      const res = jsonResponse(cli([...agyArgsFor(tc), '--json'], tc, { readiness: scenario }), 12, 'NOT_READY');
      assert.equal(res.phase, 'readiness');
      assert.equal(events(tc).length, 1);
    }

    for (const scenario of ['agy-exit3-generic', 'agy-exit3-no-reset', 'agy-exit3-with-report', 'agy-exit1-quota']) {
      const tc = makeAgyCase(`agy a5 exec ${scenario}`);
      const res = jsonResponse(cli([...agyArgsFor(tc), '--json'], tc, { execution: scenario }), 15, 'RUN_FAILED');
      assert.equal(res.phase, 'execution');
      assert.equal(events(tc).length, 2);
    }
  });

  check('A6 agy readiness failure -> NOT_READY, no execution started', () => {
    for (const scenario of ['no-ready', 'ready-failed']) {
      const tc = makeAgyCase(`agy a6 ${scenario}`);
      const res = jsonResponse(cli([...agyArgsFor(tc), '--json'], tc, { readiness: scenario }), 12, 'NOT_READY');
      assert.equal(res.phase, 'readiness');
      assert.equal(events(tc).length, 1, 'no execution after readiness failure');
      assert.ok(res.evidence.readinessLog && fs.existsSync(res.evidence.readinessLog));
      assert.equal(res.evidence.runLog, undefined);
    }
    const missing = makeAgyCase('agy a6 missing bin');
    const res = jsonResponse(cli([...agyArgsFor(missing), '--json'], missing, { path: openCodeOnlyBin }), 12, 'NOT_READY');
    assert.equal(res.phase, 'readiness');
    assertNoRunner(missing);
  });

  check('A7 agy child exceeds bound -> killed, RUN_TIMEOUT, evidence retained', () => {
    const testCase = makeAgyCase('agy a7');
    const response = jsonResponse(cli([...agyArgsFor(testCase), '--json'], testCase, {
      execution: 'timeout', testTimeoutMs: 3000, outerTimeoutMs: 15000,
    }), 15, 'RUN_TIMEOUT');
    const actualEvents = events(testCase);
    assert.equal(actualEvents.length, 2);
    assertProcessExited(actualEvents[1].pid);
    assert.ok(response.evidence.runLog && fs.existsSync(response.evidence.runLog));
    assert.ok(response.evidence.readinessLog && fs.existsSync(response.evidence.readinessLog));
  });

  check('A8 agy --effort is refused before spawn or writes', () => {
    const testCase = makeAgyCase('agy a8');
    const response = jsonResponse(cli([...agyArgsFor(testCase), '--effort', 'medium', '--json'], testCase), 10, 'INVALID_INPUT');
    assert.equal(response.phase, 'input');
    assert.match(response.message, /--effort is only supported for codex/);
    assertNoRunner(testCase);
    assertNoScratchOrReport(testCase);
  });

  check('A9 managed agy + worker verify:all -> GATE_REFUSED (conservative sandboxed profile); coordinator verify:all accepted', () => {
    for (const gate of ['verify:all', 'verify:all --fast']) {
      const testCase = makeAgyCase(`agy a9 ${gate}`);
      const assignment = writeAssignment(testCase, { schemaVersion: 1, gates: [...focused, { id: gate, actor: 'worker' }] });
      const res = jsonResponse(cli([...agyArgsFor(testCase), '--assignment', assignment, '--admission-policy', defaultAdmissionPolicy, '--json'], testCase), 18, 'GATE_REFUSED');
      assert.equal(res.phase, 'gate');
      assert.ok(res.message.includes(gate));
      assertRefusedBeforeSpawn(testCase);
      const dry = jsonResponse(cli([...agyArgsFor(testCase), '--assignment', assignment, '--admission-policy', defaultAdmissionPolicy, '--dry-run', '--json'], testCase), 18, 'GATE_REFUSED');
      assert.equal(dry.phase, 'gate');
      assertRefusedBeforeSpawn(testCase);
    }
    const okCase = makeAgyCase('agy a9 coord');
    const okAssignment = writeAssignment(okCase, { schemaVersion: 1, gates: [...focused, { id: 'verify:all', actor: 'coordinator' }] });
    const ok = jsonResponse(cli([...agyArgsFor(okCase), '--assignment', okAssignment, '--admission-policy', defaultAdmissionPolicy, '--json'], okCase), 0, 'DONE');
    assert.deepEqual(ok.gates, { worker: focused.map(item => item.id), coordinator: ['verify:all'] });
  });

  // #466 D-admission: managed C8 per-pool reservation cap (rows R1-R10).
  function writeAdmissionPolicy(value, raw) {
    const file = path.join(fixtureRoot, `admission-policy-${caseNumber}-${Math.random().toString(16).slice(2, 8)}.json`);
    fs.writeFileSync(file, raw !== undefined ? raw : JSON.stringify(value));
    return file;
  }
  function poolSlotFiles(admissionDir, pool) {
    const dir = path.join(admissionDir, pool);
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter(name => /^slot-\d+\.json$/.test(name)).sort();
  }
  function deadPid() {
    const exited = spawnSync(process.execPath, ['-e', 'process.exit(0)'], { encoding: 'utf8' });
    assert.ok(Number.isSafeInteger(exited.pid) && exited.pid > 0);
    assertProcessExited(exited.pid);
    return exited.pid;
  }

  check('R1 managed attempt reserves 1 slot before readiness (with holder+child pid) and releases after DONE', () => {
    const testCase = makeCase('admission r1');
    const admissionDir = path.join(fixtureRoot, `admission-r1-${caseNumber}`);
    const policy = writeAdmissionPolicy({
      schemaVersion: 1,
      dir: admissionDir,
      pools: { 'opencode-pilot-key': { cap: 2 } },
      routes: [{ runner: 'opencode', model: 'fixture/opencode-model', pool: 'opencode-pilot-key' }],
    });
    const assignment = managedAssignment(testCase);
    const snapshotFile = path.join(fixtureRoot, `r1-snapshot-${caseNumber}.json`);
    const response = jsonResponse(cli(
      [...managedArgs(testCase, assignment, 'opencode', policy), '--json'],
      testCase,
      { admissionHook: { snapshotDir: path.join(admissionDir, 'opencode-pilot-key'), snapshotFile } },
    ), 0, 'DONE');
    assert.deepEqual(response.admission, { pool: 'opencode-pilot-key', cap: 2, slot: 0 });
    assert.ok(fs.existsSync(snapshotFile), 'readiness child must observe the reserved slot');
    const snap = JSON.parse(fs.readFileSync(snapshotFile, 'utf8'));
    assert.equal(snap.slots.length, 1, 'exactly 1 slot reserved during readiness');
    assert.equal(snap.slots[0].name, 'slot-0.json');
    const slotMeta = JSON.parse(snap.slots[0].content);
    assert.equal(slotMeta.pool, 'opencode-pilot-key');
    assert.equal(slotMeta.slot, 0);
    assert.ok(Number.isSafeInteger(slotMeta.holderPid) && slotMeta.holderPid > 0);
    assert.equal(slotMeta.childPid, snap.childPid, 'slot records live childPid during readiness');
    assert.ok(typeof slotMeta.startedAt === 'string' && slotMeta.startedAt.length > 0);
    assert.deepEqual(poolSlotFiles(admissionDir, 'opencode-pilot-key'), [], 'slot released after child ends');
  });

  check('R2 missing or invalid admission policy or unknown runner+model pool -> refused before spawn', () => {
    const missingFlag = makeCase('admission r2 missing flag');
    const rMissingFlag = jsonResponse(cli([...managedArgs(missingFlag, managedAssignment(missingFlag), 'codex', null), '--json'], missingFlag), 21, 'ADMISSION_POLICY_INVALID');
    assert.equal(rMissingFlag.phase, 'admission');
    assertRefusedBeforeSpawn(missingFlag);

    const missingFile = makeCase('admission r2 missing file');
    const rMissingFile = jsonResponse(cli([...managedArgs(missingFile, managedAssignment(missingFile), 'codex', path.join(fixtureRoot, 'no-policy.json')), '--json'], missingFile), 21, 'ADMISSION_POLICY_INVALID');
    assert.equal(rMissingFile.phase, 'admission');
    assertRefusedBeforeSpawn(missingFile);

    const extDir = path.join(fixtureRoot, `admission-r2-valid-${caseNumber}`);
    const linkToRepo = path.join(fixtureRoot, `admission-r2-link-${caseNumber}`);
    fs.symlinkSync(worktree, linkToRepo, process.platform === 'win32' ? 'junction' : 'dir');
    const badPolicies = [
      ['not json', undefined, '{bad'],
      ['wrong schemaVersion', { schemaVersion: 2, dir: extDir, pools: { p: { cap: 1 } }, routes: [] }, undefined],
      ['unknown top-level key', { schemaVersion: 1, dir: extDir, pools: { p: { cap: 1 } }, routes: [], extra: 1 }, undefined],
      ['relative dir', { schemaVersion: 1, dir: 'relative/admission', pools: { p: { cap: 1 } }, routes: [{ runner: 'codex', model: 'fixture/codex-model', pool: 'p' }] }, undefined],
      ['dir inside git repo', { schemaVersion: 1, dir: path.join(worktree, 'admission'), pools: { p: { cap: 1 } }, routes: [{ runner: 'codex', model: 'fixture/codex-model', pool: 'p' }] }, undefined],
      ['dir inside linked worktree', { schemaVersion: 1, dir: path.join(linkedWorktree, 'admission'), pools: { p: { cap: 1 } }, routes: [{ runner: 'codex', model: 'fixture/codex-model', pool: 'p' }] }, undefined],
      ['dir symlink into repo', { schemaVersion: 1, dir: path.join(linkToRepo, 'admission'), pools: { p: { cap: 1 } }, routes: [{ runner: 'codex', model: 'fixture/codex-model', pool: 'p' }] }, undefined],
      ['cap zero', { schemaVersion: 1, dir: extDir, pools: { p: { cap: 0 } }, routes: [{ runner: 'codex', model: 'fixture/codex-model', pool: 'p' }] }, undefined],
      ['invalid pool id', { schemaVersion: 1, dir: extDir, pools: { '../escape': { cap: 1 } }, routes: [{ runner: 'codex', model: 'fixture/codex-model', pool: '../escape' }] }, undefined],
      ['route to unknown pool', { schemaVersion: 1, dir: extDir, pools: { p: { cap: 1 } }, routes: [{ runner: 'codex', model: 'fixture/codex-model', pool: 'missing-pool' }] }, undefined],
      ['duplicate route', { schemaVersion: 1, dir: extDir, pools: { p: { cap: 1 } }, routes: [{ runner: 'codex', model: 'fixture/codex-model', pool: 'p' }, { runner: 'codex', model: 'fixture/codex-model', pool: 'p' }] }, undefined],
      ['unmapped runner+model', { schemaVersion: 1, dir: extDir, pools: { p: { cap: 2 } }, routes: [{ runner: 'opencode', model: 'fixture/opencode-model', pool: 'p' }] }, undefined],
    ];
    for (const [label, value, raw] of badPolicies) {
      const tc = makeCase(`admission r2 ${label}`);
      const policy = writeAdmissionPolicy(value, raw);
      const res = jsonResponse(cli([...managedArgs(tc, managedAssignment(tc), 'codex', policy), '--json'], tc), 21, 'ADMISSION_POLICY_INVALID');
      assert.equal(res.phase, 'admission', label);
      assertRefusedBeforeSpawn(tc);
    }

    const overlapCase = makeCase('admission r2 scratch overlap');
    const overlapPolicy = writeAdmissionPolicy({
      schemaVersion: 1,
      dir: path.join(overlapCase.scratch, 'admission'),
      pools: { p: { cap: 2 } },
      routes: [{ runner: 'codex', model: 'fixture/codex-model', pool: 'p' }],
    });
    const rOverlap = jsonResponse(cli([...managedArgs(overlapCase, managedAssignment(overlapCase), 'codex', overlapPolicy), '--json'], overlapCase), 21, 'ADMISSION_POLICY_INVALID');
    assert.equal(rOverlap.phase, 'admission');
    assertRefusedBeforeSpawn(overlapCase);

    const unmanagedWithPolicy = makeCase('admission r2 unmanaged flag');
    const rUnmanaged = jsonResponse(cli([...argsFor(unmanagedWithPolicy), '--admission-policy', defaultAdmissionPolicy, '--json'], unmanagedWithPolicy), 10, 'INVALID_INPUT');
    assert.equal(rUnmanaged.phase, 'input');
    assertRefusedBeforeSpawn(unmanagedWithPolicy);
  });

  check('R3 & R4 3 real concurrent processes on cap-2 pool (different model aliases & scratch roots) admit at most 2; excess refused before spawn; independent pool B remains eligible', () => {
    const admissionDir = path.join(fixtureRoot, `admission-r3-${caseNumber}`);
    const policy = writeAdmissionPolicy({
      schemaVersion: 1,
      dir: admissionDir,
      pools: {
        'opencode-pilot-key': { cap: 2 },
        'agy-shared-pool': { cap: 1 },
      },
      routes: [
        { runner: 'opencode', model: 'fixture/opencode-alias-a', pool: 'opencode-pilot-key' },
        { runner: 'opencode', model: 'fixture/opencode-alias-b', pool: 'opencode-pilot-key' },
        { runner: 'opencode', model: 'fixture/opencode-alias-c', pool: 'opencode-pilot-key' },
        { runner: 'agy', model: 'gemini-4-neon-medium', pool: 'agy-shared-pool' },
      ],
    });
    const gateFile = path.join(fixtureRoot, `r3-gate-${caseNumber}`);
    const aliases = ['fixture/opencode-alias-a', 'fixture/opencode-alias-b', 'fixture/opencode-alias-c'];
    const runs = aliases.map((model, idx) => {
      const tc = makeCase(`admission r3 ${idx}`);
      const assignment = managedAssignment(tc);
      const outFile = path.join(fixtureRoot, `r3-out-${caseNumber}-${idx}.json`);
      const enteredFile = path.join(fixtureRoot, `r3-entered-${caseNumber}-${idx}`);
      const fd = fs.openSync(outFile, 'w');
      const args = [...argsFor(tc, 'opencode', model), '--assignment', assignment, '--admission-policy', policy, '--json'];
      const child = spawn(process.execPath, [entry, ...args], {
        cwd: root,
        env: cliEnv(tc, { admissionHook: { enteredFile, gateFile } }),
        stdio: ['ignore', fd, fd],
      });
      return { tc, model, outFile, enteredFile, child, fd };
    });
    const wait = new Int32Array(new SharedArrayBuffer(4));
    const readJson = file => {
      const text = fs.readFileSync(file, 'utf8');
      return text.endsWith('\n') ? JSON.parse(text) : null;
    };
    const deadline1 = Date.now() + 15000;
    while (
      (runs.filter(r => fs.existsSync(r.enteredFile)).length < 2 || runs.filter(r => readJson(r.outFile)?.code === 'ADMISSION_CAP_REACHED').length < 1)
      && Date.now() < deadline1
    ) {
      Atomics.wait(wait, 0, 0, 25);
    }
    const admittedWhileHeld = runs.filter(r => fs.existsSync(r.enteredFile));
    const refusedWhileHeld = runs.filter(r => readJson(r.outFile)?.code === 'ADMISSION_CAP_REACHED');
    assert.equal(admittedWhileHeld.length, 2, 'at most 2 concurrent holders admitted on cap-2 pool');
    assert.equal(refusedWhileHeld.length, 1, 'excess 3rd attempt refused immediately while 2 hold slots');
    assert.equal(events(refusedWhileHeld[0].tc).length, 0, 'excess attempt refused before spawn');
    assert.equal(fs.existsSync(refusedWhileHeld[0].tc.scratch), false, 'excess attempt created no scratch dir');
    assert.equal(poolSlotFiles(admissionDir, 'opencode-pilot-key').length, 2, 'pool A holds 2 slots');

    // R4: while pool A is full, independent pool B remains eligible and succeeds.
    const poolBCase = makeAgyCase('admission r4 pool b');
    const poolBRes = jsonResponse(cli(
      [...agyArgsFor(poolBCase, 'gemini-4-neon-medium'), '--assignment', managedAssignment(poolBCase), '--admission-policy', policy, '--json'],
      poolBCase,
    ), 0, 'DONE');
    assert.deepEqual(poolBRes.admission, { pool: 'agy-shared-pool', cap: 1, slot: 0 });
    assert.deepEqual(poolSlotFiles(admissionDir, 'agy-shared-pool'), [], 'pool B slot released after DONE');
    assert.equal(poolSlotFiles(admissionDir, 'opencode-pilot-key').length, 2, 'pool A slots untouched by pool B');

    // Release gate for the 2 admitted pool A holders.
    fs.writeFileSync(gateFile, 'go\n');
    const deadline2 = Date.now() + 15000;
    while (runs.some(r => !readJson(r.outFile)) && Date.now() < deadline2) Atomics.wait(wait, 0, 0, 25);
    for (const r of runs) {
      fs.closeSync(r.fd);
      try { r.child.kill('SIGKILL'); } catch {}
    }
    const results = runs.map(r => readJson(r.outFile));
    assert.equal(results.filter(r => r?.code === 'DONE').length, 2, JSON.stringify(results));
    assert.equal(results.filter(r => r?.code === 'ADMISSION_CAP_REACHED').length, 1, JSON.stringify(results));
    assert.deepEqual(poolSlotFiles(admissionDir, 'opencode-pilot-key'), [], 'all pool A slots released after children end');
  });

  for (const [label, runner, config, exitCode, code] of [
    ['readiness failure', 'codex', { readiness: 'ready-failed' }, 12, 'NOT_READY'],
    ['readiness quota', 'opencode', { readiness: 'quota-exhausted' }, 13, 'RUNNER_QUOTA'],
    ['runner failure', 'codex', { execution: 'exit-failure' }, 15, 'RUN_FAILED'],
    ['runner timeout', 'codex', { execution: 'timeout', testTimeoutMs: 3000, outerTimeoutMs: 15000 }, 15, 'RUN_TIMEOUT'],
    ['WORKER_BLOCKED', 'codex', { execution: 'blocked' }, 17, 'WORKER_BLOCKED'],
    ['REPORT_INVALID', 'opencode', { execution: 'missing-report' }, 16, 'REPORT_INVALID'],
  ]) {
    check(`R5 ${label} releases admission slot after child ends`, () => {
      const tc = makeCase(`admission r5 ${label}`);
      const admissionDir = path.join(fixtureRoot, `admission-r5-${caseNumber}`);
      const policy = writeAdmissionPolicy({
        schemaVersion: 1,
        dir: admissionDir,
        pools: { 'pool-r5': { cap: 1 } },
        routes: [{ runner, model: runner === 'codex' ? 'fixture/codex-model' : 'fixture/opencode-model', pool: 'pool-r5' }],
      });
      const res = jsonResponse(cli([...managedArgs(tc, managedAssignment(tc), runner, policy), '--json'], tc, config), exitCode, code);
      assert.equal(res.admission?.pool, 'pool-r5');
      for (const ev of events(tc)) assertProcessExited(ev.pid);
      assert.deepEqual(poolSlotFiles(admissionDir, 'pool-r5'), [], `slot must be released after ${label}`);
    });
  }

  check('R6 abandoned slot whose holder and child pids are dead -> treated as occupied (not reclaimed); independent pool remains eligible', () => {
    const tc = makeCase('admission r6 stale occupied');
    const admissionDir = path.join(fixtureRoot, `admission-r6-${caseNumber}`);
    const poolDir = path.join(admissionDir, 'pool-r6');
    fs.mkdirSync(poolDir, { recursive: true });
    const deadHolder = deadPid();
    const deadChild = deadPid();
    const slotFile = path.join(poolDir, 'slot-0.json');
    const abandonedPayload = JSON.stringify({
      schemaVersion: 1,
      pool: 'pool-r6',
      slot: 0,
      holderPid: deadHolder,
      childPid: deadChild,
      startedAt: '2026-11-26T00:00:00.000Z',
    }) + '\n';
    fs.writeFileSync(slotFile, abandonedPayload);
    const policy = writeAdmissionPolicy({
      schemaVersion: 1,
      dir: admissionDir,
      pools: {
        'pool-r6': { cap: 1 },
        'pool-r6-other': { cap: 1 },
      },
      routes: [
        { runner: 'codex', model: 'fixture/codex-model', pool: 'pool-r6' },
        { runner: 'opencode', model: 'fixture/opencode-model', pool: 'pool-r6-other' },
      ],
    });
    const res = jsonResponse(cli([...managedArgs(tc, managedAssignment(tc), 'codex', policy), '--json'], tc), 22, 'ADMISSION_CAP_REACHED');
    assert.equal(res.phase, 'admission');
    assertRefusedBeforeSpawn(tc);
    assert.equal(fs.readFileSync(slotFile, 'utf8'), abandonedPayload, 'abandoned slot must remain intact and occupied');

    // Independent pool remains eligible while pool-r6 has an abandoned slot.
    const otherTc = makeCase('admission r6 independent pool');
    const otherRes = jsonResponse(cli([...managedArgs(otherTc, managedAssignment(otherTc), 'opencode', policy), '--json'], otherTc), 0, 'DONE');
    assert.deepEqual(otherRes.admission, { pool: 'pool-r6-other', cap: 1, slot: 0 });
    assert.deepEqual(poolSlotFiles(admissionDir, 'pool-r6-other'), [], 'independent pool slot released after DONE');
    assert.equal(fs.readFileSync(slotFile, 'utf8'), abandonedPayload, 'abandoned slot in pool-r6 still untouched');
  });

  // #466 F1: cap-1 stale-slot contention witness + free cap-1 contention + normal release/reuse positive controls.
  check('F1 cap-1 stale-slot witness under 3 concurrent contenders -> none displaces slot or reaches readiness', () => {
    const admissionDir = path.join(fixtureRoot, `admission-f1-stale-${caseNumber}`);
    const poolDir = path.join(admissionDir, 'pool-race');
    fs.mkdirSync(poolDir, { recursive: true });
    const deadHolder = deadPid();
    const slotFile = path.join(poolDir, 'slot-0.json');
    const stalePayload = JSON.stringify({
      schemaVersion: 1,
      pool: 'pool-race',
      slot: 0,
      holderPid: deadHolder,
      childPid: null,
      startedAt: '2026-11-26T00:00:00.000Z',
    }) + '\n';
    fs.writeFileSync(slotFile, stalePayload);
    const policy = writeAdmissionPolicy({
      schemaVersion: 1,
      dir: admissionDir,
      pools: { 'pool-race': { cap: 1 } },
      routes: [
        { runner: 'opencode', model: 'fixture/opencode-alias-a', pool: 'pool-race' },
        { runner: 'opencode', model: 'fixture/opencode-alias-b', pool: 'pool-race' },
        { runner: 'opencode', model: 'fixture/opencode-alias-c', pool: 'pool-race' },
      ],
    });
    const aliases = ['fixture/opencode-alias-a', 'fixture/opencode-alias-b', 'fixture/opencode-alias-c'];
    const runs = aliases.map((model, idx) => {
      const tc = makeCase(`f1 stale race ${idx}`);
      const assignment = managedAssignment(tc);
      const outFile = path.join(fixtureRoot, `f1-stale-out-${caseNumber}-${idx}.json`);
      const fd = fs.openSync(outFile, 'w');
      const args = [...argsFor(tc, 'opencode', model), '--assignment', assignment, '--admission-policy', policy, '--json'];
      const child = spawn(process.execPath, [entry, ...args], {
        cwd: root,
        env: cliEnv(tc),
        stdio: ['ignore', fd, fd],
      });
      return { tc, outFile, child, fd };
    });
    const wait = new Int32Array(new SharedArrayBuffer(4));
    const readJson = file => {
      const text = fs.readFileSync(file, 'utf8');
      return text.endsWith('\n') ? JSON.parse(text) : null;
    };
    const deadline = Date.now() + 15000;
    while (runs.some(r => !readJson(r.outFile)) && Date.now() < deadline) Atomics.wait(wait, 0, 0, 25);
    for (const r of runs) {
      fs.closeSync(r.fd);
      try { r.child.kill('SIGKILL'); } catch {}
    }
    const results = runs.map(r => readJson(r.outFile));
    assert.equal(results.filter(r => r?.code === 'ADMISSION_CAP_REACHED').length, 3, JSON.stringify(results));
    for (const r of runs) {
      assertNoRunner(r.tc);
      assertNoScratchOrReport(r.tc);
    }
    assert.equal(fs.readFileSync(slotFile, 'utf8'), stalePayload, 'stale slot must not be displaced by any contender');
  });

  check('F1 free cap-1 slot under contention admits at most 1 holder across model aliases and scratch roots, releases after child ends, and allows later reuse', () => {
    const admissionDir = path.join(fixtureRoot, `admission-f1-free-${caseNumber}`);
    const policy = writeAdmissionPolicy({
      schemaVersion: 1,
      dir: admissionDir,
      pools: { 'pool-cap1': { cap: 1 } },
      routes: [
        { runner: 'opencode', model: 'fixture/opencode-alias-a', pool: 'pool-cap1' },
        { runner: 'opencode', model: 'fixture/opencode-alias-b', pool: 'pool-cap1' },
        { runner: 'opencode', model: 'fixture/opencode-alias-c', pool: 'pool-cap1' },
      ],
    });
    const gateFile = path.join(fixtureRoot, `f1-free-gate-${caseNumber}`);
    const aliases = ['fixture/opencode-alias-a', 'fixture/opencode-alias-b', 'fixture/opencode-alias-c'];
    const runs = aliases.map((model, idx) => {
      const tc = makeCase(`f1 free cap1 ${idx}`);
      const assignment = managedAssignment(tc);
      const outFile = path.join(fixtureRoot, `f1-free-out-${caseNumber}-${idx}.json`);
      const enteredFile = path.join(fixtureRoot, `f1-free-entered-${caseNumber}-${idx}`);
      const fd = fs.openSync(outFile, 'w');
      const args = [...argsFor(tc, 'opencode', model), '--assignment', assignment, '--admission-policy', policy, '--json'];
      const child = spawn(process.execPath, [entry, ...args], {
        cwd: root,
        env: cliEnv(tc, { admissionHook: { enteredFile, gateFile } }),
        stdio: ['ignore', fd, fd],
      });
      return { tc, outFile, enteredFile, child, fd };
    });
    const wait = new Int32Array(new SharedArrayBuffer(4));
    const readJson = file => {
      const text = fs.readFileSync(file, 'utf8');
      return text.endsWith('\n') ? JSON.parse(text) : null;
    };
    const deadline1 = Date.now() + 15000;
    while (
      (runs.filter(r => fs.existsSync(r.enteredFile)).length < 1 || runs.filter(r => readJson(r.outFile)?.code === 'ADMISSION_CAP_REACHED').length < 2)
      && Date.now() < deadline1
    ) {
      Atomics.wait(wait, 0, 0, 25);
    }
    assert.equal(runs.filter(r => fs.existsSync(r.enteredFile)).length, 1, 'at most 1 holder admitted on free cap-1 pool');
    const refused = runs.filter(r => readJson(r.outFile)?.code === 'ADMISSION_CAP_REACHED');
    assert.equal(refused.length, 2, '2 excess contenders refused before spawn');
    for (const r of refused) {
      assertNoRunner(r.tc);
      assertNoScratchOrReport(r.tc);
    }
    assert.equal(poolSlotFiles(admissionDir, 'pool-cap1').length, 1);

    fs.writeFileSync(gateFile, 'go\n');
    const deadline2 = Date.now() + 15000;
    while (runs.some(r => !readJson(r.outFile)) && Date.now() < deadline2) Atomics.wait(wait, 0, 0, 25);
    for (const r of runs) {
      fs.closeSync(r.fd);
      try { r.child.kill('SIGKILL'); } catch {}
    }
    const results = runs.map(r => readJson(r.outFile));
    assert.equal(results.filter(r => r?.code === 'DONE').length, 1, JSON.stringify(results));
    assert.equal(results.filter(r => r?.code === 'ADMISSION_CAP_REACHED').length, 2, JSON.stringify(results));
    assert.deepEqual(poolSlotFiles(admissionDir, 'pool-cap1'), [], 'normal owner released slot after child ended');

    // Later compatible attempt can reuse the released slot.
    const reuseTc = makeCase('f1 free cap1 reuse');
    const reuseRes = jsonResponse(cli(
      [...argsFor(reuseTc, 'opencode', 'fixture/opencode-alias-b'), '--assignment', managedAssignment(reuseTc), '--admission-policy', policy, '--json'],
      reuseTc,
    ), 0, 'DONE');
    assert.deepEqual(reuseRes.admission, { pool: 'pool-cap1', cap: 1, slot: 0 });
    assert.deepEqual(poolSlotFiles(admissionDir, 'pool-cap1'), [], 'reused slot released after DONE');
  });

  check('R7 live holder pid, dead holder with live child pid, EPERM pid, and corrupt slot -> NOT reclaimed; refused if cap reached', () => {
    const admissionDir = path.join(fixtureRoot, `admission-r7-${caseNumber}`);
    const poolDir = path.join(admissionDir, 'pool-r7');
    fs.mkdirSync(poolDir, { recursive: true });
    const policy = writeAdmissionPolicy({
      schemaVersion: 1,
      dir: admissionDir,
      pools: { 'pool-r7': { cap: 1 } },
      routes: [{ runner: 'codex', model: 'fixture/codex-model', pool: 'pool-r7' }],
    });
    const slotFile = path.join(poolDir, 'slot-0.json');

    // (a) live holderPid (this test runner process.pid)
    const liveHolderPayload = JSON.stringify({ schemaVersion: 1, pool: 'pool-r7', slot: 0, holderPid: process.pid, childPid: null, startedAt: '2026-11-26T00:00:00.000Z' }) + '\n';
    fs.writeFileSync(slotFile, liveHolderPayload);
    const tcHolder = makeCase('admission r7 live holder');
    const resHolder = jsonResponse(cli([...managedArgs(tcHolder, managedAssignment(tcHolder), 'codex', policy), '--json'], tcHolder), 22, 'ADMISSION_CAP_REACHED');
    assert.equal(resHolder.phase, 'admission');
    assertRefusedBeforeSpawn(tcHolder);
    assert.equal(fs.readFileSync(slotFile, 'utf8'), liveHolderPayload, 'live holder slot must not be reclaimed');

    // (b) dead holderPid, but live childPid
    const deadHolder = deadPid();
    const liveChild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    try {
      const liveChildPayload = JSON.stringify({ schemaVersion: 1, pool: 'pool-r7', slot: 0, holderPid: deadHolder, childPid: liveChild.pid, startedAt: '2026-11-26T00:00:00.000Z' }) + '\n';
      fs.writeFileSync(slotFile, liveChildPayload);
      const tcChild = makeCase('admission r7 live child');
      const resChild = jsonResponse(cli([...managedArgs(tcChild, managedAssignment(tcChild), 'codex', policy), '--json'], tcChild), 22, 'ADMISSION_CAP_REACHED');
      assert.equal(resChild.phase, 'admission');
      assertRefusedBeforeSpawn(tcChild);
      assert.equal(fs.readFileSync(slotFile, 'utf8'), liveChildPayload, 'abandoned holder with live child must not be reclaimed');
    } finally {
      liveChild.kill('SIGKILL');
    }

    // (c) EPERM from process.kill(pid, 0) counts as alive
    const fakeEpermPid = 999991;
    const epermPayload = JSON.stringify({ schemaVersion: 1, pool: 'pool-r7', slot: 0, holderPid: fakeEpermPid, childPid: null, startedAt: '2026-11-26T00:00:00.000Z' }) + '\n';
    fs.writeFileSync(slotFile, epermPayload);
    const tcEperm = makeCase('admission r7 eperm');
    const resEperm = jsonResponse(cli(
      [...managedArgs(tcEperm, managedAssignment(tcEperm), 'codex', policy), '--json'],
      tcEperm,
      { admissionHook: { epermPid: fakeEpermPid } },
    ), 22, 'ADMISSION_CAP_REACHED');
    assert.equal(resEperm.phase, 'admission');
    assertRefusedBeforeSpawn(tcEperm);
    assert.equal(fs.readFileSync(slotFile, 'utf8'), epermPayload, 'EPERM slot must count as alive and not be reclaimed');

    // (d) corrupt/incomplete slot file fails closed (not reclaimed)
    fs.writeFileSync(slotFile, '{incomplete');
    const tcCorrupt = makeCase('admission r7 corrupt');
    const resCorrupt = jsonResponse(cli([...managedArgs(tcCorrupt, managedAssignment(tcCorrupt), 'codex', policy), '--json'], tcCorrupt), 22, 'ADMISSION_CAP_REACHED');
    assert.equal(resCorrupt.phase, 'admission');
    assertRefusedBeforeSpawn(tcCorrupt);
    assert.equal(fs.readFileSync(slotFile, 'utf8'), '{incomplete');
  });

  check('R8 managed --dry-run takes no reservation and creates no admission dir', () => {
    const tc = makeCase('admission r8 dry run');
    const admissionDir = path.join(fixtureRoot, `admission-r8-${caseNumber}`);
    const policy = writeAdmissionPolicy({
      schemaVersion: 1,
      dir: admissionDir,
      pools: { 'opencode-pilot-key': { cap: 2 } },
      routes: [{ runner: 'opencode', model: 'fixture/opencode-model', pool: 'opencode-pilot-key' }],
    });
    const res = jsonResponse(cli([...managedArgs(tc, managedAssignment(tc), 'opencode', policy), '--dry-run', '--json'], tc), 0, 'DRY_RUN_OK');
    assert.deepEqual(res.admission, { pool: 'opencode-pilot-key', cap: 2 });
    assert.equal(fs.existsSync(admissionDir), false, 'dry-run must not create admission dir or slots');
    assertRefusedBeforeSpawn(tc);
  });

  check('R9 emitted JSON, slot file, and evidence contain no credential values', () => {
    const tc = makeCase('admission r9 no secrets');
    const admissionDir = path.join(fixtureRoot, `admission-r9-${caseNumber}`);
    const policy = writeAdmissionPolicy({
      schemaVersion: 1,
      dir: admissionDir,
      pools: { 'opaque-pilot-pool': { cap: 2 } },
      routes: [{ runner: 'opencode', model: 'fixture/opencode-model', pool: 'opaque-pilot-pool' }],
    });
    const secretA = 'nvapi-SUPER-SECRET-TEST-KEY-98765';
    const secretB = 'sk-OPENAI-SECRET-TEST-KEY-54321';
    const snapshotFile = path.join(fixtureRoot, `r9-snapshot-${caseNumber}.json`);
    const rawResult = cli(
      [...managedArgs(tc, managedAssignment(tc), 'opencode', policy), '--json'],
      tc,
      {
        admissionHook: { snapshotDir: path.join(admissionDir, 'opaque-pilot-pool'), snapshotFile },
        extraEnv: { NVIDIA_API_KEY: secretA, OPENAI_API_KEY: secretB },
      },
    );
    const res = jsonResponse(rawResult, 0, 'DONE');
    const surfaces = [
      rawResult.stdout,
      fs.readFileSync(snapshotFile, 'utf8'),
      ...Object.values(res.evidence).map(file => fs.readFileSync(file, 'utf8')),
    ];
    for (const text of surfaces) {
      assert.equal(text.includes(secretA), false, 'secret A must not appear in emitted JSON/slot/evidence');
      assert.equal(text.includes(secretB), false, 'secret B must not appear in emitted JSON/slot/evidence');
    }
  });

  check('R10 unmanaged rows remain unchanged with no admission fields', () => {
    const tc = makeCase('admission r10 unmanaged');
    const dry = jsonResponse(cli([...argsFor(tc), '--dry-run', '--json'], tc), 0, 'DRY_RUN_OK');
    assert.equal(dry.admission, undefined);
    const done = jsonResponse(cli([...argsFor(tc), '--json'], tc), 0, 'DONE');
    assert.equal(done.admission, undefined);
  });

  // #820: Windows unelevated codex, agy modes, and opencode --standalone.
  check('#820 opencode --standalone appears in dry-run and both spawned argv arrays, and rejects other runners', () => {
    const defaultCase = makeCase('820 opencode default');
    const defaultDry = jsonResponse(cli([...argsFor(defaultCase, 'opencode'), '--dry-run', '--json'], defaultCase), 0, 'DRY_RUN_OK');
    assert.equal(defaultDry.standalone, undefined);
    assert.equal(defaultDry.argv.includes('--standalone'), false);

    const testCase = makeCase('820 opencode standalone');
    const args = [...argsFor(testCase, 'opencode'), '--standalone'];
    const dryRun = jsonResponse(cli([...args, '--dry-run', '--json'], testCase), 0, 'DRY_RUN_OK');
    assert.equal(dryRun.standalone, true);
    assert.deepEqual(dryRun.argv.slice(0, 4), ['opencode', 'run', '--auto', '--standalone']);
    assertNoRunner(testCase);
    assertNoScratchOrReport(testCase);

    const response = jsonResponse(cli([...args, '--json'], testCase), 0, 'DONE');
    assert.equal(response.standalone, true);
    const actualEvents = events(testCase);
    assert.equal(actualEvents.length, 2);
    for (const event of actualEvents) {
      assert.deepEqual(event.args.slice(0, 3), ['run', '--auto', '--standalone']);
    }
    assert.deepEqual(dryRun.argv, ['opencode', ...actualEvents[1].args]);

    for (const [label, runner, extra] of [
      ['codex', 'codex', ['--standalone']],
      ['agy', 'agy', ['--standalone']],
      ['duplicate', 'opencode', ['--standalone', '--standalone']],
    ]) {
      const badCase = runner === 'agy' ? makeAgyCase(`820 standalone invalid ${label}`) : makeCase(`820 standalone invalid ${label}`);
      const badArgs = runner === 'agy' ? agyArgsFor(badCase) : argsFor(badCase, runner);
      const badRes = jsonResponse(cli([...badArgs, ...extra, '--json'], badCase), 10, 'INVALID_INPUT');
      assert.equal(badRes.phase, 'input', label);
      assertNoRunner(badCase);
      assertNoScratchOrReport(badCase);
    }
  });

  check('#820 agy --agy-mode supports auto, accept-edits (default), and plan (omits command(*))', () => {
    const planSettings = '{"permissions":{"allow":["read_file(*)"]}}';
    const defaultCase = makeAgyCase('820 agy default');
    const defaultDry = jsonResponse(cli([...agyArgsFor(defaultCase), '--dry-run', '--json'], defaultCase), 0, 'DRY_RUN_OK');
    assert.equal(defaultDry.agyMode, undefined);
    assert.equal(defaultDry.argv[defaultDry.argv.indexOf('--mode') + 1], 'accept-edits');
    assert.equal(defaultDry.argv[defaultDry.argv.indexOf('--settings') + 1], agySettings);

    for (const { mode, expectedSettings, execution } of [
      { mode: 'auto', expectedSettings: agySettings, execution: 'done' },
      { mode: 'accept-edits', expectedSettings: agySettings, execution: 'done' },
      { mode: 'plan', expectedSettings: planSettings, execution: 'plan-done' },
    ]) {
      const testCase = makeAgyCase(`820 agy mode ${mode}`);
      const args = [...agyArgsFor(testCase), '--agy-mode', mode];
      const dryRun = jsonResponse(cli([...args, '--dry-run', '--json'], testCase), 0, 'DRY_RUN_OK');
      assert.equal(dryRun.agyMode, mode);
      assert.equal(dryRun.argv[dryRun.argv.indexOf('--mode') + 1], mode);
      assert.equal(dryRun.argv[dryRun.argv.indexOf('--settings') + 1], expectedSettings);
      if (mode === 'plan') {
        assert.equal(dryRun.argv[dryRun.argv.indexOf('--settings') + 1].includes('command(*)'), false);
        assert.match(dryRun.argv[dryRun.argv.indexOf('-p') + 1], /return the complete report body\./);
        assert.equal(dryRun.argv[dryRun.argv.indexOf('-p') + 1].includes('write the complete report to'), false);
      }
      assertNoRunner(testCase);
      assertNoScratchOrReport(testCase);

      const response = jsonResponse(cli([...args, '--json'], testCase, { execution }), 0, 'DONE');
      assert.equal(response.agyMode, mode);
      const actualEvents = events(testCase);
      assert.equal(actualEvents.length, 2);
      for (const event of actualEvents) {
        assert.equal(event.args[event.args.indexOf('--mode') + 1], mode);
        assert.equal(event.args[event.args.indexOf('--settings') + 1], expectedSettings);
        if (mode === 'plan') {
          assert.equal(event.args[event.args.indexOf('--settings') + 1].includes('command(*)'), false);
        }
      }
      assert.deepEqual(dryRun.argv, ['agy', ...actualEvents[1].args]);
      if (mode === 'plan') {
        assert.equal(fs.readFileSync(testCase.report, 'utf8'), 'Fixture completed the packet.\nSTATUS: DONE\n');
        assert.ok(response.evidence.rawOutput && fs.existsSync(response.evidence.rawOutput));
        assert.match(fs.readFileSync(response.evidence.reportWriterLog, 'utf8'), /Wrote /);
        assert.deepEqual(response.usage, { totalTokens: 12 });
      }
    }

    const plainPlanCase = makeAgyCase('820 agy plan plain stdout');
    const plainPlanRes = jsonResponse(cli([...agyArgsFor(plainPlanCase), '--agy-mode', 'plan', '--json'], plainPlanCase, { execution: 'plan-done-plain' }), 0, 'DONE');
    assert.equal(plainPlanRes.agyMode, 'plan');
    assert.equal(fs.readFileSync(plainPlanCase.report, 'utf8'), 'Fixture completed the packet.\nSTATUS: DONE\n');
    assert.ok(plainPlanRes.evidence.rawOutput && fs.existsSync(plainPlanRes.evidence.rawOutput));

    const deniedEmptyCase = makeAgyCase('820 agy plan denied empty');
    const deniedEmptyRes = jsonResponse(cli([...agyArgsFor(deniedEmptyCase), '--agy-mode', 'plan', '--json'], deniedEmptyCase, { execution: 'plan-denied-empty' }), 16, 'REPORT_INVALID');
    assert.equal(deniedEmptyRes.phase, 'report');
    assert.match(deniedEmptyRes.message, /empty response/);
    assert.match(deniedEmptyRes.message, /denied_actions:\s*command/);
    assert.equal(fs.existsSync(deniedEmptyCase.report), false);

    const deniedNoStatusCase = makeAgyCase('820 agy plan denied no status');
    const deniedNoStatusRes = jsonResponse(cli([...agyArgsFor(deniedNoStatusCase), '--agy-mode', 'plan', '--json'], deniedNoStatusCase, { execution: 'plan-denied-no-status' }), 16, 'REPORT_INVALID');
    assert.equal(deniedNoStatusRes.phase, 'report');
    assert.match(deniedNoStatusRes.message, /no valid report/);
    assert.match(deniedNoStatusRes.message, /denied_actions:\s*command/);
    assert.equal(fs.existsSync(deniedNoStatusCase.report), false);

    for (const [label, runner, extra] of [
      ['invalid mode', 'agy', ['--agy-mode', 'yolo']],
      ['prototype key', 'agy', ['--agy-mode', 'toString']],
      ['missing value', 'agy', ['--agy-mode']],
      ['duplicate mode', 'agy', ['--agy-mode', 'plan', '--agy-mode', 'auto']],
      ['codex runner', 'codex', ['--agy-mode', 'plan']],
      ['opencode runner', 'opencode', ['--agy-mode', 'plan']],
    ]) {
      const badCase = runner === 'agy' ? makeAgyCase(`820 agy invalid ${label}`) : makeCase(`820 agy invalid ${label}`);
      const badArgs = runner === 'agy' ? agyArgsFor(badCase) : argsFor(badCase, runner);
      const badRes = jsonResponse(cli([...badArgs, ...extra, '--json'], badCase), 10, 'INVALID_INPUT');
      assert.equal(badRes.phase, 'input', label);
      assertNoRunner(badCase);
      assertNoScratchOrReport(badCase);
    }
  });

  check('#820 codex --codex-sandbox and --skip-git-repo-check keep -s workspace-write as default', () => {
    const defaultCase = makeCase('820 codex default');
    const defaultDry = jsonResponse(cli([...argsFor(defaultCase), '--dry-run', '--json'], defaultCase), 0, 'DRY_RUN_OK');
    assert.equal(defaultDry.codexSandbox, undefined);
    assert.equal(defaultDry.skipGitRepoCheck, undefined);
    assert.equal(Object.hasOwn(defaultDry, 'sandboxPolicy'), false);
    assert.equal(Object.hasOwn(defaultDry, 'sandboxed'), false);
    assert.equal(defaultDry.message.includes('sandboxPolicy'), false);
    assert.equal(defaultDry.argv[defaultDry.argv.indexOf('-s') + 1], 'workspace-write');
    assert.equal(defaultDry.argv.some(arg => arg.includes('windows.sandbox=')), false);
    assert.equal(defaultDry.argv.includes('--skip-git-repo-check'), false);

    for (const { mode, expectSandbox, skipGit } of [
      { mode: 'workspace-write', expectSandbox: 'workspace-write', skipGit: false },
      { mode: 'read-only', expectSandbox: 'read-only', skipGit: false },
      { mode: 'host-unelevated', expectSandbox: null, skipGit: true },
    ]) {
      const testCase = makeCase(`820 codex ${mode}`);
      const args = [...argsFor(testCase), '--codex-sandbox', mode, ...(skipGit ? ['--skip-git-repo-check'] : [])];
      const dryRun = jsonResponse(cli([...args, '--dry-run', '--json'], testCase), 0, 'DRY_RUN_OK');
      assert.equal(dryRun.codexSandbox, mode);
      assert.equal(dryRun.skipGitRepoCheck, skipGit ? true : undefined);
      if (mode === 'host-unelevated') {
        assert.equal(dryRun.sandboxPolicy, 'host-configured');
        assert.equal(dryRun.sandboxed, false);
        assert.match(dryRun.message, /sandboxPolicy host-configured/);
        assert.match(dryRun.message, /not guaranteed sandboxed/i);
      } else {
        assert.equal(Object.hasOwn(dryRun, 'sandboxPolicy'), false);
        assert.equal(Object.hasOwn(dryRun, 'sandboxed'), false);
      }
      if (expectSandbox === null) {
        assert.equal(dryRun.argv.includes('-s'), false);
        assert.equal(dryRun.argv.includes('workspace-write'), false);
      } else {
        assert.equal(dryRun.argv[dryRun.argv.indexOf('-s') + 1], expectSandbox);
      }
      assert.equal(dryRun.argv.some(arg => arg.includes('windows.sandbox=')), false);
      assert.equal(dryRun.argv.includes('--skip-git-repo-check'), skipGit);
      assertNoRunner(testCase);
      assertNoScratchOrReport(testCase);

      const response = jsonResponse(cli([...args, '--json'], testCase), 0, 'DONE');
      assert.equal(response.codexSandbox, mode);
      assert.equal(response.skipGitRepoCheck, skipGit ? true : undefined);
      if (mode === 'host-unelevated') {
        assert.equal(response.sandboxPolicy, 'host-configured');
        assert.equal(response.sandboxed, false);
      } else {
        assert.equal(Object.hasOwn(response, 'sandboxPolicy'), false);
        assert.equal(Object.hasOwn(response, 'sandboxed'), false);
      }
      const actualEvents = events(testCase);
      assert.equal(actualEvents.length, 2);
      for (const event of actualEvents) {
        if (expectSandbox === null) {
          assert.equal(event.args.includes('-s'), false);
          assert.equal(event.args.includes('workspace-write'), false);
        } else {
          assert.equal(event.args[event.args.indexOf('-s') + 1], expectSandbox);
        }
        assert.equal(event.args.some(arg => arg.includes('windows.sandbox=')), false);
        assert.equal(event.args.includes('--skip-git-repo-check'), skipGit);
      }
      const executionArgv = [actualEvents[1].runner, ...actualEvents[1].args];
      const outputIndex = executionArgv.indexOf('-o') + 1;
      executionArgv[outputIndex] = dryRun.argv[outputIndex];
      assert.deepEqual(dryRun.argv, executionArgv);
    }

    const explainHuman = spawnSync(process.execPath, [entry, 'explain', 'codex'], { cwd: root, encoding: 'utf8' });
    assert.equal(explainHuman.status, 0, explainHuman.stderr || explainHuman.stdout);
    assert.match(explainHuman.stdout, /host-unelevated/);
    assert.match(explainHuman.stdout, /not guaranteed sandboxed/i);

    const skipOnlyCase = makeCase('820 codex skip git only');
    const skipOnlyDry = jsonResponse(cli([...argsFor(skipOnlyCase), '--skip-git-repo-check', '--dry-run', '--json'], skipOnlyCase), 0, 'DRY_RUN_OK');
    assert.equal(skipOnlyDry.codexSandbox, undefined);
    assert.equal(skipOnlyDry.skipGitRepoCheck, true);
    assert.equal(Object.hasOwn(skipOnlyDry, 'sandboxPolicy'), false);
    assert.equal(Object.hasOwn(skipOnlyDry, 'sandboxed'), false);
    assert.equal(skipOnlyDry.argv[skipOnlyDry.argv.indexOf('-s') + 1], 'workspace-write');
    assert.equal(skipOnlyDry.argv.includes('--skip-git-repo-check'), true);

    for (const [label, runner, extra] of [
      ['invalid sandbox', 'codex', ['--codex-sandbox', 'danger-full-access']],
      ['prototype key', 'codex', ['--codex-sandbox', 'toString']],
      ['missing value', 'codex', ['--codex-sandbox']],
      ['duplicate sandbox', 'codex', ['--codex-sandbox', 'read-only', '--codex-sandbox', 'workspace-write']],
      ['duplicate skip flag', 'codex', ['--skip-git-repo-check', '--skip-git-repo-check']],
      ['opencode sandbox', 'opencode', ['--codex-sandbox', 'read-only']],
      ['agy sandbox', 'agy', ['--codex-sandbox', 'read-only']],
      ['opencode skip git', 'opencode', ['--skip-git-repo-check']],
      ['agy skip git', 'agy', ['--skip-git-repo-check']],
    ]) {
      const badCase = runner === 'agy' ? makeAgyCase(`820 codex invalid ${label}`) : makeCase(`820 codex invalid ${label}`);
      const badArgs = runner === 'agy' ? agyArgsFor(badCase) : argsFor(badCase, runner);
      const badRes = jsonResponse(cli([...badArgs, ...extra, '--json'], badCase), 10, 'INVALID_INPUT');
      assert.equal(badRes.phase, 'input', label);
      assertNoRunner(badCase);
      assertNoScratchOrReport(badCase);
    }
  });
} finally {
  try { run('git', ['-C', worktree, 'worktree', 'remove', '--force', linkedWorktree]); } catch {}
  fs.rmSync(fixtureRoot, { recursive: true, force: true });
}

if (failures.length) {
  console.error(`RED matrix rows: ${failures.length}/${passed.length + failures.length} failed`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`team-worker-dispatch-behavior: ${passed.length} P2 matrix rows passed`);
}

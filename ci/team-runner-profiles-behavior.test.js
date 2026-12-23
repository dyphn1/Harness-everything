// Refs #610
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { skillPath, skillDirOf } = require('./lib/skill-paths');

const ROOT = path.resolve(__dirname, '..');
const SKILL_SCRIPTS = skillPath('harness-everything', 'scripts');
const DISPATCH = path.join(SKILL_SCRIPTS, 'worker-dispatch.js');
const PROFILES_PATH = path.join(SKILL_SCRIPTS, 'runner-profiles.json');
const FIXTURE_DIR = path.join(__dirname, 'fixtures', '610-runner-profiles');
const P443R5_FIXTURE = path.join(FIXTURE_DIR, 'P443R5.md');
const P604_FIXTURE = path.join(FIXTURE_DIR, 'P604.md');

function runNode(script, args, options = {}) {
  const result = spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    cwd: ROOT,
    ...options,
  });
  assert.equal(result.error, undefined, result.error?.message);
  return result;
}

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeGitWorktree(parentDir) {
  const worktree = path.join(parentDir, 'wt');
  fs.mkdirSync(worktree, { recursive: true });
  const gitDir = path.join(worktree, '.git');
  fs.mkdirSync(path.join(gitDir, 'objects'), { recursive: true });
  fs.mkdirSync(path.join(gitDir, 'refs'), { recursive: true });
  fs.writeFileSync(path.join(gitDir, 'HEAD'), 'ref: refs/heads/main\n');
  fs.writeFileSync(path.join(gitDir, 'config'), '[core]\n\trepositoryformatversion = 0\n');
  return worktree;
}

test('Row 1: explain codex --json returns the codex profile from scripts/runner-profiles.json', () => {
  assert.equal(fs.existsSync(PROFILES_PATH), true, 'scripts/runner-profiles.json must exist');
  const data = JSON.parse(fs.readFileSync(PROFILES_PATH, 'utf8'));
  assert.equal(data.schemaVersion, 1);

  const res = runNode(DISPATCH, ['explain', 'codex', '--json']);
  assert.equal(res.status, 0, res.stderr || res.stdout);
  const parsed = JSON.parse(res.stdout);
  assert.equal(parsed.schemaVersion, 1);
  assert.equal(parsed.runner, 'codex');
  for (const [key, value] of Object.entries(data.runners.codex)) {
    assert.deepEqual(parsed[key], value, `explain codex --json must match data file field "${key}"`);
  }

  const human = runNode(DISPATCH, ['explain', 'codex']);
  assert.equal(human.status, 0, human.stderr || human.stdout);
  assert.match(human.stdout, /codex/i);
  assert.match(human.stdout, /\.agents\/\*\*/);

  const badRunner = runNode(DISPATCH, ['explain', 'unknown-runner', '--json']);
  assert.equal(badRunner.status, 2);
  const missingRunner = runNode(DISPATCH, ['explain']);
  assert.equal(missingRunner.status, 2);
});

test('Row 2: lint detects REPORT_SELF_WRITE for codex packets telling worker to write report file or run report -- write', () => {
  const tmp = makeTempDir('610-lint-r2-');
  try {
    const writeFilePacket = path.join(tmp, 'self-write.md');
    fs.writeFileSync(writeFilePacket, [
      '# Packet witness — self-write report file',
      '',
      '## Steps',
      '1. Implement the fix.',
      '',
      '## Rules',
      '- Write the complete report to `.w/report.md` (relative path).',
      '',
    ].join('\n'));

    const res1 = runNode(DISPATCH, ['lint', '--runner', 'codex', '--card', writeFilePacket, '--json']);
    assert.equal(res1.status, 1, res1.stderr || res1.stdout);
    const out1 = JSON.parse(res1.stdout);
    assert.equal(out1.ok, false);
    assert.ok(out1.findings.some(f => f.code === 'REPORT_SELF_WRITE'), `expected REPORT_SELF_WRITE, got ${JSON.stringify(out1.findings)}`);

    // Same packet is clean for agy (worker writes report directly).
    const res1Agy = runNode(DISPATCH, ['lint', '--runner', 'agy', '--packet', writeFilePacket, '--json']);
    assert.equal(res1Agy.status, 0, res1Agy.stderr || res1Agy.stdout);

    const reportCliPacket = path.join(tmp, 'report-cli.md');
    fs.writeFileSync(reportCliPacket, [
      '# Packet witness — npm run report -- write',
      '',
      '## Rules',
      '- Run `npm run report -- write --output .w/report.md --status DONE`.',
      '',
    ].join('\n'));
    const res2 = runNode(DISPATCH, ['lint', '--runner', 'codex', '--packet', reportCliPacket, '--json']);
    assert.equal(res2.status, 1, res2.stderr || res2.stdout);
    const out2 = JSON.parse(res2.stdout);
    assert.ok(out2.findings.some(f => f.code === 'REPORT_SELF_WRITE'), `expected REPORT_SELF_WRITE, got ${JSON.stringify(out2.findings)}`);

    // Honest control on the copied anchor P443R5.md: its 22-line body has no `.w/report.md` or
    // `npm run report -- write` directive (only "Put this table in the report."), so it must not
    // false-positive as REPORT_SELF_WRITE.
    const p443Text = fs.readFileSync(P443R5_FIXTURE, 'utf8');
    assert.equal(p443Text.includes('report.md'), false);
    assert.equal(p443Text.includes('report -- write'), false);
    const resAnchor = runNode(DISPATCH, ['lint', '--runner', 'codex', '--packet', P443R5_FIXTURE, '--json']);
    assert.equal(resAnchor.status, 0, resAnchor.stderr || resAnchor.stdout);

    // Real witness (2026-12-04 REPORT_INVALID): the packet actually dispatched was P443R5.md with the
    // shared _common.md rules appended, which told the codex worker to run `npm run report -- write`.
    const dispatched = path.join(FIXTURE_DIR, 'P443R5-dispatched.md');
    const resWitness = runNode(DISPATCH, ['lint', '--runner', 'codex', '--packet', dispatched, '--json']);
    assert.equal(resWitness.status, 1, resWitness.stderr || resWitness.stdout);
    assert.ok(JSON.parse(resWitness.stdout).findings.some(f => f.code === 'REPORT_SELF_WRITE'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Row 3: lint detects ABSOLUTE_PATH for agy packets (POSIX and Windows) without false-firing on URLs or relative paths', () => {
  const tmp = makeTempDir('610-lint-r3-');
  try {
    const absPacket = path.join(tmp, 'agy-abs.md');
    fs.writeFileSync(absPacket, [
      '# Packet agy abs',
      '',
      'Edit /Users/x/project/scripts/worker-dispatch.js and save output.',
      '',
    ].join('\n'));
    const res = runNode(DISPATCH, ['lint', '--runner', 'agy', '--packet', absPacket, '--json']);
    assert.equal(res.status, 1, res.stderr || res.stdout);
    const out = JSON.parse(res.stdout);
    assert.ok(out.findings.some(f => f.code === 'ABSOLUTE_PATH'), `expected ABSOLUTE_PATH, got ${JSON.stringify(out.findings)}`);

    const winAbsPacket = path.join(tmp, 'agy-win-abs.md');
    fs.writeFileSync(winAbsPacket, 'Edit C:\\Users\\x\\repo\\file.js\n');
    const winRes = runNode(DISPATCH, ['lint', '--runner', 'agy', '--packet', winAbsPacket, '--json']);
    assert.equal(winRes.status, 1, winRes.stderr || winRes.stdout);
    assert.ok(JSON.parse(winRes.stdout).findings.some(f => f.code === 'ABSOLUTE_PATH'));

    const cleanAgyPacket = path.join(tmp, 'agy-clean.md');
    fs.writeFileSync(cleanAgyPacket, [
      '# Clean agy packet',
      'See https://example.com/Users/x/doc and edit scripts/worker-dispatch.js.',
      'No git/gh write commands, no network.',
      '',
    ].join('\n'));
    const cleanRes = runNode(DISPATCH, ['lint', '--runner', 'agy', '--packet', cleanAgyPacket, '--json']);
    assert.equal(cleanRes.status, 0, cleanRes.stderr || cleanRes.stdout);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Row 4: lint negative control "Do not run verify:all" does not trigger VERIFY_ALL_IN_SANDBOX while requiring it does', () => {
  const tmp = makeTempDir('610-lint-r4-');
  try {
    const negPacket = path.join(tmp, 'no-verify-all.md');
    fs.writeFileSync(negPacket, [
      '# Packet with negated verify:all',
      '',
      '## Rules',
      '- Do not run `verify:all` (coordinator runs it outside the sandbox).',
      '- Never run `npm run verify:all -- --fast`.',
      '',
    ].join('\n'));

    for (const runner of ['codex', 'agy']) {
      const negRes = runNode(DISPATCH, ['lint', '--runner', runner, '--packet', negPacket, '--json']);
      assert.equal(negRes.status, 0, `${runner} should pass negative control: ${negRes.stdout} ${negRes.stderr}`);
      const parsed = JSON.parse(negRes.stdout);
      assert.equal(parsed.findings.some(f => f.code === 'VERIFY_ALL_IN_SANDBOX'), false);
    }

    const posPacket = path.join(tmp, 'run-verify-all.md');
    fs.writeFileSync(posPacket, [
      '# Packet requiring verify:all',
      '',
      '## Verification',
      '- Run `npm run verify:all -- --fast` before finishing.',
      '',
    ].join('\n'));

    for (const runner of ['codex', 'agy']) {
      const posRes = runNode(DISPATCH, ['lint', '--runner', runner, '--packet', posPacket, '--json']);
      assert.equal(posRes.status, 1, `${runner} must flag VERIFY_ALL_IN_SANDBOX`);
      const parsed = JSON.parse(posRes.stdout);
      assert.ok(parsed.findings.some(f => f.code === 'VERIFY_ALL_IN_SANDBOX'));
    }

    // opencode is unsandboxed, so verify:all is allowed.
    const ocRes = runNode(DISPATCH, ['lint', '--runner', 'opencode', '--packet', posPacket, '--json']);
    assert.equal(ocRes.status, 0, ocRes.stderr || ocRes.stdout);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Row 5: lint clean real packet P604.md against codex exits 0 (positive control)', () => {
  const res = runNode(DISPATCH, ['lint', '--runner', 'codex', '--packet', P604_FIXTURE, '--json']);
  assert.equal(res.status, 0, `expected P604.md to be clean for codex, got: ${res.stdout} ${res.stderr}`);
  const parsed = JSON.parse(res.stdout);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.findings, []);
});

test('Lint covers PROTECTED_WRITE, NETWORK_REQUIRED, multi-finding reporting, and exit 2 on bad input', () => {
  const tmp = makeTempDir('610-lint-extra-');
  try {
    const multiBad = path.join(tmp, 'multi-bad.md');
    fs.writeFileSync(multiBad, [
      '# Multi-violation codex packet',
      '',
      '## Steps',
      '1. Run `gh pr create --fill` to open the PR.',
      '',
      '## Write-set',
      '- `.agents/harness-everything/errors/E-0099.md`',
      '- `scripts/worker-dispatch.js`',
      '',
      '## Verification',
      '- `npm run verify:all -- --fast`',
      '',
      '## Rules',
      '- Write the complete report to `.w/report.md`.',
      '',
    ].join('\n'));

    const res = runNode(DISPATCH, ['lint', '--runner', 'codex', '--packet', multiBad, '--json']);
    assert.equal(res.status, 1, res.stderr || res.stdout);
    const parsed = JSON.parse(res.stdout);
    const codes = new Set(parsed.findings.map(f => f.code));
    assert.ok(codes.has('PROTECTED_WRITE'), `missing PROTECTED_WRITE in ${[...codes]}`);
    assert.ok(codes.has('NETWORK_REQUIRED'), `missing NETWORK_REQUIRED in ${[...codes]}`);
    assert.ok(codes.has('VERIFY_ALL_IN_SANDBOX'), `missing VERIFY_ALL_IN_SANDBOX in ${[...codes]}`);
    assert.ok(codes.has('REPORT_SELF_WRITE'), `missing REPORT_SELF_WRITE in ${[...codes]}`);

    // Human mode lists all findings at once and exits 1.
    const human = runNode(DISPATCH, ['lint', '--runner', 'codex', '--packet', multiBad]);
    assert.equal(human.status, 1);
    assert.match(human.stdout, /PROTECTED_WRITE/);
    assert.match(human.stdout, /NETWORK_REQUIRED/);
    assert.match(human.stdout, /VERIFY_ALL_IN_SANDBOX/);
    assert.match(human.stdout, /REPORT_SELF_WRITE/);

    // opencode has no protected write / network / sandbox / self-write limits for these rules.
    const ocRes = runNode(DISPATCH, ['lint', '--runner', 'opencode', '--packet', multiBad, '--json']);
    assert.equal(ocRes.status, 0, ocRes.stderr || ocRes.stdout);

    // Bad inputs exit 2.
    assert.equal(runNode(DISPATCH, ['lint', '--runner', 'bogus', '--packet', multiBad]).status, 2);
    assert.equal(runNode(DISPATCH, ['lint', '--runner', 'codex']).status, 2);
    assert.equal(runNode(DISPATCH, ['lint', '--runner', 'codex', '--packet', path.join(tmp, 'missing.md')]).status, 2);
    assert.equal(runNode(DISPATCH, ['lint', '--runner', 'codex', '--packet', multiBad, '--unknown']).status, 2);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Row 6: mutating runner-profiles.json (agy settings) changes --dry-run argv (proves dispatch reads the data file)', () => {
  assert.equal(fs.existsSync(PROFILES_PATH), true, 'scripts/runner-profiles.json must exist');
  const tmp = makeTempDir('610-mutate-r6-');
  try {
    const scriptsCopy = path.join(tmp, 'scripts');
    fs.cpSync(SKILL_SCRIPTS, scriptsCopy, { recursive: true });
    const dispatchCopy = path.join(scriptsCopy, 'worker-dispatch.js');
    const profilesCopy = path.join(scriptsCopy, 'runner-profiles.json');
    fs.copyFileSync(DISPATCH, dispatchCopy);
    const profiles = JSON.parse(fs.readFileSync(PROFILES_PATH, 'utf8'));
    const customSettings = { permissions: { allow: ['read_file(*)', 'custom_tool(*)'] } };
    profiles.runners.agy.argv.settings = customSettings;
    fs.writeFileSync(profilesCopy, `${JSON.stringify(profiles, null, 2)}\n`);

    const worktree = makeGitWorktree(tmp);
    const packet = path.join(worktree, 'packet.md');
    fs.writeFileSync(packet, '# dry-run test\n');
    const scratch = path.join(tmp, 'scratch');
    const report = path.join(worktree, 'report.md');

    const res = runNode(dispatchCopy, [
      '--runner', 'agy',
      '--model', 'fixture/agy-model',
      '--packet', 'packet.md',
      '--worktree', worktree,
      '--scratch', scratch,
      '--report', 'report.md',
      '--dry-run',
      '--json',
    ]);
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.code, 'DRY_RUN_OK');
    const settingsIndex = parsed.argv.indexOf('--settings');
    assert.ok(settingsIndex >= 0, `expected --settings in argv: ${JSON.stringify(parsed.argv)}`);
    assert.equal(parsed.argv[settingsIndex + 1], JSON.stringify(customSettings));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('installed skill copy explains, lints, and completes dispatch through its bundled report writer', t => {
  const dir = makeTempDir('610-installed-skill-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const skill = path.join(dir, 'harness-everything');
  fs.cpSync(skillDirOf('harness-everything'), skill, { recursive: true });
  const dispatch = path.join(skill, 'scripts', 'worker-dispatch.js');

  for (const runner of ['codex', 'agy', 'opencode']) {
    const explained = runNode(dispatch, ['explain', runner, '--json'], { cwd: dir });
    assert.equal(explained.status, 0, explained.stderr || explained.stdout);
    assert.equal(JSON.parse(explained.stdout).runner, runner);
  }

  const clean = path.join(dir, 'clean.md');
  const rejected = path.join(dir, 'rejected.md');
  fs.writeFileSync(clean, '# Clean packet\n- Do not run verify:all in the sandbox.\n');
  fs.writeFileSync(rejected, '# Rejected packet\n- Edit .agents/private.md\n');
  const cleanLint = runNode(dispatch, ['lint', '--runner', 'codex', '--packet', clean, '--json'], { cwd: dir });
  assert.equal(cleanLint.status, 0, cleanLint.stderr || cleanLint.stdout);
  const rejectedLint = runNode(dispatch, ['lint', '--runner', 'codex', '--packet', rejected, '--json'], { cwd: dir });
  assert.equal(rejectedLint.status, 1, rejectedLint.stderr || rejectedLint.stdout);
  assert.ok(JSON.parse(rejectedLint.stdout).findings.some(f => f.code === 'PROTECTED_WRITE'));

  const worktree = path.join(dir, 'fixture-worktree');
  fs.mkdirSync(worktree);
  spawnSync('git', ['init', '--quiet', worktree], { encoding: 'utf8' });
  fs.writeFileSync(path.join(worktree, 'packet.md'), '# Fixture packet\n');
  const scratch = path.join(dir, 'scratch');
  const report = path.join(worktree, 'report.md');
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  const fakeRunner = path.join(bin, process.platform === 'win32' ? 'codex.cmd' : 'codex');
  const fakeScript = path.join(bin, 'fake-codex.js');
  fs.writeFileSync(fakeScript, `const fs=require('node:fs');\nconst a=process.argv.slice(2);\nconst out=a[a.indexOf('-o')+1];\nif (a.includes('Reply with the single word READY')) fs.writeFileSync(out,'READY\\n');\nelse fs.writeFileSync(out,'Fixture report body\\nSTATUS: DONE\\n');\n`);
  fs.writeFileSync(fakeRunner, process.platform === 'win32'
    ? `@echo off\r\n"${process.execPath}" "${fakeScript}" %*\r\n`
    : `#!/bin/sh\nexec "${process.execPath}" "${fakeScript}" "$@"\n`, { mode: 0o755 });
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, NODE_ENV: 'test', DISPATCH_TEST_TIMEOUT_MS: '5000' };
  // Windows does not allow Node's spawn(..., shell:false) to launch .cmd fakes.
  if (process.platform === 'win32') return;
  const dispatched = runNode(dispatch, [
    '--runner', 'codex', '--model', 'fixture/model', '--packet', 'packet.md', '--worktree', worktree,
    '--scratch', scratch, '--report', 'report.md', '--json',
  ], { cwd: dir, env });
  assert.equal(dispatched.status, 0, dispatched.stderr || dispatched.stdout);
  assert.match(fs.readFileSync(report, 'utf8'), /STATUS: DONE/);
  const checked = runNode(path.join(skill, 'scripts', 'report-write.js'), ['check', '--file', report], { cwd: dir });
  assert.equal(checked.status, 0, checked.stderr || checked.stdout);
});

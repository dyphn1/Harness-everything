'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const CLI = path.join(ROOT, 'scripts', 'report-write.js');
// Existing Codex acceptance example in ci/predictor-host-label-acceptance-behavior.test.js.
const CODEX_LABEL = { v: 1, validity: 'actionable', tier: 'tier2', intents: ['fix'], workflow: 'solo-iterate', skills: [] };
const labelLine = value => `<!-- harness-label ${JSON.stringify(value)} -->`;
const VALID_LABEL = labelLine(CODEX_LABEL);

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-report-writer-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function run(args, { preload, env = process.env } = {}) {
  return spawnSync(process.execPath, [...(preload ? ['-r', preload] : []), CLI, ...args], {
    cwd: ROOT,
    env,
    encoding: 'utf8',
  });
}

function assertOk(result) {
  assert.equal(result.status, 0, result.stderr || result.stdout);
}

function assertRejected(result, message) {
  assert.notEqual(result.status, 0, result.stdout);
  assert.match(result.stderr, /report-write:/);
  if (message) assert.match(result.stderr, message);
}

function writeArgs(output, status, mode, ...extra) {
  return ['write', '--output', output, '--status', status, ...mode, ...extra];
}

function readbackHook(dir) {
  const hook = path.join(dir, 'fail-readback.cjs');
  fs.writeFileSync(hook, `
const fs = require('node:fs');
const path = require('node:path');
const readFileSync = fs.readFileSync;
fs.readFileSync = function (file, ...args) {
  const actual = path.resolve(String(file));
  const target = path.resolve(process.env.REPORT_WRITER_FAIL_PATH);
  const mode = process.env.REPORT_WRITER_FAIL_MODE;
  const staged = path.dirname(actual) === path.dirname(target)
    && path.basename(actual).startsWith('.' + path.basename(target) + '.')
    && path.basename(actual).endsWith('.tmp');
  if ((mode === 'staged' && staged) || (mode === 'published' && actual === target)) {
    const error = new Error('controlled read-back failure');
    error.code = 'EIO';
    throw error;
  }
  return readFileSync.call(this, file, ...args);
};
`);
  return hook;
}

test('writes DONE from --context and the checker accepts the exact artifact', t => {
  const dir = tempDir(t);
  const output = path.join(dir, 'report.md');
  const result = run(writeArgs(output, 'DONE', ['--context', 'Summary\nEvidence']))
  assertOk(result);
  assert.equal(fs.readFileSync(output, 'utf8'), 'Summary\nEvidence\nSTATUS: DONE\n');
  assertOk(run(['check', '--file', output]));
});

test('preserves body-file CRLF bytes and accepts numeric zero status', t => {
  const dir = tempDir(t);
  const body = path.join(dir, 'body.md');
  const output = path.join(dir, 'report.md');
  fs.writeFileSync(body, 'First\r\nSecond\r\n');
  assertOk(run(writeArgs(output, '0', ['--body-file', body])));
  assert.equal(fs.readFileSync(output, 'utf8'), 'First\r\nSecond\r\nSTATUS: DONE\r\n');
});

test('writes BLOCKED with a nonempty single-line reason', t => {
  const dir = tempDir(t);
  const output = path.join(dir, 'report.md');
  assertOk(run(writeArgs(output, 'BLOCKED', ['--context', 'Work stopped'], '--reason', 'verification unavailable')));
  assert.equal(fs.readFileSync(output, 'utf8'), 'Work stopped\nSTATUS: BLOCKED: verification unavailable\n');
  assertOk(run(['check', '--file', output]));
});

test('maps a nonzero status and repeated --error values to one reason line', t => {
  const dir = tempDir(t);
  const output = path.join(dir, 'report.md');
  assertOk(run(writeArgs(output, '2', ['--context', 'Work stopped'], '--error', 'build failed', '--error', 'required gate unavailable')));
  assert.equal(fs.readFileSync(output, 'utf8'), 'Work stopped\nSTATUS: BLOCKED: build failed; required gate unavailable\n');
});

test('revises an existing artifact as one complete report', t => {
  const dir = tempDir(t);
  const output = path.join(dir, 'report.md');
  fs.writeFileSync(output, 'Old body\nSTATUS: DONE\n');
  assertOk(run(writeArgs(output, 'BLOCKED', ['--context', 'New body'], '--reason', 'gate failed')));
  assert.equal(fs.readFileSync(output, 'utf8'), 'New body\nSTATUS: BLOCKED: gate failed\n');
  assertOk(run(['check', '--file', output]));
});

test('imports a raw Codex report without altering its source', t => {
  const dir = tempDir(t);
  const raw = path.join(dir, 'raw.txt');
  const output = path.join(dir, 'report.md');
  const rawBytes = Buffer.from('Summary\r\nEvidence\r\nSTATUS: DONE\r\n');
  fs.writeFileSync(raw, rawBytes);
  const result = run(writeArgs(output, '0', ['--from-codex-output', raw]));
  assertOk(result);
  assert.doesNotMatch(result.stderr, /stripped.*host label/i);
  assert.deepEqual(fs.readFileSync(raw), rawBytes);
  assert.equal(fs.readFileSync(output, 'utf8'), rawBytes.toString('utf8'));
  assertOk(run(['check', '--file', output]));
});

test('strips only one valid terminal host label and reports the extraction', t => {
  const dir = tempDir(t);
  const raw = path.join(dir, 'raw.txt');
  const output = path.join(dir, 'report.md');
  const rawBytes = Buffer.from(`Summary\nSTATUS: DONE\n${VALID_LABEL}\n`);
  fs.writeFileSync(raw, rawBytes);
  const result = run(writeArgs(output, 'DONE', ['--from-codex-output', raw]));
  assertOk(result);
  assert.match(result.stderr, /stripped.*host label/i);
  assert.deepEqual(fs.readFileSync(raw), rawBytes);
  assert.equal(fs.readFileSync(output, 'utf8'), 'Summary\nSTATUS: DONE\n');
  assertOk(run(['check', '--file', output]));
});

test('assembles a DONE report from raw body text without STATUS', t => {
  const dir = tempDir(t);
  const raw = path.join(dir, 'raw.txt');
  const output = path.join(dir, 'report.md');
  const rawBytes = Buffer.from('Summary\r\nEvidence\r\n');
  fs.writeFileSync(raw, rawBytes);

  const result = run(writeArgs(output, 'DONE', ['--from-codex-output', raw]));

  assertOk(result);
  assert.doesNotMatch(result.stderr, /stripped.*host label/i);
  assert.deepEqual(fs.readFileSync(raw), rawBytes);
  assert.deepEqual(fs.readFileSync(output), Buffer.from('Summary\r\nEvidence\r\nSTATUS: DONE\r\n'));
  assertOk(run(['check', '--file', output]));
});

test('assembles BLOCKED from a raw body, blank line, and one EOF host label', t => {
  const dir = tempDir(t);
  const raw = path.join(dir, 'raw.txt');
  const output = path.join(dir, 'report.md');
  const rawBytes = Buffer.from(`Summary\n\nEvidence\n\n${labelLine({ ...CODEX_LABEL, workflow: null, intents: ['fix', 'lookup'], contextDependent: false })}`);
  const body = rawBytes.subarray(0, rawBytes.lastIndexOf(Buffer.from('<!-- harness-label')));
  fs.writeFileSync(raw, rawBytes);

  const result = run(writeArgs(output, 'BLOCKED', ['--from-codex-output', raw], '--reason', 'verification unavailable'));

  assertOk(result);
  assert.match(result.stderr, /stripped.*host label/i);
  assert.deepEqual(fs.readFileSync(raw), rawBytes);
  assert.deepEqual(fs.readFileSync(output), Buffer.concat([body, Buffer.from('STATUS: BLOCKED: verification unavailable\n')]));
  assertOk(run(['check', '--file', output]));
});

test('497 accepts the live codex -o shape: STATUS, one blank line, then the EOF host label', t => {
  const dir = tempDir(t);
  const raw = path.join(dir, 'raw.txt');
  const output = path.join(dir, 'report.md');
  fs.writeFileSync(raw, `probe ok\nSTATUS: DONE\n\n${VALID_LABEL}`);

  const result = run(writeArgs(output, 'DONE', ['--from-codex-output', raw]));

  assertOk(result);
  assert.equal(fs.readFileSync(output, 'utf8'), 'probe ok\nSTATUS: DONE\n');
  assertOk(run(['check', '--file', output]));
});

test('441-A accepts trailing ASCII spaces or tabs on raw Codex STATUS and writes canonical report bytes', t => {
  const dir = tempDir(t);
  const raw = path.join(dir, 'raw.txt');
  const output = path.join(dir, 'report.md');

  // P498-F shape: raw STATUS: BLOCKED: <reason> followed by two trailing ASCII spaces.
  const blockedRaw = Buffer.from('Summary\nSTATUS: BLOCKED: verification unavailable  \n');
  fs.writeFileSync(raw, blockedRaw);
  const blockedResult = run(writeArgs(output, 'BLOCKED', ['--from-codex-output', raw], '--reason', 'verification unavailable'));
  assertOk(blockedResult);
  assert.deepEqual(fs.readFileSync(raw), blockedRaw);
  assert.deepEqual(fs.readFileSync(output), Buffer.from('Summary\nSTATUS: BLOCKED: verification unavailable\n'));
  assertOk(run(['check', '--file', output]));

  // Padded STATUS: DONE with a trailing ASCII tab.
  const doneTabRaw = Buffer.from('Summary\nSTATUS: DONE\t\n');
  fs.writeFileSync(raw, doneTabRaw);
  const doneTabResult = run(writeArgs(output, 'DONE', ['--from-codex-output', raw]));
  assertOk(doneTabResult);
  assert.deepEqual(fs.readFileSync(raw), doneTabRaw);
  assert.deepEqual(fs.readFileSync(output), Buffer.from('Summary\nSTATUS: DONE\n'));
  assertOk(run(['check', '--file', output]));

  // Raw Codex input remains normalized for both outcomes and padding forms.
  for (const [rawStatus, status, reason, expected] of [
    ['STATUS: DONE  ', 'DONE', null, 'STATUS: DONE'],
    ['STATUS: BLOCKED: verification unavailable\t', 'BLOCKED', 'verification unavailable', 'STATUS: BLOCKED: verification unavailable'],
  ]) {
    fs.writeFileSync(raw, `Summary\n${rawStatus}\n`);
    const args = writeArgs(output, status, ['--from-codex-output', raw], ...(reason ? ['--reason', reason] : []));
    assertOk(run(args));
    assert.deepEqual(fs.readFileSync(output), Buffer.from(`Summary\n${expected}\n`));
    assertOk(run(['check', '--file', output]));
  }

  // Padded STATUS: BLOCKED followed by a blank line and an EOF host label.
  const labeledRaw = Buffer.from(`Summary\nSTATUS: BLOCKED: verification unavailable \t\n\n${VALID_LABEL}\n`);
  fs.writeFileSync(raw, labeledRaw);
  const labeledResult = run(writeArgs(output, 'BLOCKED', ['--from-codex-output', raw], '--reason', 'verification unavailable'));
  assertOk(labeledResult);
  assert.match(labeledResult.stderr, /stripped.*host label/i);
  assert.deepEqual(fs.readFileSync(raw), labeledRaw);
  assert.deepEqual(fs.readFileSync(output), Buffer.from('Summary\nSTATUS: BLOCKED: verification unavailable\n'));
  assertOk(run(['check', '--file', output]));
});

test('rejects embedded STATUS in body without changing an existing target', t => {
  const dir = tempDir(t);
  const output = path.join(dir, 'report.md');
  const before = Buffer.from('Keep this report\nSTATUS: DONE\n');
  fs.writeFileSync(output, before);
  const result = run(writeArgs(output, 'DONE', ['--context', 'Summary\nSTATUS: DONE']));
  assertRejected(result, /STATUS/);
  assert.deepEqual(fs.readFileSync(output), before);
  assert.deepEqual(fs.readdirSync(dir), ['report.md']);
});

test('rejects label markers and malformed or duplicate body controls without creating an artifact', t => {
  const dir = tempDir(t);
  const output = path.join(dir, 'report.md');
  for (const body of [
    'Summary <!-- harness-label {"v":1} -->',
    'STATUS: broken',
    'STATUS: DONE\nSTATUS: DONE',
  ]) {
    assertRejected(run(writeArgs(output, 'DONE', ['--context', body])));
    assert.equal(fs.existsSync(output), false);
  }
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('rejects missing, blank, multiline, or unused outcome reasons without changing the target', t => {
  const dir = tempDir(t);
  const output = path.join(dir, 'report.md');
  const before = Buffer.from('Existing\nSTATUS: DONE\n');
  fs.writeFileSync(output, before);
  const cases = [
    ['BLOCKED', ['--context', 'body']],
    ['1', ['--context', 'body'], '--reason', '   '],
    ['BLOCKED', ['--context', 'body'], '--reason', 'line one\nline two'],
    ['DONE', ['--context', 'body'], '--reason', 'not used'],
    ['DONE\nSTATUS: BLOCKED: injected', ['--context', 'body']],
  ];
  for (const [status, mode, ...extra] of cases) {
    assertRejected(run(writeArgs(output, status, mode, ...extra)));
    assert.deepEqual(fs.readFileSync(output), before);
  }
});

test('464 rejects unrecognized terminal label schemas before touching report or raw evidence', t => {
  const dir = tempDir(t);
  const raw = path.join(dir, 'raw.txt');
  const output = path.join(dir, 'report.md');
  const before = Buffer.from('Keep this report\nSTATUS: DONE\n');
  fs.writeFileSync(output, before);
  const invalid = [
    {},
    { note: 'unrelated' },
    { v: 1 },
    { validity: 'actionable' },
    { ...CODEX_LABEL, v: 2 },
    { ...CODEX_LABEL, validity: 'unknown' },
    { ...CODEX_LABEL, tier: 'tier9' },
    { ...CODEX_LABEL, workflow: 'unknown' },
    { ...CODEX_LABEL, workflow: 'deferred' },
    { ...CODEX_LABEL, intents: 'fix' },
    { ...CODEX_LABEL, skills: [42] },
    [],
  ];
  for (const [label, reason] of [
    ...invalid.map(value => [labelLine(value), /recognized.*harness-label/]),
    ['<!-- harness-label {bad json} -->', /valid JSON/],
  ]) {
    const rawBytes = Buffer.from(`Summary\nSTATUS: DONE\n${label}\n`);
    fs.writeFileSync(raw, rawBytes);
    assertRejected(run(writeArgs(output, 'DONE', ['--from-codex-output', raw])), reason);
    assert.deepEqual(fs.readFileSync(raw), rawBytes);
    assert.deepEqual(fs.readFileSync(output), before);
  }
});

test('rejects mismatched, malformed, duplicate, or trailing Codex controls and preserves both files', t => {
  const dir = tempDir(t);
  const raw = path.join(dir, 'raw.txt');
  const output = path.join(dir, 'report.md');
  const before = Buffer.from('Keep this report\nSTATUS: DONE\n');
  fs.writeFileSync(output, before);
  const invalidRaw = [
    ['Summary\nSTATUS: BLOCKED: wrong reason\n', 'DONE'],
    ['Summary\nSTATUS: BLOCKED: wrong reason\n', 'BLOCKED', '--reason', 'expected reason'],
    ['Summary\nSTATUS: BLOCKED: wrong reason  \n', 'BLOCKED', '--reason', 'expected reason'],
    ['Summary\nSTATUS: BLOCKED:   expected reason  \n', 'BLOCKED', '--reason', 'expected reason'],
    ['Summary\nSTATUS: DONE\u00a0\n', 'DONE'],
    ['Summary\nSTATUS: BLOCKED: expected reason\u00a0\n', 'BLOCKED', '--reason', 'expected reason'],
    ['Summary\nSTATUS:  DONE  \n', 'DONE'],
    ['Summary\nSTATUS: FINISHED\n', 'DONE'],
    ['Summary\nSTATUS: malformed\nSTATUS: DONE\n', 'DONE'],
    ['Summary\nSTATUS: DONE  \nSTATUS: DONE\n', 'DONE'],
    ['Summary\nSTATUS: DONE\nSTATUS: DONE\n', 'DONE'],
    ['Summary\nSTATUS: DONE  \n\n', 'DONE'],
    ['Summary\nSTATUS: DONE\n\n', 'DONE'],
    ['Summary\nSTATUS: DONE  \ntext after status\n', 'DONE'],
    ['Summary\nSTATUS: DONE\ntext after status\n', 'DONE'],
    [`Summary\nSTATUS: DONE  ${VALID_LABEL}`, 'DONE'],
    [`Summary\nSTATUS: DONE\ntext\n${VALID_LABEL}`, 'DONE'],
    [`Summary\nSTATUS: DONE\n${VALID_LABEL}\n${VALID_LABEL}\n`, 'DONE'],
    [`Summary\nSTATUS: DONE\n${VALID_LABEL}\ntrailing text`, 'DONE'],
    [`Summary ${VALID_LABEL}\nSTATUS: DONE\n`, 'DONE'],
    ['Summary\nSTATUS: DONE\n<!-- unrelated metadata -->\n', 'DONE'],
  ];
  for (const [contents, status, ...extra] of invalidRaw) {
    const rawBytes = Buffer.from(contents);
    fs.writeFileSync(raw, rawBytes);
    assertRejected(run(writeArgs(output, status, ['--from-codex-output', raw], ...extra)));
    assert.deepEqual(fs.readFileSync(raw), rawBytes);
    assert.deepEqual(fs.readFileSync(output), before);
  }

  fs.rmSync(output);
  fs.writeFileSync(raw, 'Summary\nSTATUS: BLOCKED: wrong reason\n');
  assertRejected(run(writeArgs(output, 'BLOCKED', ['--from-codex-output', raw], '--reason', 'expected reason')));
  assert.equal(fs.existsSync(output), false);
});

test('rejects raw-input/output aliases', t => {
  const dir = tempDir(t);
  const raw = path.join(dir, 'raw.txt');
  const before = Buffer.from('Summary\nSTATUS: DONE\n');
  fs.writeFileSync(raw, before);
  assertRejected(run(writeArgs(raw, 'DONE', ['--from-codex-output', raw])), /alias/i);
  assert.deepEqual(fs.readFileSync(raw), before);
});

test('rejects a body-file/output alias before replacing the source', t => {
  const dir = tempDir(t);
  const body = path.join(dir, 'body.md');
  const before = Buffer.from('Summary');
  fs.writeFileSync(body, before);
  assertRejected(run(writeArgs(body, 'DONE', ['--body-file', body])), /alias/i);
  assert.deepEqual(fs.readFileSync(body), before);
});

test('requires exactly one body mode and rejects conflicting reason flags', t => {
  const dir = tempDir(t);
  const output = path.join(dir, 'report.md');
  assertRejected(run(['write', '--output', output, '--status', 'DONE']));
  assertRejected(run(['write', '--output', output, '--status', 'DONE', '--context', 'body', '--body-file', 'body.md']));
  assertRejected(run(writeArgs(output, 'BLOCKED', ['--context', 'body'], '--reason', 'one', '--error', 'two')));
  assert.equal(fs.existsSync(output), false);
});

test('check accepts one terminal status with LF or CRLF and rejects other control layouts', t => {
  const dir = tempDir(t);
  const file = path.join(dir, 'report.md');
  for (const valid of ['Summary\nSTATUS: DONE', 'Summary\nSTATUS: DONE\n', 'Summary\r\nSTATUS: BLOCKED: reason\r\n']) {
    fs.writeFileSync(file, valid);
    assertOk(run(['check', '--file', file]));
  }
  for (const invalid of [
    'Summary',
    'Summary\nSTATUS: DONE  ',
    'Summary\nSTATUS: DONE\t',
    'Summary\nSTATUS: BLOCKED: reason  ',
    'Summary\nSTATUS: BLOCKED: reason\t',
    'Summary\nSTATUS: BLOCKED:  reason',
    'Summary\nSTATUS: BLOCKED: reason ',
    'Summary\n STATUS: DONE',
    'Summary\nSTATUS: DONE\n\n',
    'Summary\nSTATUS: DONE\ntrailing',
    'Summary\nSTATUS: DONE\nSTATUS: DONE',
    'Summary\nSTATUS: BLOCKED:   ',
    'Summary\nSTATUS: FINISHED',
    'Summary\nSTATUS: DONE\n<!-- harness-label {"v":1} -->',
    '<!-- harness-label {"v":1} -->\nSummary\nSTATUS: DONE',
  ]) {
    fs.writeFileSync(file, invalid);
    assertRejected(run(['check', '--file', file]));
  }
});

test('returns actionable errors for missing input and a bad output path', t => {
  const dir = tempDir(t);
  const missingBody = path.join(dir, 'missing.md');
  const badOutput = path.join(dir, 'missing-parent', 'report.md');
  assertRejected(run(writeArgs(path.join(dir, 'report.md'), 'DONE', ['--body-file', missingBody])), /read|open|ENOENT/i);
  assertRejected(run(writeArgs(badOutput, 'DONE', ['--context', 'Summary'])), /write|publish|ENOENT|directory/i);
  assert.equal(fs.existsSync(path.dirname(badOutput)), false);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('a staged read-back failure leaves an existing report byte-identical and removes staging data', t => {
  const dir = tempDir(t);
  const output = path.join(dir, 'report.md');
  const before = Buffer.from('Existing\nSTATUS: DONE\n');
  fs.writeFileSync(output, before);
  const hook = readbackHook(dir);
  const result = run(writeArgs(output, 'DONE', ['--context', 'New body']), {
    preload: hook,
    env: { ...process.env, REPORT_WRITER_FAIL_PATH: output, REPORT_WRITER_FAIL_MODE: 'staged' },
  });
  assertRejected(result, /controlled read-back failure/);
  assert.deepEqual(fs.readFileSync(output), before);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['fail-readback.cjs', 'report.md']);
});

test('a published read-back failure is nonzero and keeps raw evidence intact', t => {
  const dir = tempDir(t);
  const raw = path.join(dir, 'raw.txt');
  const output = path.join(dir, 'report.md');
  const rawBytes = Buffer.from('Summary\nSTATUS: DONE\n');
  fs.writeFileSync(raw, rawBytes);
  const hook = readbackHook(dir);
  const result = run(writeArgs(output, 'DONE', ['--from-codex-output', raw]), {
    preload: hook,
    env: { ...process.env, REPORT_WRITER_FAIL_PATH: output, REPORT_WRITER_FAIL_MODE: 'published' },
  });
  assertRejected(result, /published.*verify|read-back/i);
  assert.deepEqual(fs.readFileSync(raw), rawBytes);
  assert.equal(fs.readFileSync(output, 'utf8'), 'Summary\nSTATUS: DONE\n');
});

test('a status line in a code fence that is still open does not end a report', t => {
  const file = path.join(tempDir(t), 'report.md');
  for (const [text, valid] of [
    ['Example:\n~~~\nSTATUS: DONE\n', false],
    ['```js\ncode\n~~~\nSTATUS: DONE\n', false],
    ['```js\n~~~\n```\n\nSTATUS: DONE\n', true],
    ['~~~~\n~~~\n~~~~\nSTATUS: DONE\n', true],
  ]) {
    fs.writeFileSync(file, text);
    const result = run(['check', '--file', file]);
    assert.equal(result.status === 0, valid, `${JSON.stringify(text)}: ${result.stdout}${result.stderr}`);
  }
});

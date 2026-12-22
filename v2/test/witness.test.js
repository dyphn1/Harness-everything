'use strict';

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { harnessHome, repoRoot, stateDir } = require('../lib/paths');
const {
  treeHash,
  matchesCommand,
  isTestCommand,
  record,
  recordItemAccept,
  readItemWitness,
  gap,
  observe,
  deliver,
} = require('../lib/witness');

function git(cwd, args) {
  const res = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed (${res.status}): ${res.stderr}`);
  }
  return (res.stdout || '').trim();
}

function makeTempRoot() {
  return fs.realpathSync.native(
    fs.mkdtempSync(path.join(os.tmpdir(), 'harness-witness-test-'))
  );
}

function initRepo(dir) {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, ['init']);
  git(dir, ['config', 'user.email', 'test@example.com']);
  git(dir, ['config', 'user.name', 'Test User']);
  fs.writeFileSync(path.join(dir, '.gitignore'), '*.log\n.harness/drafts/\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'README.md'), '# Test Repo\n', 'utf8');
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'app.js'), 'exports.ok = true;\n', 'utf8');
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-m', 'chore: initial commit']);
}

function isOutside(root, target) {
  const rel = path.relative(root, target);
  return rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel);
}

describe('v2 witness + observation log', () => {
  let tmpRoot;
  let prevHarnessHome;
  let repo;
  const fp = { test_cmd: 'npm test', host: 'claude-code' };

  beforeEach(() => {
    tmpRoot = makeTempRoot();
    prevHarnessHome = process.env.HARNESS_HOME;
    process.env.HARNESS_HOME = path.join(tmpRoot, 'harness-home');
    repo = path.join(tmpRoot, 'repo');
    initRepo(repo);
  });

  afterEach(() => {
    if (prevHarnessHome === undefined) {
      delete process.env.HARNESS_HOME;
    } else {
      process.env.HARNESS_HOME = prevHarnessHome;
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('case 0: treeHash works in a linked worktree (.git is a file) and leaves real index untouched', () => {
    const wt = path.join(tmpRoot, 'linked-wt');
    git(repo, ['worktree', 'add', wt, '-b', 'wt-branch']);
    assert.equal(fs.statSync(path.join(wt, '.git')).isFile(), true);

    assert.equal(git(wt, ['diff', '--cached', '--name-only']), '');
    const h1 = treeHash(wt);
    assert.match(h1, /^[0-9a-f]{40}$/);
    assert.equal(git(wt, ['diff', '--cached', '--name-only']), '');

    fs.writeFileSync(path.join(wt, 'src', 'app.js'), 'exports.ok = 2;\n', 'utf8');
    const h2 = treeHash(wt);
    assert.match(h2, /^[0-9a-f]{40}$/);
    assert.notEqual(h2, h1);
    assert.equal(git(wt, ['diff', '--cached', '--name-only']), '');
  });

  it('case 1 & 2: treeHash equality, edits, untracked, gitignored, and untouched real index', () => {
    assert.equal(git(repo, ['diff', '--cached', '--name-only']), '');
    const h1 = treeHash(repo);
    const h2 = treeHash(repo);
    assert.match(h1, /^[0-9a-f]{40}$/);
    assert.equal(h1, h2);
    assert.equal(git(repo, ['diff', '--cached', '--name-only']), '');

    // Edit tracked file
    fs.writeFileSync(path.join(repo, 'src', 'app.js'), 'exports.ok = false;\n', 'utf8');
    const hEdit = treeHash(repo);
    assert.notEqual(hEdit, h1);
    assert.equal(git(repo, ['diff', '--cached', '--name-only']), '');

    // Add untracked file
    fs.writeFileSync(path.join(repo, 'src', 'extra.js'), 'exports.x = 1;\n', 'utf8');
    const hUntracked = treeHash(repo);
    assert.notEqual(hUntracked, hEdit);
    assert.equal(git(repo, ['diff', '--cached', '--name-only']), '');

    // Add gitignored file -> treeHash unchanged
    fs.writeFileSync(path.join(repo, 'debug.log'), 'ignored line\n', 'utf8');
    const hIgnored = treeHash(repo);
    assert.equal(hIgnored, hUntracked);
    assert.equal(git(repo, ['diff', '--cached', '--name-only']), '');
  });

  it('case 3: treeHash outside git returns null', () => {
    const nonGit = path.join(tmpRoot, 'not-a-repo');
    fs.mkdirSync(nonGit, { recursive: true });
    assert.equal(repoRoot(nonGit), null);
    assert.equal(treeHash(nonGit), null);
  });

  it('case 4: gap returns null when there are no edits', () => {
    record(repo, { session: 's4', kind: 'session-start' });
    assert.equal(gap(repo, 's4', fp), null);
  });

  it('case 5: gap returns null after edit followed by passing test run on same tree', () => {
    record(repo, { session: 's5', kind: 'session-start' });
    const target = path.join(repo, 'src', 'app.js');
    fs.writeFileSync(target, 'exports.ok = 5;\n', 'utf8');
    record(repo, { session: 's5', kind: 'edit', path: target });
    record(repo, { session: 's5', kind: 'run', cmd: 'npm test', exitCode: 0 });
    assert.equal(gap(repo, 's5', fp), null);
  });

  it('case 6: gap returns message when edit occurs after passing test run', () => {
    record(repo, { session: 's6', kind: 'session-start' });
    record(repo, { session: 's6', kind: 'run', cmd: 'npm test', exitCode: 0 });
    const target = path.join(repo, 'src', 'app.js');
    fs.writeFileSync(target, 'exports.ok = 6;\n', 'utf8');
    record(repo, { session: 's6', kind: 'edit', path: target });

    const msg = gap(repo, 's6', fp);
    assert.equal(
      msg,
      'Harness: files changed but no passing test run on the current tree. Run the tests that cover your change (full suite: npm test), or say why not.'
    );
  });

  it('case 7: gap returns message on failing test run (exit 1)', () => {
    record(repo, { session: 's7', kind: 'session-start' });
    const target = path.join(repo, 'src', 'app.js');
    fs.writeFileSync(target, 'exports.ok = 7;\n', 'utf8');
    record(repo, { session: 's7', kind: 'edit', path: target });
    record(repo, { session: 's7', kind: 'run', cmd: 'npm test', exitCode: 1 });

    assert.ok(gap(repo, 's7', fp));
  });

  it('case 8: gap returns message on non-test command exit 0 (ls)', () => {
    record(repo, { session: 's8', kind: 'session-start' });
    const target = path.join(repo, 'src', 'app.js');
    fs.writeFileSync(target, 'exports.ok = 8;\n', 'utf8');
    record(repo, { session: 's8', kind: 'edit', path: target });
    record(repo, { session: 's8', kind: 'run', cmd: 'ls', exitCode: 0 });

    assert.ok(gap(repo, 's8', fp));
  });

  it('case 9: other session passing run does not satisfy gap', () => {
    record(repo, { session: 's9-a', kind: 'session-start' });
    const target = path.join(repo, 'src', 'app.js');
    fs.writeFileSync(target, 'exports.ok = 9;\n', 'utf8');
    record(repo, { session: 's9-a', kind: 'edit', path: target });

    record(repo, { session: 's9-b', kind: 'session-start' });
    record(repo, { session: 's9-b', kind: 'run', cmd: 'npm test', exitCode: 0 });

    assert.ok(gap(repo, 's9-a', fp));
  });

  it('case 9a: gap returns null when fp.test_cmd is null', () => {
    record(repo, { session: 's9a', kind: 'session-start' });
    const target = path.join(repo, 'src', 'app.js');
    fs.writeFileSync(target, 'exports.ok = 91;\n', 'utf8');
    record(repo, { session: 's9a', kind: 'edit', path: target });

    assert.equal(gap(repo, 's9a', { test_cmd: null }), null);
  });

  it('case 9b: gap returns null when only README.md is edited', () => {
    record(repo, { session: 's9b', kind: 'session-start' });
    const readme = path.join(repo, 'README.md');
    fs.writeFileSync(readme, '# Updated Docs\n', 'utf8');
    record(repo, { session: 's9b', kind: 'edit', path: readme });

    assert.equal(gap(repo, 's9b', fp), null);
  });

  it('case 9c: file changed via Bash only (no edit record) triggers gap, then clears after passing test on same tree', () => {
    record(repo, { session: 's9c', kind: 'session-start' });
    fs.writeFileSync(path.join(repo, 'src', 'app.js'), 'exports.ok = 93;\n', 'utf8');

    assert.ok(gap(repo, 's9c', fp));

    record(repo, { session: 's9c', kind: 'run', cmd: 'npm test', exitCode: 0 });
    assert.equal(gap(repo, 's9c', fp), null);
  });

  it('case 9d: gitignored edit does not trigger gap even when recorded after a passing test', () => {
    record(repo, { session: 's9d', kind: 'session-start' });
    const hBefore = treeHash(repo);
    record(repo, { session: 's9d', kind: 'run', cmd: 'npm test', exitCode: 0 });

    const ignored = path.join(repo, 'debug.log');
    fs.writeFileSync(ignored, 'local log\n', 'utf8');
    record(repo, { session: 's9d', kind: 'edit', path: ignored });
    assert.equal(treeHash(repo), hBefore);

    assert.equal(gap(repo, 's9d', fp), null);
  });

  it('case 9e: stateDir is outside the repo and repeated record() does not change treeHash', () => {
    const dir = stateDir(repo);
    assert.equal(isOutside(repoRoot(repo), dir), true);
    assert.equal(dir.startsWith(harnessHome()), true);

    const hBefore = treeHash(repo);
    record(repo, { session: 's9e', kind: 'session-start' });
    record(repo, { session: 's9e', kind: 'edit', path: path.join(repo, 'src', 'app.js') });
    record(repo, { session: 's9e', kind: 'run', cmd: 'npm test', exitCode: 0 });
    const hAfter = treeHash(repo);
    assert.equal(hAfter, hBefore);
  });

  it('case 10: isTestCommand matches positive and negative test commands', () => {
    const positives = [
      'npm test',
      'npm run test:unit',
      'pnpm verify:all',
      'node --test x',
      'pytest -q',
      'go test ./...',
      'cargo test',
    ];
    for (const cmd of positives) {
      assert.equal(isTestCommand(cmd, fp), true, `expected true for: ${cmd}`);
    }

    const negatives = [
      'npm install',
      'echo test',
      'git commit -m test',
    ];
    for (const cmd of negatives) {
      assert.equal(isTestCommand(cmd, fp), false, `expected false for: ${cmd}`);
    }

    assert.equal(isTestCommand('custom-runner --all', { test_cmd: 'custom-runner' }), true);
  });

  it('F1a: git commit message mentioning fp.test_cmd does not satisfy gap or pass observe', () => {
    record(repo, { session: 's-f1a', kind: 'session-start' });
    const target = path.join(repo, 'src', 'app.js');
    fs.writeFileSync(target, 'exports.ok = 101;\n', 'utf8');
    record(repo, { session: 's-f1a', kind: 'edit', path: target });
    record(repo, {
      session: 's-f1a',
      kind: 'run',
      cmd: 'git commit -m "fix: make npm test pass"',
      exitCode: 0,
    });

    const msg = gap(repo, 's-f1a', fp);
    assert.equal(
      msg,
      'Harness: files changed but no passing test run on the current tree. Run the tests that cover your change (full suite: npm test), or say why not.'
    );
    const obs = observe(repo, { session: 's-f1a', host: 'claude-code', fp });
    assert.equal(obs.witness_pass, false);
  });

  it('F1b: isTestCommand rejects quoted test commands in non-test invocations', () => {
    const negatives = [
      'echo "npm test"',
      "git commit -m 'pytest later'",
      'grep -r "npm test" .',
    ];
    for (const cmd of negatives) {
      assert.equal(isTestCommand(cmd, fp), false, `expected false for: ${cmd}`);
    }
  });

  it('ignores ignored and outside edit witnesses, and reminds once per tree hash', () => {
    fs.writeFileSync(path.join(repo, '.gitignore'), 'ignored/\n');
    fs.mkdirSync(path.join(repo, 'ignored'), { recursive: true });
    const outside = path.join(path.dirname(repo), 'outside.js'); fs.writeFileSync(outside, 'change');
    record(repo, { session: 'noise', kind: 'session-start' });
    record(repo, { session: 'noise', kind: 'edit', path: path.join(repo, 'ignored/x.js') });
    record(repo, { session: 'noise', kind: 'edit', path: outside });
    assert.equal(gap(repo, 'noise', fp), null);
    const tracked = path.join(repo, 'src/x.js'); fs.mkdirSync(path.dirname(tracked), { recursive: true }); fs.writeFileSync(tracked, 'change');
    record(repo, { session: 'noise', kind: 'edit', path: tracked });
    assert.match(gap(repo, 'noise', fp), /no passing test run/);
    assert.match(gap(repo, 'noise', fp), /no passing test run/);
    fs.writeFileSync(tracked, 'changed again');
    assert.match(gap(repo, 'noise', fp), /no passing test run/);
  });

  it('F1c: isTestCommand accepts fp.test_cmd at command boundaries and with env prefix', () => {
    const positives = [
      'npm test',
      'cd sub && npm test',
      'npm test -- --grep x',
      'CI=1 npm test',
    ];
    for (const cmd of positives) {
      assert.equal(isTestCommand(cmd, fp), true, `expected true for: ${cmd}`);
    }
  });

  it('F3a: isTestCommand accepts direct node test script execution', () => {
    const positives = [
      'node ci/smoke.test.js',
      'node v2/test/x.test.mjs',
    ];
    for (const cmd of positives) {
      assert.equal(isTestCommand(cmd, fp), true, `expected true for: ${cmd}`);
    }
  });

  it('case 11: observe appends one JSON line with spec fields and unique session deliveries', () => {
    deliver(repo, {
      session: 's11',
      phase: 'session-start',
      exp_ids: ['exp-1', 'exp-2'],
      channel: 'additionalContext',
    });
    deliver(repo, {
      session: 's11',
      phase: 'pre-action',
      exp_ids: ['exp-2', 'exp-3'],
      channel: 'additionalContext',
    });
    deliver(repo, {
      session: 'other-session',
      phase: 'pre-action',
      exp_ids: ['exp-other'],
      channel: 'additionalContext',
    });

    record(repo, { session: 's11', kind: 'session-start' });
    const expectedHash = treeHash(repo);
    const returned = observe(repo, { session: 's11', host: 'claude-code', fp });

    const obsFile = path.join(stateDir(repo), 'observations.jsonl');
    const lines = fs.readFileSync(obsFile, 'utf8').trim().split(/\r?\n/);
    assert.equal(lines.length, 1);

    const parsed = JSON.parse(lines[0]);
    assert.deepEqual(parsed, returned);
    assert.equal(typeof parsed.ts, 'string');
    assert.equal(parsed.session, 's11');
    assert.equal(parsed.host, 'claude-code');
    assert.deepEqual(parsed.delivered_exp_ids, ['exp-1', 'exp-2', 'exp-3']);
    assert.equal(parsed.final_tree_hash, expectedHash);
    assert.equal(parsed.witness_pass, true);

    // Unverified edit makes subsequent observe() record witness_pass: false
    const edited = path.join(repo, 'src', 'app.js');
    fs.writeFileSync(edited, 'exports.ok = 11;\n', 'utf8');
    record(repo, { session: 's11', kind: 'edit', path: edited });
    const failedObs = observe(repo, { session: 's11', host: 'claude-code', fp });
    assert.equal(failedObs.witness_pass, false);
    const allLines = fs.readFileSync(obsFile, 'utf8').trim().split(/\r?\n/);
    assert.equal(allLines.length, 2);
    assert.deepEqual(JSON.parse(allLines[1]), failedObs);
  });

  it('record(edit) ignores paths outside repo or under .harness/ and stores repo-relative posix paths', () => {
    const outside = path.join(tmpRoot, 'outside.js');
    fs.writeFileSync(outside, 'x\n', 'utf8');
    assert.equal(record(repo, { session: 's-filter', kind: 'edit', path: outside }), null);

    const harnessFile = path.join(repo, '.harness', 'experiences', 'e.json');
    fs.mkdirSync(path.dirname(harnessFile), { recursive: true });
    fs.writeFileSync(harnessFile, '{}', 'utf8');
    assert.equal(record(repo, { session: 's-filter', kind: 'edit', path: harnessFile }), null);

    const dotdotCache = path.join(repo, '..cache', 'item.js');
    fs.mkdirSync(path.dirname(dotdotCache), { recursive: true });
    fs.writeFileSync(dotdotCache, 'x\n', 'utf8');
    const dotdotRec = record(repo, { session: 's-filter', kind: 'edit', path: dotdotCache });
    assert.equal(dotdotRec.path, '..cache/item.js');

    const inside = path.join(repo, 'src', 'app.js');
    const rec = record(repo, { session: 's-filter', kind: 'edit', path: inside });
    assert.equal(rec.path, 'src/app.js');
  });

  it('S2-2: matchesCommand is boundary-aware and strips quoted strings', () => {
    const target = 'node --test x.test.js';
    const positives = [
      'node --test x.test.js',
      'cd a && node --test x.test.js',
      'CI=1 node --test x.test.js',
      'echo hi; node --test x.test.js --watch',
      'false || A=1 B=2 node --test x.test.js',
    ];
    for (const cmd of positives) {
      assert.equal(matchesCommand(cmd, target), true, `expected true for: ${cmd}`);
    }

    const negatives = [
      'echo "node --test x.test.js"',
      "git commit -m 'node --test x.test.js'",
      'node --test x.test.js2',
      'echo node --test x.test.js',
      'node --test x_test_js',
      '',
      null,
    ];
    for (const cmd of negatives) {
      assert.equal(matchesCommand(cmd, target), false, `expected false for: ${String(cmd)}`);
    }
    assert.equal(matchesCommand(target, ''), false);
    assert.equal(matchesCommand(target, null), false);
  });

  it('S2-2: recordItemAccept and readItemWitness round-trip, handle missing, and skip malformed lines', () => {
    const boardDir = path.join(tmpRoot, 'board');
    assert.deepEqual(readItemWitness(boardDir, 's2-2-item'), []);

    const h1 = treeHash(repo);
    const r1 = recordItemAccept(boardDir, 's2-2-item', {
      session: 'cli',
      cmd: 'node --test v2/test/witness.test.js',
      exitCode: 1,
      treeHash: h1,
      durationMs: 85,
      outOfScope: ['src/other.js'],
    });
    const r2 = recordItemAccept(boardDir, 's2-2-item', {
      session: 'hook',
      cmd: 'node --test v2/test/witness.test.js',
      exitCode: 0,
      treeHash: h1,
      durationMs: 42,
      outOfScope: [],
    });

    const witnessFile = path.join(boardDir, 'witness', 's2-2-item.jsonl');
    assert.equal(fs.existsSync(witnessFile), true);
    fs.appendFileSync(witnessFile, '{"broken json\nnot-json\n\nnull\n', 'utf8');

    const rows = readItemWitness(boardDir, 's2-2-item');
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[0], r1);
    assert.deepEqual(rows[1], r2);
    assert.equal(rows[0].kind, 'accept');
    assert.equal(rows[0].item, 's2-2-item');
    assert.equal(rows[0].exitCode, 1);
    assert.deepEqual(rows[0].outOfScope, ['src/other.js']);
    assert.equal(rows[1].exitCode, 0);

    const minimal = recordItemAccept(boardDir, 's2-2-min', { cmd: 'npm test', exitCode: 0 });
    assert.equal(minimal.session, 'cli');
    assert.equal(minimal.treeHash, null);
    assert.equal(minimal.durationMs, null);
    assert.deepEqual(minimal.outOfScope, []);
  });

  it('S2-2: deliver and observe pass through optional item field and omit when absent', () => {
    const dWithItem = deliver(repo, {
      session: 's-item',
      phase: 'session-start',
      exp_ids: ['exp-a'],
      channel: 'additionalContext',
      item: 's2-2-item',
    });
    const dWithoutItem = deliver(repo, {
      session: 's-item',
      phase: 'pre-action',
      exp_ids: [],
      channel: 'additionalContext',
    });
    assert.equal(dWithItem.item, 's2-2-item');
    assert.equal(Object.prototype.hasOwnProperty.call(dWithoutItem, 'item'), false);

    record(repo, { session: 's-item', kind: 'session-start' });
    const oWithItem = observe(repo, {
      session: 's-item',
      host: 'claude-code',
      fp,
      item: 's2-2-item',
      witness_pass: true,
    });
    const oWithoutItem = observe(repo, {
      session: 's-item',
      host: 'claude-code',
      fp,
      witness_pass: false,
    });
    assert.equal(oWithItem.item, 's2-2-item');
    assert.equal(Object.prototype.hasOwnProperty.call(oWithoutItem, 'item'), false);

    const delLines = fs
      .readFileSync(path.join(stateDir(repo), 'deliveries.jsonl'), 'utf8')
      .trim()
      .split(/\r?\n/)
      .map(JSON.parse);
    assert.deepEqual(delLines, [dWithItem, dWithoutItem]);

    const obsLines = fs
      .readFileSync(path.join(stateDir(repo), 'observations.jsonl'), 'utf8')
      .trim()
      .split(/\r?\n/)
      .map(JSON.parse);
    assert.deepEqual(obsLines, [oWithItem, oWithoutItem]);
  });

  it('treeHash ignores .harness/board and .harness/drafts even when the repo does not gitignore them', () => {
    fs.writeFileSync(path.join(repo, '.gitignore'), '*.log\n', 'utf8');
    git(repo, ['add', '-A']); git(repo, ['commit', '-m', 'chore: drop ignore']);
    const before = treeHash(repo);
    fs.mkdirSync(path.join(repo, '.harness', 'board', 'witness'), { recursive: true });
    fs.writeFileSync(path.join(repo, '.harness', 'board', 'witness', 'a.jsonl'), '{"kind":"accept"}\n', 'utf8');
    fs.mkdirSync(path.join(repo, '.harness', 'drafts'), { recursive: true });
    fs.writeFileSync(path.join(repo, '.harness', 'drafts', 'd.json'), '{}', 'utf8');
    assert.equal(treeHash(repo), before);
    fs.writeFileSync(path.join(repo, 'src', 'app.js'), 'exports.ok = false;\n', 'utf8');
    assert.notEqual(treeHash(repo), before);
  });
});

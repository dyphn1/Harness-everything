'use strict';

// Contract tests for the code-review diff view helper (#632).
// Fixture repositories are built under the OS temp directory with fixed commit
// dates, and the CLI runs through its real entry path (spawn) as well as the
// exported function. Results are reviewer input only and never gate anything.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const CLI = path.resolve(__dirname, '../skills/verification/code-review/scripts/diff-view.js');
const lib = require(CLI);
const failures = [];

function test(name, run) {
  try {
    run();
    console.log(`PASS ${name}`);
  } catch (error) {
    failures.push(name);
    console.error(`FAIL ${name}: ${error.message}`);
  }
}

// ---- fixture helpers -------------------------------------------------------

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'diff-view-scratch-'));
const emptyGitConfig = path.join(scratch, 'empty.gitconfig');
const emptySystemGitConfig = path.join(scratch, 'empty-system.gitconfig');
fs.writeFileSync(emptyGitConfig, '');
fs.writeFileSync(emptySystemGitConfig, '');
const FIXTURE_ENV = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))),
  GIT_CONFIG_GLOBAL: emptyGitConfig,
  GIT_CONFIG_SYSTEM: emptySystemGitConfig,
  GIT_TERMINAL_PROMPT: '0',
};

function git(cwd, args, date) {
  const env = { ...FIXTURE_ENV };
  if (date) Object.assign(env, { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date });
  const result = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`fixture git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

let dayCounter = 0;
function commit(dir, message) {
  dayCounter += 1;
  const date = new Date(Date.UTC(2026, 0, dayCounter)).toISOString().replace('.000Z', 'Z');
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '--allow-empty', '-m', message], date);
  return git(dir, ['rev-parse', 'HEAD']);
}

function commitWithGitlink(dir, message, pointer) {
  dayCounter += 1;
  const date = new Date(Date.UTC(2026, 0, dayCounter)).toISOString().replace('.000Z', 'Z');
  git(dir, ['add', '-A']);
  git(dir, ['update-index', '--add', '--cacheinfo', `160000,${pointer},sub`]);
  git(dir, ['commit', '-q', '--allow-empty', '-m', message], date);
  return git(dir, ['rev-parse', 'HEAD']);
}

function newRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diff-view-repo-'));
  git(dir, ['init', '-q']);
  git(dir, ['config', 'user.name', 'Fixture']);
  git(dir, ['config', 'user.email', 'fixture@example.invalid']);
  git(dir, ['config', 'commit.gpgsign', 'false']);
  git(dir, ['config', 'core.autocrlf', 'false']);
  return dir;
}

function writeLines(dir, relative, labels) {
  const file = path.join(dir, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, labels.map(label => `${label}\n`).join(''));
}

function numbered(prefix, count) {
  return Array.from({ length: count }, (_, index) => `${prefix}${index + 1}`);
}

// Modified file, two separate one-line hunks (line 2 and line 8).
function scenarioModified() {
  const dir = newRepo();
  writeLines(dir, 'a.txt', numbered('line', 10));
  const base = commit(dir, 'base');
  writeLines(dir, 'a.txt', numbered('line', 10).map((text, index) => (index === 1 || index === 7 ? `${text}-edited` : text)));
  const head = commit(dir, 'head');
  return { dir, base, head };
}

// Added file, plus a deleted-only hunk inside a modified file (old lines 3-4 removed).
function scenarioAddedAndDeletedOnly() {
  const dir = newRepo();
  writeLines(dir, 'del.txt', numbered('d', 6));
  const base = commit(dir, 'base');
  writeLines(dir, 'del.txt', ['d1', 'd2', 'd5', 'd6']);
  writeLines(dir, 'add.txt', ['n1', 'n2', 'n3']);
  const head = commit(dir, 'head');
  return { dir, base, head };
}

// Whole-file deletion.
function scenarioWholeDelete() {
  const dir = newRepo();
  writeLines(dir, 'gone.txt', numbered('g', 4));
  writeLines(dir, 'keep.txt', ['k']);
  const base = commit(dir, 'base');
  fs.rmSync(path.join(dir, 'gone.txt'));
  const head = commit(dir, 'head');
  return { dir, base, head };
}

// Rename with an edit on line 2 (similarity stays above the rename threshold).
function scenarioRename() {
  const dir = newRepo();
  writeLines(dir, 'old-name.txt', numbered('r', 5));
  const base = commit(dir, 'base');
  fs.renameSync(path.join(dir, 'old-name.txt'), path.join(dir, 'new-name.txt'));
  writeLines(dir, 'new-name.txt', ['r1', 'r2-edited', 'r3', 'r4', 'r5']);
  const head = commit(dir, 'head');
  return { dir, base, head };
}

// Two files, one edit each: results must be associated per file and per cite.
function scenarioMultiFile() {
  const dir = newRepo();
  writeLines(dir, 'a.txt', ['a1', 'a2', 'a3']);
  writeLines(dir, 'b.txt', ['b1', 'b2', 'b3']);
  const base = commit(dir, 'base');
  writeLines(dir, 'a.txt', ['a1-edited', 'a2', 'a3']);
  writeLines(dir, 'b.txt', ['b1', 'b2', 'b3-edited']);
  const head = commit(dir, 'head');
  return { dir, base, head };
}

// A normal edit plus a pointer-only 160000 entry, built without a nested repo.
function scenarioGitlink() {
  const dir = newRepo();
  writeLines(dir, 'a.txt', ['a1', 'a2', 'a3']);
  const basePointer = '1111111111111111111111111111111111111111';
  const headPointer = '2222222222222222222222222222222222222222';
  commit(dir, 'setup');
  const base = commitWithGitlink(dir, 'base', basePointer);
  writeLines(dir, 'a.txt', ['a1-edited', 'a2', 'a3']);
  const head = commitWithGitlink(dir, 'head', headPointer);
  return { dir, base, head };
}

// Binary file, modified; content has no newline so it counts as one line.
function scenarioBinary() {
  const dir = newRepo();
  fs.writeFileSync(path.join(dir, 'img.bin'), Buffer.from([0x00, 0x01, 0x02, 0xff]));
  const base = commit(dir, 'base');
  fs.writeFileSync(path.join(dir, 'img.bin'), Buffer.from([0x00, 0x03, 0x02, 0xff]));
  const head = commit(dir, 'head');
  return { dir, base, head };
}

// Empty diff: base and head are the same commit.
function scenarioEmpty() {
  const dir = newRepo();
  writeLines(dir, 'a.txt', ['a1', 'a2']);
  const head = commit(dir, 'only');
  return { dir, base: head, head };
}

function changeFor(view, file) {
  const found = view.files.find(entry => entry.path === file);
  assert.ok(found, `no file entry for ${file}; files: ${JSON.stringify(view.files.map(f => f.path))}`);
  return found;
}

function intersectsOf(view) {
  return view.cites.map(cite => cite.intersects);
}

function runCli(cwd, args) {
  const env = { ...FIXTURE_ENV };
  return spawnSync(process.execPath, [CLI, ...args], { cwd, env, encoding: 'utf8' });
}

// ---- matrix rows -----------------------------------------------------------

test('matrix: modified file, multi-hunk, cited line inside a changed range and nearby unchanged line', () => {
  const { dir, base, head } = scenarioModified();
  const view = lib.buildDiffView({ cwd: dir, base, head, cites: ['a.txt:2', 'a.txt:3', 'a.txt:old:2', 'a.txt:old:3'] });
  assert.deepStrictEqual(changeFor(view, 'a.txt'), {
    path: 'a.txt',
    oldPath: null,
    status: 'modified',
    hunks: [
      { old: { start: 2, lines: 1 }, new: { start: 2, lines: 1 } },
      { old: { start: 8, lines: 1 }, new: { start: 8, lines: 1 } },
    ],
  });
  assert.deepStrictEqual(intersectsOf(view), [true, false, true, false], 'positive: a.txt:2 and a.txt:old:2; negative: a.txt:3 and a.txt:old:3');
});

test('config: interHunkContext=5 cannot merge changed ranges or make unchanged lines intersect', () => {
  const { dir, base, head } = scenarioModified();
  git(dir, ['config', 'diff.interHunkContext', '5']);
  const view = lib.buildDiffView({ cwd: dir, base, head, cites: ['a.txt:2', 'a.txt:8', 'a.txt:3', 'a.txt:old:2', 'a.txt:old:8', 'a.txt:old:3'] });
  assert.deepStrictEqual(intersectsOf(view), [true, true, false, true, true, false], 'positive: new and old 2/8; negative: new and old 3');
  assert.deepStrictEqual(changeFor(view, 'a.txt').hunks, [
    { old: { start: 2, lines: 1 }, new: { start: 2, lines: 1 } },
    { old: { start: 8, lines: 1 }, new: { start: 8, lines: 1 } },
  ]);
});

test('config: diff.relative=true keeps every path repository-relative when invoked below the root', () => {
  const dir = newRepo();
  writeLines(dir, 'a.txt', ['a1', 'a2', 'a3']);
  writeLines(dir, 'sub/b.txt', ['b1', 'b2', 'b3']);
  const base = commit(dir, 'base');
  writeLines(dir, 'a.txt', ['a1-edited', 'a2', 'a3']);
  writeLines(dir, 'sub/b.txt', ['b1', 'b2', 'b3-edited']);
  const head = commit(dir, 'head');
  git(dir, ['config', 'diff.relative', 'true']);
  const view = lib.buildDiffView({
    cwd: path.join(dir, 'sub'), base, head,
    // Cites are always repository-relative, even when cwd is a subdirectory.
    // portability-lint: allow `path:line` is cite syntax, not a Windows filename.
    cites: ['a.txt:1', 'sub/b.txt:3'],
  });
  assert.deepStrictEqual(intersectsOf(view), [true, true]);
  assert.deepStrictEqual(view.files.map(file => file.path), ['a.txt', 'sub/b.txt']);
});

test('config: diff.noprefix=true cannot change the parser-facing file names', () => {
  const { dir, base, head } = scenarioModified();
  git(dir, ['config', 'diff.noprefix', 'true']);
  const view = lib.buildDiffView({ cwd: dir, base, head, cites: ['a.txt:2'] });
  assert.deepStrictEqual(view.files.map(file => file.path), ['a.txt']);
  assert.deepStrictEqual(intersectsOf(view), [true]);
});

test('config: diff.mnemonicPrefix=true cannot change the parser-facing file names', () => {
  const { dir, base, head } = scenarioModified();
  git(dir, ['config', 'diff.mnemonicPrefix', 'true']);
  const view = lib.buildDiffView({ cwd: dir, base, head, cites: ['a.txt:2'] });
  assert.deepStrictEqual(view.files.map(file => file.path), ['a.txt']);
  assert.deepStrictEqual(intersectsOf(view), [true]);
});

test('config inventory: rename settings, external diff, color, and hunk heuristics cannot change parsed results', () => {
  const renamed = scenarioRename();
  const renameBaseline = lib.buildDiffView({ cwd: renamed.dir, base: renamed.base, head: renamed.head, cites: ['new-name.txt:2'] });
  git(renamed.dir, ['config', 'diff.renames', 'false']);
  git(renamed.dir, ['config', 'diff.renameLimit', '1']);
  const renameConfigured = lib.buildDiffView({ cwd: renamed.dir, base: renamed.base, head: renamed.head, cites: ['new-name.txt:2'] });
  assert.deepStrictEqual(renameConfigured.files, renameBaseline.files);
  assert.deepStrictEqual(intersectsOf(renameConfigured), intersectsOf(renameBaseline));

  const modified = scenarioModified();
  const baseline = lib.buildDiffView({ cwd: modified.dir, base: modified.base, head: modified.head, cites: ['a.txt:2', 'a.txt:3', 'a.txt:old:8'] });
  git(modified.dir, ['config', 'diff.external', 'missing-diff-command-for-test']);
  git(modified.dir, ['config', 'color.diff', 'always']);
  git(modified.dir, ['config', 'color.ui', 'always']);
  git(modified.dir, ['config', 'diff.algorithm', 'patience']);
  git(modified.dir, ['config', 'diff.indentHeuristic', 'true']);
  git(modified.dir, ['config', 'diff.context', '99']);
  const configured = lib.buildDiffView({ cwd: modified.dir, base: modified.base, head: modified.head, cites: ['a.txt:2', 'a.txt:3', 'a.txt:old:8'] });
  assert.deepStrictEqual(configured.files, baseline.files);
  assert.deepStrictEqual(intersectsOf(configured), intersectsOf(baseline));
});

test('environment inventory: external diff and GIT_DIFF_OPTS cannot redirect or widen the parsed patch', () => {
  const { dir, base, head } = scenarioModified();
  const cites = ['a.txt:2', 'a.txt:3', 'a.txt:old:8'];
  const baseline = lib.buildDiffView({ cwd: dir, base, head, cites });
  const originalExternal = process.env.GIT_EXTERNAL_DIFF;
  const originalDiffOpts = process.env.GIT_DIFF_OPTS;
  process.env.GIT_EXTERNAL_DIFF = 'missing-diff-command-for-test';
  process.env.GIT_DIFF_OPTS = '--unified=99';
  try {
    const configured = lib.buildDiffView({ cwd: dir, base, head, cites });
    assert.deepStrictEqual(configured.files, baseline.files);
    assert.deepStrictEqual(intersectsOf(configured), intersectsOf(baseline));
  } finally {
    if (originalExternal === undefined) delete process.env.GIT_EXTERNAL_DIFF;
    else process.env.GIT_EXTERNAL_DIFF = originalExternal;
    if (originalDiffOpts === undefined) delete process.env.GIT_DIFF_OPTS;
    else process.env.GIT_DIFF_OPTS = originalDiffOpts;
  }
});

test('config inventory: textconv cannot replace Git hunks and core.quotePath stays decodable', () => {
  const textconvDir = newRepo();
  writeLines(textconvDir, '.gitattributes', ['*.txt diff=fixture']);
  writeLines(textconvDir, 'a.txt', ['before', 'keep']);
  const textconvBase = commit(textconvDir, 'base');
  writeLines(textconvDir, 'a.txt', ['after', 'keep']);
  const textconvHead = commit(textconvDir, 'head');
  const textconvBaseline = lib.buildDiffView({ cwd: textconvDir, base: textconvBase, head: textconvHead, cites: ['a.txt:1'] });
  git(textconvDir, ['config', 'diff.fixture.textconv', 'missing-textconv-command-for-test']);
  const textconvConfigured = lib.buildDiffView({ cwd: textconvDir, base: textconvBase, head: textconvHead, cites: ['a.txt:1'] });
  assert.deepStrictEqual(textconvConfigured.files, textconvBaseline.files);
  assert.deepStrictEqual(intersectsOf(textconvConfigured), intersectsOf(textconvBaseline));

  const quoted = newRepo();
  // Non-ASCII, not a tab: core.quotePath=true octal-quotes it, and Windows forbids tabs in file names.
  const oddName = 'caf\u00e9 \u540d.txt';
  writeLines(quoted, oddName, ['before', 'keep']);
  const quotedBase = commit(quoted, 'base');
  writeLines(quoted, oddName, ['after', 'keep']);
  const quotedHead = commit(quoted, 'head');
  const quotedBaseline = lib.buildDiffView({ cwd: quoted, base: quotedBase, head: quotedHead, cites: [`${oddName}:1`] });
  git(quoted, ['config', 'core.quotePath', 'true']);
  const quotedConfigured = lib.buildDiffView({ cwd: quoted, base: quotedBase, head: quotedHead, cites: [`${oddName}:1`] });
  assert.deepStrictEqual(quotedConfigured.files, quotedBaseline.files);
  assert.deepStrictEqual(intersectsOf(quotedConfigured), intersectsOf(quotedBaseline));
});

test('config inventory: diff.suppressBlankEmpty cannot omit an added empty file', () => {
  const { dir, base, head } = scenarioModified();
  const emptyPath = path.join(dir, 'empty.txt');
  fs.writeFileSync(emptyPath, '');
  const emptyHead = commit(dir, 'add empty file');
  const baseline = lib.buildDiffView({ cwd: dir, base, head: emptyHead, cites: [] });
  git(dir, ['config', 'diff.suppressBlankEmpty', 'true']);
  const configured = lib.buildDiffView({ cwd: dir, base, head: emptyHead, cites: [] });
  assert.deepStrictEqual(configured.files, baseline.files);
  assert.deepStrictEqual(configured.files.map(file => file.path), ['a.txt', 'empty.txt']);
});

test('matrix: added file reports its new-side range; cite inside is true', () => {
  const { dir, base, head } = scenarioAddedAndDeletedOnly();
  const view = lib.buildDiffView({ cwd: dir, base, head, cites: ['add.txt:2', 'add.txt:3'] });
  assert.deepStrictEqual(changeFor(view, 'add.txt'), {
    path: 'add.txt',
    oldPath: null,
    status: 'added',
    hunks: [{ old: { start: 0, lines: 0 }, new: { start: 1, lines: 3 } }],
  });
  assert.deepStrictEqual(intersectsOf(view), [true, true]);
});

test('matrix: deleted-only hunk is addressed by old-side cites (true inside, false outside); new side never intersects it', () => {
  const { dir, base, head } = scenarioAddedAndDeletedOnly();
  const view = lib.buildDiffView({ cwd: dir, base, head, cites: ['del.txt:old:3', 'del.txt:old:4', 'del.txt:old:5', 'del.txt:2'] });
  assert.deepStrictEqual(changeFor(view, 'del.txt').hunks, [{ old: { start: 3, lines: 2 }, new: { start: 2, lines: 0 } }]);
  assert.deepStrictEqual(intersectsOf(view), [true, true, false, false], 'positive: old 3 and 4; negative: old 5 and new 2');
});

test('matrix: whole-file deletion reports status deleted; old-side cite is true, new side is rejected', () => {
  const { dir, base, head } = scenarioWholeDelete();
  const view = lib.buildDiffView({ cwd: dir, base, head, cites: ['gone.txt:old:2'] });
  assert.deepStrictEqual(changeFor(view, 'gone.txt'), {
    path: 'gone.txt',
    oldPath: null,
    status: 'deleted',
    hunks: [{ old: { start: 1, lines: 4 }, new: { start: 0, lines: 0 } }],
  });
  assert.deepStrictEqual(intersectsOf(view), [true]);
  assert.throws(() => lib.buildDiffView({ cwd: dir, base, head, cites: ['gone.txt:3'] }), /not present on new side/);
});

test('matrix: rename with edits keeps old and new paths; each side addresses its own name', () => {
  const { dir, base, head } = scenarioRename();
  const view = lib.buildDiffView({
    cwd: dir,
    base,
    head,
    cites: ['new-name.txt:2', 'old-name.txt:old:2', 'new-name.txt:4', 'old-name.txt:old:4'],
  });
  assert.deepStrictEqual(changeFor(view, 'new-name.txt'), {
    path: 'new-name.txt',
    oldPath: 'old-name.txt',
    status: 'renamed',
    hunks: [{ old: { start: 2, lines: 1 }, new: { start: 2, lines: 1 } }],
  });
  assert.deepStrictEqual(intersectsOf(view), [true, true, false, false]);
  assert.throws(() => lib.buildDiffView({ cwd: dir, base, head, cites: ['new-name.txt:old:2'] }), /not present on old side/);
});

test('matrix: multiple files and cites are associated independently', () => {
  const { dir, base, head } = scenarioMultiFile();
  const view = lib.buildDiffView({
    cwd: dir,
    base,
    head,
    cites: ['a.txt:1', 'b.txt:1', 'b.txt:3', 'a.txt:3', 'b.txt:old:3', 'a.txt:old:1'],
  });
  assert.deepStrictEqual(view.files.map(file => file.path), ['a.txt', 'b.txt']);
  assert.deepStrictEqual(intersectsOf(view), [true, false, true, false, true, true]);
});

test('config: diff.orderFile cannot change the sorted file inventory or per-file hunks', () => {
  const { dir, base, head } = scenarioMultiFile();
  const baseline = lib.buildDiffView({ cwd: dir, base, head, cites: ['a.txt:1', 'b.txt:3'] });
  const orderFile = path.join(dir, 'reverse-order.txt');
  fs.writeFileSync(orderFile, 'b.txt\na.txt\n');
  git(dir, ['config', 'diff.orderFile', orderFile]);
  const ordered = lib.buildDiffView({ cwd: dir, base, head, cites: ['a.txt:1', 'b.txt:3'] });
  assert.deepStrictEqual(ordered.files, baseline.files);
  assert.deepStrictEqual(intersectsOf(ordered), intersectsOf(baseline));
  assert.deepStrictEqual(ordered.files.map(file => file.path), ['a.txt', 'b.txt']);
});

test('config: diff.submodule=log preserves normal edits and changed gitlink pointer hunks', () => {
  const { dir, base, head } = scenarioGitlink();
  git(dir, ['config', 'diff.submodule', 'short']);
  const baseline = lib.buildDiffView({ cwd: dir, base, head, cites: ['a.txt:1'] });
  assert.deepStrictEqual(baseline.files.map(file => file.path), ['a.txt', 'sub']);
  assert.deepStrictEqual(changeFor(baseline, 'sub'), {
    path: 'sub',
    oldPath: null,
    status: 'modified',
    hunks: [{ old: { start: 1, lines: 1 }, new: { start: 1, lines: 1 } }],
  });
  for (const mode of ['log', 'diff']) {
    git(dir, ['config', 'diff.submodule', mode]);
    const view = lib.buildDiffView({ cwd: dir, base, head, cites: ['a.txt:1'] });
    assert.deepStrictEqual(view.files, baseline.files, `diff.submodule=${mode}`);
    assert.deepStrictEqual(intersectsOf(view), intersectsOf(baseline), `diff.submodule=${mode}`);
  }
  git(dir, ['config', 'diff.ignoreSubmodules', 'all']);
  const ignoredConfig = lib.buildDiffView({ cwd: dir, base, head, cites: ['a.txt:1'] });
  assert.deepStrictEqual(ignoredConfig.files, baseline.files, 'diff.ignoreSubmodules=all');
});

test('matrix: empty diff lists no files and every cite is false', () => {
  const { dir, base, head } = scenarioEmpty();
  const view = lib.buildDiffView({ cwd: dir, base, head, cites: ['a.txt:1'] });
  assert.deepStrictEqual(view.files, []);
  assert.deepStrictEqual(intersectsOf(view), [false]);
});

test('matrix: binary modification reports status binary with no hunks', () => {
  const { dir, base, head } = scenarioBinary();
  const view = lib.buildDiffView({ cwd: dir, base, head, cites: ['img.bin:1'] });
  assert.deepStrictEqual(changeFor(view, 'img.bin'), { path: 'img.bin', oldPath: null, status: 'binary', hunks: [] });
  assert.deepStrictEqual(intersectsOf(view), [false]);
});

test('matrix: invalid base ref is a deterministic input error with no intersects output', () => {
  const { dir, head } = scenarioModified();
  assert.throws(() => lib.buildDiffView({ cwd: dir, base: 'no-such-ref', head, cites: ['a.txt:2'] }), error => error.exitCode === 2 && /invalid base ref/.test(error.message));
  const cli = runCli(dir, ['--base', 'no-such-ref', '--head', head, '--cite', 'a.txt:2', '--json']);
  assert.strictEqual(cli.status, 2);
  assert.strictEqual(cli.stdout, '', 'no stdout on error, so no intersects values');
  assert.strictEqual(cli.stderr.trim().split('\n').length, 1, 'one-line diagnostic');
});

test('matrix: invalid head ref is a deterministic input error', () => {
  const { dir, base } = scenarioModified();
  assert.throws(() => lib.buildDiffView({ cwd: dir, base, head: 'no-such-head', cites: [] }), error => error.exitCode === 2 && /invalid head ref/.test(error.message));
});

test('matrix: malformed cites are rejected with exit 2 and no output', () => {
  const { dir, base, head } = scenarioModified();
  for (const cite of ['a.txt', 'a.txt:0', 'a.txt:x', 'a.txt:-1', ':3', '../a.txt:1', '/abs.txt:1', 'a\\b.txt:1']) { // portability-lint: allow cite-syntax inputs to parseCite, not filenames
    assert.throws(() => lib.buildDiffView({ cwd: dir, base, head, cites: [cite] }), error => error.exitCode === 2 && /malformed cite/.test(error.message), `cite ${cite}`);
  }
  const cli = runCli(dir, ['--base', base, '--head', head, '--cite', 'a.txt:0']);
  assert.strictEqual(cli.status, 2);
  assert.strictEqual(cli.stdout, '');
});

test('matrix: out-of-range line and absent path are deterministic errors, not false intersects', () => {
  const { dir, base, head } = scenarioModified();
  assert.throws(() => lib.buildDiffView({ cwd: dir, base, head, cites: ['a.txt:11'] }), error => error.exitCode === 2 && /past the end of a\.txt \(10 lines\)/.test(error.message));
  assert.throws(() => lib.buildDiffView({ cwd: dir, base, head, cites: ['missing.txt:1'] }), error => error.exitCode === 2 && /not present on new side/.test(error.message));
});

test('matrix: git failure (not a repository) exits 1 with a one-line diagnostic', () => {
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'diff-view-outside-'));
  const cli = runCli(outside, ['--base', 'HEAD', '--cite', 'a.txt:1']);
  assert.strictEqual(cli.status, 1);
  assert.strictEqual(cli.stdout, '');
  assert.match(cli.stderr, /not inside a Git repository/);
});

test('control: exit 0 on valid input even when every cite is false (results never gate)', () => {
  const { dir, base, head } = scenarioModified();
  const cli = runCli(dir, ['--base', base, '--head', head, '--cite', 'a.txt:3', '--cite', 'a.txt:old:3']);
  assert.strictEqual(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /cite a\.txt:3 side=new intersects=false/);
});

test('contract: --json output is stable and matches the exported function', () => {
  const { dir, base, head } = scenarioModified();
  const cli = runCli(dir, ['--base', base, '--head', head, '--cite', 'a.txt:2', '--cite', 'a.txt:3', '--json']);
  assert.strictEqual(cli.status, 0, cli.stderr);
  const parsed = JSON.parse(cli.stdout);
  assert.match(parsed.base, /^[0-9a-f]{40}$/);
  assert.match(parsed.head, /^[0-9a-f]{40}$/);
  assert.deepStrictEqual(Object.keys(parsed.files[0]), ['path', 'oldPath', 'status', 'hunks']);
  assert.deepStrictEqual(Object.keys(parsed.files[0].hunks[0]), ['old', 'new']);
  assert.deepStrictEqual(parsed.cites.map(({ raw, path: cited, line, side, intersects }) => ({ raw, path: cited, line, side, intersects })), [
    { raw: 'a.txt:2', path: 'a.txt', line: 2, side: 'new', intersects: true },
    { raw: 'a.txt:3', path: 'a.txt', line: 3, side: 'new', intersects: false },
  ]);
  const direct = lib.buildDiffView({ cwd: dir, base, head, cites: ['a.txt:2', 'a.txt:3'] });
  assert.deepStrictEqual(parsed, direct);
});

// ---- unit contracts (pure parsing) ----------------------------------------

test('parseCite: new side by default, explicit :new and :old suffixes, and ./ normalisation', () => {
  assert.deepStrictEqual(lib.parseCite('a.txt:3'), { raw: 'a.txt:3', path: 'a.txt', line: 3, side: 'new' });
  assert.deepStrictEqual(lib.parseCite('dir/a.txt:new:7'), { raw: 'dir/a.txt:new:7', path: 'dir/a.txt', line: 7, side: 'new' }); // portability-lint: allow cite-syntax input to parseCite, not a filename
  assert.deepStrictEqual(lib.parseCite('dir/a.txt:old:12'), { raw: 'dir/a.txt:old:12', path: 'dir/a.txt', line: 12, side: 'old' }); // portability-lint: allow cite-syntax input to parseCite, not a filename
  assert.deepStrictEqual(lib.parseCite('./a.txt:1'), { raw: './a.txt:1', path: 'a.txt', line: 1, side: 'new' }); // portability-lint: allow cite-syntax input to parseCite, not a filename
});

test('parseUnifiedDiff: hunk counts default to 1, names are unquoted, body lines are never headers', () => {
  const text = [
    'diff --git "a/tab\\there.txt" "b/tab\\there.txt"',
    'index 1111111..2222222 100644',
    '--- "a/tab\\there.txt"',
    '+++ "b/tab\\there.txt"',
    '@@ -5 +5 @@',
    '-x',
    '+y',
    'diff --git a/space name.txt b/space name.txt',
    '@@ -5,0 +6 @@',
    '+--- fake header',
    '-diff --git a/fake b/fake',
    '',
  ].join('\n');
  const files = lib.parseUnifiedDiff(text);
  assert.deepStrictEqual(files, [
    { path: 'tab\there.txt', oldPath: null, status: 'modified', hunks: [{ old: { start: 5, lines: 1 }, new: { start: 5, lines: 1 } }] },
    { path: 'space name.txt', oldPath: null, status: 'modified', hunks: [{ old: { start: 5, lines: 0 }, new: { start: 6, lines: 1 } }] },
  ]);
});

if (failures.length) {
  console.error(`\n${failures.length} diff-view contract test(s) failed.`);
  process.exit(1);
}
console.log('\nAll diff-view contract tests passed.');

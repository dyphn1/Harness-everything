'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  validate,
  load,
  match,
  evaluateExpires,
  readStaleOverlay,
  markRuntimeStale,
  markStaleOnDisk,
  detectCounterExample,
} = require('../lib/experience');

function fixture() {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-exp-')));
  return { dir, env: { HARNESS_HOME: path.join(dir, 'home') } };
}
function entry(id, scope = 'machine', extra = {}) {
  return {
    id,
    scope,
    status: 'active',
    address: { phase: ['pre-action'], command: 'git push', path: '\\.js$' },
    text: 'Check this first.',
    witness: 'expected output',
    source: 'E-0001',
    ...extra,
  };
}
function write(dir, value, filename = value.id + '.json') {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, filename), JSON.stringify(value));
}
function git(cwd, args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return (r.stdout || '').trim();
}
function initRepo(dir) {
  const repo = path.join(dir, 'repo');
  fs.mkdirSync(repo, { recursive: true });
  git(repo, ['init']);
  git(repo, ['config', 'user.email', 'test@example.com']);
  git(repo, ['config', 'user.name', 'Test User']);
  return repo;
}
function createToolFixture(dir, name, versionOutput, countFile) {
  const binDir = path.join(dir, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  const jsFile = path.join(dir, `${name}.js`);
  const script = [
    "'use strict';",
    "const fs = require('node:fs');",
    countFile ? `fs.appendFileSync(${JSON.stringify(countFile)}, '1\\n');` : '',
    `process.stdout.write(${JSON.stringify(versionOutput + '\n')});`,
  ].join('\n');
  fs.writeFileSync(jsFile, script, 'utf8');
  if (process.platform === 'win32') {
    const cmdFile = path.join(binDir, `${name}.cmd`);
    fs.writeFileSync(cmdFile, `@echo off\r\n"${process.execPath}" "${jsFile}" %*\r\n`, 'utf8');
  } else {
    const shFile = path.join(binDir, name);
    fs.writeFileSync(shFile, `#!/bin/sh\nexec "${process.execPath}" "${jsFile}" "$@"\n`, 'utf8');
    fs.chmodSync(shFile, 0o755);
  }
  return binDir;
}

test('validation reports required address, pre-action selector, and malformed regex errors', () => {
  assert.match(validate({ ...entry('bad'), address: undefined }).join(' '), /address is required/);
  assert.match(validate({ ...entry('bad'), address: { phase: ['pre-action'] } }).join(' '), /needs command/);
  assert.match(validate({ ...entry('bad'), address: { phase: ['pre-action'], command: '[' } }).join(' '), /invalid regex/);
});

test('validation requires non-empty witness and non-placeholder text when active, allows TODO/empty on draft', () => {
  assert.match(validate(entry('no-wit', 'repo', { witness: '   ' })).join(' '), /non-empty witness/);
  assert.match(validate(entry('todo-txt', 'repo', { text: 'TODO: fill me in' })).join(' '), /non-placeholder text/);
  assert.match(validate(entry('empty-txt', 'repo', { text: '  ' })).join(' '), /non-placeholder text/);
  assert.deepEqual(validate(entry('draft-ok', 'repo', { status: 'draft', text: 'TODO: placeholder', witness: '' })), []);
});

test('load selects active entries and repo overrides machine by id', () => {
  const { dir, env } = fixture(); const repo = path.join(dir, 'repo'); fs.mkdirSync(repo); git(repo, ['init']);
  const machine = path.join(env.HARNESS_HOME, 'experiences'); const repoStore = path.join(repo, '.harness', 'experiences');
  write(machine, entry('shared')); write(machine, { ...entry('draft'), status: 'draft' });
  write(repoStore, entry('shared', 'repo', { text: 'Repository version' }));
  assert.deepEqual(load({ cwd: repo, env }).map(x => x.text), ['Repository version']);
});

test('match applies AND semantics, exclusions, MultiEdit mapping, ranking, non-string rejection and limit', () => {
  const fp = { os: 'darwin', host: 'codex', worktree: 'linked', repo_name: 'project' };
  const entries = [entry('base', 'machine', { address: { phase: ['pre-action'], command: 'git', path: '\\.js$', os: ['darwin'], host: ['codex'], worktree: ['linked'], repo: 'project' } }),
    entry('exclude', 'machine', { address: { phase: ['pre-action'], command: 'git', command_not: 'push', path: '\\.js$' } }),
    entry('multi', 'machine', { address: { phase: ['pre-action'], action: ['Edit'], content_not: 'skip' } }),
    ...['a','b','c'].map(id => entry(id))];
  const ev = { phase: 'pre-action', action: 'MultiEdit', command: 'git push\n--force', path: 'src/a.js', content: 'safe', fp };
  assert.deepEqual(match(entries, ev, { limit: 3 }).map(x => x.id), ['base', 'a', 'b']);
  assert.equal(match(entries, { ...ev, command: 42 }).some(x => x.id === 'base'), false);
  assert.equal(match(entries, { ...ev, command: 'git push', content: 'skip' }).some(x => x.id === 'multi'), false);
});

test('origin URL determines repo matching even when linked worktree folder differs', () => {
  const { dir, env } = fixture(); const bare = path.join(dir, 'project.git'); fs.mkdirSync(bare); git(bare, ['init', '--bare']);
  const repo = path.join(dir, 'checkout'); git(dir, ['clone', bare, repo]); git(repo, ['config', 'remote.origin.url', 'https://example.test/acme/project.git']);
  const worktree = path.join(dir, 'different-folder'); git(repo, ['worktree', 'add', '-b', 'linked', worktree]);
  const fp = require('../lib/sense').sense({ cwd: worktree, env });
  assert.equal(fp.repo_name, 'project'); assert.equal(fp.worktree, 'linked');
});

test('evaluateExpires handles tool version_re match, mismatch, missing tool, and 24h cache hit', () => {
  const { dir, env } = fixture();
  const repo = initRepo(dir);
  const countFile = path.join(dir, 'spawn-count.txt');
  const binDir = createToolFixture(dir, 'mockcli', 'mockcli 0.2.4', countFile);
  const toolEnv = { ...env, PATH: binDir };

  const matching = entry('t-match', 'machine', { expires: { tool: 'mockcli', version_re: '^mockcli 0\\.2\\.' } });
  const mismatch = entry('t-mismatch', 'machine', { expires: { tool: 'mockcli', version_re: '^mockcli 0\\.1\\.' } });
  const missing = entry('t-missing', 'machine', { expires: { tool: 'nonexistent-tool-xyz', version_re: '1\\.0' } });

  assert.deepEqual(evaluateExpires(matching, { cwd: repo, env: toolEnv }), { expired: false });
  assert.equal(evaluateExpires(mismatch, { cwd: repo, env: toolEnv }).expired, true);
  assert.equal(evaluateExpires(mismatch, { cwd: repo, env: toolEnv }).reason, 'expires:tool');
  assert.equal(evaluateExpires(missing, { cwd: repo, env: toolEnv }).expired, true);
  assert.equal(evaluateExpires(missing, { cwd: repo, env: toolEnv }).reason, 'expires:tool');

  // Cache file exists and cache hit avoids spawning mockcli again.
  const cacheFile = path.join(env.HARNESS_HOME, 'cache', 'tool-versions.json');
  assert.equal(fs.existsSync(cacheFile), true);
  const spawns = fs.readFileSync(countFile, 'utf8').trim().split(/\r?\n/).filter(Boolean);
  assert.equal(spawns.length, 1);
});

test('load excludes path_exists missing entries, records in stale.json, and leaves git status clean', () => {
  const { dir, env } = fixture();
  const repo = initRepo(dir);
  fs.writeFileSync(path.join(repo, 'present.txt'), 'ok\n');
  git(repo, ['add', 'present.txt']);

  const repoStore = path.join(repo, '.harness', 'experiences');
  write(repoStore, entry('kept', 'repo', { expires: { path_exists: 'present.txt' } }));
  write(repoStore, entry('gone', 'repo', { expires: { path_exists: ['present.txt', 'missing.txt'] } }));
  git(repo, ['add', '.harness/experiences']);
  git(repo, ['commit', '-m', 'add experiences']);

  const beforeStatus = git(repo, ['status', '--porcelain']);
  const loaded = load({ cwd: repo, env });
  assert.deepEqual(loaded.map(x => x.id), ['kept']);

  const overlay = readStaleOverlay(repo, env);
  assert.equal(overlay.gone.reason, 'expires:path_exists');
  assert.equal(git(repo, ['status', '--porcelain']), beforeStatus);
  assert.equal(load({ cwd: repo, env, includeStale: true }).length, 2);
});

test('overlay stale excludes entry until experience file mtime is newer than overlay ts', () => {
  const { dir, env } = fixture();
  const repo = initRepo(dir);
  const repoStore = path.join(repo, '.harness', 'experiences');
  write(repoStore, entry('e-one', 'repo'));
  git(repo, ['add', '.harness/experiences']);
  git(repo, ['commit', '-m', 'add e-one']);

  const beforeStatus = git(repo, ['status', '--porcelain']);
  markRuntimeStale(repo, 'e-one', 'counter-example', 'unknown option --old', env);
  assert.deepEqual(load({ cwd: repo, env }), []);
  assert.equal(git(repo, ['status', '--porcelain']), beforeStatus);

  const file = path.join(repoStore, 'e-one.json');
  const future = new Date(Date.now() + 5000);
  fs.utimesSync(file, future, future);
  assert.deepEqual(load({ cwd: repo, env }).map(x => x.id), ['e-one']);
});

test('detectCounterExample marks delivered id stale on unknown option and ignores ordinary test failure', () => {
  const { dir, env } = fixture();
  const repo = initRepo(dir);
  const repoStore = path.join(repo, '.harness', 'experiences');
  const e1 = entry('flag-tip', 'repo', {
    text: 'Run mockcli --old-flag to bypass stdin.',
    witness: 'mockcli --old-flag exits 0',
  });
  const e2 = entry('unrelated-tip', 'repo', {
    text: 'Use lowercase git commit subjects.',
    witness: 'commitlint exits 0',
  });
  write(repoStore, e1);
  write(repoStore, e2);
  git(repo, ['add', '.harness/experiences']);
  git(repo, ['commit', '-m', 'add tips']);

  // Ordinary test failure must not mark stale.
  const noHits = detectCounterExample([e1, e2], 'AssertionError: expected 1 to equal 2\nnot ok 1 - test failed', 'git push --old-flag');
  assert.deepEqual(noHits, []);
  assert.deepEqual(readStaleOverlay(repo, env), {});

  // Invalid invocation mentioning --old-flag marks only flag-tip stale and leaves git clean.
  const hits = detectCounterExample([e1, e2], "error: unknown option '--old-flag'", 'git push --old-flag');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].id, 'flag-tip');
  assert.equal(hits[0].reason, 'counter-example');
  markRuntimeStale(repo, hits[0].id, hits[0].reason, hits[0].evidence, env);
  assert.equal(readStaleOverlay(repo, env)['flag-tip'].reason, 'counter-example');
  assert.equal(readStaleOverlay(repo, env)['unrelated-tip'], undefined);
  assert.deepEqual(load({ cwd: repo, env }).map(x => x.id), ['unrelated-tip']);
  assert.equal(git(repo, ['status', '--porcelain']), '');

  // Pure 3-arg call (slice3-spec §2) returns hits without mutating state.
  const pureHits = detectCounterExample([e1, e2], "unknown option '--old-flag'", 'git push --old-flag');
  assert.equal(pureHits.length, 1);
  assert.equal(pureHits[0].id, 'flag-tip');
});

test('detectCounterExample uses only error text and ignores generic node:fs ENOENT', () => {
  const entry = { id: 'node-tip', text: 'Use node to read files.', witness: 'node bin/tool.js succeeds' };
  assert.deepEqual(detectCounterExample([entry], 'ENOENT: no such file or directory, open node:fs', 'node tool.js'), []);
  assert.deepEqual(detectCounterExample([entry], "unknown option '--old-flag'", 'cat saved.txt'), []);
});

test('markStaleOnDisk sets status stale on disk and clears overlay entry', () => {
  const { dir, env } = fixture();
  const repo = initRepo(dir);
  const repoStore = path.join(repo, '.harness', 'experiences');
  write(repoStore, entry('demote-me', 'repo'));

  markRuntimeStale(repo, 'demote-me', 'counter-example', 'unknown option --x', env);
  assert.ok(readStaleOverlay(repo, env)['demote-me']);

  const updated = markStaleOnDisk(repo, 'demote-me', 'flag removed in v2', { env });
  assert.equal(updated.status, 'stale');
  assert.equal(updated.stale_reason, 'flag removed in v2');

  const onDisk = JSON.parse(fs.readFileSync(path.join(repoStore, 'demote-me.json'), 'utf8'));
  assert.equal(onDisk.status, 'stale');
  assert.equal(onDisk.stale_reason, 'flag removed in v2');
  assert.equal(readStaleOverlay(repo, env)['demote-me'], undefined);
  assert.deepEqual(load({ cwd: repo, env }), []);
  assert.deepEqual(load({ cwd: repo, env, includeStale: true }).map(x => x.id), ['demote-me']);
});

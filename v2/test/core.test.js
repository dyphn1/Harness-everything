'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { handle, repoRel } = require('../lib/core');

function initRepo(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const git = (args) => spawnSync('git', args, { cwd: dir, stdio: 'ignore' });
  git(['init']);
  git(['config', 'user.email', 'test@example.com']);
  git(['config', 'user.name', 'Test']);
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'node --test' } }));
  fs.writeFileSync(path.join(dir, 'a.js'), 'before');
  git(['add', '.']);
  git(['commit', '-m', 'init']);
}

test('core stop returns the witness gap directly', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-core-'));
  const repo = path.join(home, 'repo');
  initRepo(repo);
  const env = process.env.HARNESS_HOME; process.env.HARNESS_HOME = path.join(home, 'harness');
  try {
    handle({ host: 'claude-code', hook: 'session-start', session: 'direct', cwd: repo });
    fs.writeFileSync(path.join(repo, 'a.js'), 'after');
    const result = handle({ host: 'claude-code', hook: 'stop', session: 'direct', cwd: repo });
    assert.match(result.stopReason, /no passing test run/);
  } finally { if (env === undefined) delete process.env.HARNESS_HOME; else process.env.HARNESS_HOME = env; fs.rmSync(home, { recursive: true, force: true }); }
});

test('Stop reminds once per tree hash and again after a new edit', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-core-stop-once-'));
  const repo = path.join(home, 'repo'); initRepo(repo);
  const old = process.env.HARNESS_HOME; process.env.HARNESS_HOME = path.join(home, 'harness');
  try {
    handle({ host: 'claude-code', hook: 'session-start', session: 'once', cwd: repo });
    fs.writeFileSync(path.join(repo, 'a.js'), 'after');
    assert.match(handle({ host: 'claude-code', hook: 'stop', session: 'once', cwd: repo }).stopReason, /no passing test run/);
    assert.equal(handle({ host: 'claude-code', hook: 'stop', session: 'once', cwd: repo }).stopReason, null);
    fs.writeFileSync(path.join(repo, 'a.js'), 'changed again');
    assert.match(handle({ host: 'claude-code', hook: 'stop', session: 'once', cwd: repo }).stopReason, /no passing test run/);
  } finally { if (old === undefined) delete process.env.HARNESS_HOME; else process.env.HARNESS_HOME = old; fs.rmSync(home, { recursive: true, force: true }); }
});

test('F4a: core.handle pre-action Write into new nested dir under symlinked repo delivers path-addressed entry', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-core-f4a-'));
  const repo = path.join(home, 'repo');
  initRepo(repo);
  const expDir = path.join(repo, '.harness', 'experiences');
  fs.mkdirSync(expDir, { recursive: true });
  fs.writeFileSync(
    path.join(expDir, 'nested-path-rule.json'),
    JSON.stringify({
      id: 'nested-path-rule',
      scope: 'repo',
      status: 'active',
      address: {
        phase: ['pre-action'],
        action: ['Write'],
        path: '^(ci|v2/test)/.*\\.test\\.m?js$',
      },
      text: 'Watch nested test file writes.',
      witness: 'nested test write checked',
      source: 'test',
    })
  );
  fs.mkdirSync(path.join(repo, 'v2', 'test'), { recursive: true });
  const aliasRepo = path.join(home, 'alias-repo');
  fs.symlinkSync(repo, aliasRepo, process.platform === 'win32' ? 'junction' : 'dir'); // a junction needs no extra rights

  const env = process.env.HARNESS_HOME;
  process.env.HARNESS_HOME = path.join(home, 'harness');
  try {
    handle({ host: 'claude-code', hook: 'session-start', session: 'f4a', cwd: aliasRepo });
    const target = path.join(aliasRepo, 'v2', 'test', 'newsub', 'sig.test.js');
    const res = handle({
      host: 'claude-code',
      hook: 'pre-action',
      session: 'f4a',
      cwd: aliasRepo,
      action: 'Write',
      path: target,
      content: 'test',
    });
    assert.match(res.context || '', /Watch nested test file writes/);
  } finally {
    if (env === undefined) delete process.env.HARNESS_HOME; else process.env.HARNESS_HOME = env;
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('pre-action senses environment once per repo/worktree, not cwd', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-core-env-'));
  const repo = path.join(home, 'repo'); initRepo(repo); fs.mkdirSync(path.join(repo, 'sub'));
  const linked = path.join(home, 'linked'); spawnSync('git', ['worktree', 'add', '-b', 'linked', linked], { cwd: repo, stdio: 'ignore' });
  const old = process.env.HARNESS_HOME; process.env.HARNESS_HOME = path.join(home, 'harness');
  try {
    const call = cwd => handle({ host: 'claude-code', hook: 'pre-action', session: 'cwd', cwd, action: 'Bash', command: 'echo ok' }).context;
    assert.match(call(repo) || '', /OS /);
    assert.equal(call(path.join(repo, 'sub')), null);
    assert.equal(call(repo), null);
    assert.match(call(linked) || '', /OS /);
  } finally { if (old === undefined) delete process.env.HARNESS_HOME; else process.env.HARNESS_HOME = old; fs.rmSync(home, { recursive: true, force: true }); }
});

test('a visit outside a repository is no move, and calls at the same time tell a move once', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-core-places-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const [one, two, plain] = ['one', 'two', 'plain'].map(name => path.join(home, name));
  initRepo(one); initRepo(two); fs.mkdirSync(plain);
  const old = process.env.HARNESS_HOME;
  process.env.HARNESS_HOME = path.join(home, 'harness');
  t.after(() => { if (old === undefined) delete process.env.HARNESS_HOME; else process.env.HARNESS_HOME = old; });
  const env = { ...process.env };
  const event = (hook, cwd) => ({ host: 'codex', hook, session: 'places', cwd, env, action: 'Bash', command: 'echo ok' });
  const shown = (hook, cwd) => /OS /.test(handle(event(hook, cwd)).context || '');
  assert.deepEqual([shown('session-start', plain), ...[one, plain, one, plain].map(cwd => shown('pre-action', cwd))], [true, true, false, false, false]);
  const script = `process.stdout.write(require(${JSON.stringify(require.resolve('../lib/core'))}).handle({ ...${JSON.stringify({ ...event('pre-action', two), env: undefined })}, env: process.env }).context || '')`;
  const outputs = await Promise.all(Array.from({ length: 4 }, () => new Promise(resolve => {
    const child = spawn(process.execPath, ['-e', script], { env });
    let out = ''; child.stdout.on('data', chunk => { out += chunk; }); child.on('close', code => resolve([code, out]));
  })));
  assert.deepEqual(outputs.map(([code]) => code), [0, 0, 0, 0]);
  assert.equal(outputs.filter(([, out]) => /OS /.test(out)).length, 1);
  // A subagent keeps its own place, and what it does moves nobody else.
  const as = (agent, hook, cwd) => /OS /.test(handle({ ...event(hook, cwd), agent }).context || '');
  assert.deepEqual([as('a1', 'subagent-start', one), as('a1', 'pre-action', one), shown('pre-action', two), as('a2', 'pre-action', two), as('a2', 'pre-action', two)], [true, false, false, true, false]);
  // A call that read the old place and ends last changes nothing: the way back and the next move are told.
  const file = path.join(home, 'harness', 'sessions', 'places.json');
  const before = fs.readFileSync(file, 'utf8');
  assert.equal(shown('pre-action', one), true);
  const atOne = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, before); // the late call below still sees two
  assert.equal(shown('pre-action', one), false);
  assert.equal(fs.readFileSync(file, 'utf8'), before, 'the late call writes nothing');
  fs.writeFileSync(file, atOne);
  assert.deepEqual([shown('pre-action', two), shown('pre-action', one)], [true, true]);
  // A new start, which includes compaction, has lost what was shown.
  assert.deepEqual([shown('session-start', plain), shown('pre-action', one)], [true, true]);
});

test('F4b: repoRel treats in-repo ..foo/x.js as inside the repo (E-0019)', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-core-f4b-'));
  const repo = path.join(home, 'repo');
  initRepo(repo);
  try {
    assert.equal(typeof repoRel, 'function');
    assert.equal(repoRel(repo, path.join(repo, '..foo', 'x.js')), '..foo/x.js');
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

// LN-1b class matrix (neon review F1–F9). Every row drives core.handle like the hook does.
function ln1bFixture(t, name) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), `harness-ln1b-${name}-`));
  const repo = path.join(home, 'repo'); initRepo(repo);
  fs.writeFileSync(path.join(repo, '.gitignore'), '/ignored/\n');
  fs.mkdirSync(path.join(repo, 'ignored')); fs.mkdirSync(path.join(repo, 'sub')); fs.mkdirSync(path.join(repo, 'src'));
  spawnSync('git', ['add', '.'], { cwd: repo }); spawnSync('git', ['commit', '-qm', 'ignore'], { cwd: repo });
  const old = process.env.HARNESS_HOME; process.env.HARNESS_HOME = path.join(home, 'harness');
  t.after(() => { if (old === undefined) delete process.env.HARNESS_HOME; else process.env.HARNESS_HOME = old; fs.rmSync(home, { recursive: true, force: true }); });
  const h = (hook, extra = {}) => handle({ host: 'claude-code', hook, session: name, cwd: repo, ...extra });
  const edit = (rel, cwd = repo) => { fs.writeFileSync(path.join(repo, rel), 'x'); return handle({ host: 'claude-code', hook: 'post-action', session: name, cwd, action: 'Edit', path: path.join(repo, rel) }); };
  return { home, repo, h, edit };
}

test('LN-1b A/F1: an ignored edit after a passing test does not reopen the gap', t => {
  const f = ln1bFixture(t, 'f1'); f.h('session-start'); f.edit('src/a.js');
  f.h('post-action', { action: 'Bash', command: 'npm test', exitCode: 0 });
  f.edit('ignored/run.sh');
  assert.equal(f.h('stop').stopReason, null);
});

test('LN-1b A/F2: Stop from a subdirectory cwd resolves edits against the repo root', t => {
  const f = ln1bFixture(t, 'f2'); f.h('session-start'); f.edit('ignored/x.js');
  assert.equal(handle({ host: 'claude-code', hook: 'stop', session: 'f2', cwd: path.join(f.repo, 'sub') }).stopReason, null);
  const g = ln1bFixture(t, 'f2b'); g.h('session-start'); g.edit('src/a.js');
  assert.match(handle({ host: 'claude-code', hook: 'stop', session: 'f2b', cwd: path.join(g.repo, 'ignored') }).stopReason || '', /no passing test run/);
});

test('LN-1b A/F3+F9: a suppressed Stop does not consume the reminder, and observations keep the true state', t => {
  const f = ln1bFixture(t, 'f3'); f.h('session-start'); f.edit('src/a.js');
  assert.equal(f.h('stop', { stopActive: true }).stopReason, null);
  assert.match(f.h('stop').stopReason || '', /no passing test run/);
  assert.equal(f.h('stop').stopReason, null);
  const obs = fs.readdirSync(path.join(f.home, 'harness', 'state')).flatMap(k => {
    const p = path.join(f.home, 'harness', 'state', k, 'observations.jsonl');
    return fs.existsSync(p) ? fs.readFileSync(p, 'utf8').trim().split('\n').map(JSON.parse) : [];
  }).filter(o => o.session === 'f3');
  assert.deepEqual(obs.map(o => o.witness_pass), [false, false, false]);
});

test('LN-1b B/F4: the environment header follows the session across repo and worktree switches', t => {
  const f = ln1bFixture(t, 'f4');
  const linked = path.join(f.home, 'linked'); spawnSync('git', ['worktree', 'add', '-b', 'lk', linked], { cwd: f.repo, stdio: 'ignore' });
  const call = cwd => handle({ host: 'claude-code', hook: 'pre-action', session: 'f4', cwd, action: 'Bash', command: 'echo ok' }).context || '';
  assert.deepEqual([f.repo, linked, f.repo, linked].map(c => /OS /.test(call(c))), [true, true, true, true]);
});

test('LN-1b C/F5–F8: classification reads output, not the command; only probe exit 1 is a no-match', t => {
  const f = ln1bFixture(t, 'f5');
  const fail = (command, error, exitCode = 1) => f.h('post-action', { action: 'Bash', command, failed: true, exitCode, error });
  // F5: the "Command failed: <cmd>" banner must not leak "worktree" into the class
  fail('grep -n "--worktree" file.txt', 'Command failed: grep -n "--worktree" file.txt\nExit code 1');
  assert.equal(fail('grep -n "--worktree" file.txt', 'Command failed: grep -n "--worktree" file.txt\nExit code 1').context, null);
  // F6: grep for a test-runner word is not a test run
  fail('grep -n pytest README.md', 'Exit code 1');
  assert.equal(fail('grep -n pytest README.md', 'Exit code 1').context, null);
  // F7: a no-match probe captures nothing
  assert.ok(!fs.existsSync(path.join(f.repo, '.harness', 'drafts')) || fs.readdirSync(path.join(f.repo, '.harness', 'drafts')).every(n => !n.startsWith('draft-null')));
  const failures = fs.readdirSync(path.join(f.home, 'harness', 'state')).flatMap(k => {
    const p = path.join(f.home, 'harness', 'state', k, 'failures.jsonl');
    return fs.existsSync(p) ? fs.readFileSync(p, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
  });
  assert.deepEqual(failures.filter(r => r.session === 'f5'), []);
  // F8: a silent non-probe failure is still a failure (positive path)
  fail('node scripts/build.js', 'Exit code 2', 2);
  assert.match(fail('node scripts/build.js', 'Exit code 2', 2).context || '', /2 consecutive exit-nonzero/);
  // positive controls: real git diagnostic and a real test run still classify
  const g = ln1bFixture(t, 'f5g');
  const gf = (c, e) => g.h('post-action', { action: 'Bash', command: c, failed: true, exitCode: 1, error: e });
  gf('git worktree add ../x b', "fatal: 'b' is already checked out at '/tmp/x'");
  assert.match(gf('git worktree add ../x b', "fatal: 'b' is already checked out at '/tmp/x'").context || '', /git-rejected-or-worktree/);
  const p = ln1bFixture(t, 'f5p');
  const pf = () => p.h('post-action', { action: 'Bash', command: 'pytest', failed: true, exitCode: 1, error: 'Exit code 1' });
  pf(); assert.match(pf().context || '', /test-assertion-failed/);
});

test('LN-1b C/R1: a probe-guarded compound command still captures its real failure', t => {
  const f = ln1bFixture(t, 'r1');
  const fail = c => f.h('post-action', { action: 'Bash', command: c, failed: true, exitCode: 1, error: 'Exit code 1' });
  fail('test -f package.json && npm test');
  assert.match(fail('test -f package.json && npm test').context || '', /test-assertion-failed/);
  const g = ln1bFixture(t, 'r1b');
  const gf = c => g.h('post-action', { action: 'Bash', command: c, failed: true, exitCode: 1, error: 'Exit code 1' });
  gf('[ -f package.json ] && node scripts/build.js');
  assert.match(gf('[ -f package.json ] && node scripts/build.js').context || '', /exit-nonzero/);
});

test('a start in the middle of another call wins: the late call does not bring its place back', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-core-restart-'));
  const old = process.env.HARNESS_HOME;
  process.env.HARNESS_HOME = path.join(home, 'harness');
  t.after(() => { if (old === undefined) delete process.env.HARNESS_HOME; else process.env.HARNESS_HOME = old; fs.rmSync(home, { recursive: true, force: true }); });
  const [a, b, c] = ['a', 'b', 'c'].map(name => path.join(home, name));
  for (const dir of [a, b, c]) initRepo(dir);
  const shown = (hook, cwd) => /OS /.test(handle({ host: 'codex', hook, session: 'restart', cwd, env: { ...process.env }, action: 'Bash', command: 'echo ok' }).context || '');
  shown('session-start', a);
  const witness = require('../lib/witness');
  const claim = witness.claim;
  witness.claim = (...args) => { const won = claim(...args); witness.claim = claim; shown('session-start', c); return won; };
  try { shown('pre-action', b); } finally { witness.claim = claim; }
  assert.deepEqual([shown('pre-action', b), shown('pre-action', c)], [true, true]);
});

test('the place of a session is complete at every moment, so that nobody reads half of it', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-core-whole-'));
  const old = process.env.HARNESS_HOME;
  process.env.HARNESS_HOME = path.join(home, 'harness');
  const { writeFileSync, renameSync } = fs;
  t.after(() => { Object.assign(fs, { writeFileSync, renameSync }); if (old === undefined) delete process.env.HARNESS_HOME; else process.env.HARNESS_HOME = old; fs.rmSync(home, { recursive: true, force: true }); });
  const [a, b] = ['a', 'b'].map(name => path.join(home, name));
  initRepo(a); initRepo(b);
  const file = path.join(home, 'harness', 'sessions', 'whole.json');
  const shown = (hook, cwd) => /OS /.test(handle({ host: 'codex', hook, session: 'whole', cwd, env: { ...process.env }, action: 'Bash', command: 'echo ok' }).context || '');
  const direct = [];
  fs.writeFileSync = (target, ...rest) => { if (target === file) direct.push(target); return writeFileSync(target, ...rest); };
  assert.deepEqual([shown('session-start', a), shown('pre-action', b)], [true, true]);
  assert.deepEqual(direct, []);
  // Where the rename is refused, the call goes on.
  fs.renameSync = (from, to) => { if (to === file) throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); return renameSync(from, to); };
  assert.deepEqual([shown('pre-action', a), shown('pre-action', a)], [true, false]);
  assert.deepEqual(fs.readdirSync(path.dirname(file)).filter(name => name.endsWith('.tmp')), []);
});

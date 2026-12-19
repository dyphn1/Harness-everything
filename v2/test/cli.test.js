'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const BIN = path.join(__dirname, '..', 'bin', 'harness.js');

function mkroot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'harness-cli-'));
}

function git(dir, args) {
  const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  return (r.stdout || '').trim();
}

function initRepo(dir) {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, ['init']);
  git(dir, ['config', 'user.email', 'test@example.com']);
  git(dir, ['config', 'user.name', 'Test User']);
  fs.writeFileSync(path.join(dir, '.gitignore'), '.harness/drafts/\n.harness/board/\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'node npm test' } }));
  // npm-like fixture script: `node npm test` exits 0 and is recognized as a test command.
  fs.writeFileSync(path.join(dir, 'npm'), 'process.exit(0);\n', 'utf8');
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'app.js'), 'module.exports = 1;\n', 'utf8');
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-m', 'init']);
}

function run(args, opts = {}) {
  const base = { ...process.env };
  for (const k of Object.keys(base)) {
    if (k === 'CLAUDECODE' || k.startsWith('CODEX_') || k.startsWith('OPENCODE') || k.startsWith('ANTIGRAVITY') || k.startsWith('AGY') || k === 'HARNESS_SESSION_ID') {
      delete base[k];
    }
  }
  const env = { ...base, ...(opts.env || {}) };
  return spawnSync(process.execPath, [BIN, ...args], {
    cwd: opts.cwd || process.cwd(),
    env,
    encoding: 'utf8',
  });
}

function fixture() {
  const root = mkroot();
  const home = path.join(root, 'home');
  fs.mkdirSync(home, { recursive: true });
  const repo = path.join(root, 'repo');
  initRepo(repo);
  return { root, home, repo, env: { HARNESS_HOME: home } };
}

test('sense prints text and --json fingerprint keys', () => {
  const { repo, env } = fixture();
  const text = run(['sense'], { cwd: repo, env });
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /OS /);
  assert.match(text.stdout, /repo /);
  assert.match(text.stdout, /test npm test/);

  const json = run(['sense', '--json'], { cwd: repo, env });
  assert.equal(json.status, 0, json.stderr);
  const fp = JSON.parse(json.stdout);
  for (const key of ['os', 'shell', 'host', 'repo_root', 'repo_name', 'worktree', 'cwd_rel', 'pkg_manager', 'test_cmd', 'node', 'key']) {
    assert.ok(Object.prototype.hasOwnProperty.call(fp, key), key);
  }
  assert.equal(fp.test_cmd, 'npm test');
});

test('exp list/approve/reject round trip including invalid draft', () => {
  const { repo, env, home } = fixture();
  const drafts = path.join(repo, '.harness', 'drafts');
  fs.mkdirSync(drafts, { recursive: true });
  const draft = {
    id: 'sample-rule',
    scope: 'repo',
    status: 'draft',
    address: { phase: ['pre-action'], command: 'git push' },
    text: 'Check before pushing.',
    witness: 'push is reviewed',
    source: 'E-0001',
  };
  fs.writeFileSync(path.join(drafts, 'sample-rule.json'), JSON.stringify(draft, null, 2));

  const list = run(['exp', 'list', '--drafts'], { cwd: repo, env });
  assert.equal(list.status, 0, list.stderr);
  assert.match(list.stdout, /^sample-rule\s+repo\s+draft\s+pre-action\s+Check before pushing\./m);

  const bad = { ...draft, id: 'bad-draft', text: 'x'.repeat(301) };
  fs.writeFileSync(path.join(drafts, 'bad-draft.json'), JSON.stringify(bad, null, 2));
  const badApprove = run(['exp', 'approve', 'bad-draft'], { cwd: repo, env });
  assert.equal(badApprove.status, 1);
  assert.match(badApprove.stderr, /text must be a string of at most 300 characters/);
  assert.ok(fs.existsSync(path.join(drafts, 'bad-draft.json')));

  const approved = run(['exp', 'approve', 'sample-rule'], { cwd: repo, env });
  assert.equal(approved.status, 0, approved.stderr);
  assert.match(approved.stdout, /approved sample-rule -> repo/);
  assert.ok(!fs.existsSync(path.join(drafts, 'sample-rule.json')));
  const stored = JSON.parse(fs.readFileSync(path.join(repo, '.harness', 'experiences', 'sample-rule.json'), 'utf8'));
  assert.equal(stored.status, 'active');

  const listed = run(['exp', 'list'], { cwd: repo, env });
  assert.equal(listed.status, 0, listed.stderr);
  assert.match(listed.stdout, /sample-rule/);

  const draft2 = { ...draft, id: 'machine-rule' };
  fs.writeFileSync(path.join(drafts, 'machine-rule.json'), JSON.stringify(draft2, null, 2));
  const approvedMachine = run(['exp', 'approve', 'machine-rule', '--machine'], { cwd: repo, env });
  assert.equal(approvedMachine.status, 0, approvedMachine.stderr);
  assert.ok(fs.existsSync(path.join(home, 'experiences', 'machine-rule.json')));

  const draft3 = { ...draft, id: 'reject-me' };
  fs.writeFileSync(path.join(drafts, 'reject-me.json'), JSON.stringify(draft3, null, 2));
  const rejected = run(['exp', 'reject', 'reject-me'], { cwd: repo, env });
  assert.equal(rejected.status, 0, rejected.stderr);
  assert.ok(!fs.existsSync(path.join(drafts, 'reject-me.json')));
});

test('verify records passing run and propagates failing exit code', () => {
  const { repo, env } = fixture();
  // "npm test"-like fixture command: contains "npm test" and exits 0.
  const pass = run(['verify', '--', 'node', 'npm', 'test'], { cwd: repo, env: { ...env, HARNESS_SESSION_ID: 'sess-1' } });
  assert.equal(pass.status, 0, pass.stderr);
  assert.match(pass.stderr, /harness: witness recorded \(pass\)/);

  const stateRoot = path.join(env.HARNESS_HOME, 'state');
  const dirs = fs.readdirSync(stateRoot);
  assert.equal(dirs.length, 1);
  const state = path.join(stateRoot, dirs[0]);
  const witness = fs.readFileSync(path.join(state, 'witness.jsonl'), 'utf8').trim().split(/\n/).map(JSON.parse);
  assert.ok(witness.some((r) => r.kind === 'run' && r.cmd === 'node npm test' && r.exitCode === 0 && typeof r.treeHash === 'string'));
  const obs = fs.readFileSync(path.join(state, 'observations.jsonl'), 'utf8').trim().split(/\n/).map(JSON.parse);
  const last = obs[obs.length - 1];
  assert.equal(last.session, 'sess-1');
  assert.equal(last.witness_pass, true);
  assert.equal(typeof last.final_tree_hash, 'string');

  fs.writeFileSync(path.join(repo, 'npm-fail'), 'process.exit(3);\n', 'utf8');
  const fail = run(['verify', '--', 'node', 'npm-fail', 'test'], { cwd: repo, env: { ...env, HARNESS_SESSION_ID: 'sess-2' } });
  assert.equal(fail.status, 3);
  assert.match(fail.stderr, /harness: witness recorded \(fail\)/);

  // argv with a quoted script survives intact (regression: joined into a broken shell string)
  const argvRun = run(['verify', '--', process.execPath, '-e', 'process.exit(4)'], { cwd: repo, env });
  assert.equal(argvRun.status, 4, argvRun.stderr);
});

test('unknown verb prints usage to stderr and exits 2', () => {
  const { repo, env } = fixture();
  const r = run(['nope'], { cwd: repo, env });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /usage: harness/);
  assert.equal(r.stdout, '');
});

test('ENTRY.md stays within 15 lines', () => {
  const entry = fs.readFileSync(path.join(__dirname, '..', 'templates', 'ENTRY.md'), 'utf8');
  const lines = entry.trimEnd().split(/\r?\n/).length;
  assert.ok(lines <= 15, `expected <= 15 lines, got ${lines}`);
  assert.match(entry, /node <harness>\/v2\/bin\/harness\.js sense/);
});

function boardCard(id = 's2-3') {
  return {
    id,
    title: 'CLI board verbs',
    owner: 'worker',
    capability: 'light',
    worktree: null,
    write_set: ['v2/bin/'],
    accept: 'node -e "process.exit(0)"',
    depends_on: [],
    slots: [{ name: 'scope', level: 'L1', value: 'v2/bin/harness.js', source: 'packet' }],
    notes: [],
  };
}

test('board init creates dirs + overview, second init exits 1 without --force', () => {
  const { repo, env } = fixture();
  const r = run(['board', 'init', '--overview', 'Line 1\nLine 2'], { cwd: repo, env });
  assert.equal(r.status, 0, r.stderr);
  const boardDir = path.join(repo, '.harness', 'board');
  assert.equal(fs.realpathSync.native(r.stdout.trim()), fs.realpathSync.native(boardDir));
  assert.ok(fs.existsSync(path.join(boardDir, 'items')));
  assert.ok(fs.existsSync(path.join(boardDir, 'witness')));
  assert.equal(fs.readFileSync(path.join(boardDir, 'overview.md'), 'utf8'), 'Line 1\nLine 2\n');

  const again = run(['board', 'init'], { cwd: repo, env });
  assert.equal(again.status, 1);
  assert.match(again.stderr, /already exists/);

  const forced = run(['board', 'init', '--force', '--overview', 'Fresh'], { cwd: repo, env });
  assert.equal(forced.status, 0, forced.stderr);
  assert.equal(fs.readFileSync(path.join(boardDir, 'overview.md'), 'utf8'), 'Fresh\n');
});

test('board add valid/invalid (exit 1, errors printed)', () => {
  const { repo, env, root } = fixture();
  run(['board', 'init'], { cwd: repo, env });
  const cardFile = path.join(root, 'card.json');
  fs.writeFileSync(cardFile, JSON.stringify(boardCard(), null, 2));

  const ok = run(['board', 'add', 's2-3', '--json', cardFile], { cwd: repo, env });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /added s2-3/);
  const stored = JSON.parse(fs.readFileSync(path.join(repo, '.harness', 'board', 'items', 's2-3.json'), 'utf8'));
  assert.equal(stored.id, 's2-3');

  const badFile = path.join(root, 'bad.json');
  fs.writeFileSync(badFile, JSON.stringify({ ...boardCard('bad'), status: 'done' }, null, 2));
  const bad = run(['board', 'add', 'bad', '--json', badFile], { cwd: repo, env });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /status is derived/);
  assert.ok(!fs.existsSync(path.join(repo, '.harness', 'board', 'items', 'bad.json')));

  const mismatch = path.join(root, 'mismatch.json');
  fs.writeFileSync(mismatch, JSON.stringify(boardCard('other'), null, 2));
  const badId = run(['board', 'add', 's2-3-mismatch', '--json', mismatch], { cwd: repo, env });
  assert.equal(badId.status, 1);
  assert.match(badId.stderr, /card id must match/);
});

test('board show lists derived status', () => {
  const { repo, env, root } = fixture();
  run(['board', 'init', '--overview', 'Overview'], { cwd: repo, env });
  const cardFile = path.join(root, 'card.json');
  fs.writeFileSync(cardFile, JSON.stringify(boardCard(), null, 2));
  run(['board', 'add', 's2-3', '--json', cardFile], { cwd: repo, env });

  const shown = run(['board', 'show'], { cwd: repo, env });
  assert.equal(shown.status, 0, shown.stderr);
  assert.match(shown.stdout, /Overview/);
  assert.match(shown.stdout, /\|\s*s2-3\s*\|\s*open\s*\|/);

  const pass = run(['verify', '--item', 's2-3'], { cwd: repo, env: { ...env, HARNESS_SESSION_ID: 'sess-show' } });
  assert.equal(pass.status, 0, pass.stderr);
  const shownDone = run(['board', 'show'], { cwd: repo, env });
  assert.equal(shownDone.status, 0, shownDone.stderr);
  assert.match(shownDone.stdout, /\|\s*s2-3\s*\|\s*done\s*\|/);
});

test('board view prints <=1600 chars with own card', () => {
  const { repo, env, root } = fixture();
  run(['board', 'init', '--overview', 'Overview line'], { cwd: repo, env });
  const cardFile = path.join(root, 'card.json');
  fs.writeFileSync(cardFile, JSON.stringify(boardCard(), null, 2));
  run(['board', 'add', 's2-3', '--json', cardFile], { cwd: repo, env });

  const view = run(['board', 'view', 's2-3'], { cwd: repo, env });
  assert.equal(view.status, 0, view.stderr);
  assert.match(view.stdout, /## Card: s2-3/);
  assert.match(view.stdout, /CLI board verbs/);
  assert.match(view.stdout, /Done when:/);
  assert.ok(view.stdout.length <= 1600, `view too long: ${view.stdout.length}`);

  const missing = run(['board', 'view', 'nope'], { cwd: repo, env });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /unknown item nope/);
});

test('board done exits 0 only after a passing verify --item on the current tree, 1 after a further edit', () => {
  const { repo, env, root } = fixture();
  run(['board', 'init'], { cwd: repo, env });
  const cardFile = path.join(root, 'card.json');
  fs.writeFileSync(cardFile, JSON.stringify(boardCard(), null, 2));
  run(['board', 'add', 's2-3', '--json', cardFile], { cwd: repo, env });

  const before = run(['board', 'done', 's2-3'], { cwd: repo, env });
  assert.equal(before.status, 1);
  assert.match(before.stdout, /s2-3: open/);

  const pass = run(['verify', '--item', 's2-3'], { cwd: repo, env: { ...env, HARNESS_SESSION_ID: 'sess-done' } });
  assert.equal(pass.status, 0, pass.stderr);

  const done = run(['board', 'done', 's2-3'], { cwd: repo, env });
  assert.equal(done.status, 0, done.stderr);
  assert.match(done.stdout, /s2-3: done/);

  fs.writeFileSync(path.join(repo, 'src', 'app.js'), 'module.exports = 2;\n', 'utf8');
  const stale = run(['board', 'done', 's2-3'], { cwd: repo, env });
  assert.equal(stale.status, 1);
  assert.match(stale.stdout, /s2-3: stale/);
});

test('verify --item propagates exit code and appends witness/<id>.jsonl with treeHash', () => {
  const { repo, env, root } = fixture();
  run(['board', 'init'], { cwd: repo, env });
  const card = { ...boardCard(), accept: 'node -e "process.exit(7)"' };
  const cardFile = path.join(root, 'card.json');
  fs.writeFileSync(cardFile, JSON.stringify(card, null, 2));
  run(['board', 'add', 's2-3', '--json', cardFile], { cwd: repo, env });

  const fail = run(['verify', '--item', 's2-3'], { cwd: repo, env: { ...env, HARNESS_SESSION_ID: 'sess-item' } });
  assert.equal(fail.status, 7);
  assert.match(fail.stderr, /harness: item s2-3 witness \(fail\)/);

  const witnessFile = path.join(repo, '.harness', 'board', 'witness', 's2-3.jsonl');
  const rows = fs.readFileSync(witnessFile, 'utf8').trim().split(/\n/).map(JSON.parse);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].item, 's2-3');
  assert.equal(rows[0].kind, 'accept');
  assert.equal(rows[0].exitCode, 7);
  assert.match(rows[0].treeHash, /^[0-9a-f]{40}$/);
  assert.equal(rows[0].cmd, 'node -e "process.exit(7)"');

  const stateRoot = path.join(env.HARNESS_HOME, 'state');
  const dirs = fs.readdirSync(stateRoot);
  assert.equal(dirs.length, 1);
  const state = path.join(stateRoot, dirs[0]);
  const witness = fs.readFileSync(path.join(state, 'witness.jsonl'), 'utf8').trim().split(/\n/).map(JSON.parse);
  assert.ok(witness.some((r) => r.kind === 'run' && r.cmd === 'node -e "process.exit(7)"' && r.exitCode === 7));
  const obs = fs.readFileSync(path.join(state, 'observations.jsonl'), 'utf8').trim().split(/\n/).map(JSON.parse);
  const last = obs[obs.length - 1];
  assert.equal(last.item, 's2-3');
  assert.equal(last.witness_pass, false);
  assert.equal(last.final_tree_hash, rows[0].treeHash);
});

test('verify --item on unknown id exits 1', () => {
  const { repo, env } = fixture();
  run(['board', 'init'], { cwd: repo, env });
  const r = run(['verify', '--item', 'missing'], { cwd: repo, env });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /unknown item missing/);
});

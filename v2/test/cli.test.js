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

function boardDirOf(repo, env) { return require('../lib/board').boardHome(repo, env); }

function initRepo(dir) {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, ['init']);
  git(dir, ['config', 'user.email', 'test@example.com']);
  git(dir, ['config', 'user.name', 'Test User']);
  fs.writeFileSync(path.join(dir, '.gitignore'), '.harness/drafts/\n', 'utf8');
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
  assert.match(text.stdout, /full suite: npm test/);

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

  // #757: a command that passed but is not a test is no evidence, and no failure either
  const other = run(['verify', '--', process.execPath, '-e', '0'], { cwd: repo, env: { ...env, HARNESS_SESSION_ID: 'sess-3' } });
  assert.equal(other.status, 0);
  assert.match(other.stderr, /harness: command passed, but Harness does not recognize it as a test command, so it does not count as verification/);
  assert.doesNotMatch(other.stderr, /\(fail\)/);
  const lastOther = JSON.parse(fs.readFileSync(path.join(state, 'observations.jsonl'), 'utf8').trim().split(/\n/).pop());
  assert.equal(lastOther.session, 'sess-3');
  assert.equal(lastOther.witness_pass, false);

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
  const boardDir = boardDirOf(repo, env);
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
  const stored = JSON.parse(fs.readFileSync(path.join(boardDirOf(repo, env), 'items', 's2-3.json'), 'utf8'));
  assert.equal(stored.id, 's2-3');

  const badFile = path.join(root, 'bad.json');
  fs.writeFileSync(badFile, JSON.stringify({ ...boardCard('bad'), status: 'done' }, null, 2));
  const bad = run(['board', 'add', 'bad', '--json', badFile], { cwd: repo, env });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /status is derived/);
  assert.ok(!fs.existsSync(path.join(boardDirOf(repo, env), 'items', 'bad.json')));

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

  const witnessFile = path.join(boardDirOf(repo, env), 'witness', 's2-3.jsonl');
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

test('exp list --drafts sorts by occurrences desc then last_seen desc and marks >7d', () => {
  const { repo, env } = fixture();
  const drafts = path.join(repo, '.harness', 'drafts');
  fs.mkdirSync(drafts, { recursive: true });
  const oldTs = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
  const now = new Date().toISOString();
  fs.writeFileSync(path.join(drafts, 'z-old.json'), JSON.stringify({
    id: 'z-old', scope: 'repo', status: 'draft',
    address: { phase: ['pre-action'], command: 'git push' },
    text: 'TODO: old', witness: '', source: 's',
    occurrences: 1, first_seen: oldTs, last_seen: oldTs,
  }, null, 2));
  fs.writeFileSync(path.join(drafts, 'a-new.json'), JSON.stringify({
    id: 'a-new', scope: 'repo', status: 'draft',
    address: { phase: ['pre-action'], command: 'git push' },
    text: 'TODO: new', witness: '', source: 's',
    occurrences: 5, first_seen: now, last_seen: now,
  }, null, 2));
  fs.writeFileSync(path.join(drafts, 'm-mid.json'), JSON.stringify({
    id: 'm-mid', scope: 'repo', status: 'draft',
    address: { phase: ['pre-action'], command: 'git push' },
    text: 'TODO: mid', witness: '', source: 's',
    occurrences: 5, first_seen: now, last_seen: oldTs,
  }, null, 2));

  const r = run(['exp', 'list', '--drafts'], { cwd: repo, env });
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trim().split(/\n/);
  assert.deepEqual(lines.map((l) => l.split(/\s+/)[0]), ['a-new', 'm-mid', 'z-old']);
  assert.match(lines[2], />7d/);
  assert.doesNotMatch(lines[0], />7d/);
  assert.match(r.stderr, />7d|older than 7 days/);
});

test('exp approve refuses TODO text / empty witness and succeeds with --text/--witness; result loads and fires', () => {
  const { repo, env } = fixture();
  const drafts = path.join(repo, '.harness', 'drafts');
  fs.mkdirSync(drafts, { recursive: true });
  const base = {
    id: 'fix-push',
    scope: 'repo',
    status: 'draft',
    address: { phase: ['pre-action'], action: ['Bash', 'PowerShell'], command: '\\bgit\\b.*\\bpush\\b' },
    text: 'TODO: fix push',
    witness: '',
    source: 'auto-draft:abc',
    error_class: 'git-rejected-or-worktree',
    fingerprint_id: 'abc123def456',
    occurrences: 3,
    first_seen: '2026-01-01T00:00:00.000Z',
    last_seen: '2026-01-02T00:00:00.000Z',
    samples: [{ ts: '2026-01-01T00:00:00.000Z', session: 's1', exitCode: 1 }],
    witness_candidate: 'git push exits 0',
  };
  fs.writeFileSync(path.join(drafts, 'fix-push.json'), JSON.stringify(base, null, 2));

  const noText = run(['exp', 'approve', 'fix-push', '--witness', 'git push exits 0'], { cwd: repo, env });
  assert.equal(noText.status, 1);
  assert.match(noText.stderr, /non-placeholder text/);
  assert.ok(fs.existsSync(path.join(drafts, 'fix-push.json')));

  const noWitness = run(['exp', 'approve', 'fix-push', '--text', 'Use the right remote.'], { cwd: repo, env });
  assert.equal(noWitness.status, 1);
  assert.match(noWitness.stderr, /non-empty witness/);
  assert.ok(fs.existsSync(path.join(drafts, 'fix-push.json')));

  const ok = run(['exp', 'approve', 'fix-push', '--text', 'Use the right remote.', '--witness', 'git push exits 0'], { cwd: repo, env });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /approved fix-push -> repo/);
  assert.ok(!fs.existsSync(path.join(drafts, 'fix-push.json')));

  const stored = JSON.parse(fs.readFileSync(path.join(repo, '.harness', 'experiences', 'fix-push.json'), 'utf8'));
  assert.equal(stored.status, 'active');
  assert.equal(stored.text, 'Use the right remote.');
  assert.equal(stored.witness, 'git push exits 0');
  assert.equal(stored.error_class, 'git-rejected-or-worktree');
  assert.equal(stored.fingerprint_id, 'abc123def456');
  assert.equal(stored.occurrences, undefined);
  assert.equal(stored.first_seen, undefined);
  assert.equal(stored.last_seen, undefined);
  assert.equal(stored.samples, undefined);
  assert.equal(stored.witness_candidate, undefined);

  const experience = require('../lib/experience');
  const fp = { os: 'darwin', worktree: 'main', host: 'claude-code', repo_name: 'repo' };
  const loaded = experience.load({ cwd: repo, env });
  assert.ok(loaded.some((e) => e.id === 'fix-push'));
  const matched = experience.match(loaded, { phase: 'pre-action', action: 'Bash', command: 'git push origin main', fp });
  assert.ok(matched.some((e) => e.id === 'fix-push'));
});

test('exp approve --machine writes to HARNESS_HOME store', () => {
  const { repo, env, home } = fixture();
  const drafts = path.join(repo, '.harness', 'drafts');
  fs.mkdirSync(drafts, { recursive: true });
  fs.writeFileSync(path.join(drafts, 'machine-fix.json'), JSON.stringify({
    id: 'machine-fix', scope: 'machine', status: 'draft',
    address: { phase: ['pre-action'], action: ['Bash', 'PowerShell'], command: '\\bnode\\b' },
    text: 'TODO: fix', witness: '', source: 's',
  }, null, 2));

  const ok = run(['exp', 'approve', 'machine-fix', '--machine', '--text', 'Use node.', '--witness', 'node -v exits 0'], { cwd: repo, env });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /approved machine-fix -> machine/);
  const storedPath = path.join(home, 'experiences', 'machine-fix.json');
  assert.ok(fs.existsSync(storedPath));
  const stored = JSON.parse(fs.readFileSync(storedPath, 'utf8'));
  assert.equal(stored.scope, 'machine');
  assert.equal(stored.status, 'active');
});

test('exp stale sets status and list --all shows it with reason', () => {
  const { repo, env } = fixture();
  const drafts = path.join(repo, '.harness', 'drafts');
  fs.mkdirSync(drafts, { recursive: true });
  fs.writeFileSync(path.join(drafts, 'stale-me.json'), JSON.stringify({
    id: 'stale-me', scope: 'repo', status: 'draft',
    address: { phase: ['pre-action'], command: 'git push' },
    text: 'Push carefully.', witness: 'git push reviewed', source: 's',
  }, null, 2));
  const approved = run(['exp', 'approve', 'stale-me'], { cwd: repo, env });
  assert.equal(approved.status, 0, approved.stderr);

  const staled = run(['exp', 'stale', 'stale-me', '--reason', 'counter-example'], { cwd: repo, env });
  assert.equal(staled.status, 0, staled.stderr);
  assert.match(staled.stdout, /staled stale-me/);

  const stored = JSON.parse(fs.readFileSync(path.join(repo, '.harness', 'experiences', 'stale-me.json'), 'utf8'));
  assert.equal(stored.status, 'stale');
  assert.equal(stored.stale_reason, 'counter-example');

  const all = run(['exp', 'list', '--all'], { cwd: repo, env });
  assert.equal(all.status, 0, all.stderr);
  assert.match(all.stdout, /stale-me/);
  assert.match(all.stdout, /reason=counter-example/);
});

test('verify failing command creates a draft and still propagates exit code and prints output', () => {
  const { repo, env } = fixture();
  const fail = run(['verify', '--', process.execPath, '-e', 'console.log("OUT"); console.error("ERR"); process.exit(3)'], { cwd: repo, env: { ...env, HARNESS_SESSION_ID: 'sess-v' } });
  assert.equal(fail.status, 3);
  assert.match(fail.stdout, /OUT/);
  assert.match(fail.stderr, /ERR/);
  assert.match(fail.stderr, /harness: witness recorded \(fail\)/);

  const draftsDir = path.join(repo, '.harness', 'drafts');
  const names = fs.existsSync(draftsDir) ? fs.readdirSync(draftsDir).filter((n) => n.endsWith('.json')) : [];
  assert.ok(names.length >= 1, 'expected a draft file');
  const draft = JSON.parse(fs.readFileSync(path.join(draftsDir, names[0]), 'utf8'));
  assert.equal(draft.status, 'draft');
  assert.match(String(draft.id), /^draft-/);
  assert.ok(Array.isArray(draft.samples));
  assert.equal(draft.samples[draft.samples.length - 1].exitCode, 3);
});

test('F6: exp approve preserves draft scope machine without flags', () => {
  const { repo, env, home } = fixture();
  const drafts = path.join(repo, '.harness', 'drafts');
  fs.mkdirSync(drafts, { recursive: true });
  fs.writeFileSync(path.join(drafts, 'm-default.json'), JSON.stringify({
    id: 'm-default',
    scope: 'machine',
    status: 'draft',
    address: { phase: ['pre-action'], action: ['Bash', 'PowerShell'], command: '\\bcodex\\b.*\\bexec\\b' },
    text: 'Pass < /dev/null to codex exec.',
    witness: 'codex exec "hi" < /dev/null exits 0',
    source: 'auto-draft:f6',
  }, null, 2));

  const res = run(['exp', 'approve', 'm-default'], { cwd: repo, env });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /approved m-default -> machine/);
  assert.ok(fs.existsSync(path.join(home, 'experiences', 'm-default.json')));
  assert.ok(!fs.existsSync(path.join(repo, '.harness', 'experiences', 'm-default.json')));
  assert.ok(!fs.existsSync(path.join(drafts, 'm-default.json')));
  const stored = JSON.parse(fs.readFileSync(path.join(home, 'experiences', 'm-default.json'), 'utf8'));
  assert.equal(stored.scope, 'machine');
  assert.equal(stored.status, 'active');
});

test('F6: exp approve --repo overrides draft scope machine', () => {
  const { repo, env, home } = fixture();
  const drafts = path.join(repo, '.harness', 'drafts');
  fs.mkdirSync(drafts, { recursive: true });
  fs.writeFileSync(path.join(drafts, 'm-override-repo.json'), JSON.stringify({
    id: 'm-override-repo',
    scope: 'machine',
    status: 'draft',
    address: { phase: ['pre-action'], action: ['Bash', 'PowerShell'], command: '\\bcodex\\b.*\\bexec\\b' },
    text: 'Pass < /dev/null to codex exec.',
    witness: 'codex exec "hi" < /dev/null exits 0',
    source: 'auto-draft:f6',
  }, null, 2));

  const res = run(['exp', 'approve', 'm-override-repo', '--repo'], { cwd: repo, env });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /approved m-override-repo -> repo/);
  assert.ok(fs.existsSync(path.join(repo, '.harness', 'experiences', 'm-override-repo.json')));
  assert.ok(!fs.existsSync(path.join(home, 'experiences', 'm-override-repo.json')));
  assert.ok(!fs.existsSync(path.join(drafts, 'm-override-repo.json')));
  const stored = JSON.parse(fs.readFileSync(path.join(repo, '.harness', 'experiences', 'm-override-repo.json'), 'utf8'));
  assert.equal(stored.scope, 'repo');
  assert.equal(stored.status, 'active');
});

test('F6: exp approve rejects conflicting --machine and --repo flags', () => {
  const { repo, env } = fixture();
  const drafts = path.join(repo, '.harness', 'drafts');
  fs.mkdirSync(drafts, { recursive: true });
  fs.writeFileSync(path.join(drafts, 'm-conflict.json'), JSON.stringify({
    id: 'm-conflict',
    scope: 'machine',
    status: 'draft',
    address: { phase: ['pre-action'], action: ['Bash', 'PowerShell'], command: '\\bcodex\\b.*\\bexec\\b' },
    text: 'Pass < /dev/null to codex exec.',
    witness: 'codex exec "hi" < /dev/null exits 0',
    source: 'auto-draft:f6',
  }, null, 2));

  const res = run(['exp', 'approve', 'm-conflict', '--machine', '--repo'], { cwd: repo, env });
  assert.notEqual(res.status, 0);
  assert.ok(fs.existsSync(path.join(drafts, 'm-conflict.json')));
});

test('F6: exp approve outside a repo reads HARNESS_HOME drafts for machine scope and requires repo for repo scope', () => {
  const { root, env, home } = fixture();
  const outside = path.join(root, 'outside');
  fs.mkdirSync(outside, { recursive: true });
  const homeDrafts = path.join(home, 'drafts');
  fs.mkdirSync(homeDrafts, { recursive: true });
  const baseDraft = {
    scope: 'machine',
    status: 'draft',
    address: { phase: ['pre-action'], action: ['Bash', 'PowerShell'], command: '\\bcodex\\b.*\\bexec\\b' },
    text: 'Pass < /dev/null to codex exec.',
    witness: 'codex exec "hi" < /dev/null exits 0',
    source: 'auto-draft:f6',
  };

  // Out-of-repo machine draft approved without flags -> machine store
  fs.writeFileSync(path.join(homeDrafts, 'out-machine.json'), JSON.stringify({ ...baseDraft, id: 'out-machine' }, null, 2));
  const resOut = run(['exp', 'approve', 'out-machine'], { cwd: outside, env });
  assert.equal(resOut.status, 0, resOut.stderr);
  assert.match(resOut.stdout, /approved out-machine -> machine/);
  assert.ok(fs.existsSync(path.join(home, 'experiences', 'out-machine.json')));
  assert.ok(!fs.existsSync(path.join(homeDrafts, 'out-machine.json')));
  const storedOut = JSON.parse(fs.readFileSync(path.join(home, 'experiences', 'out-machine.json'), 'utf8'));
  assert.equal(storedOut.scope, 'machine');
  assert.equal(storedOut.status, 'active');

  // Out-of-repo draft with scope repo (or default missing scope) fails with not in a git repository
  fs.writeFileSync(path.join(homeDrafts, 'out-repo.json'), JSON.stringify({ ...baseDraft, id: 'out-repo', scope: 'repo' }, null, 2));
  const resOutRepo = run(['exp', 'approve', 'out-repo'], { cwd: outside, env });
  assert.equal(resOutRepo.status, 1);
  assert.match(resOutRepo.stderr, /not in a git repository/);
  assert.ok(fs.existsSync(path.join(homeDrafts, 'out-repo.json')));

  const noScopeDraft = { ...baseDraft, id: 'out-default-repo' };
  delete noScopeDraft.scope;
  fs.writeFileSync(path.join(homeDrafts, 'out-default-repo.json'), JSON.stringify(noScopeDraft, null, 2));
  const resOutDefaultRepo = run(['exp', 'approve', 'out-default-repo'], { cwd: outside, env });
  assert.equal(resOutDefaultRepo.status, 1);
  assert.match(resOutDefaultRepo.stderr, /not in a git repository/);
  assert.ok(fs.existsSync(path.join(homeDrafts, 'out-default-repo.json')));

  // Out-of-repo machine draft with --repo override fails with not in a git repository
  fs.writeFileSync(path.join(homeDrafts, 'out-force-repo.json'), JSON.stringify({ ...baseDraft, id: 'out-force-repo' }, null, 2));
  const resOutForceRepo = run(['exp', 'approve', 'out-force-repo', '--repo'], { cwd: outside, env });
  assert.equal(resOutForceRepo.status, 1);
  assert.match(resOutForceRepo.stderr, /not in a git repository/);
  assert.ok(fs.existsSync(path.join(homeDrafts, 'out-force-repo.json')));
});

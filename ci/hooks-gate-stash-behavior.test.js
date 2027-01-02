'use strict';
// `git stash clear` is not asked about: its stashes can be brought back while their ids are known, so the agent gets the ids.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'gate-stash-')));
test.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
const git = (cwd, ...args) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};
const repository = (name, stashes) => {
  const dir = path.join(base, name);
  fs.mkdirSync(dir);
  git(dir, 'init', '-q');
  fs.writeFileSync(path.join(dir, 'file'), '0');
  git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'init');
  return { dir, ids: Array.from({ length: stashes }, (_, i) => {
    fs.writeFileSync(path.join(dir, 'file'), `work ${i}`);
    git(dir, 'stash', 'push', '-q', '-m', `work ${i}`);
    return git(dir, 'rev-parse', 'refs/stash');
  }) };
};
const SCRIPTS = { claude: 'action-gate.js', codex: 'codex-action-gate.js' };
function gate(cwd, command, { host = 'claude', policy = '', ...extra } = {}) {
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'hooks', 'scripts', SCRIPTS[host])], {
    cwd, encoding: 'utf8',
    input: JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 's', tool_use_id: 't', cwd, tool_name: 'Bash', tool_input: { command }, ...extra }),
    env: { ...process.env, HARNESS_STATE_HOME: path.join(base, 'state'), HARNESS_ACTION_GATE_HOST: host, HARNESS_ACTION_GATE_POLICY: policy, HARNESS_ROLE: '' },
  });
  const answer = r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : {};
  return { status: r.status, decision: answer.permissionDecision, context: answer.additionalContext };
}
const full = repository('full', 2);
const empty = repository('empty', 0);

test('the agent gets every id, nobody is asked, and an id brings the work back', () => {
  for (const host of ['claude', 'codex']) {
    const { status, decision, context } = gate(full.dir, 'git stash clear', { host });
    assert.deepEqual([status, decision], [0, undefined], host);
    for (const id of full.ids) assert.ok(context.includes(id), host);
  }
  const { dir, ids } = repository('back', 1);
  git(dir, 'stash', 'clear');
  git(dir, 'stash', 'apply', '-q', ids[0]);
  assert.equal(fs.readFileSync(path.join(dir, 'file'), 'utf8'), 'work 0');
});

test('the repository is the one where the command acts', () => {
  for (const command of [`git -C "${full.dir}" stash clear`, `cd "${full.dir}" && git stash clear`]) {
    assert.ok(gate(empty.dir, command).context.includes(full.ids[1]), command);
  }
});

test('a folder with the name of a Git command, and quoted words, change nothing', () => {
  fs.mkdirSync(path.join(base, 'sub'));
  for (const name of ['stash', 'remote', 'worktree', 'second-worktree', 'sub/remote', 'prune']) {
    const { ids } = repository(name, 1);
    assert.ok(gate(base, `git -C ${name} stash clear`).context.includes(ids[0]), name);
    assert.equal(gate(base, `git -C ${name} stash clear && git -C ${name} prune`).decision, 'ask', name);
  }
  for (const command of ['git stash "clear"', 'git "stash" clear', 'GIT stash clear', 'bash -c "git stash clear"']) assert.ok(gate(full.dir, command).context.includes(full.ids[0]), command);
});

test('nothing to lose, nothing to say', () => {
  for (const command of ['git stash clear', 'git stash list', 'echo "git stash clear"']) {
    assert.deepEqual(gate(empty.dir, command), { status: 0, decision: undefined, context: undefined }, command);
  }
  for (const command of ['git stash list', 'echo "git stash clear"', 'git commit -m "git stash clear"', 'git grep stash clear', 'git log -n 1 -- stash clear', 'git status -- stash clear', 'git diff -- stash clear']) assert.equal(gate(full.dir, command).context, undefined, command);
});

test('the ids also come when another rule decides the command', () => {
  for (const [command, expected] of [['git stash clear && git push -f --dry-run; git push -f', undefined], ['git push -f; git stash clear', undefined], ['git stash clear; gh repo delete a/b', 'ask']]) {
    const { decision, context } = gate(full.dir, command);
    assert.equal(decision, expected, command);
    assert.ok(context?.includes(full.ids[0]), command);
  }
});

test('the text of a stash never reaches the agent, and many stashes stay short', () => {
  assert.doesNotMatch(gate(full.dir, 'git stash clear').context, /work \d/);
  const { dir } = repository('many', 0);
  const head = git(dir, 'rev-parse', 'HEAD');
  const commit = (text, ...parents) => git(dir, 'commit-tree', `${head}^{tree}`, '-m', text, ...parents.flatMap(one => ['-p', one]));
  const index = commit('index', head);
  for (let i = 0; i < 60; i++) git(dir, 'stash', 'store', '-m', `m${i}`, commit(`c${i}`, head, index));
  const { context } = gate(dir, 'git stash clear');
  assert.match(context, /clears 60 stashes/);
  assert.match(context, /10 more/);
  assert.ok(context.length < 4000, String(context.length));
});

test('a stash that the gate cannot list gets the way to find it', () => {
  for (const command of ['git stash && git stash clear', 'cd "$X" && git stash clear', `git --git-dir="${full.dir}/.git" stash clear`, `git --git-dir "${full.dir}/.git" stash clear`, `GIT_DIR="${full.dir}/.git" git stash clear`, `export GIT_DIR="${full.dir}/.git"; git stash clear`, `git --namespace x -C "${full.dir}" stash clear`, `git --work-tree "${full.dir}" -C "${full.dir}" stash clear`, `GIT_COMMON_DIR="${full.dir}/.git" git stash clear`,
    `eval "cd ${full.dir}" && git stash clear`, `f() { cd "${full.dir}"; }; f && git stash clear`, '. ./go.sh && git stash clear', 'source go.sh; git stash clear']) {
    const { decision, context } = gate(empty.dir, command);
    assert.equal(decision, undefined, command);
    assert.match(context, /git fsck --no-reflogs --unreachable/, command);
  }
});

test('what really cannot be undone still asks, and so do a policy and a worker', () => {
  for (const end of ['git gc --prune=now', 'git prune', 'git -C . gc --prune=all', 'git --git-dir .git gc --prune=now', 'git --git-dir .git prune', 'git -c gc.pruneExpire=now gc', 'git --config-env=gc.pruneExpire=X gc', 'git --config-env gc.pruneExpire=X gc', 'git --no-pager --git-dir=.git --work-tree . prune', 'git --namespace x gc -q --prune=now', 'git gc --prune=1.second.ago']) assert.equal(gate(full.dir, `git stash clear && ${end}`).decision, 'ask', end);
  for (const end of ['git worktree prune', 'git remote prune origin', 'git fetch --prune', 'git gc', 'git grep prune', 'git log -- prune', 'git gc --no-prune', 'git config --get gc.pruneExpire', 'git log -1 prune', 'git -C pruneExpire gc']) assert.equal(gate(full.dir, `git stash clear && ${end}`).decision, undefined, end);
  assert.equal(gate(full.dir, 'git stash clear', { policy: 'always-ask' }).decision, 'ask');
  assert.equal(gate(full.dir, 'git stash clear', { agent_id: 'a' }).decision, 'deny');
});

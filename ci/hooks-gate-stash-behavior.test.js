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

test('nothing to lose, nothing to say', () => {
  for (const command of ['git stash clear', 'git stash list', 'echo "git stash clear"']) {
    assert.deepEqual(gate(empty.dir, command), { status: 0, decision: undefined, context: undefined }, command);
  }
  assert.equal(gate(full.dir, 'git stash list').context, undefined);
});

test('a stash that the gate cannot list gets the way to find it', () => {
  for (const command of ['git stash && git stash clear', 'cd "$X" && git stash clear']) {
    const { decision, context } = gate(empty.dir, command);
    assert.equal(decision, undefined, command);
    assert.match(context, /git fsck --no-reflogs --unreachable/, command);
  }
});

test('what really cannot be undone still asks, and so do a policy and a worker', () => {
  for (const end of ['git gc --prune=now', 'git prune', 'git -C . gc --prune=all']) assert.equal(gate(full.dir, `git stash clear && ${end}`).decision, 'ask', end);
  assert.equal(gate(full.dir, 'git stash clear', { policy: 'always-ask' }).decision, 'ask');
  assert.equal(gate(full.dir, 'git stash clear', { agent_id: 'a' }).decision, 'deny');
});

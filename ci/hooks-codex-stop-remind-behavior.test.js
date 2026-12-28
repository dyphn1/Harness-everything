'use strict';
// The closing reminder on Codex: its text went to stderr, which the model never sees. Codex continues a turn
// only through decision "block" with a reason, so it is sent once, and only when the transcript shows the gap.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const PACKAGE = path.resolve(__dirname, '..', 'plugins', 'harness-everything');
const { hooks } = JSON.parse(fs.readFileSync(path.join(PACKAGE, 'hooks', 'hooks.json'), 'utf8'));

function fixture(t) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'codex-stop-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const repo = path.join(base, 'repo'), transcript = path.join(base, 'rollout.jsonl');
  fs.mkdirSync(repo);
  fs.writeFileSync(transcript, '');
  const git = (...args) => assert.equal(spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: repo }).status, 0);
  fs.writeFileSync(path.join(repo, 'package.json'), '{"scripts":{"test":"node --test"}}\n');
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'init');
  const env = { ...process.env, HOME: base, USERPROFILE: base, HARNESS_STATE_HOME: path.join(base, 'state') };
  let turn = 1;
  const run = (event, script, extra) => {
    const { command } = hooks[event].flatMap(group => group.hooks).find(hook => hook.command.split(/["/]/).includes(script));
    const [, file, rest] = /\}\/([^"]+)"(.*)$/.exec(command);
    const r = spawnSync(process.execPath, [path.join(PACKAGE, file), ...rest.trim().split(/\s+/).filter(Boolean)], { cwd: repo, env, encoding: 'utf8',
      input: JSON.stringify({ hook_event_name: event, session_id: 's', turn_id: `t${turn}`, cwd: repo, transcript_path: transcript, ...extra }) });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim() ? JSON.parse(r.stdout) : null;
  };
  const record = item => fs.appendFileSync(transcript, `${JSON.stringify({ type: 'event_msg', payload: { type: 'item_completed', thread_id: 's', turn_id: `t${turn}`, completed_at_ms: Date.now(), item } })}\n`);
  const pause = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30);
  run('PostToolUse', 'session-state-save.js', { tool_name: 'Bash', tool_input: { command: 'ls' }, tool_response: '' });
  return {
    transcript,
    nextTurn: () => { turn++; },
    edit(name = 'a.js') {
      pause();
      fs.appendFileSync(path.join(repo, name), '1;\n');
      record({ type: 'FileChange', status: 'completed' });
      run('PostToolUse', 'session-state-save.js', { tool_name: 'apply_patch', tool_input: { command: `*** Begin Patch\n*** Add File: ${name}\n+1;\n*** End Patch` }, tool_response: 'ok' });
    },
    // Codex gives the hook only text; the exit code is in the transcript.
    shell(command, exit_code = 0) {
      record({ type: 'CommandExecution', command: ['/bin/zsh', '-lc', command], cwd: repo, status: 'completed', exit_code });
      pause();
      run('PostToolUse', 'session-state-save.js', { tool_name: 'Bash', tool_input: { command }, tool_response: 'output' });
    },
    stop: (extra = {}) => run('Stop', 'verification-remind.js', { stop_hook_active: false, ...extra }),
  };
}
const asked = output => { assert.equal(output?.decision, 'block'); assert.match(output.reason, /no successful check/); };

test('an unchecked edit is named once, and a newer one once more', t => {
  const f = fixture(t);
  assert.equal(f.stop(), null, 'nothing was edited');
  f.edit();
  assert.equal(f.stop({ stop_hook_active: true }), null, 'never twice in a row');
  asked(f.stop());
  assert.equal(f.stop(), null, 'same state');
  f.nextTurn();
  f.edit('b.js');
  asked(f.stop());
});

test('a check in the transcript keeps it silent, also in the next turn; a failed one does not', t => {
  const f = fixture(t);
  f.edit();
  f.shell('npm test');
  assert.equal(f.stop(), null);
  f.nextTurn();
  f.shell('git commit -am x');
  assert.equal(f.stop(), null, 'the edit was checked before');
  f.nextTurn();
  f.edit('b.js');
  f.shell('npm test', 1);
  asked(f.stop());
});

test('a command of unknown effect neither starts a reminder after a check nor hides a missing check', t => {
  const f = fixture(t);
  f.edit();
  f.shell('npm test');
  f.shell('git grep -q x -- a.js');
  assert.equal(f.stop(), null, 'the check counts');
  const g = fixture(t);
  g.edit();
  g.shell('git grep -q x -- a.js');
  asked(g.stop());
});

// `codex exec -o` keeps only the last message, so one more answer would replace the report (#789).
test('a finished report of a worker is not followed by another answer', t => {
  for (const end of ['STATUS: DONE', 'STATUS: DONE\n', '**STATUS: DONE**', 'STATUS: BLOCKED: no network', 'STATUS: DONE\n<!-- harness-label {"v":1} -->', '<!-- harness-label {"v":1} -->\n\nSTATUS: DONE']) {
    const f = fixture(t);
    f.edit();
    assert.equal(f.stop({ last_assistant_message: `Changed a.js.\n\n${end}` }), null, end);
  }
  for (const text of ['Changed a.js.', 'STATUS: DONE is the last line I will write.', 'STATUS: DONE\nOne more thing.', 'STATUS: BLOCKED:', null]) {
    const f = fixture(t);
    f.edit();
    asked(f.stop({ last_assistant_message: text }));
  }
});

test('without a readable transcript it does not guess', t => {
  const f = fixture(t);
  f.edit();
  assert.equal(f.stop({ transcript_path: null }), null);
  const g = fixture(t);
  g.edit();
  fs.writeFileSync(g.transcript, 'not json\n');
  assert.equal(g.stop(), null);
});

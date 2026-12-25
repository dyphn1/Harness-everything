'use strict';

// In a large repository `git status` takes seconds on some machines, and this hook runs before every
// tool call. After a slow scan the next one has to wait in proportion to what the last one cost.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const HOOK = path.join(__dirname, '..', 'hooks', 'scripts', 'change-size-remind.js');

function setup(t) {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'slow-scan-'));
  t.after(() => fs.rmSync(top, { recursive: true, force: true }));
  const repo = path.join(top, 'repo');
  const home = path.join(top, 'home');
  fs.mkdirSync(repo);
  fs.mkdirSync(home);
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: repo }).status, 0);
  for (let i = 0; i < 8; i += 1) fs.writeFileSync(path.join(repo, `new-${i}.txt`), 'x\n');
  const run = () => {
    const result = spawnSync(process.execPath, [HOOK], {
      cwd: repo,
      input: JSON.stringify({ session_id: 'slow-scan', cwd: repo, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls' } }),
      env: { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_PROJECT_DIR: repo },
      encoding: 'utf8',
      timeout: 30000
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  const stateFile = () => {
    const found = fs.readdirSync(home, { recursive: true }).find(name => path.basename(name) === 'context-compact-state.json');
    assert.ok(found, 'the hook keeps its state');
    return path.join(home, found);
  };
  const read = () => JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
  // Due for a warning again, so silence can only come from the skipped scan.
  const write = change => fs.writeFileSync(stateFile(), JSON.stringify({ ...read(), overCount: 9, ...change }));
  return { run, read, write };
}

test('a scan records when it ran and what it cost', t => {
  const { run, read } = setup(t);
  assert.match(run(), /Modified Files: 8/);
  const { scanMs, scannedAt } = read();
  assert.ok(Number.isFinite(scanMs) && scanMs >= 0);
  assert.ok(Math.abs(Date.now() - scannedAt) < 60000);
});

test('after a slow scan the next calls do not scan again', t => {
  const { run, read, write } = setup(t);
  run();
  write({ scanMs: 3000, scannedAt: Date.now() });
  assert.equal(run(), '');
  assert.equal(read().overCount, 9, 'a skipped call changes nothing');
});

test('the wait ends', t => {
  const { run, write } = setup(t);
  run();
  write({ scanMs: 3000, scannedAt: Date.now() - 61000 });
  assert.match(run(), /Modified Files: 8/);
});

test('a fast scan never waits, and a clock that moved back does not silence the hook', t => {
  const { run, write } = setup(t);
  run();
  write({ scanMs: 40, scannedAt: Date.now() });
  assert.match(run(), /Modified Files: 8/);
  write({ scanMs: 3000, scannedAt: Date.now() + 3600000 });
  assert.match(run(), /Modified Files: 8/);
});

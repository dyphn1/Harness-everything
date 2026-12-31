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
const { waitAfter } = require(HOOK);

function setup(t, nestedFiles = 8) {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'slow-scan-'));
  t.after(() => fs.rmSync(top, { recursive: true, force: true }));
  const repo = path.join(top, 'repo');
  const home = path.join(top, 'home');
  fs.mkdirSync(repo);
  fs.mkdirSync(home);
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: repo }).status, 0);
  if (nestedFiles === 12) {
    const nested = path.join(repo, 'new-folder'); fs.mkdirSync(nested);
    for (let i = 0; i < nestedFiles; i += 1) fs.writeFileSync(path.join(nested, `new-${i}.txt`), 'x\n');
    fs.writeFileSync(path.join(repo, 'another.txt'), 'x\n');
  } else {
    for (let i = 0; i < nestedFiles; i += 1) fs.writeFileSync(path.join(repo, `new-${i}.txt`), 'x\n');
  }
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
  const writeRaw = text => fs.writeFileSync(stateFile(), text);
  return { run, read, write, writeRaw };
}

test('the wait is in proportion to the scan and ends after a minute', () => {
  assert.equal(waitAfter(40), 0);
  assert.equal(waitAfter(99), 0);
  assert.equal(waitAfter(100), 2000);
  assert.equal(waitAfter(549), 10980);
  assert.equal(waitAfter(3000), 60000);
  assert.equal(waitAfter(20000), 60000);
});

test('a scan warns and records when the next one is due', t => {
  const { run, read } = setup(t);
  assert.match(run(), /Modified Files: 8/);
  assert.ok(Number.isFinite(read().scanAgainAt));
});

test('a new folder contributes each untracked file to the change count', t => {
  const { run } = setup(t, 12);
  assert.match(run(), /Modified Files: 13/);
});

test('while the wait runs, a call neither scans nor prints', t => {
  const { run, read, write } = setup(t);
  run();
  write({ scanAgainAt: Date.now() + 50000 });
  assert.equal(run(), '');
  assert.equal(read().overCount, 9, 'a skipped call changes nothing');
});

test('the wait ends, and a clock that was set back does not silence the hook', t => {
  const { run, write } = setup(t);
  run();
  write({ scanAgainAt: Date.now() - 1 });
  assert.match(run(), /Modified Files: 8/);
  write({ scanAgainAt: Date.now() + 3600000 });
  assert.match(run(), /Modified Files: 8/);
});

test('damaged state and state of an older version are read as defaults', t => {
  const { run, writeRaw } = setup(t);
  run();
  for (const raw of ['null', '{}', '{', '[]', '{"overCount":"x"}', '{"overCount":0.5,"lastWarnedLines":100}', '{"overCount":-3}', '{"overCount":9,"lastWarnedLines":0}']) {
    writeRaw(raw);
    assert.match(run(), /Modified Files: 8/, raw);
  }
});

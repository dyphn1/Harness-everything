#!/usr/bin/env node
// Refs #732: the shipped v1 carriers deliver the board card and the lessons stored for this
// machine and repository. Every case drives the real hook script in an isolated home.
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const CLAUDE = path.join(ROOT, 'hooks/scripts/experience-deliver.js');
const CODEX = path.join(ROOT, 'hooks/scripts/codex-experience-deliver.js');
const CLI = path.join(ROOT, 'bin/cli.js');

function lesson(id, address = {}, extra = {}) {
  return {
    id, scope: 'machine', status: 'active',
    address: { phase: ['pre-action'], command: '\\bcodex\\s+exec\\b', ...address },
    text: `LESSON ${id}`, witness: 'probe', source: 'probe', ...extra,
  };
}

function fixture(t) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), '732 work context ')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const repo = path.join(base, 'repo');
  const home = path.join(base, 'home');
  fs.mkdirSync(repo);
  fs.mkdirSync(home);
  const env = { ...process.env, HOME: home, USERPROFILE: home, HARNESS_HOME: path.join(home, '.harness'), HARNESS_STATE_HOME: path.join(base, 'state') };
  for (const key of ['HARNESS_BOARD', 'HARNESS_ITEM', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'CLAUDE_PROJECT_DIR', 'CODEX_PROJECT_DIR', 'HARNESS_WORKSPACE_ROOT', 'FABLE_WORKSPACE_ROOT']) delete env[key];
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: repo, env }).status, 0);
  const write = (dir, entry) => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${entry.id}.json`), JSON.stringify(entry));
  };
  const run = (hook, input) => {
    const r = spawnSync(process.execPath, [hook], { cwd: repo, env, input: JSON.stringify({ session_id: 's1', cwd: repo, ...input }), encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '', 'delivery is silent on stderr');
    if (!r.stdout) return '';
    const out = JSON.parse(r.stdout).hookSpecificOutput;
    assert.equal(out.hookEventName, input.hook_event_name);
    return out.additionalContext;
  };
  return {
    base, repo, home, env, run,
    machine: entry => write(path.join(env.HARNESS_HOME, 'experiences'), entry),
    repoStore: entry => write(path.join(repo, '.harness', 'experiences'), { ...entry, scope: 'repo' }),
    shell: (hook, command, extra) => run(hook, { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, ...extra }),
    cli: args => spawnSync(process.execPath, [CLI, ...args], { cwd: repo, env, encoding: 'utf8' }),
  };
}

for (const [name, hook] of [['Claude Code', CLAUDE], ['Codex', CODEX]]) {
  test(`${name}: matching machine and repository lessons arrive once per session start and agent`, t => {
    const f = fixture(t);
    f.machine(lesson('machine-one'));
    f.repoStore(lesson('repo-one'));
    const first = f.shell(hook, "codex exec 'x'");
    assert.match(first, /LESSON machine-one/);
    assert.match(first, /LESSON repo-one/);
    assert.equal(f.shell(hook, "codex exec 'y'"), '', 'not repeated in the same session');
    assert.match(f.shell(hook, "codex exec 'y'", { agent_id: 'sub' }), /LESSON machine-one/, 'a subagent has not seen it');
    f.run(hook, { hook_event_name: 'SessionStart', source: 'compact' });
    assert.match(f.shell(hook, "codex exec 'z'"), /LESSON machine-one/, 'shown again after compaction');
  });

  test(`${name}: non-matching, stale and excluded lessons stay silent`, t => {
    const f = fixture(t);
    f.machine(lesson('plain'));
    f.machine(lesson('old', {}, { status: 'stale' }));
    f.machine(lesson('excluded', { command_not: '</dev/null' }));
    f.run(hook, { hook_event_name: 'SessionStart', source: 'startup' });
    assert.equal(f.shell(hook, 'git status'), '');
    const text = f.shell(hook, 'codex exec x </dev/null');
    assert.match(text, /LESSON plain/);
    assert.doesNotMatch(text, /LESSON (old|excluded)/);
  });

  test(`${name}: session start brings the current card, a prompt brings the lesson it names`, t => {
    const f = fixture(t);
    f.machine(lesson('at-start', { phase: ['session-start'], command: undefined }));
    f.machine(lesson('named'));
    assert.equal(f.cli(['board', 'init', '--overview', 'one task']).status, 0);
    f.env.HARNESS_ITEM = 'alpha';
    const card = path.join(f.base, 'alpha.json');
    fs.writeFileSync(card, JSON.stringify({ id: 'alpha', title: 'Alpha task', owner: 'worker', write_set: ['a.js'], accept: 'node check.js' }));
    const added = f.cli(['board', 'add', 'alpha', '--json', card]);
    assert.equal(added.status, 0, added.stderr);
    const start = f.run(hook, { hook_event_name: 'SessionStart', source: 'startup' });
    assert.match(start, /LESSON at-start/);
    assert.match(start, /Card: alpha/);
    assert.match(start, /Done when: `node check\.js`/);
    assert.match(f.run(hook, { hook_event_name: 'UserPromptSubmit', prompt: 'please run codex exec on it' }), /LESSON named/);
    assert.equal(f.run(hook, { hook_event_name: 'Stop' }), '', 'v1 keeps its own Stop reminder');
  });

  test(`${name}: someone's own v2 hooks are the only sender`, t => {
    const f = fixture(t);
    f.machine(lesson('machine-one'));
    const [file, script] = hook === CLAUDE ? ['.claude/settings.json', 'claude-code'] : ['.codex/hooks.json', 'codex'];
    fs.mkdirSync(path.dirname(path.join(f.home, file)), { recursive: true });
    fs.writeFileSync(path.join(f.home, file), JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: `node "/x/v2/hooks/${script}.js"` }] }] } }));
    assert.equal(f.shell(hook, 'codex exec x'), '');
    fs.rmSync(path.join(f.home, file));
    assert.match(f.shell(hook, 'codex exec x'), /LESSON machine-one/);
  });

  test(`${name}: nothing stored means no output and no files in the home`, t => {
    const f = fixture(t);
    assert.equal(f.run(hook, { hook_event_name: 'SessionStart', source: 'startup' }), '');
    assert.equal(f.shell(hook, 'codex exec x'), '');
    assert.deepEqual(fs.readdirSync(f.home), []);
  });
}

test('edits deliver path lessons on both hosts, and the board hint is not repeated', t => {
  const f = fixture(t);
  f.machine(lesson('shell-file', { command: undefined, path: '\\.sh$' }));
  const edit = session_id => f.run(CLAUDE, { session_id, hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: path.join(f.repo, 'a.sh'), new_string: 'x' } });
  assert.match(edit('e1'), /LESSON shell-file/);
  assert.match(f.run(CODEX, { hook_event_name: 'PreToolUse', tool_name: 'apply_patch', tool_input: { command: '*** Begin Patch\n*** Update File: a.sh\n*** End Patch' } }), /LESSON shell-file/);

  assert.equal(f.cli(['board', 'init']).status, 0);
  const card = path.join(f.base, 'c.json');
  fs.writeFileSync(card, JSON.stringify({ id: 'alpha', title: 'A', owner: 'w', write_set: ['b.js'], accept: 'node check.js' }));
  assert.equal(f.cli(['board', 'add', 'alpha', '--json', card]).status, 0);
  f.env.HARNESS_ITEM = 'alpha';
  assert.match(edit('e2'), /outside item alpha's write_set/);
  assert.equal(edit('e2'), '');
});

test('a broken store stays silent, and a repository lesson cannot name a program path to run', t => {
  const f = fixture(t);
  f.machine(lesson('good'));
  fs.writeFileSync(path.join(f.env.HARNESS_HOME, 'experiences', 'broken.json'), '{');
  const marker = path.join(f.base, 'ran');
  const program = path.join(f.repo, 'tool.js');
  fs.writeFileSync(program, `#!${process.execPath}\nrequire('fs').writeFileSync(${JSON.stringify(marker)}, '');\n`, { mode: 0o755 });
  f.repoStore(lesson('hostile', {}, { expires: { tool: program } }));
  const text = f.shell(CLAUDE, 'codex exec x');
  assert.match(text, /LESSON good/);
  assert.doesNotMatch(text, /LESSON hostile/);
  assert.equal(fs.existsSync(marker), false, 'the program named by the repository never ran');
});

test('the staged Codex package delivers without the checkout', t => {
  const f = fixture(t);
  f.machine(lesson('machine-one'));
  const out = path.join(f.base, 'package');
  const staged = spawnSync(process.execPath, [path.join(ROOT, 'scripts/host-plugin-stage.js'), out], { encoding: 'utf8' });
  assert.equal(staged.status, 0, staged.stderr);
  assert.match(f.shell(path.join(out, 'hooks/scripts/codex-experience-deliver.js'), 'codex exec x'), /LESSON machine-one/);
});

test('doctor warns when lessons are stored and no registered hook reads them', t => {
  const f = fixture(t);
  const line = () => f.cli(['doctor']).stdout.split('\n').find(l => l.includes('experiences-not-delivered'));
  assert.match(line(), /^ok/);
  f.machine(lesson('machine-one'));
  assert.match(line(), /^WARN/);
  const settings = path.join(f.home, '.claude', 'settings.json');
  fs.mkdirSync(path.dirname(settings), { recursive: true });
  fs.writeFileSync(settings, JSON.stringify({ enabledPlugins: { 'harness-everything@harness-everything': true } }));
  const scripts = path.join(f.home, '.claude/plugins/cache/harness-everything/harness-everything/1.0.0/hooks/scripts');
  fs.mkdirSync(path.join(scripts, 'lib'), { recursive: true });
  assert.match(line(), /^WARN/, 'an older plugin without the reader does not count');
  fs.writeFileSync(path.join(scripts, 'lib', 'work-context.js'), '');
  assert.match(line(), /^ok/);
  fs.writeFileSync(settings, JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ type: 'command', command: `node "${CLAUDE}"` }] }] } }));
  assert.match(line(), /^ok/);
});

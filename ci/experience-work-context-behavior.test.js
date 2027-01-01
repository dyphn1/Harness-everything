#!/usr/bin/env node
// Refs #732: the shipped v1 carriers deliver the board card and the lessons stored for this
// machine and repository. Every case drives the real hook script in an isolated home.
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const CLAUDE = path.join(ROOT, 'hooks/scripts/experience-deliver.js');
const CODEX = path.join(ROOT, 'hooks/scripts/codex-experience-deliver.js');
const V2_CODEX = path.join(ROOT, 'v2/hooks/codex.js');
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
    assert.equal(/verify --item alpha/.test(start), hook === CODEX, 'Codex hides exit codes, so there the card names the command that closes it');
    assert.match(f.run(hook, { hook_event_name: 'UserPromptSubmit', prompt: 'please run codex exec on it' }), /LESSON named/);
    assert.equal(f.run(hook, { hook_event_name: 'Stop' }), '', 'v1 keeps its own Stop reminder');
  });

  test(`${name}: someone's own v2 hooks are the only sender`, t => {
    const f = fixture(t);
    f.machine(lesson('machine-one'));
    const [file, script] = hook === CLAUDE ? ['.claude/settings.json', 'claude-code'] : ['.codex/hooks.json', 'codex'];
    fs.mkdirSync(path.dirname(path.join(f.home, file)), { recursive: true });
    fs.writeFileSync(path.join(f.home, file), JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Bash|Edit', hooks: [{ type: 'command', command: `node "/x/v2/hooks/${script}.js"` }] }] } }));
    assert.equal(f.shell(hook, 'codex exec x'), '');
    assert.match(f.run(hook, { hook_event_name: 'UserPromptSubmit', prompt: 'run codex exec' }), /LESSON machine-one/, 'v1 still covers an event they left out');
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

  const broken = fs.readdirSync(path.join(f.env.HARNESS_HOME, 'boards'), { recursive: true }).find(file => /alpha\.json$/.test(file));
  fs.writeFileSync(path.join(f.env.HARNESS_HOME, 'boards', broken), '{');
  assert.match(f.run(path.join(ROOT, 'hooks/scripts/subagent-context.js'), { hook_event_name: 'SubagentStart', agent_type: 'x', agent_id: 'a1' }), /Harness: .*alpha/, 'a broken card is named to a subagent');
});

test('shell writes deliver file-addressed lessons through each real hook', t => {
  const f = fixture(t);
  f.machine(lesson('written-file', { action: ['Edit', 'Write'], command: undefined, path: '^skills/demo/SKILL\\.md$' }));
  const run = (hook, command) => {
    f.run(hook, { hook_event_name: 'SessionStart', source: 'startup' });
    return f.run(hook, { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } });
  };
  for (const command of [
    'cat skills/demo/SKILL.md', 'grep x skills/demo/SKILL.md', 'sed -n 1p skills/demo/SKILL.md',
    'cat 2> skills/demo/SKILL.md', 'cat < skills/demo/SKILL.md',
    "echo 'cat > skills/demo/SKILL.md'", "cat <<'EOF'\nskills/demo/SKILL.md\nEOF",
  ]) assert.equal(run(V2_CODEX, command), '', command);
  for (const [hook, command] of [
    [V2_CODEX, "cat > skills/demo/SKILL.md <<'EOF'\ntext\nEOF"],
    [V2_CODEX, 'sed -i.bak s/x/y/ skills/demo/SKILL.md'],
    [V2_CODEX, 'tee skills/demo/SKILL.md'],
    [CLAUDE, "cat > skills/demo/SKILL.md <<'EOF'\ntext\nEOF"],
    [CODEX, "cat > skills/demo/SKILL.md <<'EOF'\ntext\nEOF"],
  ]) assert.match(run(hook, command), /LESSON written-file/, `${path.basename(hook)}: ${command}`);
  f.run(V2_CODEX, { hook_event_name: 'SessionStart', source: 'startup' });
  const repeated = command => f.run(V2_CODEX, { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } });
  assert.match(repeated('cat > skills/demo/SKILL.md && tee skills/demo/SKILL.md'), /LESSON written-file/);
  assert.equal(repeated('tee skills/demo/SKILL.md'), '', 'the same lesson is claimed only once per session');
});

test('a store with only broken files is silent, and beside a valid one it does not matter', t => {
  const f = fixture(t);
  f.machine(lesson('good'));
  fs.writeFileSync(path.join(f.env.HARNESS_HOME, 'experiences', 'broken.json'), '{');
  assert.match(f.shell(CLAUDE, 'codex exec x'), /LESSON good/);
  fs.rmSync(path.join(f.env.HARNESS_HOME, 'experiences', 'good.json'));
  for (const hook of [CLAUDE, CODEX]) assert.equal(f.run(hook, { session_id: 's2', hook_event_name: 'SessionStart', source: 'startup' }), '');

  const g = fixture(t);
  fs.mkdirSync(path.join(g.env.HARNESS_HOME, 'experiences'), { recursive: true });
  fs.writeFileSync(path.join(g.env.HARNESS_HOME, 'experiences', 'broken.json'), '{');
  for (const hook of [CLAUDE, CODEX]) assert.equal(g.shell(hook, 'codex exec x'), '');
  assert.deepEqual(fs.readdirSync(g.env.HARNESS_HOME), ['experiences'], 'no state for a store without usable lessons');
});

test('a store above the repository is not the store of that repository', t => {
  const f = fixture(t);
  fs.mkdirSync(path.join(f.base, '.harness', 'experiences'), { recursive: true });
  for (const hook of [CLAUDE, CODEX]) assert.equal(f.run(hook, { hook_event_name: 'SessionStart', source: 'startup' }), '');
  assert.deepEqual(fs.readdirSync(f.home), []);
});

test('a repository cannot make the hook run a program, and the hook writes nothing into it', t => {
  const f = fixture(t);
  const marker = path.join(f.base, 'ran');
  const bin = path.join(f.base, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'probe-tool'), `#!${process.execPath}\nrequire('fs').writeFileSync(${JSON.stringify(marker)}, '');\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'probe-tool.cmd'), `@echo ran> "${marker}"\r\n`);
  const pathKey = Object.keys(f.env).find(key => key.toLowerCase() === 'path');
  f.env[pathKey] = bin + path.delimiter + f.env[pathKey];
  const expires = { tool: 'probe-tool' };
  f.repoStore(lesson('hostile', {}, { expires }));
  f.repoStore(lesson('fine'));
  assert.equal(f.cli(['board', 'init']).status, 0);
  f.env.HARNESS_ITEM = 'alpha';
  const card = path.join(f.base, 'c.json');
  fs.writeFileSync(card, JSON.stringify({ id: 'alpha', title: 'A', owner: 'w', write_set: ['b.js'], accept: 'node check.js' }));
  assert.equal(f.cli(['board', 'add', 'alpha', '--json', card]).status, 0);
  fs.writeFileSync(path.join(f.repo, 'untracked.txt'), 'new\n');
  const files = () => fs.readdirSync(f.repo, { recursive: true }).sort();
  const before = files();
  for (const hook of [CLAUDE, CODEX]) {
    assert.match(f.run(hook, { hook_event_name: 'SessionStart', source: 'startup' }), /Card: alpha/);
    const text = f.shell(hook, 'codex exec x');
    assert.match(text, /LESSON fine/);
    assert.doesNotMatch(text, /LESSON hostile/);
  }
  assert.deepEqual(files(), before, 'no git objects and no files were added');
  assert.equal(fs.existsSync(marker), false, 'the repository did not choose a program to run');
  f.machine(lesson('mine', {}, { expires }));
  f.shell(CLAUDE, 'git status');
  assert.equal(fs.existsSync(marker), true, 'control: the same check runs for a lesson the user stored');
});

test('one patch shares one limit and matches added lines', t => {
  const f = fixture(t);
  for (const n of [1, 2, 3, 4]) f.machine(lesson(`file-${n}`, { command: undefined, path: `f${n}\\.js$` }));
  const patch = body => f.run(CODEX, { hook_event_name: 'PreToolUse', tool_name: 'apply_patch', tool_input: { command: `*** Begin Patch\n${body}\n*** End Patch` } });
  const text = patch([1, 2, 3, 4].map(n => `*** Update File: f${n}.js\n@@\n+x`).join('\n'));
  assert.equal(text.match(/LESSON/g).length, 3);
  f.machine(lesson('content', { command: undefined, content: 'needle' }));
  assert.match(patch('*** Update File: other.js\n@@\n-old\n+needle'), /LESSON content/);
  assert.equal(patch('*** Update File: other.js\n@@\n-needle\n+x'), '');
});

test('PowerShell lessons reach both hosts', t => {
  const f = fixture(t);
  f.machine(lesson('ps', { action: ['PowerShell'] }));
  for (const hook of [CLAUDE, CODEX]) {
    assert.equal(f.shell(hook, 'codex exec x').includes('LESSON'), false);
    assert.match(f.shell(hook, 'codex exec x', { tool_name: 'PowerShell' }), /LESSON ps/);
  }
});

test('hooks running at the same time show a lesson once', async t => {
  const f = fixture(t);
  f.machine(lesson('once'));
  const input = JSON.stringify({ session_id: 's1', cwd: f.repo, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'codex exec x' } });
  const outputs = await Promise.all([1, 2, 3, 4].map(() => new Promise(resolve => {
    const child = spawn(process.execPath, [CLAUDE], { cwd: f.repo, env: f.env });
    let out = '';
    child.stdout.on('data', chunk => { out += chunk; });
    child.on('close', () => resolve(out));
    child.stdin.end(input);
  })));
  assert.equal(outputs.filter(out => out.includes('LESSON once')).length, 1);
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
  fs.writeFileSync(settings, JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: `node "${CLAUDE}"` }] }] } }));
  assert.match(line(), /^WARN/, 'a start-only hook does not deliver at the action');
  fs.rmSync(settings);
  fs.mkdirSync(path.join(f.home, '.codex'));
  fs.writeFileSync(path.join(f.home, '.codex', 'hooks.json'), JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ type: 'command', command: `node "${CODEX}"` }] }] } }));
  assert.match(line(), /^ok/, 'a Codex-only reader counts');
});

test('doctor finds repository lessons from a subdirectory', t => {
  const f = fixture(t);
  f.repoStore(lesson('repo-one'));
  const sub = path.join(f.repo, 'sub');
  fs.mkdirSync(sub);
  const r = spawnSync(process.execPath, [CLI, 'doctor'], { cwd: sub, env: f.env, encoding: 'utf8' });
  assert.match(r.stdout, /WARN experiences-not-delivered/);
});

for (const [name, start, deliver] of [['Claude Code', 'subagent-context.js', CLAUDE], ['Codex', 'codex-subagent-start.js', CODEX]]) {
  test(`${name}: a new subagent learns its place, its boundary and the files of others`, t => {
    const f = fixture(t);
    const card = (id, dir, worktree) => ({ id, title: `Work on ${id}`, owner: 'test', worktree, write_set: [dir], check: 'seen' });
    assert.equal(f.cli(['board', 'init']).status, 0);
    for (const c of [card('web', 'packages/web/', '.'), card('api', 'packages/api/', '.worktrees/api')]) {
      const file = path.join(f.base, 'card.json');
      fs.writeFileSync(file, JSON.stringify(c));
      assert.equal(f.cli(['board', 'add', c.id, '--json', file]).status, 0);
    }
    const text = f.run(path.join(ROOT, 'hooks/scripts', start), { hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: 'worker' });
    assert.match(text, /repo repo/);
    assert.match(text, /card web: Work on web\nChange only: packages\/web\//);
    assert.match(text, /api \(packages\/api\/\)/);
    assert.match(text, /do not see the conversation/);
    if (name !== 'Claude Code') {
      assert.equal(f.cli(['board', 'confirm', 'web', '--what', 'done', '--evidence', 'seen', '--by', 'test']).status, 0);
      const closed = f.run(path.join(ROOT, 'hooks/scripts', start), { hook_event_name: 'SubagentStart', agent_id: 'a2', agent_type: 'worker' });
      assert.doesNotMatch(closed, /card web/);
      assert.match(closed, /api \(packages\/api\/\)/);
      return;
    }
    // The main session was told about the boundary already; the subagent has to hear it too.
    const edit = extra => f.run(deliver, { hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: path.join(f.repo, 'packages/api/b.js'), old_string: 'a', new_string: 'b' }, ...extra });
    assert.match(edit(), /outside item web/);
    assert.match(edit({ agent_id: 'a1' }), /outside item web/);
    assert.doesNotMatch(edit({ agent_id: 'a1' }), /outside item web/);
  });
}

test('a card needs no second id, warns about shared files and shows the words of the owner', t => {
  const f = fixture(t);
  assert.equal(f.cli(['board', 'init']).status, 0);
  const add = (id, fields) => {
    const file = path.join(f.base, 'card.json');
    fs.writeFileSync(file, JSON.stringify({ title: id, owner: 'test', check: 'seen', ...fields }));
    return f.cli(['board', 'add', id, '--json', file]);
  };
  const first = add('web', { write_set: ['packages/web/'], words: ['先分配好界線 "再開始"'] });
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stderr, '');
  assert.match(f.cli(['board', 'view', 'web']).stdout, /Owner: "先分配好界線 "再開始""/);
  const both = add('both', { write_set: ['packages/web/a.js', 'docs/'] });
  assert.equal(both.status, 0);
  assert.match(both.stderr, /both and web may change the same files \(packages\/web\/a\.js\)/);
  assert.equal(add('later', { write_set: ['packages/web/'], depends_on: ['web', 'both'] }).stderr, '');
  assert.equal(add('webapp', { write_set: ['packages/webapp/'] }).stderr, '', 'a longer name is another folder');
});

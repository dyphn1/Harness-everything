'use strict';
// One process runs the reminders and records of an event. It says and stores what the scripts do one by one,
// and a script that fails takes nothing from the others.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { claudeHooks } = require('./lib/claude-hooks');

const ROOT = path.resolve(__dirname, '..');
const { hooks } = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks', 'hooks.json'), 'utf8'));
const alone = claudeHooks();

function world(t, name) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hooks-run-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const repo = path.join(base, 'repo'), lessons = path.join(base, '.harness', 'experiences');
  fs.mkdirSync(repo); fs.mkdirSync(lessons, { recursive: true });
  fs.writeFileSync(path.join(lessons, 'probe.json'), JSON.stringify({ id: 'probe', scope: 'machine', status: 'active', text: 'probe lesson', witness: 'test', source: 'test',
    address: { phase: ['pre-action'], action: ['Bash'], command: 'codex exec' } }));
  const git = (...args) => assert.equal(spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: repo }).status, 0);
  git('init', '-q'); git('commit', '-q', '--allow-empty', '-m', 'init');
  for (let i = 0; i < 8; i++) fs.writeFileSync(path.join(repo, `f${i}.js`), '1;\n');
  const env = { ...process.env, HOME: base, USERPROFILE: base, HARNESS_STATE_HOME: path.join(base, 'state'), CLAUDE_PLUGIN_ROOT: ROOT, CLAUDE_PROJECT_DIR: repo };
  for (const key of ['HARNESS_HOME', 'HARNESS_ROLE', 'HARNESS_WORKSPACE_ROOT']) delete env[key];
  const run = (command, payload, cwd = ROOT) => {
    const [, script, rest] = /\}\/([^"]+)"(.*)$/.exec(command);
    const r = spawnSync(process.execPath, [path.join(cwd, script), ...rest.trim().split(/\s+/).filter(Boolean)], { cwd: repo, env, encoding: 'utf8',
      input: typeof payload === 'string' ? payload : JSON.stringify({ session_id: name, cwd: repo, ...payload }) });
    assert.equal(r.status, 0, r.stderr);
    return r;
  };
  const text = stdout => stdout.trim() ? JSON.parse(stdout).hookSpecificOutput.additionalContext : '';
  const matches = (group, tool) => !group.matcher || new RegExp(`^(?:${group.matcher})$`).test(tool);
  // Everything that is stored, without what differs between two runs.
  const stored = () => !fs.existsSync(path.join(base, 'state')) ? [] : fs.readdirSync(path.join(base, 'state'), { recursive: true }).map(String).filter(file => fs.statSync(path.join(base, 'state', file)).isFile())
    .map(file => file.replace(/repo-[0-9a-f]{12}/, 'repo').replace(/[0-9a-f]{16,}/g, 'hash')).sort();
  return { base, repo, run, text, matches, stored };
}

const isBundle = group => group.hooks[0].command.includes('hooks-run.js');
const EVENTS = [
  ['PreToolUse', { tool_name: 'Bash', tool_use_id: 't', tool_input: { command: 'codex exec "do it"' } }],
  ['PreToolUse', { tool_name: 'Edit', tool_use_id: 't', tool_input: { file_path: 'f0.js', old_string: '1', new_string: '2' } }],
  ['PostToolUse', { tool_name: 'Bash', tool_use_id: 't', tool_input: { command: 'npm test' }, tool_response: { stdout: 'ok', stderr: '' } }],
  ['PostToolUse', { tool_name: 'Read', tool_use_id: 't', tool_input: { file_path: 'f0.js' }, tool_response: {} }],
  ['PostToolUseFailure', { tool_name: 'Bash', tool_use_id: 't', tool_input: { command: 'npm test' }, error: 'Exit code 1' }],
];

for (const [event, input] of EVENTS) {
  test(`${event} ${input.tool_name}: together is the same as one by one`, t => {
    const one = world(t, 's'), all = world(t, 's');
    const payload = { hook_event_name: event, ...input };
    const apart = alone[event].filter(group => /hooks\/scripts\/(?:workflow-remind|experience-deliver|dispatch-remind|session-state-save|stage-contract-check|observation-record)\.js/.test(group.hooks[0].command) && one.matches(group, input.tool_name))
      .map(group => one.text(one.run(group.hooks[0].command, payload).stdout)).filter(Boolean);
    const together = hooks[event].filter(isBundle);
    assert.equal(together.length, 1);
    assert.ok(all.matches(together[0], input.tool_name));
    const said = all.text(all.run(together[0].hooks[0].command, payload).stdout);
    const plain = (text, { base }) => text.replaceAll(base, '<base>');
    assert.equal(plain(said, all), plain(apart.join('\n\n'), one));
    if (input.tool_name === 'Bash' && event === 'PreToolUse') for (const part of [/probe lesson/, /Harness dispatch:/]) assert.match(said, part, 'control: two of them speak');
    assert.deepEqual(all.stored(), one.stored());
  });
}

test('input over the limit of a script stays silent, as it does alone', t => {
  const one = world(t, 's'), all = world(t, 's');
  const payload = { hook_event_name: 'PreToolUse', ...EVENTS[0][1] };
  payload.tool_input = { ...payload.tool_input, description: 'x'.repeat(65536) };
  const [group] = hooks.PreToolUse.filter(isBundle);
  for (const { hooks: [{ command }] } of alone.PreToolUse.filter(({ id }) => /dispatch-remind|experience-deliver/.test(id))) assert.equal(one.run(command, payload).stdout, '');
  assert.equal(all.run(group.hooks[0].command, payload).stdout, '');
});

test('doctor knows that the shared process delivers the lessons', t => {
  const { base, repo } = world(t, 's');
  const { deliveryProbe } = require('../v2/lib/probes');
  const probe = () => deliveryProbe({ home: base, cwd: repo, env: { HOME: base, HARNESS_HOME: path.join(base, '.harness') } }).ok;
  assert.equal(probe(), false, 'control: a lesson, and no hook');
  fs.mkdirSync(path.join(base, '.claude'));
  fs.writeFileSync(path.join(base, '.claude', 'settings.json'), JSON.stringify({ hooks: { PreToolUse: hooks.PreToolUse } }).replaceAll('${CLAUDE_PLUGIN_ROOT}', ROOT.replaceAll('\\', '/')));
  assert.equal(probe(), true);
});

test('the gate and the mask keep a process of their own', () => {
  const { BUNDLES } = require('../hooks/scripts/hooks-run');
  assert.ok(Object.values(BUNDLES).flat().every(({ script }) => !/gate|mask|change-size/.test(script)));
  for (const event of ['PreToolUse', 'PostToolUse', 'PostToolUseFailure']) {
    for (const script of ['action-gate.js', 'secret-mask.js']) assert.equal(hooks[event].filter(group => group.hooks[0].command.includes(script)).length, 1, `${event} ${script}`);
  }
});

test('a script that fails, exits or talks nonsense takes nothing from the others, and broken input is silent', t => {
  const { base, run, text } = world(t, 's');
  const copy = path.join(base, 'copy');
  for (const dir of ['hooks', 'v2', 'scripts/lib', 'skills/workflow/harness-everything']) fs.cpSync(path.join(ROOT, dir), path.join(copy, dir), { recursive: true });
  const [group] = hooks.PreToolUse.filter(isBundle);
  const payload = { hook_event_name: 'PreToolUse', ...EVENTS[0][1] };
  for (const broken of ['throw new Error("planted")', 'module.exports = { handle() { process.stdout.write("no json"); } };', 'module.exports = { handle() { process.exit(3); } };', 'syntax error here']) {
    fs.writeFileSync(path.join(copy, 'hooks', 'scripts', 'workflow-remind.js'), broken);
    const r = run(group.hooks[0].command, { ...payload, session_id: `s${broken.length}` }, copy);
    assert.match(text(r.stdout), /probe lesson/, broken);
    assert.match(r.stderr, /workflow-remind was skipped/);
  }
  for (const input of ['', '{', 'null', '[]', '{"hook_event_name":"PreToolUse"}', '{"hook_event_name":"Other"}']) assert.equal(run(group.hooks[0].command, input).stdout, '', input);
});

test('one event asks git once for the folders of the repository', { skip: process.platform === 'win32' && 'the counting git is a shell script' }, t => {
  const { base, repo } = world(t, 's');
  const real = spawnSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
  const bin = path.join(base, 'bin'), log = path.join(base, 'git.log');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh\necho "$*" >> "${log}"\nexec "${real}" "$@"\n`, { mode: 0o755 });
  const asked = extra => {
    fs.writeFileSync(log, '');
    const r = spawnSync(process.execPath, [path.join(ROOT, 'hooks/scripts/hooks-run.js'), '--claude'], { cwd: repo, encoding: 'utf8',
      env: { ...process.env, HOME: base, HARNESS_HOME: path.join(base, '.harness'), HARNESS_STATE_HOME: path.join(base, 'state'), PATH: `${bin}:${process.env.PATH}`, ...extra },
      input: JSON.stringify({ session_id: 'git', cwd: repo, hook_event_name: 'PreToolUse', ...EVENTS[0][1] }) });
    assert.equal(r.status, 0, r.stderr);
    return fs.readFileSync(log, 'utf8').split('\n').filter(line => line.startsWith('rev-parse')).length;
  };
  assert.ok(asked({}) <= 1, 'an ordinary repository is read from its files');
  const times = asked({ GIT_CEILING_DIRECTORIES: '/nowhere' }); // with this, only git knows
  assert.ok(times >= 1 && times <= 2, `${times} times`);
});

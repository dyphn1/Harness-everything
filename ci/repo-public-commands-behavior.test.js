'use strict';
// What a person types: every command here goes through bin/cli.js. The scripts behind it have their own tests.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'cli.js');
const { version } = require('../package.json');
const COMMANDS = [...fs.readFileSync(CLI, 'utf8').matchAll(/^ {2}case '([^']+)'/gm)].map(match => match[1]);

function project(t) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-public-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const repo = path.join(base, 'repo'), home = path.join(base, 'home'), empty = path.join(base, 'empty');
  for (const dir of [repo, home, empty]) fs.mkdirSync(dir);
  const env = { ...process.env, HOME: home, USERPROFILE: home, APPDATA: path.join(home, 'AppData'), HARNESS_HOME: path.join(home, '.harness'), HARNESS_STATE_HOME: path.join(home, 'state'),
    GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' };
  for (const key of Object.keys(env)) if (/^(?:CODEX_|CLAUDE|ANTIGRAVITY|HARNESS_(?!HOME$|STATE_HOME$))/.test(key)) delete env[key];
  env.CODEX_HOME = path.join(home, '.codex');
  const start = (file, args, cwd, input) => spawnSync(file, args, { cwd, env, input, encoding: 'utf8' });
  const git = (...args) => { const r = start('git', args, repo); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  git('init', '-q', '-b', 'main');
  git('commit', '-q', '--allow-empty', '-m', 'init');
  return { base, repo, home, empty, env, git,
    put: (file, text) => { const full = path.join(repo, file); fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, text); },
    run: (args, { cwd = repo, input = '' } = {}) => start(process.execPath, [CLI, ...args], cwd, input) };
}
const ok = r => { assert.equal(r.status, 0, r.stdout + r.stderr); return r.stdout; };

test('help, version and a mistyped command', t => {
  const { run } = project(t);
  const help = ok(run([]));
  for (const flag of ['--help', '-h']) assert.equal(ok(run([flag])), help);
  for (const command of COMMANDS.filter(name => !['skill', 'skills', 'test'].includes(name))) assert.match(help, new RegExp(`\\b${command}\\b`), `${command} is in the overview`);
  for (const host of ['Claude Code', 'Codex', 'Antigravity', 'OpenCode']) assert.ok(help.includes(host), host);
  for (const args of [['--version'], ['-v'], ['version']]) assert.equal(ok(run(args)), `${version}\n`);
  const usage = ok(run(['version', '--help']));
  assert.match(usage, /^Usage: harness version/);
  assert.ok(!usage.includes(version), 'help is not the answer itself');
  const wrong = run(['instal']);
  assert.equal(wrong.status, 1);
  assert.match(wrong.stderr, /^[^\n]*"instal"[^\n]*(?:harness|harness\.cmd|harness-everything@latest) --help[^\n]*\n$/, 'one line that says where to look');
});

test('the installed package offers the command harness', () => {
  const pack = require('../package.json');
  assert.deepEqual(pack.bin, { harness: './bin/cli.js' });
  assert.match(fs.readFileSync(CLI, 'utf8'), /^#!\/usr\/bin\/env node\r?\n/);
});

test('next routes a request, also an empty and a negated one', t => {
  const { run } = project(t);
  assert.match(ok(run(['next', 'refactor the architecture of the repository and git commit it'])), /RECOMMENDED TIER: Tier 3[\s\S]*KNOWLEDGE SIGNALS[^\n]*git-commit/);
  assert.match(ok(run(['next', '不要重構，只修 README 錯字'])), /RECOMMENDED TIER: (?!Tier 3)/);
  assert.match(ok(run(['next', ''])), /RECOMMENDED TIER: Unclassified/);
});

test('a lesson can be listed, shown, retired and rejected, also outside a git repository', t => {
  const { run, home, empty } = project(t);
  const lesson = (dir, id, status) => {
    fs.mkdirSync(path.join(home, '.harness', dir), { recursive: true });
    fs.writeFileSync(path.join(home, '.harness', dir, `${id}.json`), JSON.stringify({ id, scope: 'machine', status, text: `text of ${id}`, witness: 'w', source: 's', address: { phase: ['session-start'] } }));
  };
  lesson('experiences', 'kept', 'active');
  lesson('drafts', 'idea', 'draft');
  assert.match(ok(run(['sense'])), /text of kept/);
  assert.match(ok(run(['exp', 'list'], { cwd: empty })), /kept/);
  assert.match(ok(run(['exp', 'reject', 'idea'], { cwd: empty })), /rejected idea/);
  assert.ok(!fs.existsSync(path.join(home, '.harness', 'drafts', 'idea.json')));
  assert.match(run(['exp', 'reject', 'idea'], { cwd: empty }).stderr, /idea \(not found\)/);
  assert.match(ok(run(['exp', 'stale', 'kept', '--reason', 'old'], { cwd: empty })), /staled kept/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(home, '.harness', 'experiences', 'kept.json'), 'utf8')).stale_reason, 'old');
  assert.doesNotMatch(ok(run(['sense'])), /text of kept/);
});

test('closing a card says what comes next', t => {
  const { run } = project(t);
  ok(run(['board', 'init', '--overview', 'x']));
  const card = (id, extra) => ok(run(['board', 'add', id, '--json', '-'], { input: JSON.stringify({ id, title: id, owner: 'me', write_set: [`${id}.txt`], ...extra }) }));
  card('one', { accept: 'node -e 0' });
  card('two', { check: 'look at it' });
  card('three', { check: 'look at it' });
  const accepted = run(['verify', '--item', 'one']);
  assert.match(ok(accepted) + accepted.stderr, /^Next: .*(?:two|three)/m);
  assert.match(ok(run(['board', 'confirm', 'two', '--what', 'seen', '--evidence', 'here', '--by', 'me'])), /two: confirmed\nNext: .*three/);
});

test('worktree starts where it is told and names the folder', t => {
  const { run, git, base, put } = project(t);
  put('a.txt', 'a'); git('add', '-A'); git('commit', '-qm', 'second');
  const target = path.join(base, 'elsewhere');
  assert.match(ok(run(['worktree', 'feat/x', '--from', 'HEAD~1', '--path', target])), new RegExp(`ready: ${target.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}`));
  assert.ok(!fs.existsSync(path.join(target, 'a.txt')), 'it starts at the older commit');
  assert.equal(run(['worktree']).status, 2);
});

test('push says that there is no gate, compares the remote and notices when it lost the commit', t => {
  const { run, git, base, put } = project(t);
  const remote = path.join(base, 'remote.git');
  git('init', '-q', '--bare', '-b', 'main', remote);
  git('remote', 'add', 'origin', remote);
  git('push', '-q', 'origin', 'main');
  git('switch', '-qc', 'work');
  put('a.txt', 'a'); git('add', '-A'); git('commit', '-qm', 'work');
  const out = ok(run(['push']));
  assert.match(out, /no push:gate script/);
  assert.match(out, new RegExp(`pushed: work ${git('rev-parse', 'HEAD').slice(0, 8)}, the same on the remote`));
  // A server that takes the push and then moves the branch back.
  const hook = path.join(remote, 'hooks', 'post-receive');
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, '#!/bin/sh\ngit update-ref refs/heads/work refs/heads/main\n', { mode: 0o755 });
  put('b.txt', 'b'); git('add', '-A'); git('commit', '-qm', 'more');
  const lost = run(['push']);
  assert.equal(lost.status, 1, lost.stdout);
  assert.match(lost.stderr, /the remote has/);
});

test('report and dispatch reach their scripts', t => {
  const { run, repo, base } = project(t);
  const report = path.join(base, 'report.md');
  fs.writeFileSync(report, 'found nothing\n\nSTATUS: DONE\n');
  ok(run(['report', 'check', '--file', report]));
  fs.writeFileSync(report, 'found nothing\n');
  assert.notEqual(run(['report', 'check', '--file', report]).status, 0);
  const refused = run(['dispatch', '--runner', 'codex', '--worktree', repo]);
  assert.notEqual(refused.status, 0);
  assert.match(refused.stdout + refused.stderr, /--(?:packet|card|model)/);
  for (const help of ['--help', '-h']) for (const part of ['lint', 'explain']) assert.match(ok(run(['dispatch', part, help])), new RegExp(`dispatch ${part}`));
  assert.match(ok(run(['dispatch', '--help'])), /--scratch/);
});

test('install takes one host, finds the hosts of the project, and falls back to copies', t => {
  const only = project(t);
  ok(only.run(['install', '--copilot']));
  assert.deepEqual(fs.readdirSync(only.repo).sort(), ['.agents', '.git', '.github']);
  const found = project(t);
  found.put('.cursorrules', 'own\n');
  ok(found.run(['install', '-y']));
  assert.ok(fs.existsSync(path.join(found.repo, '.cursor', 'skills', 'tdd')) && !fs.existsSync(path.join(found.repo, '.claude')));
  const added = project(t);
  assert.match(ok(added.run(['add', 'diagnose'])), /"diagnose" is now "failure-diagnose"/);
  assert.ok(fs.existsSync(path.join(added.repo, '.claude', 'skills', 'failure-diagnose', 'SKILL.md')));
  const host = added.run(['add', 'tdd', '--cursor']);
  assert.equal(host.status, 1, 'a host that would be ignored is refused');
  assert.match(host.stderr, /unknown option --cursor/);
  const one = project(t);
  ok(one.run(['install', '--cursor', '--skill', 'tdd', '--skill', 'diagnose']));
  assert.deepEqual(fs.readdirSync(path.join(one.repo, '.cursor', 'skills')).sort(), ['failure-diagnose', 'harness-everything', 'tdd'], 'the way that the help names');
  for (const flag of ['--skill', '--skills']) {
    const nameless = one.run(['install', '--cursor', flag]);
    assert.equal(nameless.status, 1);
    assert.match(nameless.stderr, new RegExp(`${flag} needs a name`));
  }
  const hermes = project(t);
  assert.equal(hermes.run(['verify-install', '--global']).status, 1, 'control: nothing is installed');
  ok(hermes.run(['install', '--hermes', '--global', '--no-skills', '-y']));
  assert.match(ok(hermes.run(['verify-install', '--global'])), /Hermes/);
});

test('doctor names lessons that no hook reads, and old Codex hooks', t => {
  const { run, home } = project(t);
  assert.match(ok(run(['doctor'])), /None of the \d+ known problems found/);
  fs.mkdirSync(path.join(home, '.harness', 'experiences'), { recursive: true });
  fs.writeFileSync(path.join(home, '.harness', 'experiences', 'a.json'), JSON.stringify({ id: 'a', scope: 'machine', status: 'active', text: 't', witness: 'w', source: 's', address: { phase: ['pre-action'], action: ['Bash'], command: 'x' } }));
  assert.doesNotMatch(run(['doctor']).stdout, /None of the/, 'a lesson that never arrives is a problem');
  fs.mkdirSync(path.join(home, '.claude'));
  const script = path.join(ROOT, 'hooks', 'scripts', 'experience-deliver.js');
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'), JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: `node "${script}"` }] }] } }));
  assert.match(ok(run(['doctor'])), /None of the/, 'with the hook it is none');
});

test('the agents of the team can do what their role needs and no more', () => {
  const { agents } = require('../.claude-plugin/plugin.json');
  const tools = Object.fromEntries(agents.map(file => [path.basename(file, '.md'), /^tools: (.*)$/m.exec(fs.readFileSync(path.join(ROOT, file), 'utf8'))[1].split(', ')]));
  assert.deepEqual(Object.keys(tools).sort(), ['coordinator', 'reviewer', 'worker-light', 'worker-standard']);
  for (const role of ['coordinator', 'reviewer']) assert.ok(!tools[role].some(tool => ['Write', 'Edit'].includes(tool)), `${role} changes no file itself`);
  for (const role of ['worker-light', 'worker-standard']) assert.ok(tools[role].includes('Write') && tools[role].includes('Edit') && !tools[role].includes('Task'), `${role} writes and starts no agent`);
  assert.ok(tools.coordinator.includes('Task'));
});

test('the telemetry report reads a file as JSON and as a table', t => {
  const { base } = project(t);
  const file = path.join(base, 'events.jsonl');
  fs.writeFileSync(file, 'broken\n');
  const report = (...args) => spawnSync(process.execPath, [path.join(ROOT, 'telemetry', 'scripts', 'report.js'), ...args], { encoding: 'utf8' });
  assert.equal(JSON.parse(ok(report('--file', file))).invalidEventCount, 1);
  assert.match(ok(report('--file', file, '--markdown')), /^# Harness Telemetry Report[\s\S]*invalid lines: 1\./);
  assert.notEqual(report().status, 0);
});

test('plugin-sync refuses what it does not know, and says when no host is there', t => {
  const { run, env, empty } = project(t);
  for (const args of [['--host', 'vim'], ['--host'], ['--repository'], ['--ref'], ['--bogus']]) assert.equal(run(['plugin-sync', ...args]).status, 2, args.join(' '));
  env.PATH = empty;
  for (const key of Object.keys(env)) if (/^path$/i.test(key) && key !== 'PATH') delete env[key];
  const none = run(['plugin-sync', '--host', 'claude', '--dry-run']);
  assert.equal(none.status, 1);
  assert.match(none.stdout + none.stderr, /\[skip\] claude: [\s\S]*No supported host CLI was found/);
});

test('with telemetry off a skill leaves no file behind', t => {
  const { repo, env } = project(t);
  const skill = telemetry => {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'hooks', 'scripts', 'skill-telemetry-record.js')], { cwd: repo, encoding: 'utf8', env: { ...env, HARNESS_TELEMETRY: telemetry },
      input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Skill', tool_input: { skill: 'tdd' }, tool_use_id: 'u', session_id: 's', cwd: repo }) });
    assert.equal(r.status, 0);
    return fs.existsSync(env.HARNESS_STATE_HOME) ? fs.readdirSync(env.HARNESS_STATE_HOME, { recursive: true }).filter(name => /telemetry/.test(name)) : [];
  };
  assert.deepEqual(skill('off'), []);
  assert.ok(skill('local').length > 0, 'control: it writes when it is on');
});

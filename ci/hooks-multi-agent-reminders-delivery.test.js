'use strict';
// #760: three multi-agent warnings reach the model on Claude Code. Runs the commands as hooks.json registers
// them, on a run made by the real planner.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { skillPath } = require('./lib/skill-paths');

const ROOT = path.resolve(__dirname, '..');
const { hooks } = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks', 'hooks.json'), 'utf8'));
const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'multi-agent-reminders-')));
const repo = path.join(base, 'repo');
fs.mkdirSync(repo);
Object.assign(process.env, { HOME: base, USERPROFILE: base, HARNESS_STATE_HOME: path.join(base, 'state'), HARNESS_WORKSPACE_ROOT: repo });
test.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
const git = (...args) => assert.equal(spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: repo }).status, 0);
git('init', '-q');
git('commit', '-q', '--allow-empty', '-m', 'init');

const { prepareRun } = require(skillPath('team-run', 'scripts/workflow-plan-consumer.js'));
const { getSessionDir } = require('../hooks/scripts/lib/harness-state');
const session = 'reminders';
const workflowId = 'workflow-reminders';
const workflowPlan = { strategySelection: 'selected', strategy: 'team-staged', tier: 'tier3', verification: { independent: false } };
const stage = (stageId, dependsOn, writeSet, requiredBindings) => ({
  stageId, goal: stageId, agent: 'worker-standard', task: stageId, dependsOn, writeSet, inputs: [], expectedOutputs: ['x'],
  requiredBindings, checkCommand: `node ${stageId}-check.js`, passCondition: 'exit 0',
});
const run = prepareRun({ routerContract: { workflowPlan }, workspaceRoot: repo, runId: 'run-1', sessionId: session, workflowId,
  stages: [stage('build', [], ['src/change.js'], [{ id: 'tdd', path: 'tdd/SKILL.md' }]), stage('check', ['build'], [], [])] });
fs.writeFileSync(path.join(getSessionDir(repo, session), 'workflow-run.json'), JSON.stringify({
  schemaVersion: 2, sessionId: session, workflowId, state: 'running', strategy: 'team-staged', tier: 'tier3', revision: 1, workflowPlan, runId: run.runId, escapes: [],
}));

function fire(id, payload, flags = true) {
  const event = Object.keys(hooks).find(name => hooks[name].some(group => group.id === id));
  const [, script, rest] = /\/([^"]+)"(.*)$/.exec(hooks[event].find(group => group.id === id).hooks[0].command);
  const r = spawnSync(process.execPath, [path.join(ROOT, script), ...(flags ? rest.trim().split(/\s+/).filter(Boolean) : [])],
    { cwd: repo, encoding: 'utf8', input: JSON.stringify({ session_id: session, cwd: repo, hook_event_name: event, ...payload }) });
  assert.equal(r.status, 0, r.stderr);
  const line = r.stdout.split('\n').find(text => text.startsWith('{"hookSpecificOutput"'));
  if (flags && r.stdout.trim()) assert.ok(line === r.stdout.trim(), `Claude Code reads the whole output as one JSON text: ${r.stdout}`);
  if (!line) return '';
  const { hookSpecificOutput } = JSON.parse(line);
  assert.equal(hookSpecificOutput.hookEventName, event);
  return hookSpecificOutput.additionalContext;
}

test('a write outside a linked worktree is named once for a workflow', () => {
  const write = { tool_name: 'Write', tool_input: { file_path: path.join(repo, 'src', 'change.js'), content: 'x' } };
  assert.equal(fire('harness:pre:workflow-remind', write, false), '', 'without the Claude flag nothing goes to stdout');
  assert.match(fire('harness:pre:workflow-remind', write), /linked Git worktree/);
  assert.equal(fire('harness:pre:workflow-remind', write), '');
});

test('evidence that is not accepted is explained once for a stage and reason', () => {
  const check = (name, extra) => fire('harness:post:stage-contract-check', { tool_name: 'Bash', worker_id: 'w1',
    tool_input: { command: `node ${name}-check.js` }, tool_response: { stdout: 'ok', exitCode: 0 }, ...extra });
  assert.match(check('build', { worker_id: undefined }), /worker identity/);
  assert.match(check('check'), /Dependency has not passed: build/);
  assert.match(check('build'), /bindings before this stage can pass: tdd/);
  assert.equal(check('build'), '');
});

test('files outside the declared write set are listed for each subagent', () => {
  const pre = () => fire('harness:pre:subagent-scope-check', { tool_name: 'Agent', tool_input: {} });
  const post = () => fire('harness:post:subagent-scope-check', { tool_name: 'Agent', tool_input: {}, tool_response: {} });
  pre();
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'src', 'change.js'), '1');
  fs.writeFileSync(path.join(repo, 'stray.js'), '1');
  git('add', '-A');
  const said = post();
  assert.match(said, /outside: .*stray\.js/);
  assert.ok(!said.includes('change.js'), 'a file of the write set is not named');
  assert.equal(post(), '', 'nothing new, nothing said');
});

test('it is not registered where text sends a subagent back to work', () => {
  assert.equal(hooks.SubagentStop, undefined);
});

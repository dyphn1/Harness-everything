#!/usr/bin/env node
// Refs #590
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-snapshot-root-'));
const workspace = path.join(tempRoot, 'workspace');
const unrelated = path.join(tempRoot, 'unrelated');
const stateHome = path.join(tempRoot, 'state');
const sessionId = 'ordinary-snapshot-root';
const sameFile = (actual, expected) => typeof actual === 'string' && typeof expected === 'string' &&
  fs.realpathSync.native(actual) === fs.realpathSync.native(expected);
process.env.HARNESS_STATE_HOME = stateHome;
fs.mkdirSync(path.join(workspace, '.git'), { recursive: true });
fs.mkdirSync(unrelated, { recursive: true });
const designFile = path.join(workspace, 'design.md');
fs.writeFileSync(designFile, '# Fixture design\n');

const kernel = path.join(ROOT, 'skills/workflow/harness-everything/scripts/prompt-route.js');
const controller = path.join(ROOT, 'hooks/scripts/workflow-control.js');
const { getSessionDir } = require(path.join(ROOT, 'hooks/scripts/lib/harness-state.js'));
const env = { ...process.env, HARNESS_STATE_HOME: stateHome };
let failed = 0;
function check(condition, message, actual) {
  if (condition) console.log(`  PASS ${message}`);
  else {
    console.error(`  FAIL ${message}${actual === undefined ? '' : ` — ${JSON.stringify(actual)}`}`);
    failed++;
  }
}
function run(script, args, payload, cwd) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd,
    encoding: 'utf8',
    input: payload === null ? undefined : JSON.stringify(payload),
    env,
  });
}
function responseOf(result) {
  try { return JSON.parse(result.stdout || ''); } catch (_) { return null; }
}

console.log('=== #590 ordinary workflow snapshot workspace root ===');
const initial = run(kernel, [], {
  session_id: sessionId,
  cwd: workspace,
  prompt: 'Implement this feature and verify it in the current workspace.',
}, workspace);
check(initial.status === 0, 'initial route creates a workflow in the fixture workspace', initial.stderr);

const requirements = JSON.stringify([
  {
    id: 'req-design', stepType: 'doc-change', summary: 'Load the fixture design',
    acceptance: 'the fixture design remains loaded and available',
    requiredBindings: [{ id: 'fixture-design', path: 'design.md' }],
  },
  {
    id: 'req-verify', stepType: 'verification', summary: 'Verify the fixture',
    acceptance: 'the workflow verification is recorded',
  },
]);
const planned = run(controller, [
  'plan', '--session-id', sessionId, '--requirements-json', requirements,
  '--strategy', 'solo-iterate', '--evidence', 'fixture workflow plan',
], null, workspace);
check(planned.status === 0, 'plan command records the fixture workspace binding', planned.stderr);

const started = run(controller, ['start', '--session-id', sessionId], null, workspace);
check(started.status === 0, 'start command enters the active workflow', started.stderr);
const startSnapshot = responseOf(started)?.activeStep?.requiredBindings?.[0];
check(startSnapshot?.status === 'pending' && startSnapshot.availability === 'available' &&
    sameFile(startSnapshot.resolvedPath, designFile),
  'start snapshot positively resolves the pending workspace binding', startSnapshot);

const loaded = run(controller, [
  'binding', '--session-id', sessionId, '--step-id', 'req-design', '--binding-id', 'fixture-design',
  '--disposition', 'loaded', '--evidence', 'read fixture design.md',
], null, workspace);
check(loaded.status === 0, 'load command records the workspace binding', loaded.stderr);
const loadedSnapshot = responseOf(loaded)?.activeStep?.requiredBindings?.[0];
check(loadedSnapshot?.status === 'loaded' && sameFile(loadedSnapshot.resolvedPath, designFile),
  'binding load returns the actual workspace file path', loadedSnapshot);

const retained = run(kernel, [], {
  session_id: sessionId,
  cwd: unrelated,
  prompt: 'Give me the current workflow status.',
}, unrelated);
check(retained.status === 0, 'subsequent prompt retains the active workflow from an unrelated cwd', retained.stderr);
check(retained.stdout.includes('fixture-design [loaded; design.md]'),
  'retained prompt reports the binding as loaded', retained.stdout);
const sessionDir = getSessionDir(workspace, sessionId, { session_id: sessionId, cwd: workspace });
const retainedWorkflow = JSON.parse(fs.readFileSync(path.join(sessionDir, 'workflow-run.json'), 'utf8'));
const obligationFile = path.join(sessionDir, 'workflow-obligations.json');
const obligations = JSON.parse(fs.readFileSync(obligationFile, 'utf8'));
const storedBinding = obligations.requirements[0].requiredBindings[0];
check(retainedWorkflow.state === 'running' && storedBinding.status === 'loaded' &&
    sameFile(storedBinding.resolvedPath, designFile),
  'retained snapshot preserves the loaded binding’s actual workspace path', storedBinding);

fs.unlinkSync(designFile);
const stale = run(kernel, [], {
  session_id: sessionId,
  cwd: unrelated,
  prompt: 'Check the current workflow status again.',
}, unrelated);
check(stale.status === 0, 'stale-binding prompt remains observable', stale.stderr);
check(stale.stdout.includes('fixture-design [pending; design.md]'),
  'removing the source makes the retained binding pending', stale.stdout);

fs.rmSync(tempRoot, { recursive: true, force: true });
if (failed) process.exitCode = 1;

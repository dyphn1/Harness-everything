#!/usr/bin/env node
'use strict';

// #687 reference: iterative-single step signals split into observed facts and closed choices.
// See docs/iterative-single-step-signals.md.

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const stateHome = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-687-step-signals-'));
const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-687-work-'));
process.env.HARNESS_STATE_HOME = stateHome;
process.env.HARNESS_WORKSPACE_ROOT = ROOT;

const { getSessionDir } = require(path.join(ROOT, 'hooks/scripts/lib/harness-state.js'));
const signals = require(path.join(ROOT, 'hooks/scripts/lib/step-signals.js'));
const kernel = path.join(ROOT, 'skills/workflow/harness-everything/scripts/kernel-router.js');
const controller = path.join(ROOT, 'hooks/scripts/workflow-disposition.js');
const observationHook = path.join(ROOT, 'hooks/scripts/observation-hook.js');
const stopGate = path.join(ROOT, 'hooks/scripts/workflow-stop-gate.js');

const env = { ...process.env, HARNESS_STATE_HOME: stateHome, HARNESS_WORKSPACE_ROOT: ROOT, HARNESS_OBSERVATIONS: 'off' };
function run(script, args = [], input = null) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: ROOT, encoding: 'utf8', env,
    input: input === null ? undefined : JSON.stringify(input),
  });
}
function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function sleep(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

let passed = 0;
function check(condition, message) {
  assert.ok(condition, message);
  passed++;
  console.log('  PASS ' + message);
}

console.log('=== #687 iterative-single step signals ===');

// --- Pure classification: content-free facts -------------------------------------------
{
  const now = new Date().toISOString();
  const write = signals.classifyTool({ tool_name: 'Edit', tool_input: { file_path: path.join(workRoot, 'a.js') }, cwd: workRoot }, { now });
  check(write.length === 1 && write[0].kind === 'write' && /^[0-9a-f]{16}$/.test(write[0].file), 'a write is recorded as a hashed file key, never a path');
  const failedWrite = signals.classifyTool({ hook_event_name: 'PostToolUseFailure', tool_name: 'Write', tool_input: { file_path: 'x' } }, { now });
  check(failedWrite.length === 0, 'a failed write is not evidence of a write');
  const check1 = signals.classifyTool({ tool_name: 'Bash', tool_input: { command: 'npm test' }, tool_response: { exitCode: 1 } },
    { now, isVerification: () => true });
  check(check1.length === 1 && check1[0].kind === 'check' && check1[0].ok === false, 'a failing verification command is a failed check');
  const commit = signals.classifyTool({ tool_name: 'Bash', tool_input: { command: 'git -C repo commit -m "x"' } }, { now, isVerification: () => false });
  check(commit.some(fact => fact.kind === 'commit' && fact.ok), 'git commit is recognised through -C');
  const readOnly = signals.classifyTool({ tool_name: 'Bash', tool_input: { command: 'cd src && ls && git status' } }, { now, isVerification: () => false });
  check(readOnly.length === 0, 'read-only shell leaves no fact');
  const bookkeeping = signals.classifyTool({ tool_name: 'Bash', tool_input: { command: `node "${controller}" step --step-id a --disposition pass --evidence x` } }, { now });
  check(bookkeeping.length === 0, 'workflow controller calls are bookkeeping, not task work');
  const skill = signals.classifyTool({ tool_name: 'Skill', tool_input: { skill: 'harness-everything:tdd' } }, { now });
  check(skill.length === 1 && skill[0].name === 'tdd', 'skill loads keep only the skill name');
  const serialized = JSON.stringify([...write, ...check1, ...commit, ...skill]);
  check(!serialized.includes(workRoot) && !serialized.includes('npm test') && !serialized.includes('-m'), 'facts carry no paths, commands or messages');
}

// --- End to end on a real iterative-single workflow ------------------------------------
const sessionId = 'issue687-tier2';
const payload = { session_id: sessionId, cwd: ROOT, prompt: 'Fix this checkout bug and add a regression test.' };
check(run(kernel, [], payload).status === 0, 'Tier 2 route persists');
const sessionDir = getSessionDir(ROOT, sessionId, payload);
const obligationFile = path.join(sessionDir, 'workflow-obligations.json');
const factsFile = path.join(sessionDir, signals.FACTS_FILE);
check(readJson(path.join(sessionDir, 'workflow-run.json')).strategy === 'iterative-single', 'route selects iterative-single');

function tool(event, toolName, toolInput, toolResponse = {}) {
  return run(observationHook, [], {
    session_id: sessionId, cwd: ROOT, hook_event_name: event,
    tool_name: toolName, tool_input: toolInput, tool_response: toolResponse,
  });
}

// Facts are not recorded before the workflow runs.
tool('PostToolUse', 'Write', { file_path: path.join(workRoot, 'early.js') });
check(!fs.existsSync(factsFile), 'no facts are recorded while the workflow is still planning');

const requirements = JSON.stringify([
  { id: 'req-fix', stepType: 'behavior-change', summary: 'Correct the checkout failure', acceptance: 'the failing scenario succeeds' },
  { id: 'req-doc', stepType: 'doc-change', summary: 'Note the fix in the changelog', acceptance: 'changelog mentions it' },
  { id: 'req-commit', stepType: 'commit', summary: 'Commit the fix', acceptance: 'commit exists' },
  { id: 'req-verify', stepType: 'verification', summary: 'Verify the change', acceptance: 'objective check evidence is recorded' },
]);
check(run(controller, ['plan', '--session-id', sessionId, '--requirements-json', requirements,
  '--strategy', 'iterative-single', '--evidence', 'bounded fix loop']).status === 0, 'plan records typed steps');
const started = run(controller, ['start', '--session-id', sessionId]);
check(started.status === 0, 'start activates the workflow');
const startOut = JSON.parse(started.stdout);
check(Boolean(startOut.activeStepCommands.skipStep && startOut.activeStepCommands.skipStep.includes('--skip-reason')),
  'iterative-single active steps advertise the closed skip command');
let obligations = readJson(obligationFile);
check(Boolean(obligations.requirements[0].activatedAt), 'the first step is stamped active at start');

sleep(5);
// Step 1 (behavior-change): the model claims tdd loaded but never loads it, writes one file, runs no check.
tool('PostToolUse', 'Write', { file_path: path.join(workRoot, 'checkout.js') });
check(fs.existsSync(factsFile), 'a running iterative-single workflow records a write fact');
check(run(controller, ['binding', '--session-id', sessionId, '--step-id', 'req-fix', '--binding-id', 'tdd',
  '--disposition', 'loaded', '--evidence', 'loaded tdd']).status === 0, 'binding loads through the existing contract');
const passFix = run(controller, ['step', '--session-id', sessionId, '--step-id', 'req-fix', '--disposition', 'pass', '--evidence', 'fixed']);
check(passFix.status === 0, 'pass still succeeds: signals never block');
check(!passFix.stdout.includes('suspect'), 'cross-check results are not echoed back to the model');
obligations = readJson(obligationFile);
let fix = obligations.requirements.find(item => item.id === 'req-fix');
check(fix.signals.observed.filesWritten === 1 && fix.signals.observed.checks === 0, 'observed facts are counted by the script');
check(fix.signals.consistency === 'suspect', 'pass that disagrees with the facts is marked suspect');
check(fix.signals.suspect.includes('behavior-change-without-check'), 'behavior change with no check run is flagged');
check(fix.signals.suspect.includes('binding-loaded-not-observed:tdd'), 'a binding claimed loaded but never seen is flagged');
check(Boolean(obligations.requirements.find(item => item.id === 'req-doc').activatedAt), 'the next step is stamped active when the previous resolves');

sleep(5);
// Step 2 (doc-change): skipped as not-applicable although a file was written in its window.
tool('PostToolUse', 'Edit', { file_path: path.join(workRoot, 'CHANGELOG.md') });
const noReason = run(controller, ['step', '--session-id', sessionId, '--step-id', 'req-doc', '--disposition', 'skipped']);
check(noReason.status !== 0 && /--skip-reason is required/.test(noReason.stderr), 'a skip without a choice is rejected');
const freeText = run(controller, ['step', '--session-id', sessionId, '--step-id', 'req-doc', '--disposition', 'skipped', '--skip-reason', 'other']);
check(freeText.status !== 0, 'there is no free-text "other" choice');
const skipDoc = run(controller, ['step', '--session-id', sessionId, '--step-id', 'req-doc', '--disposition', 'skipped', '--skip-reason', 'not-applicable']);
check(skipDoc.status === 0, 'skip with a closed choice succeeds without free text');
obligations = readJson(obligationFile);
const doc = obligations.requirements.find(item => item.id === 'req-doc');
check(doc.status === 'skipped' && doc.signals.choice.skipReason === 'not-applicable', 'the choice is stored as the step signal');
check(doc.signals.suspect.includes('skipped-but-acted'), 'a not-applicable skip with a write in its window is flagged');

sleep(5);
// Step 3 (commit): skipped as covered-by-other-step, but no commit happened anywhere.
check(run(controller, ['step', '--session-id', sessionId, '--step-id', 'req-commit', '--disposition', 'skipped',
  '--skip-reason', 'covered-by-other-step']).status === 0, 'commit step can be skipped');
obligations = readJson(obligationFile);
check(obligations.requirements.find(item => item.id === 'req-commit').signals.suspect.includes('covered-claim-unobserved'),
  'a covered-by-other-step claim with no matching fact in the run is flagged');

sleep(5);
// Step 4 (verification): cannot be skipped; a failing then passing fresh check makes pass consistent.
const skipVerify = run(controller, ['step', '--session-id', sessionId, '--step-id', 'req-verify', '--disposition', 'skipped', '--skip-reason', 'task-too-small']);
check(skipVerify.status !== 0 && /cannot be skipped/.test(skipVerify.stderr), 'verification steps cannot be skipped');
// Write the facts directly: whether a command is a declared verification command is the
// verification contract's job and is covered by its own tests.
const workflowId = readJson(path.join(sessionDir, 'workflow-run.json')).workflowId;
fs.appendFileSync(factsFile, JSON.stringify({ workflowId, at: new Date().toISOString(), kind: 'check', ok: false }) + '\n');
sleep(5);
fs.appendFileSync(factsFile, JSON.stringify({ workflowId, at: new Date().toISOString(), kind: 'check', ok: true }) + '\n');
sleep(5);
check(run(controller, ['binding', '--session-id', sessionId, '--step-id', 'req-verify', '--binding-id', 'verification-loop',
  '--disposition', 'loaded', '--evidence', 'loaded']).status === 0, 'verification binding loads');
tool('PostToolUse', 'Skill', { skill: 'verification-loop' });
check(run(controller, ['step', '--session-id', sessionId, '--step-id', 'req-verify', '--disposition', 'pass', '--evidence', 'checks green']).status === 0,
  'verification passes');
obligations = readJson(obligationFile);
const verify = obligations.requirements.find(item => item.id === 'req-verify');
check(verify.signals.consistency === 'consistent', 'a verification pass backed by a fresh passing check is consistent');
check(obligations.obligations.find(item => item.id === 'execute').status === 'pass', 'skipped steps resolve the execute aggregate');
check(/req-doc\(skipped:not-applicable\)/.test(obligations.obligations.find(item => item.id === 'execute').evidence),
  'aggregate evidence keeps the skip and its choice visible');

const stop = run(stopGate, [], { session_id: sessionId, cwd: ROOT, hook_event_name: 'Stop' });
check(stop.status === 0, 'Stop stays fail-open');
check(!(readJson(path.join(sessionDir, 'workflow-run.json')).unresolved || []).some(item => item.startsWith('step:')), 'skipped steps do not stay unresolved');

const summary = signals.workflowSignalSummary(obligations, signals.readFacts(sessionDir, workflowId));
check(summary.ledger === 'present' && summary.steps.map(step => step.outcome).join(',') === 'pass,skipped,skipped,pass',
  'the export summary gives one outcome per step');

// --- A skip command is bookkeeping for edit accounting too ------------------------------
{
  const statePersist = path.join(ROOT, 'hooks/scripts/state-persist.js');
  const handoff = path.join(sessionDir, 'handoff-state.json');
  const before = fs.existsSync(handoff) ? readJson(handoff).lastEditAt : undefined;
  const skipCommand = `node "${controller}" step --session-id "${sessionId}" --step-id "req-x" --disposition skipped --skip-reason not-applicable`;
  run(statePersist, [], { session_id: sessionId, cwd: ROOT, hook_event_name: 'PostToolUse', tool_name: 'Bash',
    tool_input: { command: skipCommand }, tool_response: { exitCode: 0 } });
  check(readJson(handoff).lastEditAt === before, 'a skipped step disposition does not advance lastEditAt');
  const freeSkip = `node "${controller}" step --session-id "${sessionId}" --step-id "req-x" --disposition skipped --skip-reason "not applicable;rm"`;
  run(statePersist, [], { session_id: sessionId, cwd: ROOT, hook_event_name: 'PostToolUse', tool_name: 'Bash',
    tool_input: { command: freeSkip }, tool_response: { exitCode: 0 } });
  check(readJson(handoff).lastEditAt !== before, 'a skip whose reason is not a safe id is treated as ordinary shell work');
}

// --- No ledger: unobserved, never silently consistent --------------------------------
{
  const step = { stepType: 'behavior-change', status: 'pass', requiredBindings: [] };
  const record = signals.stepSignals(step, null, new Date().toISOString());
  check(record.consistency === 'unobserved' && record.observed === null, 'without a fact ledger a step is unobserved, not consistent');
}

// --- Other strategies keep the old contract ---------------------------------------------
{
  const otherSession = 'issue687-direct';
  const otherPayload = { session_id: otherSession, cwd: ROOT, prompt: 'Fix this checkout bug and add a regression test.' };
  run(kernel, [], otherPayload);
  const reqs = JSON.stringify([
    { id: 'req-fix', stepType: 'doc-change', summary: 'Edit', acceptance: 'edited' },
    { id: 'req-verify', stepType: 'verification', summary: 'Verify', acceptance: 'verified' },
  ]);
  run(controller, ['plan', '--session-id', otherSession, '--requirements-json', reqs, '--strategy', 'direct-single', '--evidence', 'one pass']);
  const startedOther = run(controller, ['start', '--session-id', otherSession]);
  if (startedOther.status === 0) {
    const out = JSON.parse(startedOther.stdout);
    check(!out.activeStepCommands || !out.activeStepCommands.skipStep, 'direct-single does not advertise skip');
    const skip = run(controller, ['step', '--session-id', otherSession, '--step-id', 'req-fix', '--disposition', 'skipped', '--skip-reason', 'not-applicable']);
    check(skip.status !== 0 && /only iterative-single/.test(skip.stderr), 'skip is limited to iterative-single');
  } else {
    console.log('  SKIP direct-single start unavailable in this fixture: ' + startedOther.stderr.trim());
  }
}

fs.rmSync(stateHome, { recursive: true, force: true });
fs.rmSync(workRoot, { recursive: true, force: true });
console.log(`\n${passed} checks passed`);

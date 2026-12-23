// Refs #590
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildRouterContract } = require('../skills/workflow/harness-everything/scripts/route-plan-build');

const ROOT = path.resolve(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-help-'));

function run(file, args, env = process.env) {
  return spawnSync(process.execPath, [file, ...args], {
    cwd: temp,
    encoding: 'utf8',
    env,
    timeout: 30000,
  });
}

function copySkill(id, family) {
  const destination = path.join(temp, 'standalone', 'skills', family, id);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.cpSync(path.join(ROOT, 'skills', family, id), destination, { recursive: true });
  return destination;
}

function outputOf(result) {
  assert.equal(result.error, undefined, result.error?.message || 'child process could not start');
  return `${result.stdout || ''}\n${result.stderr || ''}`;
}

try {
  const contract = buildRouterContract({
    routingStatus: 'ok',
    recommendedTier: 'Tier 3 (Macro Task)',
    rationale: 'help-path integration fixture',
    reasonCodes: ['help-path-test'],
    signals: { macroScope: true, multiSession: true, reusableSpecialists: true, crossDomain: true },
  });
  const planFile = path.join(temp, 'router-contract.json');
  fs.writeFileSync(planFile, JSON.stringify(contract));

  const standaloneWorkspace = path.join(temp, 'standalone-workspace');
  fs.mkdirSync(path.join(standaloneWorkspace, '.ai'), { recursive: true });
  fs.writeFileSync(path.join(standaloneWorkspace, '.ai', 'handoff.json'), JSON.stringify({ selectedAgents: [], memoryIndex: 'memory/index.json' }));

  const copiedMultiAgent = copySkill('agent-workspace-scaffold', 'workflow');
  const copiedPlanConsumer = path.join(copiedMultiAgent, 'scripts', 'consume-workflow-plan.js');
  assert.equal(fs.existsSync(path.join(temp, 'standalone', 'skills', 'workflow', 'team-run')), false,
    'standalone copy omits the Fable peer');

  const planHelp = run(copiedPlanConsumer, ['--help']);
  assert.equal(planHelp.status, 0, `copied agent-workspace-scaffold --help exits 0\n${outputOf(planHelp)}`);
  assert.match(planHelp.stdout, /Usage:/, 'copied agent-workspace-scaffold --help prints usage');
  assert.doesNotMatch(outputOf(planHelp), /Team workflow plan consumer is unavailable|Cannot find module|\n\s+at /,
    'help does not attempt to load the absent Fable peer');

  const missingPeer = run(copiedPlanConsumer, [
    '--plan-file', planFile, '--root', standaloneWorkspace, '--run-id', 'missing-peer',
  ]);
  assert.equal(missingPeer.status, 2, `real standalone invocation uses the CLI error status\n${outputOf(missingPeer)}`);
  assert.match(missingPeer.stderr, /Team workflow plan consumer is unavailable in this skill installation/,
    'real standalone invocation names the unavailable peer');
  assert.doesNotMatch(outputOf(missingPeer), /Cannot find module|\n\s+at /,
    'unavailable peer diagnostic has no stack trace');

  const copiedToSpec = copySkill('spec-write', 'documentation');
  const toSpecHelp = run(path.join(copiedToSpec, 'scripts', 'check-project-docs.js'), ['--help']);
  assert.equal(toSpecHelp.status, 0, `copied spec-write --help exits 0\n${outputOf(toSpecHelp)}`);
  assert.match(toSpecHelp.stdout, /Usage:/, 'copied spec-write --help prints usage');
  assert.equal(toSpecHelp.stderr, '', 'copied spec-write --help has no diagnostic');

  const workspace = path.join(temp, 'full-workspace');
  fs.mkdirSync(path.join(workspace, '.ai'), { recursive: true });
  const handoffFile = path.join(workspace, '.ai', 'handoff.json');
  fs.writeFileSync(handoffFile, JSON.stringify({ selectedAgents: [], memoryIndex: 'memory/index.json' }));
  const stateHome = path.join(temp, 'state-home');
  const fullPlan = run(path.join(ROOT, 'skills/workflow/agent-workspace-scaffold/scripts/consume-workflow-plan.js'), [
    '--plan-file', planFile, '--root', workspace, '--run-id', 'full-artifact-valid',
  ], { ...process.env, HARNESS_STATE_HOME: stateHome });
  assert.equal(fullPlan.status, 0, `full-artifact valid plan hands off\n${outputOf(fullPlan)}`);
  const result = JSON.parse(fullPlan.stdout);
  assert.equal(result.workflowCorrelation.strategy, 'team-workspace');
  assert.equal(JSON.parse(fs.readFileSync(handoffFile, 'utf8')).workflowCorrelation.planId, result.workflowCorrelation.planId);

  console.log('PASS copied-alone help paths and full-artifact workflow handoff');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const controller = path.join(ROOT, 'hooks/scripts/workflow-disposition.js');
const kernel = path.join(ROOT, 'skills/workflow/harness-everything/scripts/kernel-router.js');
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-workflow-help-'));
const home = path.join(tempRoot, 'home');
const xdg = path.join(tempRoot, 'xdg-state');
const stateHome = path.join(tempRoot, 'harness-state');
fs.mkdirSync(home, { recursive: true });
fs.mkdirSync(xdg, { recursive: true });
const env = {
  ...process.env,
  HOME: home,
  USERPROFILE: home,
  XDG_STATE_HOME: xdg,
  HARNESS_STATE_HOME: stateHome,
  HARNESS_WORKSPACE_ROOT: ROOT,
};
process.env.HARNESS_STATE_HOME = stateHome;
process.env.HARNESS_WORKSPACE_ROOT = ROOT;

const commands = {
  plan: {
    flags: ['--requirements-json', '--strategy', '--evidence'],
    dispositions: [],
    example: `plan --session-id <session-id> --requirements-json '[{"id":"req-fix","stepType":"behavior-change","summary":"Fix behavior","acceptance":"behavior is fixed"},{"id":"req-verify","stepType":"verification","summary":"Verify behavior","acceptance":"verification passes"}]' --strategy iterative-single --evidence "requirements and workflow choice are explicit"`,
  },
  start: {
    flags: [], dispositions: [],
    example: 'start --session-id <session-id>',
  },
  revision: {
    flags: [], dispositions: [],
    example: 'revision --session-id <session-id>',
  },
  obligation: {
    flags: ['--obligation-id', '--disposition', '--evidence'],
    dispositions: ['pass', 'blocked', 'escaped'],
    conditionalRequirements: [
      ['blocked', ['--reason-code']],
      ['escaped', ['--reason-code', '--scope']],
    ],
    allowedConditionalReasons: {
      escaped: ['workflow-uncovered-scope', 'host-capability-unavailable'],
    },
    example: 'obligation --session-id <session-id> --obligation-id execute --disposition pass --evidence <evidence>',
  },
  binding: {
    flags: ['--step-id', '--binding-id', '--disposition', '--evidence'],
    dispositions: ['loaded', 'not-needed', 'unavailable'],
    example: 'binding --session-id <session-id> --step-id req-fix --binding-id tdd --disposition loaded --evidence <evidence>',
  },
  'stage-binding': {
    flags: ['--stage-id', '--binding-id', '--disposition', '--evidence'],
    dispositions: ['loaded', 'not-needed', 'unavailable'],
    example: 'stage-binding --session-id <session-id> --stage-id implement --binding-id tdd --disposition loaded --evidence <evidence>',
  },
  step: {
    flags: ['--step-id', '--disposition', '--evidence'],
    dispositions: ['pass', 'blocked', 'skipped'],
    conditionalRequirements: [['blocked', ['--reason-code']], ['skipped', ['--skip-reason']]],
    example: 'step --session-id <session-id> --step-id req-fix --disposition pass --evidence <evidence>',
  },
  escape: {
    flags: ['--stage-id', '--reason-code', '--scope', '--evidence'],
    dispositions: [],
    example: 'escape --session-id <session-id> --stage-id implement --reason-code workflow-uncovered-scope --scope <scope> --evidence <evidence>',
  },
  block: {
    flags: ['--evidence'], dispositions: [],
    example: 'block --session-id <session-id> --evidence <reason>',
  },
};

function run(script, args, options = {}) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: options.cwd || ROOT,
    encoding: 'utf8',
    input: options.input === undefined ? undefined : (typeof options.input === 'string' ? options.input : JSON.stringify(options.input)),
    env: { ...env, ...(options.env || {}) },
  });
}

function shellWords(text) {
  const words = [];
  let word = '';
  let quote = null;
  for (const char of text) {
    if (quote) {
      if (char === quote) quote = null;
      else word += char;
    } else if (char === '"' || char === "'") quote = char;
    else if (/\s/.test(char)) {
      if (word) { words.push(word); word = ''; }
    } else word += char;
  }
  if (quote) throw new Error('unterminated quote in help example');
  if (word) words.push(word);
  return words;
}

function exampleArgs(command, replacements) {
  const help = run(controller, [command, '--help']);
  const line = help.stdout.split(/\r?\n/).find(value => value.startsWith('Example: '));
  assert.ok(line, `${command} help has an example line`);
  const words = shellWords(line.slice('Example: '.length));
  assert.strictEqual(words[1], command, `${command} example names the requested command`);
  return words.slice(1).map(word => Object.prototype.hasOwnProperty.call(replacements, word) ? replacements[word] : word);
}

function snapshot(root) {
  if (!fs.existsSync(root)) return [];
  const entries = [];
  function visit(dir, relative = '') {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const child = path.join(dir, entry.name);
      const name = path.join(relative, entry.name);
      if (entry.isDirectory()) visit(child, name);
      else entries.push([name, fs.readFileSync(child).toString('base64')]);
    }
  }
  visit(root);
  return entries;
}

function stateSnapshot() {
  return [snapshot(home), snapshot(xdg), snapshot(stateHome)];
}

function setupOrdinarySession(sessionId) {
  const result = run(kernel, [], {
    cwd: ROOT,
    input: { session_id: sessionId, cwd: ROOT, prompt: 'Fix this checkout bug and add a regression test.' },
  });
  assert.strictEqual(result.status, 0, `ordinary fixture workflow routes: ${result.stderr}`);
}

function setupRunningOrdinarySession(sessionId) {
  setupOrdinarySession(sessionId);
  const requirements = JSON.stringify([
    { id: 'req-fix', stepType: 'behavior-change', summary: 'Fix behavior', acceptance: 'behavior is fixed' },
    { id: 'req-verify', stepType: 'verification', summary: 'Verify behavior', acceptance: 'verification passes' },
  ]);
  const plan = run(controller, [
    'plan', '--session-id', sessionId, '--requirements-json', requirements,
    '--strategy', 'iterative-single', '--evidence', 'requirements and workflow choice are explicit',
  ]);
  assert.strictEqual(plan.status, 0, `ordinary fixture plan succeeds: ${plan.stderr}`);
  const start = run(controller, ['start', '--session-id', sessionId]);
  assert.strictEqual(start.status, 0, `ordinary fixture start succeeds: ${start.stderr}`);
  return JSON.parse(start.stdout);
}

function dispositionCall(sessionId, command, obligationId, disposition, options = {}) {
  const args = [command, '--session-id', sessionId];
  if (command === 'step') args.push('--step-id', options.stepId || 'req-fix');
  else args.push('--obligation-id', obligationId);
  args.push('--disposition', disposition, '--evidence', 'fixture evidence');
  if (options.reasonCode !== undefined) args.push('--reason-code', options.reasonCode);
  if (options.scope !== undefined) args.push('--scope', options.scope);
  return run(controller, args);
}

try {
  for (const [command, detail] of Object.entries(commands)) {
    for (const flag of ['--help', '-h']) {
      const before = stateSnapshot();
      const result = run(controller, [command, flag]);
      assert.strictEqual(result.status, 0, `${command} ${flag} exits successfully: ${result.stderr}`);
      assert.strictEqual(result.stderr, '', `${command} ${flag} writes only to stdout`);
      assert.match(result.stdout, new RegExp(`Usage: workflow-disposition\\.js ${command}(?:\\s|$)`));
      assert.ok(result.stdout.includes('Optional flag: --session-id <id>'), `${command} help explains the session-id default`);
      for (const requiredFlag of detail.flags) assert.ok(result.stdout.includes(requiredFlag), `${command} help names ${requiredFlag}`);
      if (detail.dispositions.length) {
        for (const disposition of detail.dispositions) assert.ok(result.stdout.includes(disposition), `${command} help lists ${disposition}`);
      }
      for (const [disposition, requiredFlags] of detail.conditionalRequirements || []) {
        assert.ok(
          result.stdout.includes(`When --disposition ${disposition}: required ${requiredFlags.join(', ')}`),
          `${command} help lists the flags required for ${disposition}`,
        );
      }
      for (const [disposition, reasons] of Object.entries(detail.allowedConditionalReasons || {})) {
        assert.ok(
          result.stdout.includes(`Allowed --reason-code for ${disposition}: ${reasons.join('|')}`),
          `${command} help lists the allowed reasons for ${disposition}`,
        );
      }
      assert.ok(result.stdout.includes(`Example: workflow-disposition.js ${detail.example}`), `${command} help includes its minimal example`);
      assert.deepStrictEqual(stateSnapshot(), before, `${command} ${flag} does not read or mutate session state`);
    }
  }

  const topHelp = run(controller, ['--help']);
  assert.strictEqual(topHelp.status, 0);
  for (const command of Object.keys(commands)) assert.ok(topHelp.stdout.includes(`  ${command}\n`), `top-level usage groups ${command}`);
  assert.ok(topHelp.stdout.includes('step --session-id <session-id> --step-id <step-id> --disposition pass'), 'top-level usage shows step closeout');
  assert.ok(topHelp.stdout.includes('obligation --session-id <session-id> --obligation-id <obligation-id> --disposition pass'), 'top-level usage shows obligation closeout');

  const unknownHelp = run(controller, ['bogus', '--help']);
  assert.strictEqual(unknownHelp.status, 2, 'unknown command help remains an error');
  const malformed = run(controller, ['step', '--session-id']);
  assert.strictEqual(malformed.status, 2, 'malformed real invocation remains an error');

  const missingStepReason = 'workflow-help-step-missing-reason';
  setupRunningOrdinarySession(missingStepReason);
  const stepBlockedMissingReason = dispositionCall(missingStepReason, 'step', null, 'blocked');
  assert.notStrictEqual(stepBlockedMissingReason.status, 0, 'blocked step rejects a missing reason-code');
  assert.match(stepBlockedMissingReason.stderr, /--reason-code is required when blocking a step/);

  const missingObligationReason = 'workflow-help-obligation-missing-reason';
  setupRunningOrdinarySession(missingObligationReason);
  const obligationBlockedMissingReason = dispositionCall(missingObligationReason, 'obligation', 'execute', 'blocked');
  assert.notStrictEqual(obligationBlockedMissingReason.status, 0, 'blocked obligation rejects a missing reason-code');
  assert.match(obligationBlockedMissingReason.stderr, /--reason-code is required when blocking an obligation/);

  const missingEscapeReason = 'workflow-help-escape-missing-reason';
  setupRunningOrdinarySession(missingEscapeReason);
  const obligationEscapedMissingReason = dispositionCall(missingEscapeReason, 'obligation', 'execute', 'escaped', {
    scope: 'an unrelated optional task',
  });
  assert.notStrictEqual(obligationEscapedMissingReason.status, 0, 'escaped obligation rejects a missing reason-code');

  const missingEscapeScope = 'workflow-help-escape-missing-scope';
  setupRunningOrdinarySession(missingEscapeScope);
  const obligationEscapedMissingScope = dispositionCall(missingEscapeScope, 'obligation', 'execute', 'escaped', {
    reasonCode: 'workflow-uncovered-scope',
  });
  assert.notStrictEqual(obligationEscapedMissingScope.status, 0, 'escaped obligation rejects a missing scope');
  assert.match(obligationEscapedMissingScope.stderr, /--scope is required when escaping an obligation/);

  const invalidEscapeReason = 'workflow-help-escape-invalid-reason';
  setupRunningOrdinarySession(invalidEscapeReason);
  const obligationEscapedInvalidReason = dispositionCall(invalidEscapeReason, 'obligation', 'execute', 'escaped', {
    reasonCode: 'routine-work', scope: 'an unrelated optional task',
  });
  assert.notStrictEqual(obligationEscapedInvalidReason.status, 0, 'escaped obligation rejects an unallowed reason-code');
  assert.match(obligationEscapedInvalidReason.stderr, /escaped obligations require workflow-uncovered-scope or host-capability-unavailable/);

  const verifyEscape = 'workflow-help-verify-escape';
  setupRunningOrdinarySession(verifyEscape);
  const obligationVerifyEscaped = dispositionCall(verifyEscape, 'obligation', 'verify', 'escaped', {
    reasonCode: 'host-capability-unavailable', scope: 'verification is unavailable',
  });
  assert.notStrictEqual(obligationVerifyEscaped.status, 0, 'verification obligation cannot be escaped');
  assert.match(obligationVerifyEscaped.stderr, /this obligation cannot be escaped/);

  const blockedStepControl = 'workflow-help-step-blocked-control';
  setupRunningOrdinarySession(blockedStepControl);
  const stepBlocked = dispositionCall(blockedStepControl, 'step', null, 'blocked', { reasonCode: 'test-blocker' });
  assert.strictEqual(stepBlocked.status, 0, `blocked step accepts its required reason-code: ${stepBlocked.stderr}`);

  const blockedObligationControl = 'workflow-help-obligation-blocked-control';
  setupRunningOrdinarySession(blockedObligationControl);
  const obligationBlocked = dispositionCall(blockedObligationControl, 'obligation', 'execute', 'blocked', { reasonCode: 'test-blocker' });
  assert.strictEqual(obligationBlocked.status, 0, `blocked obligation accepts its required reason-code: ${obligationBlocked.stderr}`);

  const escapedControl = 'workflow-help-obligation-escaped-control';
  setupRunningOrdinarySession(escapedControl);
  const obligationEscaped = dispositionCall(escapedControl, 'obligation', 'execute', 'escaped', {
    reasonCode: 'host-capability-unavailable', scope: 'host integration is unavailable',
  });
  assert.strictEqual(obligationEscaped.status, 0, `escapable execution obligation accepts valid escape fields: ${obligationEscaped.stderr}`);

  const sessionId = 'workflow-help-examples';
  setupOrdinarySession(sessionId);
  const plan = run(controller, exampleArgs('plan', {
    '<session-id>': sessionId,
    'requirements and workflow choice are explicit': 'requirements and workflow selection are explicit',
  }));
  assert.strictEqual(plan.status, 0, `plan example passes validation: ${plan.stderr}`);
  const start = run(controller, exampleArgs('start', { '<session-id>': sessionId }));
  assert.strictEqual(start.status, 0, `start example passes validation: ${start.stderr}`);
  const obligation = run(controller, exampleArgs('obligation', {
    '<session-id>': sessionId, '<evidence>': 'execution requirements are complete',
  }));
  assert.strictEqual(obligation.status, 0, `obligation example passes validation: ${obligation.stderr}`);
  const binding = run(controller, exampleArgs('binding', {
    '<session-id>': sessionId, '<evidence>': 'TDD guidance is loaded',
  }));
  assert.strictEqual(binding.status, 0, `binding example passes validation: ${binding.stderr}`);
  const step = run(controller, exampleArgs('step', {
    '<session-id>': sessionId, '<evidence>': 'the fix and its regression case are complete',
  }));
  assert.strictEqual(step.status, 0, `step example passes validation: ${step.stderr}`);
  const revision = run(controller, exampleArgs('revision', { '<session-id>': sessionId }));
  assert.strictEqual(revision.status, 0, `revision example passes validation: ${revision.stderr}`);

  const fableWorkspace = path.join(tempRoot, 'fable-workspace');
  const fableStateHome = stateHome;
  fs.mkdirSync(path.join(fableWorkspace, 'tdd'), { recursive: true });
  fs.writeFileSync(path.join(fableWorkspace, 'tdd', 'SKILL.md'), '# TDD\n');
  const { prepareRun } = require(path.join(ROOT, 'skills/workflow/fable-mode/scripts/workflow-plan-consumer.js'));
  const fableSession = 'workflow-help-fable';
  const workflowId = 'workflow-help-fable-id';
  const runInfo = prepareRun({
    routerContract: { workflowPlan: { strategySelection: 'selected', strategy: 'fable-staged', tier: 'tier3' } },
    workspaceRoot: fableWorkspace,
    runId: 'workflow-help-fable-run',
    sessionId: fableSession,
    workflowId,
    stages: [{
      stageId: 'implement', goal: 'implement a bounded change', agent: 'worker', task: 'make the change',
      dependsOn: [], writeSet: ['src/change.js'], inputs: [], expectedOutputs: ['src/change.js'],
      requiredBindings: [{ id: 'tdd', path: 'tdd/SKILL.md' }],
      checkCommand: 'node fixture-check.js', passCondition: 'exit 0',
    }],
  });
  const { getSessionDir } = require(path.join(ROOT, 'hooks/scripts/lib/harness-state.js'));
  const fableSessionDir = getSessionDir(fableWorkspace, fableSession);
  fs.writeFileSync(path.join(fableSessionDir, 'workflow-run.json'), JSON.stringify({
    schemaVersion: 2, sessionId: fableSession, workflowId, state: 'running', strategy: 'fable-staged', tier: 'tier3', revision: 1,
    workflowPlan: { strategySelection: 'selected', strategy: 'fable-staged', tier: 'tier3', verification: { independent: false } },
    runId: runInfo.runId, escapes: [],
  }));
  const fableEnv = { HARNESS_STATE_HOME: fableStateHome, HARNESS_WORKSPACE_ROOT: fableWorkspace };
  const stageBinding = run(controller, exampleArgs('stage-binding', {
    '<session-id>': fableSession, '<evidence>': 'TDD guidance was read',
  }), { cwd: fableWorkspace, env: fableEnv });
  assert.strictEqual(stageBinding.status, 0, `stage-binding example passes validation: ${stageBinding.stderr}`);
  const escape = run(controller, exampleArgs('escape', {
    '<session-id>': fableSession, '<scope>': 'an unrelated optional task', '<evidence>': 'outside the requested work',
  }), { cwd: fableWorkspace, env: fableEnv });
  assert.strictEqual(escape.status, 0, `escape example passes validation: ${escape.stderr}`);

  const block = run(controller, exampleArgs('block', {
    '<session-id>': sessionId, '<reason>': 'fixture records an explicit blocker',
  }));
  assert.strictEqual(block.status, 0, `block example passes validation: ${block.stderr}`);
  console.log('PASS workflow-disposition per-command help, usage, examples, and isolated state');
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}

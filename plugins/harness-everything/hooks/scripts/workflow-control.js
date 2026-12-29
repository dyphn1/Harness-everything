#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { loadWorkflow, saveWorkflow, matchingRun, OPEN_STATES, WORKFLOW_CONTROLLER_COMMANDS } = require('./lib/workflow-runtime');
const { getWorkspaceRoot, readCurrentSession } = require('./lib/harness-state');
const { atomicWriteJson, readJson } = require('./lib/team-contracts');
const { resolveBinding, bindingIdentity, selectedArtifact } = require('./lib/binding-resolver');
const { currentName, isReviewer, isTeamWorkflow } = require('./lib/stored-names');

let obligationApi;
function workflowObligations() {
  if (!obligationApi) obligationApi = require('./lib/workflow-obligations');
  return obligationApi;
}

const planningUnresolved = (...args) => workflowObligations().planningUnresolved(...args);
const recordPlanning = (...args) => workflowObligations().recordPlanning(...args);
const materializeExecutionObligations = (...args) => workflowObligations().materializeExecutionObligations(...args);
const updateObligation = (...args) => workflowObligations().updateObligation(...args);
const updateBinding = (...args) => workflowObligations().updateBinding(...args);
const updateStep = (...args) => workflowObligations().updateStep(...args);
const activeStepSnapshot = (...args) => workflowObligations().activeStepSnapshot(...args);

const ALLOWED_DISPOSITIONS = Object.freeze({
  obligation: new Set(['pass', 'escaped', 'blocked']),
  binding: new Set(['loaded', 'not-needed', 'unavailable']),
  step: new Set(['pass', 'blocked']),
});

function parseArgs(argv) {
  const args = { command: argv[0], requirements: [] };
  const flags = new Map([
    ['--reason-code', 'reasonCode'], ['--scope', 'scope'], ['--evidence', 'evidence'], ['--stages-file', 'stagesFile'],
    ['--session-id', 'sessionId'], ['--stage-id', 'stageId'],
    ['--obligation-id', 'obligationId'], ['--disposition', 'disposition'],
    ['--step-id', 'stepId'], ['--binding-id', 'bindingId'],
    ['--requirements-json', 'requirementsJson'], ['--requirement', 'requirements'], ['--strategy', 'strategy'],
  ]);
  for (let i = 1; i < argv.length; i++) {
    const key = flags.get(argv[i]);
    if (!key || argv[i + 1] === undefined || argv[i + 1].startsWith('--')) throw new Error('unknown or incomplete argument: ' + argv[i]);
    if (key === 'requirements') args.requirements.push(argv[++i]);
    else args[key] = argv[++i];
  }
  return args;
}

// JSON on a command line does not survive Windows PowerShell 5.1, so a requirement can also be written as plain text.
function requirementsOf(args) {
  if (!args.requirements.length) return args.requirementsJson;
  if (args.requirementsJson !== undefined) throw new Error('use --requirement or --requirements-json, not both');
  return JSON.stringify(args.requirements.map(text => {
    const parts = text.split(/\s+::\s+/).map(part => part.trim());
    if (parts.length !== 4 || parts.some(part => !part)) {
      throw new Error(`--requirement needs four parts, "<id> :: <step-type> :: <summary> :: <acceptance>"; got ${parts.length}: ${text}`);
    }
    const [id, stepType, summary, acceptance] = parts;
    return { id, stepType, summary, acceptance };
  }));
}

const SELECTABLE_STRATEGIES = new Set(['solo-direct', 'solo-iterate', 'team-staged', 'team-parallel', 'team-workspace']);

const COMMAND_HELP = {
  plan: {
    usage: 'plan --requirement "<id> :: <step-type> :: <summary> :: <acceptance>" [--requirement ...] --strategy <strategy> --evidence <text> [--session-id <id>]',
    required: '--requirement, --strategy, --evidence',
    example: 'plan --session-id <session-id> --requirement "req-fix :: behavior-change :: Fix behavior :: behavior is fixed" --requirement "req-verify :: verification :: Verify behavior :: verification passes" --strategy solo-iterate --evidence "requirements and workflow choice are explicit"',
  },
  start: {
    usage: 'start [--stages-file <stages.json>] [--session-id <id>]', required: 'none',
    example: 'start --session-id <session-id>',
  },
  revision: {
    usage: 'revision [--session-id <id>]', required: 'none',
    example: 'revision --session-id <session-id>',
  },
  obligation: {
    usage: 'obligation --obligation-id <id> --disposition <pass|blocked|escaped> --evidence <text> [--reason-code <reason>] [--scope <scope>] [--session-id <id>]',
    required: '--obligation-id, --disposition, --evidence',
    example: 'obligation --session-id <session-id> --obligation-id execute --disposition pass --evidence <evidence>',
  },
  binding: {
    usage: 'binding --step-id <id> --binding-id <id> --disposition <loaded|not-needed|unavailable> --evidence <text> [--reason-code <reason>] [--session-id <id>]',
    required: '--step-id, --binding-id, --disposition, --evidence',
    example: 'binding --session-id <session-id> --step-id req-fix --binding-id tdd --disposition loaded --evidence <evidence>',
  },
  'stage-binding': {
    usage: 'stage-binding --stage-id <id> --binding-id <id> --disposition <loaded|not-needed|unavailable> --evidence <text> [--reason-code <reason>] [--session-id <id>]',
    required: '--stage-id, --binding-id, --disposition, --evidence',
    example: 'stage-binding --session-id <session-id> --stage-id implement --binding-id tdd --disposition loaded --evidence <evidence>',
  },
  step: {
    usage: 'step --step-id <id> --disposition <pass|blocked> --evidence <text> [--reason-code <reason>] [--session-id <id>]',
    required: '--step-id, --disposition, --evidence',
    example: 'step --session-id <session-id> --step-id req-fix --disposition pass --evidence <evidence>',
  },
  escape: {
    usage: 'escape --stage-id <id> --reason-code <workflow-uncovered-scope|host-capability-unavailable> --scope <scope> --evidence <text> [--session-id <id>]',
    required: '--stage-id, --reason-code, --scope, --evidence',
    example: 'escape --session-id <session-id> --stage-id implement --reason-code workflow-uncovered-scope --scope <scope> --evidence <evidence>',
  },
  block: {
    usage: 'block --evidence <text> [--session-id <id>]', required: '--evidence',
    example: 'block --session-id <session-id> --evidence <reason>',
  },
};

function dispositionText(command) {
  const values = ALLOWED_DISPOSITIONS[command];
  return values ? [...values].join('|') : null;
}

function commandUsage(command) {
  const help = COMMAND_HELP[command];
  const lines = [
    `Usage: workflow-control.js ${help.usage}`,
    `Required flags: ${help.required}`,
    'Optional flag: --session-id <id> (defaults to the current Harness session)',
  ];
  const dispositions = dispositionText(command);
  if (dispositions) lines.push(`Allowed --disposition: ${dispositions}`);
  if (command === 'plan') {
    lines.push(`Allowed --strategy: ${[...SELECTABLE_STRATEGIES].join('|')}`);
    lines.push('With bindings of your own: --requirements-json <json array> in place of --requirement (not from Windows PowerShell 5.1, which changes the quotes)');
  }
  for (const requirement of workflowObligations().conditionalDispositionRequirements(command)) {
    lines.push(`When --disposition ${requirement.disposition}: required ${requirement.flags.join(', ')}`);
  }
  if (command === 'obligation') {
    lines.push(`Allowed --reason-code for escaped: ${[...workflowObligations().ALLOWED_ESCAPE_REASONS].join('|')}`);
  }
  if (command === 'escape') {
    lines.push(`Allowed --reason-code: ${[...workflowObligations().ALLOWED_ESCAPE_REASONS].join('|')}`);
  }
  lines.push(`Example: workflow-control.js ${help.example}`);
  return lines.join('\n');
}

function usage() {
  const commands = [...WORKFLOW_CONTROLLER_COMMANDS].map(command => `  ${command}\n    ${COMMAND_HELP[command].usage}`).join('\n');
  return [
    'Usage: workflow-control.js <command> [flags]',
    'Commands:',
    commands,
    'Close out completed work:',
    '  step --session-id <session-id> --step-id <step-id> --disposition pass --evidence <completion evidence>',
    '  obligation --session-id <session-id> --obligation-id <obligation-id> --disposition pass --evidence <completion evidence>',
    'Use "workflow-control.js <command> --help" for required flags, allowed values, and a minimal example.',
  ].join('\n');
}

function routerContract() {
  return require(coreScript('route-plan-build.js'));
}

function coreScript(file) {
  const artifact = selectedArtifact();
  const packageRoot = path.resolve(__dirname, '..', '..');
  const { skillDir } = require(path.join(packageRoot, 'scripts', 'lib', 'skills'));
  const owner = skillDir(artifact.root, 'harness-everything', { layout: artifact.layout });
  if (owner.status !== 'present') throw new Error(`Core skill is unavailable in selected ${artifact.layout} artifact`);
  const target = path.join(owner.dir, 'scripts', file);
  if (!fs.existsSync(target)) throw new Error(`Core script is unavailable: ${target}`);
  return target;
}

function fableScript(file) {
  const artifact = selectedArtifact();
  const packageRoot = path.resolve(__dirname, '..', '..');
  const { skillDir } = require(path.join(packageRoot, 'scripts', 'lib', 'skills'));
  const skill = skillDir(artifact.root, 'team-run', { layout: artifact.layout });
  if (skill.status !== 'present') throw new Error(`Team skill is unavailable in selected ${artifact.layout} artifact`);
  const target = path.join(skill.dir, 'scripts', file);
  if (!fs.existsSync(target)) throw new Error(`Team script is unavailable: ${target}`);
  return target;
}

function recomposePlan(workflow, requestedStrategy) {
  const strategy = currentName('workflows', String(requestedStrategy || '').trim());
  if (!SELECTABLE_STRATEGIES.has(strategy)) throw new Error('--strategy must name a supported execution topology');
  if (strategy === workflow.workflowPlan.strategy) return workflow.workflowPlan;
  if (!workflow.taskShape || typeof workflow.taskShape !== 'object') {
    throw new Error('workflow task-shape context is unavailable; cannot safely recompose topology');
  }
  const taskShape = {
    ...workflow.taskShape,
    explicitRequest: {
      ...(workflow.taskShape.explicitRequest || {}),
      strategy,
    },
  };
  return routerContract().buildWorkflowPlan({
    routingStatus: workflow.workflowPlan.routingStatus,
    tier: workflow.tier,
    taskShape,
    actionGateReasonCodes: workflow.workflowPlan.actionGate?.reasonCodes || [],
    reasonCodes: ['post-decomposition-workflow-selection'],
    knowledgeSignals: workflow.workflowPlan.knowledgeSignals || [],
  });
}

function consumer() {
  return require(fableScript('workflow-plan-consumer.js'));
}

function stageSpec() {
  return require(coreScript('stage-validate.js'));
}

function stageBindingDisposition(context, args) {
  if (!isTeamWorkflow(context.workflow.strategy)) throw new Error('stage bindings are only available on team workflows');
  if (context.workflow.state !== 'running') throw new Error('start the selected team workflow before resolving stage bindings');
  const match = matchingRun(context);
  if (!match || !match.run.stageIds.includes(args.stageId)) throw new Error('--stage-id must name a stage in the correlated active run');
  if (!ALLOWED_DISPOSITIONS.binding.has(args.disposition)) throw new Error('--disposition must be loaded, not-needed, or unavailable');
  const evidence = String(args.evidence || '').trim();
  if (!evidence) throw new Error('--evidence is required for every binding disposition');
  const active = consumer().activeStageBindings(match.runRoot, context.workflow.escapes);
  if (!active.some(stage => stage.stageId === args.stageId)) throw new Error('stage bindings may only be resolved for a dependency-ready active stage');
  const contractPath = path.join(match.runRoot, 'contracts', `${args.stageId}.json`);
  const contract = readJson(contractPath);
  if (!contract || contract.runId !== match.run.runId || contract.stageId !== args.stageId) throw new Error('stage contract is missing or uncorrelated');
  const binding = [...(contract.requiredBindings || []), ...(contract.optionalBindings || [])]
    .find(item => item.id === args.bindingId);
  if (!binding) throw new Error('--binding-id must name a binding declared on the stage');
  const required = binding.required !== false;
  if (required && args.disposition === 'not-needed') throw new Error('required bindings cannot be marked not-needed');
  if (!required && args.disposition === 'unavailable') throw new Error('optional bindings require loaded or not-needed disposition');

  let disposition = args.disposition;
  let reasonCode = disposition === 'unavailable' ? String(args.reasonCode || 'binding-unavailable') : null;
  let availability = disposition === 'unavailable' ? 'unavailable' : binding.availability;
  if (disposition === 'loaded') {
    const resolution = resolveBinding(binding, context.root);
    availability = resolution.availability;
    binding.resolvedPath = resolution.file;
    if (resolution.availability !== 'available') {
      disposition = 'unavailable';
      reasonCode = resolution.availability === 'unknown' ? 'binding-path-unknown' : 'binding-path-missing';
      delete binding.identity;
    } else {
      binding.identity = bindingIdentity(binding, context.root);
    }
  } else {
    delete binding.identity;
  }
  binding.status = disposition;
  binding.availability = availability;
  binding.evidence = evidence;
  binding.reasonCode = reasonCode;
  binding.updatedAt = new Date().toISOString();
  contract.updatedAt = binding.updatedAt;
  atomicWriteJson(contractPath, contract);
  return {
    stageId: contract.stageId,
    binding: { id: binding.id, ...(binding.source ? { source: binding.source } : {}), required, status: binding.status, availability: binding.availability, path: binding.path, resolvedPath: binding.resolvedPath || null, reasonCode: binding.reasonCode },
    activeStages: consumer().activeStageBindings(match.runRoot, context.workflow.escapes),
  };
}

function activeStepCommandHints(sessionId, activeStep) {
  if (!activeStep) return null;
  const controller = path.resolve(__filename);
  return {
    resolveBinding: `node "${controller}" binding --session-id "${sessionId}" --step-id "${activeStep.id}" --binding-id "<active-binding-id>" --disposition <loaded|not-needed|unavailable> --evidence "<binding evidence>"`,
    passStep: `node "${controller}" step --session-id "${sessionId}" --step-id "${activeStep.id}" --disposition pass --evidence "<completion evidence>"`,
  };
}

function activatePlan(workflow, plan) {
  workflow.workflowPlan = plan;
  workflow.strategy = plan.strategy;
  workflow.strategySelection = plan.strategySelection;
  workflow.tier = plan.tier;
  workflow.requiredInvariants = plan.requiredInvariants || [];
  workflow.suggestedSkills = plan.suggestedSkills || [];
  workflow.verification = plan.verification;
  workflow.mutationIsolation = plan.mutationIsolation || { required: false };
}

function main() {
  // The step-type registry loads lazily through the wrappers above, only for commands that
  // consume typed obligations; the top-level handler turns a load failure into one semantic line.
  const argv = process.argv.slice(2);
  if (argv.length === 1 && ['--help', '-h'].includes(argv[0])) {
    process.stdout.write(usage() + '\n');
    return;
  }
  if (argv.length === 2 && WORKFLOW_CONTROLLER_COMMANDS.has(argv[0]) && ['--help', '-h'].includes(argv[1])) {
    process.stdout.write(commandUsage(argv[0]) + '\n');
    return;
  }
  const args = parseArgs(argv);
  if (!WORKFLOW_CONTROLLER_COMMANDS.has(args.command)) throw new Error(usage());
  const sessionId = args.sessionId || readCurrentSession(getWorkspaceRoot());
  if (!sessionId) throw new Error('no active Harness session; pass --session-id explicitly');
  const context = loadWorkflow({ session_id: sessionId });
  const { workflow } = context;
  let stageSpecResult = null;
  if (!workflow || !OPEN_STATES.has(workflow.state)) throw new Error('no unresolved workflow contract exists for this session');

  if (args.command === 'plan') {
    if (!workflow.workflowId || !workflow.workflowPlan) throw new Error('legacy workflow lacks a correlated plan; cannot plan it implicitly');
    if (!['pending', 'active'].includes(workflow.state)) throw new Error('requirements/workflow composition belongs before execution starts');
    const selectedPlan = recomposePlan(workflow, args.strategy);
    const result = recordPlanning(context, requirementsOf(args), selectedPlan, args.strategy, args.evidence);
    saveWorkflow(context);
    process.stdout.write(JSON.stringify({
      state: workflow.state,
      workflowId: workflow.workflowId,
      requirements: result.set.requirements.map(item => ({ id: item.id, summary: item.summary })),
      workflowSelection: result.set.workflowSelection,
      selectedStrategy: result.selectedPlan.strategy,
      blocked: result.blocked,
    }) + '\n');
    return;
  }

  if (args.command === 'start') {
    if (!workflow.workflowId || !workflow.workflowPlan) throw new Error('legacy workflow lacks a correlated plan; cannot start it implicitly');
    if (workflow.state === 'running') throw new Error('workflow already running; record a blocker before replanning');
    const plan = workflow.pendingPlan || workflow.workflowPlan;
    const unresolvedPlanning = planningUnresolved(context, plan);
    if (unresolvedPlanning.length) throw new Error('resolve requirement decomposition/workflow selection first: ' + unresolvedPlanning.join(', '));

    if (!isTeamWorkflow(plan.strategy)) {
      activatePlan(workflow, plan);
      workflow.revision++;
      workflow.state = 'running';
      workflow.escapes = [];
      delete workflow.pendingPlan;
      delete workflow.blockReason;
      const obligations = materializeExecutionObligations(context, plan);
      saveWorkflow(context);
      const activeStep = activeStepSnapshot(obligations, context.root);
      process.stdout.write(JSON.stringify({
        state: workflow.state,
        workflowId: workflow.workflowId,
        revision: workflow.revision,
        obligations: obligations ? obligations.obligations.map(item => ({ id: item.id, status: item.status })) : [],
        activeStep,
        activeStepCommands: activeStepCommandHints(sessionId, activeStep),
      }) + '\n');
      return;
    }

    const stagesFile = path.join(context.sessionDir, 'workflow-stages.json');
    const stages = readJson(args.stagesFile || stagesFile);
    stageSpecResult = stageSpec().validateStageSpec(stages, {
      ...workflow,
      workflowPlan: plan,
      suggestedSkills: workflow.suggestedSkills,
    });
    if (!stageSpecResult.ok) {
      const artifact = selectedArtifact();
      const coreDir = artifact.layout === 'source' ? 'skills/workflow/harness-everything' : 'skills/harness-everything';
      const example = `[{"stageId":"stage-1","goal":"implement the change","task":"make the requested change","agent":"worker","dependsOn":[],"writeSet":[],"checkCommand":"node ${coreDir}/scripts/project-verify.js --json","passCondition":"exit 0"}]`;
      throw new Error(`invalid workflow-stages.json: ${stageSpecResult.errors.map(error => error.message).join('; ')}. Minimal valid stage example: ${example}`);
    }
    const run = consumer().prepareRun({
      routerContract: { workflowPlan: plan }, stages: stageSpecResult.stages, workspaceRoot: context.root,
      sessionId, workflowId: workflow.workflowId,
    });
    if (args.stagesFile) {
      const next = `${stagesFile}.${process.pid}.tmp`; // renamed, so a failed write keeps the old list
      fs.writeFileSync(next, JSON.stringify(stages, null, 2) + '\n');
      fs.renameSync(next, stagesFile);
    }
    activatePlan(workflow, plan);
    workflow.runId = run.runId;
    workflow.revision++;
    workflow.state = 'running';
    workflow.escapes = [];
    delete workflow.pendingPlan;
    delete workflow.blockReason;
  } else if (args.command === 'stage-binding') {
    const result = stageBindingDisposition(context, args);
    saveWorkflow(context);
    process.stdout.write(JSON.stringify({ state: workflow.state, workflowId: workflow.workflowId, runId: workflow.runId, ...result }) + '\n');
    return;
  } else if (args.command === 'obligation') {
    if (isTeamWorkflow(workflow.strategy)) throw new Error('Team workflows use correlated stage contracts, not generic execution obligations');
    if (workflow.state !== 'running') throw new Error('start the selected workflow before recording execution obligation dispositions');
    const obligation = updateObligation(context, args.obligationId, args.disposition, {
      evidence: args.evidence,
      reasonCode: args.reasonCode,
      scope: args.scope,
    });
    process.stdout.write(JSON.stringify({
      state: workflow.state,
      workflowId: workflow.workflowId,
      obligation: {
        id: obligation.id,
        status: obligation.status,
        reasonCode: obligation.reasonCode,
        evidence: obligation.evidence,
      },
    }) + '\n');
    return;
  } else if (args.command === 'binding') {
    if (isTeamWorkflow(workflow.strategy)) throw new Error('Team workflows use correlated stage contracts, not generic step bindings');
    if (workflow.state !== 'running') throw new Error('start the selected workflow before resolving step bindings');
    const result = updateBinding(context, args.stepId, args.bindingId, args.disposition, {
      evidence: args.evidence,
      reasonCode: args.reasonCode,
    });
    process.stdout.write(JSON.stringify({
      state: workflow.state,
      workflowId: workflow.workflowId,
      binding: {
        id: result.binding.id,
        status: result.binding.status,
        availability: result.binding.availability,
        resolvedPath: result.binding.resolvedPath || null,
        evidence: result.binding.evidence,
      },
      activeStep: result.activeStep,
      activeStepCommands: activeStepCommandHints(sessionId, result.activeStep),
    }) + '\n');
    return;
  } else if (args.command === 'step') {
    if (isTeamWorkflow(workflow.strategy)) throw new Error('Team workflows use correlated stage contracts, not generic step dispositions');
    if (workflow.state !== 'running') throw new Error('start the selected workflow before recording step dispositions');
    const result = updateStep(context, args.stepId, args.disposition, {
      evidence: args.evidence,
      reasonCode: args.reasonCode,
    });
    process.stdout.write(JSON.stringify({
      state: workflow.state,
      workflowId: workflow.workflowId,
      step: {
        id: result.step.id,
        status: result.step.status,
        evidence: result.step.evidence,
      },
      activeStep: result.activeStep,
      activeStepCommands: activeStepCommandHints(sessionId, result.activeStep),
    }) + '\n');
    return;
  } else if (args.command === 'revision') {
    console.error('[Workflow Reminder] Revision requested; no hard revision budget is enforced.');
  } else if (args.command === 'escape') {
    if (!workflowObligations().ALLOWED_ESCAPE_REASONS.has(args.reasonCode)) throw new Error('generic simple/routine/already-clear reasons are intentionally rejected');
    if (!args.scope?.trim()) throw new Error('--scope is required');
    if (!args.evidence?.trim()) throw new Error('--evidence is required');
    const match = matchingRun(context);
    if (!match || !match.run.stageIds.includes(args.stageId)) throw new Error('--stage-id must name a stage in the correlated active run');
    const contract = readJson(path.join(match.runRoot, 'contracts', args.stageId + '.json'));
    if (isReviewer(contract?.agent)) throw new Error('independent verification cannot be escaped; record BLOCKED when unavailable');
    const disposition = {
      status: 'escaped', stageId: args.stageId, runId: match.run.runId,
      reasonCode: args.reasonCode, uncoveredScope: args.scope.trim(), evidence: args.evidence.trim(), recordedAt: new Date().toISOString(),
    };
    workflow.escapes = [...(workflow.escapes || []).filter(item => item.stageId !== args.stageId), disposition];
    atomicWriteJson(path.join(match.runRoot, 'escapes', args.stageId + '.json'), disposition);
  } else if (args.command === 'block') {
    if (!args.evidence?.trim()) throw new Error('--evidence is required');
    workflow.state = 'blocked';
    workflow.blockReason = args.evidence.trim();
  } else throw new Error(usage());

  saveWorkflow(context);
  const match = matchingRun(context);
  process.stdout.write(JSON.stringify({
    state: workflow.state, workflowId: workflow.workflowId, runId: workflow.runId,
    revision: workflow.revision, escapes: workflow.escapes,
    ...(stageSpecResult ? { unavailable: stageSpecResult.unavailable, derived: stageSpecResult.derived } : {}),
    activeStages: match && isTeamWorkflow(workflow.strategy) ? consumer().activeStageBindings(match.runRoot, workflow.escapes) : undefined,
  }) + '\n');
}

try { main(); } catch (error) { console.error('[Workflow Disposition] ' + error.message); process.exitCode = 2; }

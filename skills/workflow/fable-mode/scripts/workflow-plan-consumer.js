#!/usr/bin/env node
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { resolveSkillRoot } = require('./lib/skill-root');
const { currentPlan } = require('./lib/stored-names');

const STAGE_CONTRACT_VERSION = 2;
const FABLE_STRATEGIES = new Set([
  'fable-staged',
  'fable-parallel',
  'fable-multi-agent-workspace',
]);

function sharedStageSpec() {
  const location = resolveSkillRoot(__filename);
  if (location.kind === 'source' || location.kind === 'flat') {
    const family = location.kind === 'source' ? [location.family] : [];
    const file = path.join(location.root, 'skills', ...family, 'harness-everything/scripts/stage-spec.js');
    if (fs.existsSync(file)) return require(file);
  }
  throw new Error('shared stage-spec validator is unavailable');
}

function canonicalPath(value) {
  const resolved = path.resolve(value || process.cwd());
  try { return fs.realpathSync(resolved); } catch (_) { return resolved; }
}

function getStateHome() {
  return process.env.HARNESS_STATE_HOME || path.join(os.homedir(), '.agents', 'harness-everything');
}

// Keep this algorithm identical to scripts/lib/workspace.js. This skill ships
// standalone, so it cannot depend on the source repository being present.
function getWorkspaceKey(root) {
  const real = canonicalPath(root);
  const slug = path.basename(real).toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'workspace';
  const hashInput = process.platform === 'win32' ? real.toLowerCase() : real;
  const hash = crypto.createHash('sha1').update(hashInput).digest('hex').slice(0, 12);
  return `${slug}-${hash}`;
}

function getWorkspaceStateRoot(root) {
  return path.join(getStateHome(), 'workspaces', getWorkspaceKey(root), 'state');
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== 'object') return value;
  return Object.keys(value).sort().reduce((acc, key) => {
    acc[key] = stableValue(value[key]);
    return acc;
  }, {});
}

function derivePlanId(routerContract) {
  const canonical = JSON.stringify(stableValue(routerContract));
  return `plan-${crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 16)}`;
}

function sanitizeId(value, label) {
  const text = String(value || '').trim();
  if (!text) throw new Error(`${label} is required`);
  if (!/^[A-Za-z0-9._-]+$/.test(text)) throw new Error(`${label} contains unsupported characters: ${text}`);
  return text.slice(0, 128);
}

function normalizeWritePath(value) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('writeSet entries must be non-empty strings');
  let normalized = value.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  normalized = normalized.replace(/\/+$/g, '');
  if (!normalized || normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) {
    throw new Error(`writeSet paths must be repository-relative: ${value}`);
  }
  const parts = normalized.split('/');
  if (parts.some(part => !part || part === '.' || part === '..')) {
    throw new Error(`writeSet path escapes or ambiguously names repository scope: ${value}`);
  }
  if (/[*?\[\]]/.test(normalized)) {
    throw new Error(`writeSet uses unsupported glob syntax; declare concrete path scopes: ${value}`);
  }
  return normalized;
}

// The resolver ships with the hook runtime. A Skills-only install has no hook
// runtime, so declared paths stay `unverified` instead of claiming availability.
function bindingResolver() {
  const location = resolveSkillRoot(__filename);
  if (location.kind !== 'source' && location.kind !== 'flat') return null;
  const file = path.join(location.root, 'hooks/scripts/lib/binding-resolver.js');
  if (fs.existsSync(file)) return require(file);
  return null;
}

function resolveStageBindingAvailability(bindings, workspaceRoot) {
  const resolver = bindingResolver();
  for (const binding of bindings) {
    const resolution = resolver
      ? resolver.resolveBinding(binding, workspaceRoot)
      : { availability: binding.path ? 'unverified' : 'unknown', file: null };
    binding.availability = resolution.availability;
    binding.resolvedPath = resolution.file;
  }
}

function normalizeBindings(values, label, required) {
  if (values === undefined) return [];
  if (!Array.isArray(values)) throw new Error(`${label} must be an array`);
  const seen = new Set();
  return values.map(raw => {
    const value = typeof raw === 'string' ? { id: raw } : raw;
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} entries must be ids or objects`);
    const id = sanitizeId(value.id, `${label}.id`);
    if (seen.has(id)) throw new Error(`${label} contains duplicate binding: ${id}`);
    seen.add(id);
    const bindingPath = value.path === undefined || value.path === null || value.path === ''
      ? null
      : normalizeWritePath(value.path);
    const source = value.source === undefined ? null : value.source;
    if (source !== null && source !== 'bundled') throw new Error(`${label} has unsupported source: ${source}`);
    if (source === 'bundled' && bindingPath && bindingPath !== `${id}/SKILL.md`) {
      throw new Error(`${label} bundled binding ${id} must use its registered path ${id}/SKILL.md`);
    }
    const resolvedPath = source === 'bundled' ? (bindingPath || `${id}/SKILL.md`) : bindingPath;
    return {
      id,
      ...(source ? { source } : {}),
      required,
      path: resolvedPath,
      status: 'pending',
      availability: resolvedPath ? 'unverified' : 'unknown',
      resolvedPath: null,
      evidence: null,
      reasonCode: null,
      updatedAt: null,
    };
  });
}

function activeStageBindings(runRoot, escapes = []) {
  const run = readJson(path.join(runRoot, 'run.json'));
  if (!run || !Array.isArray(run.stageIds)) return [];
  const resolver = bindingResolver();
  const currentBindings = stage => [...(stage.requiredBindings || []), ...(stage.optionalBindings || [])].map(binding => {
    if (binding.status !== 'loaded') return binding;
    if (!resolver) return { ...binding, status: 'pending', availability: 'unverified', resolvedPath: null };
    if (resolver.isBindingCurrent(binding, run.workspaceRoot)) return binding;
    const current = resolver.resolveBinding(binding, run.workspaceRoot);
    return { ...binding, status: 'pending', availability: current.availability, resolvedPath: null };
  });
  const contractsDir = path.join(runRoot, 'contracts');
  const stages = new Map();
  for (const stageId of run.stageIds) {
    const stage = readJson(path.join(contractsDir, `${stageId}.json`));
    if (stage && stage.runId === run.runId && stage.stageId === stageId) stages.set(stageId, stage);
  }
  const escapedIds = new Set((escapes || []).filter(item => item?.runId === run.runId && item?.evidence && item?.uncoveredScope &&
    ['workflow-uncovered-scope', 'host-capability-unavailable'].includes(item.reasonCode))
    .map(item => item.stageId));
  const stagePassed = stage => {
    if (!stage || stage.status !== 'pass') return false;
    const bindings = currentBindings(stage);
    return bindings.filter(binding => binding.required !== false).every(binding => binding.status === 'loaded') &&
      bindings.filter(binding => binding.required === false).every(binding => ['loaded', 'not-needed'].includes(binding.status));
  };
  const bindingsResolved = stage => currentBindings(stage).every(binding => binding.required !== false
    ? binding.status === 'loaded'
    : ['loaded', 'not-needed'].includes(binding.status));
  return run.stageIds
    .map(stageId => stages.get(stageId))
    .filter(stage => stage && !escapedIds.has(stage.stageId) &&
      (['planned', 'running', 'fail', 'binding-unresolved'].includes(stage.status) ||
        (stage.status === 'pass' && !bindingsResolved(stage))) &&
      (stage.dependsOn || []).every(id => stagePassed(stages.get(id)) || escapedIds.has(id)))
    .map(stage => ({
      stageId: stage.stageId,
      goal: stage.goal,
      status: stage.status === 'pass' && !bindingsResolved(stage) ? 'binding-unresolved' : stage.status,
      requiredBindings: currentBindings(stage).filter(binding => binding.required !== false).map(binding => ({
        id: binding.id, ...(binding.source ? { source: binding.source } : {}), status: binding.status, availability: binding.availability, path: binding.path, resolvedPath: binding.resolvedPath || null,
      })),
      optionalBindings: currentBindings(stage).filter(binding => binding.required === false).map(binding => ({
        id: binding.id, ...(binding.source ? { source: binding.source } : {}), status: binding.status, availability: binding.availability, path: binding.path, resolvedPath: binding.resolvedPath || null,
      })),
    }));
}

function readJson(filePath) {
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch (_) { return null; }
}

function normalizeStage(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('stage must be an object');
  const stageId = sanitizeId(raw.stageId, 'stageId');
  if (!Array.isArray(raw.dependsOn)) throw new Error(`${stageId}: dependsOn must be an array (use [] for a root stage)`);
  if (!Array.isArray(raw.writeSet)) throw new Error(`${stageId}: writeSet must be an array (use [] for read-only)`);

  const dependsOn = [...new Set(raw.dependsOn.map(value => sanitizeId(value, `${stageId}.dependsOn`)))];
  const writeSet = [...new Set(raw.writeSet.map(normalizeWritePath))].sort();
  const requiredBindings = normalizeBindings(raw.requiredBindings, `${stageId}.requiredBindings`, true);
  const optionalBindings = normalizeBindings(raw.optionalBindings, `${stageId}.optionalBindings`, false);
  const bindingIds = new Set(requiredBindings.map(binding => binding.id));
  for (const binding of optionalBindings) {
    if (bindingIds.has(binding.id)) throw new Error(`${stageId}: binding cannot be both required and optional: ${binding.id}`);
  }

  return {
    stageId,
    goal: typeof raw.goal === 'string' && raw.goal.trim() ? raw.goal.trim() : null,
    agent: typeof raw.agent === 'string' && raw.agent.trim() ? raw.agent.trim() : null,
    task: typeof raw.task === 'string' && raw.task.trim() ? raw.task.trim() : null,
    inputs: Array.isArray(raw.inputs) ? raw.inputs : [],
    expectedOutputs: Array.isArray(raw.expectedOutputs) ? raw.expectedOutputs : [],
    outputPath: raw.outputPath === undefined ? null : raw.outputPath,
    dependsOn,
    writeSet,
    requiredBindings,
    optionalBindings,
    checkCommand: typeof raw.checkCommand === 'string' && raw.checkCommand.trim() ? raw.checkCommand.trim() : null,
    passCondition: typeof raw.passCondition === 'string' && raw.passCondition.trim() ? raw.passCondition.trim() : null,
    failureReturn: typeof raw.failureReturn === 'string' && raw.failureReturn.trim()
      ? raw.failureReturn.trim()
      : 'failure summary + evidence + missing prerequisite',
  };
}

function validateStageGraph(stages, ctx = {}) {
  const result = sharedStageSpec().validateStageSpec(stages, ctx);
  if (!result.ok) throw new Error(JSON.stringify({ ok: result.ok, errors: result.errors, unavailable: result.unavailable, derived: result.derived }));
  return result.stages.map(normalizeStage);
}

function pathScopesOverlap(left, right) {
  const a = normalizeWritePath(left);
  const b = normalizeWritePath(right);
  return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
}

function validateParallelBatch(stages) {
  for (let i = 0; i < stages.length; i++) {
    for (let j = i + 1; j < stages.length; j++) {
      for (const left of stages[i].writeSet) {
        for (const right of stages[j].writeSet) {
          if (pathScopesOverlap(left, right)) {
            throw new Error(`parallel write-set overlap: ${stages[i].stageId}:${left} conflicts with ${stages[j].stageId}:${right}`);
          }
        }
      }
    }
  }
}

function dependencyBatches(stages, validateWrites, maxBatchSize = Infinity) {
  const byId = new Map(stages.map(stage => [stage.stageId, stage]));
  const remaining = new Set(byId.keys());
  const completed = new Set();
  const batches = [];
  const boundedSize = Number.isInteger(maxBatchSize) && maxBatchSize > 0 ? maxBatchSize : Infinity;

  while (remaining.size > 0) {
    const ready = [...remaining]
      .filter(stageId => byId.get(stageId).dependsOn.every(dep => completed.has(dep)))
      .sort();
    if (ready.length === 0) throw new Error('unresolved or cyclic dependency graph');
    const readyStages = ready.map(stageId => byId.get(stageId));
    if (validateWrites) validateParallelBatch(readyStages);
    for (let offset = 0; offset < readyStages.length; offset += boundedSize) {
      batches.push(readyStages.slice(offset, offset + boundedSize).map(stage => stage.stageId));
    }
    for (const stageId of ready) {
      remaining.delete(stageId);
      completed.add(stageId);
    }
  }
  return batches;
}

function topologicalBatches(stages, _maxWorkers) {
  // maxWorkers is an advisory planning hint, not a runtime concurrency lock (#190).
  return dependencyBatches(stages, true);
}

function sequentialBatches(stages) {
  return dependencyBatches(stages, false).flat().map(stageId => [stageId]);
}

function validateRouterPlan(routerContract) {
  if (!routerContract || typeof routerContract !== 'object' || Array.isArray(routerContract)) {
    throw new Error('router contract must be an object');
  }
  const plan = currentPlan(routerContract.workflowPlan);
  if (!plan || typeof plan !== 'object') throw new Error('router contract is missing workflowPlan');
  if (plan.strategySelection !== 'selected') throw new Error(`workflow strategy is not selected: ${plan.strategySelection}`);
  if (!FABLE_STRATEGIES.has(plan.strategy)) throw new Error(`workflow strategy is not a Fable consumer topology: ${plan.strategy}`);
  if (plan.fallback && plan.fallback.disposition === 'blocked') {
    console.error(`[Fable Reminder] plan reports blocked/degraded capability: ${(plan.fallback.reasonCodes || []).join(', ') || 'unspecified reason'}`);
  }
  if (plan.strategy === 'fable-parallel' && (!plan.parallelism || plan.parallelism.allowed !== true)) {
    throw new Error('fable-parallel requires workflowPlan.parallelism.allowed=true');
  }
  return plan;
}

function atomicWriteJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(tempPath, filePath);
}

function prepareRun({ routerContract, stages, workspaceRoot, runId, sessionId = null, workflowId = null }) {
  const plan = validateRouterPlan(routerContract);
  const normalizedStages = validateStageGraph(stages || [], { strategy: plan.strategy, parallelism: plan.parallelism });
  if (normalizedStages.length === 0) throw new Error('at least one stage contract is required');

  const planId = derivePlanId(routerContract);
  const resolvedRunId = sanitizeId(runId || `run-${crypto.randomUUID()}`, 'runId');
  const root = canonicalPath(workspaceRoot || process.cwd());
  const stateRoot = getWorkspaceStateRoot(root);
  const runRoot = path.join(stateRoot, 'fable-runs', resolvedRunId);
  if (fs.existsSync(runRoot)) throw new Error(`runId already exists in this workspace: ${resolvedRunId}`);

  const batches = plan.strategy === 'fable-parallel'
    ? topologicalBatches(normalizedStages, plan.limits && plan.limits.maxWorkers)
    : sequentialBatches(normalizedStages);

  const createdAt = new Date().toISOString();
  const contractsDir = path.join(runRoot, 'contracts');
  const evidenceDir = path.join(runRoot, 'evidence');
  fs.mkdirSync(contractsDir, { recursive: true });
  fs.mkdirSync(evidenceDir, { recursive: true });

  for (const stage of normalizedStages) {
    resolveStageBindingAvailability([...stage.requiredBindings, ...stage.optionalBindings], root);
    atomicWriteJson(path.join(contractsDir, `${stage.stageId}.json`), {
      schemaVersion: STAGE_CONTRACT_VERSION,
      planId,
      runId: resolvedRunId,
      sessionId: sessionId || null,
      workflowId,
      workspaceRoot: root,
      ...stage,
      workerId: null,
      status: 'planned',
      verificationEvidence: null,
      createdAt,
      updatedAt: createdAt,
    });
  }

  const runManifest = {
    schemaVersion: 1,
    planId,
    runId: resolvedRunId,
    sessionId: sessionId || null,
    workflowId,
    workspaceRoot: root,
    workspaceKey: getWorkspaceKey(root),
    strategy: plan.strategy,
    router: {
      routingStatus: plan.routingStatus,
      tier: plan.tier,
      reasonCodes: plan.reasonCodes || [],
    },
    execution: {
      batches,
      parallelism: plan.parallelism,
      verification: plan.verification,
      workspace: plan.workspace,
      memory: plan.memory,
      profileSelection: plan.profileSelection,
      limits: plan.limits,
    },
    stageIds: normalizedStages.map(stage => stage.stageId),
    createdAt,
  };
  atomicWriteJson(path.join(runRoot, 'run.json'), runManifest);
  return { ...runManifest, runRoot };
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--plan-file') args.planFile = argv[++i];
    else if (token === '--stages-file') args.stagesFile = argv[++i];
    else if (token === '--root') args.root = argv[++i];
    else if (token === '--run-id') args.runId = argv[++i];
    else if (token === '--session-id') args.sessionId = argv[++i];
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error(`unknown argument: ${token}`);
  }
  return args;
}

function usage() {
  return 'Usage: node fable-mode/scripts/workflow-plan-consumer.js --plan-file <router-contract.json> --stages-file <stages.json> [--root <workspace>] [--run-id <id>] [--session-id <id>]';
}

if (require.main === module) {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
      console.log(usage());
      process.exit(0);
    }
    if (!args.planFile || !args.stagesFile) throw new Error(usage());
    const routerContract = JSON.parse(fs.readFileSync(path.resolve(args.planFile), 'utf8'));
    const stagesPayload = JSON.parse(fs.readFileSync(path.resolve(args.stagesFile), 'utf8'));
    const stages = Array.isArray(stagesPayload) ? stagesPayload : stagesPayload.stages;
    const manifest = prepareRun({
      routerContract,
      stages,
      workspaceRoot: args.root || process.cwd(),
      runId: args.runId,
      sessionId: args.sessionId || null,
    });
    process.stdout.write(`${JSON.stringify({ ...manifest, activeStages: activeStageBindings(manifest.runRoot) })}\n`);
  } catch (err) {
    console.error(`[FABLE PLAN CONSUMER] ${err.message}`);
    process.exit(2);
  }
}

module.exports = {
  STAGE_CONTRACT_VERSION,
  activeStageBindings,
  derivePlanId,
  getWorkspaceKey,
  getWorkspaceStateRoot,
  normalizeStage,
  normalizeWritePath,
  pathScopesOverlap,
  prepareRun,
  sequentialBatches,
  topologicalBatches,
  validateParallelBatch,
  validateRouterPlan,
  validateStageGraph,
};

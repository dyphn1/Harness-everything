#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { resolveSkillRoot } = require('./lib/skill-root');

const REQUIRED_FIELDS = ['goal', 'task', 'passCondition', 'agent', 'checkCommand'];
const ID_PATTERN = /^[A-Za-z0-9._-]+$/;

function unavailableItem(stageId, field) {
  return { stageId: stageId || null, field };
}

function deriveCheckCommand(ctx) {
  const verifyGate = path.join(__dirname, 'verify-gate.js');
  if (!fs.existsSync(verifyGate)) return null;
  return `node "${verifyGate}" --json`;
}

function deriveStageDefaults(stages, ctx = {}) {
  const unavailable = [];
  const derived = [];
  const result = Array.isArray(stages) ? stages.map(stage => ({ ...stage })) : stages;
  const plan = ctx.workflowPlan || ctx;
  const verification = plan.verification || ctx.verification || {};
  const strategy = plan.strategy ?? ctx.strategy;
  const parallelism = plan.parallelism ?? ctx.parallelism;
  const independent = verification.independent ?? ctx.verification?.independent;
  const suggestedSkills = ctx.suggestedSkills ?? plan.suggestedSkills;

  for (const [field, value, key] of [
    ['strategy', strategy, 'strategy'],
    ['parallelism', parallelism, 'parallelism'],
    ['verification.independent', independent, 'verification.independent'],
    ['suggestedSkills', suggestedSkills, 'suggestedSkills'],
  ]) {
    if (value === undefined || value === null || (field === 'suggestedSkills' && (!Array.isArray(value) || value.length === 0))) {
      unavailable.push(unavailableItem(null, field));
    } else derived.push({ stageId: null, field, source: 'workflow-run.json', key });
  }
  if (!Array.isArray(result)) return { stages: result, unavailable, derived };

  // Keep derivation providers internal until #590 defines their manifest registration contract.
  const providers = [
    { field: 'stageId', source: 'stage-spec.js', key: 'ordinal', derive: (_stage, _ctx, index) => `stage-${index + 1}` },
    { field: 'dependsOn', source: 'stage-spec.js', key: 'previous-stage', derive: (_stage, _ctx, index) => index === 0 ? [] : [result[index - 1].stageId] },
    { field: 'checkCommand', source: 'verify-gate.js', key: '--json', derive: (_stage, context) => deriveCheckCommand(context) },
    { field: 'optionalBindings', source: 'workflow-run.json', key: 'suggestedSkills', derive: (_stage, context) => {
      const skills = context.suggestedSkills ?? context.workflowPlan?.suggestedSkills;
      return Array.isArray(skills) && skills.length ? skills.map(skill => typeof skill === 'string' ? skill : skill.id).filter(Boolean) : null;
    } },
  ];

  result.forEach((stage, index) => {
    if (!stage || typeof stage !== 'object' || Array.isArray(stage)) return;
    for (const provider of providers) {
      const current = stage[provider.field];
      if (current !== undefined && current !== null && !(typeof current === 'string' && !current.trim())) continue;
      const value = provider.derive(stage, ctx, index);
      if (value === undefined || value === null) continue;
      stage[provider.field] = value;
      derived.push({ stageId: stage.stageId || `stage-${index + 1}`, field: provider.field, source: provider.source, key: provider.key });
    }
    for (const field of REQUIRED_FIELDS) {
      if (typeof stage[field] !== 'string' || !stage[field].trim()) unavailable.push(unavailableItem(stage.stageId || `stage-${index + 1}`, field));
    }
  });

  if (independent === true && !result.some(stage => stage && stage.agent === 'fable-verifier')) {
    const stageId = `stage-${result.length + 1}`;
    result.push({
      stageId,
      agent: 'fable-verifier',
      checkCommand: deriveCheckCommand(ctx),
      writeSet: [],
      dependsOn: result.map(stage => stage && stage.stageId).filter(Boolean),
    });
    derived.push({ stageId, field: 'stageId', source: 'stage-spec.js', key: 'ordinal' });
    for (const field of ['agent', 'writeSet', 'dependsOn']) {
      derived.push({ stageId, field, source: 'workflow-run.json', key: 'verification.independent' });
    }
    if (result[result.length - 1].checkCommand) derived.push({ stageId, field: 'checkCommand', source: 'verify-gate.js', key: '--json' });
    for (const field of REQUIRED_FIELDS) {
      const stage = result[result.length - 1];
      if (typeof stage[field] !== 'string' || !stage[field].trim()) unavailable.push(unavailableItem(stageId, field));
    }
  }

  return { stages: result, unavailable, derived };
}

function validateStageSpec(stages, ctx = {}) {
  const defaults = deriveStageDefaults(stages, ctx);
  const errors = [];
  const input = defaults.stages;
  if (!Array.isArray(input)) {
    errors.push({ stageId: null, field: 'stages', message: 'stages must be an array' });
    return { ok: false, errors, unavailable: defaults.unavailable, derived: defaults.derived, stages: input };
  }
  if (!input.length) errors.push({ stageId: null, field: 'stages', message: 'stages must be a non-empty array' });

  const ids = new Map();
  const validatedWriteSets = new Map();
  input.forEach((stage, index) => {
    const fallbackId = `stage-${index + 1}`;
    if (!stage || typeof stage !== 'object' || Array.isArray(stage)) {
      errors.push({ stageId: fallbackId, field: 'stage', message: `${fallbackId}: stage must be an object` });
      return;
    }
    const stageId = typeof stage.stageId === 'string' && stage.stageId.trim() ? stage.stageId.trim() : fallbackId;
    stage.stageId = stageId;
    if (!ID_PATTERN.test(stageId)) errors.push({ stageId, field: 'stageId', message: `${stageId}: stageId contains unsupported characters` });
    if (ids.has(stageId)) errors.push({ stageId, field: 'stageId', message: `duplicate stageId: ${stageId}` });
    else ids.set(stageId, stage);
    const validWriteSet = [];
    if (!Array.isArray(stage.writeSet)) {
      errors.push({ stageId, field: 'writeSet', message: `${stageId}: writeSet must be an array` });
    } else {
      stage.writeSet.forEach((entry, entryIndex) => {
        if (typeof entry !== 'string' || !entry.trim()) {
          errors.push({ stageId, field: `writeSet[${entryIndex}]`, message: `${stageId}: writeSet entries must be non-empty relative paths` });
          return;
        }
        const normalized = entry.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/g, '');
        if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized) || normalized.split('/').some(part => !part || part === '.' || part === '..') || /[*?\[\]]/.test(normalized)) {
          errors.push({ stageId, field: `writeSet[${entryIndex}]`, message: `${stageId}: invalid writeSet path: ${entry}` });
        } else validWriteSet.push(normalized);
      });
    }
    validatedWriteSets.set(stage, validWriteSet);
    if (!Array.isArray(stage.dependsOn)) errors.push({ stageId, field: 'dependsOn', message: `${stageId}: dependsOn must be an array` });
    else stage.dependsOn.forEach((dependency, dependencyIndex) => {
      if (typeof dependency !== 'string' || !ID_PATTERN.test(dependency)) {
        errors.push({ stageId, field: `dependsOn[${dependencyIndex}]`, message: `${stageId}: invalid dependency: ${dependency}` });
      }
    });
    for (const field of ['requiredBindings', 'optionalBindings']) {
      const bindings = stage[field];
      if (bindings === undefined) continue;
      if (!Array.isArray(bindings)) {
        errors.push({ stageId, field, message: `${stageId}: ${field} must be an array` });
        continue;
      }
      const seen = new Set();
      bindings.forEach((binding, bindingIndex) => {
        const id = typeof binding === 'string' ? binding : binding && !Array.isArray(binding) ? binding.id : null;
        if (typeof id !== 'string' || !ID_PATTERN.test(id.trim())) {
          errors.push({ stageId, field: `${field}[${bindingIndex}]`, message: `${stageId}: invalid binding entry` });
        } else if (seen.has(id.trim())) {
          errors.push({ stageId, field: `${field}[${bindingIndex}]`, message: `${stageId}: duplicate binding: ${id.trim()}` });
        } else {
          seen.add(id.trim());
          const bindingPath = typeof binding === 'object' ? binding.path : null;
          if (bindingPath !== undefined && bindingPath !== null && bindingPath !== '') {
            const normalizedPath = typeof bindingPath === 'string' ? bindingPath.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/g, '') : '';
            if (!normalizedPath || normalizedPath.startsWith('/') || /^[A-Za-z]:/.test(normalizedPath) || normalizedPath.split('/').some(part => !part || part === '.' || part === '..') || /[*?\[\]]/.test(normalizedPath)) {
              errors.push({ stageId, field: `${field}[${bindingIndex}].path`, message: `${stageId}: invalid binding path (must be repository-relative and cannot escape): ${bindingPath}` });
            }
          }
        }
      });
    }
  });

  for (const stage of input) {
    if (!stage || typeof stage !== 'object' || Array.isArray(stage)) continue;
    const requiredIds = new Set((Array.isArray(stage.requiredBindings) ? stage.requiredBindings : [])
      .map(binding => typeof binding === 'string' ? binding : binding?.id).filter(Boolean));
    for (const binding of Array.isArray(stage.optionalBindings) ? stage.optionalBindings : []) {
      const id = typeof binding === 'string' ? binding : binding?.id;
      if (id && requiredIds.has(id)) errors.push({ stageId: stage.stageId, field: 'optionalBindings', message: `${stage.stageId}: binding cannot be both required and optional: ${id}` });
    }
  }

  for (const [stageId, stage] of ids) {
    for (const dependency of Array.isArray(stage.dependsOn) ? stage.dependsOn : []) {
      if (dependency === stageId) errors.push({ stageId, field: 'dependsOn', message: `${stageId}: stage cannot depend on itself` });
      else if (!ids.has(dependency)) errors.push({ stageId, field: 'dependsOn', message: `${stageId}: unresolved dependency ${dependency}` });
    }
  }

  const plan = ctx.workflowPlan || ctx;
  const verification = plan.verification || ctx.verification;
  if (verification?.independent === true) {
    const verifier = input.find(stage => stage && stage.agent === 'fable-verifier');
    if (verifier) {
      const expectedDependencies = [...ids.keys()].filter(id => id !== verifier.stageId);
      const verifierDependencies = Array.isArray(verifier.dependsOn) ? verifier.dependsOn : [];
      if (!Array.isArray(verifier.writeSet) || verifier.writeSet.length !== 0 || expectedDependencies.some(id => !verifierDependencies.includes(id))) {
        errors.push({ stageId: verifier.stageId || null, field: 'independentVerifier', message: 'independent verification requires a read-only fable-verifier stage depending on all other stages' });
      }
    }
  }

  const visiting = new Set();
  const visited = new Set();
  const cycleStages = new Set();
  function visit(stageId, trail = []) {
    if (visiting.has(stageId)) {
      for (const id of trail.slice(trail.indexOf(stageId))) cycleStages.add(id);
      cycleStages.add(stageId);
      return;
    }
    if (visited.has(stageId)) return;
    visiting.add(stageId);
    const stage = ids.get(stageId);
    for (const dependency of Array.isArray(stage?.dependsOn) ? stage.dependsOn : []) {
      if (ids.has(dependency)) visit(dependency, [...trail, stageId]);
    }
    visiting.delete(stageId);
    visited.add(stageId);
  }
  for (const stageId of ids.keys()) visit(stageId);
  for (const stageId of cycleStages) errors.push({ stageId, field: 'dependsOn', message: `${stageId}: cyclic stage dependency detected` });

  if (plan.strategy === 'fable-parallel' && plan.parallelism?.allowed !== false) {
    const level = new Map();
    function batchLevel(stageId) {
      if (level.has(stageId)) return level.get(stageId);
      const stage = ids.get(stageId);
      const deps = (Array.isArray(stage?.dependsOn) ? stage.dependsOn : []).filter(id => ids.has(id));
      const value = deps.length ? 1 + Math.max(...deps.map(batchLevel)) : 0;
      level.set(stageId, value);
      return value;
    }
    if (!cycleStages.size) for (const stageId of ids.keys()) batchLevel(stageId);
    for (let i = 0; i < input.length; i++) {
      for (let j = i + 1; j < input.length; j++) {
        const leftStage = input[i];
        const rightStage = input[j];
        if (!leftStage || !rightStage || level.get(leftStage.stageId) !== level.get(rightStage.stageId)) continue;
        for (const left of validatedWriteSets.get(leftStage) || []) for (const right of validatedWriteSets.get(rightStage) || []) {
          const a = left;
          const b = right;
          if (a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`)) {
            errors.push({ stageId: rightStage.stageId, field: 'writeSet', message: `parallel write-set overlap: ${leftStage.stageId}:${a} conflicts with ${rightStage.stageId}:${b}` });
          }
        }
      }
    }
  }
  return { ok: errors.length === 0, errors, unavailable: defaults.unavailable, derived: defaults.derived, stages: input };
}

function sessionContext(sessionId) {
  if (!sessionId) return {};
  const location = resolveSkillRoot(__filename);
  if (location.kind !== 'source' && location.kind !== 'flat') {
    throw new Error(`Workspace runtime unavailable from Core artifact root (${location.reason || location.kind})`);
  }
  const file = path.join(location.root, 'scripts', 'lib', 'workspace.js');
  if (!fs.existsSync(file)) throw new Error(`Workspace runtime unavailable from Core artifact root ${location.root}`);
  const workspace = require(file);
  const identity = workspace.resolveWorkspaceIdentity({ cwd: process.env.HARNESS_WORKSPACE_ROOT || process.cwd(), session_id: sessionId });
  const directory = String(identity.sessionId || sessionId).replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^\.+/, '').slice(0, 128) || 'default';
  const workflowFile = path.join(identity.stateDir, 'state', 'sessions', directory, 'workflow-run.json');
  if (fs.existsSync(workflowFile)) {
    try { return JSON.parse(fs.readFileSync(workflowFile, 'utf8')); } catch (_) { return {}; }
  }
  return {};
}

function cli(argv) {
  let stagesFile = null;
  let sessionId = null;
  for (let index = 0; index < argv.length; index++) {
    const flag = argv[index];
    if (!['--stages-file', '--session-id'].includes(flag) || !argv[index + 1] || argv[index + 1].startsWith('--')) {
      return { status: 2, output: { ok: false, errors: [{ message: `unknown or incomplete argument: ${flag}` }], unavailable: [], derived: [] } };
    }
    if (flag === '--stages-file') stagesFile = argv[++index];
    else sessionId = argv[++index];
  }
  if (!stagesFile) return { status: 2, output: { ok: false, errors: [{ message: '--stages-file <path> is required' }], unavailable: [], derived: [] } };
  let stages;
  try { stages = JSON.parse(fs.readFileSync(stagesFile, 'utf8')); }
  catch (error) {
    return { status: 2, output: { ok: false, errors: [{ message: `cannot read or parse stages file: ${error.message}` }], unavailable: [], derived: [] } };
  }
  const context = sessionContext(sessionId);
  const payload = Array.isArray(stages) ? stages : stages?.stages;
  const result = validateStageSpec(payload, context);
  if (!result.ok) result.example = '[{"stageId":"stage-1","goal":"implement the change","task":"make the requested change","agent":"worker","dependsOn":[],"writeSet":[],"checkCommand":"node harness-everything/scripts/verify-gate.js --json","passCondition":"exit 0"}]';
  return { status: result.ok ? 0 : 2, output: result };
}

if (require.main === module) {
  const result = cli(process.argv.slice(2));
  process.stdout.write(JSON.stringify(result.output) + '\n');
  process.exitCode = result.status;
}

module.exports = { deriveStageDefaults, validateStageSpec };

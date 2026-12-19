'use strict';

const fs = require('fs');
const path = require('path');
const { atomicWriteJson, readJson } = require('./fable-contracts');
const { resolveBinding, bindingIdentity, isBindingCurrent, PACKAGED_BINDING_PATHS: BINDING_PATHS, CORE_BINDING_OWNERS } = require('./binding-resolver');
const stepSignals = require('./step-signals');

const OBLIGATION_SCHEMA_VERSION = 1;
const OBLIGATION_FILE = 'workflow-obligations.json';
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const ALLOWED_ESCAPE_REASONS = new Set(['workflow-uncovered-scope', 'host-capability-unavailable']);
const CONDITIONAL_DISPOSITION_REQUIREMENTS = Object.freeze({
  obligation: Object.freeze({
    blocked: Object.freeze(['reasonCode']),
    escaped: Object.freeze(['reasonCode', 'scope']),
  }),
  step: Object.freeze({
    blocked: Object.freeze(['reasonCode']),
    skipped: Object.freeze(['skipReason']),
  }),
});
const STEP_TYPE_REGISTRY_FILE = path.join(__dirname, 'step-types.json');

function requiredDispositionOptions(command, disposition) {
  return CONDITIONAL_DISPOSITION_REQUIREMENTS[command]?.[disposition] || [];
}

function conditionalDispositionRequirements(command) {
  return Object.entries(CONDITIONAL_DISPOSITION_REQUIREMENTS[command] || {}).map(([disposition, options]) => ({
    disposition,
    flags: options.map(option => `--${option.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)}`),
  }));
}

function validateStepTypeRegistry(registry) {
  const errors = [];
  if (!Array.isArray(registry) || registry.length === 0) {
    throw new Error('invalid step-type registry: expected a non-empty array');
  }
  const idCounts = new Map();
  const bindingFields = ['requiredBindings', 'optionalBindings', 'forbiddenBindings'];
  for (const entry of registry) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push('entry must be an object');
      continue;
    }
    const id = typeof entry.id === 'string' ? entry.id : '';
    const validId = SAFE_ID.test(id) && id === id.trim();
    const label = validId ? `step type ${id}` : 'step type with invalid id';
    if (!validId) errors.push(`${label} must declare a stable id`);
    else idCounts.set(id, (idCounts.get(id) || 0) + 1);
    if (typeof entry.evidenceHint !== 'string' || !entry.evidenceHint.trim()) {
      errors.push(`${label} evidenceHint must be a non-empty string`);
    }
    const valuesByField = new Map();
    for (const field of bindingFields) {
      if (!Array.isArray(entry[field])) {
        errors.push(`${label} ${field} must be an array`);
        valuesByField.set(field, []);
        continue;
      }
      const values = [];
      for (const binding of entry[field]) {
        if (typeof binding !== 'string' || !SAFE_ID.test(binding) || binding !== binding.trim()) {
          errors.push(`${label} ${field} entries must be stable binding ids`);
          continue;
        }
        values.push(binding);
      }
      const unique = [...new Set(values)].sort();
      if (unique.length !== values.length) errors.push(`${label} ${field} contains duplicate binding ids`);
      valuesByField.set(field, unique);
    }
    for (const [left, right] of [
      ['requiredBindings', 'optionalBindings'],
      ['requiredBindings', 'forbiddenBindings'],
      ['optionalBindings', 'forbiddenBindings'],
    ]) {
      const rightValues = new Set(valuesByField.get(right) || []);
      for (const binding of valuesByField.get(left) || []) {
        if (rightValues.has(binding)) errors.push(`${label} has conflicting ${left} and ${right} default for ${binding}`);
      }
    }
  }
  for (const id of [...idCounts.keys()].sort()) {
    if (idCounts.get(id) > 1) errors.push(`duplicate step type id ${id}`);
  }
  if (errors.length) throw new Error('invalid step-type registry: ' + [...new Set(errors)].sort().join('; '));
  return registry.map(entry => ({
    id: entry.id,
    requiredBindings: [...entry.requiredBindings],
    optionalBindings: [...entry.optionalBindings],
    forbiddenBindings: [...entry.forbiddenBindings],
    evidenceHint: entry.evidenceHint.trim(),
  })).sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
}

const STEP_TYPE_REGISTRY_UNAVAILABLE = 'STEP_TYPE_REGISTRY_UNAVAILABLE';

function readStepTypeRegistry(registryFile = STEP_TYPE_REGISTRY_FILE) {
  const resolvedRegistryFile = path.resolve(registryFile);
  try {
    const parsed = JSON.parse(fs.readFileSync(resolvedRegistryFile, 'utf8'));
    return validateStepTypeRegistry(parsed);
  } catch (error) {
    const unavailable = new Error(
      `cannot load step-type registry ${resolvedRegistryFile}: ${error.message}. ` +
      `Repair action: reinstall or update the Harness plugin so this file is restored; in a Harness source checkout, restore it and run npm run plugin:sync.`,
    );
    unavailable.code = STEP_TYPE_REGISTRY_UNAVAILABLE;
    throw unavailable;
  }
}

// Loaded on first typed use only, so registry-independent planning and execution never read it.
let stepTypeRegistry = null;
function loadStepTypeRegistry() {
  if (!stepTypeRegistry) stepTypeRegistry = readStepTypeRegistry();
  return stepTypeRegistry;
}

function stepTypeIds() {
  return loadStepTypeRegistry().map(entry => entry.id).sort();
}

function stepTypeIndex() {
  return new Map(loadStepTypeRegistry().map(entry => [entry.id, entry]));
}

function obligationPath(sessionDir) {
  return path.join(sessionDir, OBLIGATION_FILE);
}

function needsPlanningContract(plan) {
  return Boolean(
    plan &&
    plan.strategySelection === 'selected' &&
    ['tier2', 'tier3'].includes(plan.tier) &&
    plan.strategy
  );
}

function needsGenericExecutionObligations(plan) {
  return needsPlanningContract(plan) && !String(plan.strategy).startsWith('fable-');
}

function suggestedBindings(plan, kind) {
  const skills = Array.isArray(plan?.suggestedSkills) ? plan.suggestedSkills : [];
  if (kind === 'verification') return skills.filter(skill => skill === 'verification-loop');
  if (kind === 'execution') return skills.filter(skill => skill !== 'verification-loop');
  return [];
}

function planningObligations() {
  return [
    {
      id: 'decompose',
      kind: 'planning',
      requirement: 'Decompose the user intent into explicit requirement fragments with acceptance evidence.',
      required: true,
      escapable: false,
      suggestedSkills: [],
    },
    {
      id: 'compose',
      kind: 'planning',
      requirement: 'Evaluate the requirement fragments and confirm the smallest sufficient workflow before execution.',
      required: true,
      escapable: false,
      suggestedSkills: [],
    },
  ];
}

function executionObligations(plan, stepBindingsEnabled = false) {
  return [
    {
      id: 'execute',
      kind: 'execution',
      requirement: 'Resolve the planned requirement fragments using adaptive Skill/direct-action bindings.',
      required: true,
      escapable: true,
      suggestedSkills: stepBindingsEnabled ? [] : suggestedBindings(plan, 'execution'),
    },
    {
      id: 'verify',
      kind: 'verification',
      requirement: 'Produce objective verification evidence appropriate to the completed requirements before claiming completion.',
      required: true,
      escapable: false,
      suggestedSkills: stepBindingsEnabled ? [] : suggestedBindings(plan, 'verification'),
    },
  ];
}

function newObligation(item) {
  return {
    ...item,
    status: 'pending',
    evidence: null,
    reasonCode: null,
    scope: null,
    updatedAt: null,
  };
}

function initializePlanningContract(context, plan) {
  if (!needsPlanningContract(plan)) return null;
  const existing = readJson(obligationPath(context.sessionDir));
  if (existing && validateObligationSet(context, existing, plan) === null) return existing;
  const now = new Date().toISOString();
  const set = {
    schemaVersion: OBLIGATION_SCHEMA_VERSION,
    workflowId: context.workflow.workflowId,
    sessionId: context.sessionId,
    tier: plan.tier,
    candidateStrategy: plan.strategy,
    revision: context.workflow.revision,
    phase: 'planning',
    createdAt: now,
    requirements: [],
    workflowSelection: {
      candidateStrategy: plan.strategy,
      confirmedStrategy: null,
      evidence: null,
      confirmedAt: null,
    },
    obligations: planningObligations().map(newObligation),
  };
  atomicWriteJson(obligationPath(context.sessionDir), set);
  context.workflow.obligationContract = {
    schemaVersion: OBLIGATION_SCHEMA_VERSION,
    file: OBLIGATION_FILE,
    revision: set.revision,
  };
  return set;
}

function typedStepType(rawStepType) {
  const registered = stepTypeIndex();
  if (!registered.has(rawStepType)) {
    throw new Error(`unsupported requirement stepType: ${rawStepType}; registered step types: ${stepTypeIds().join(', ')}`);
  }
  return registered.get(rawStepType);
}

function parseRequirements(requirementsJson, workspaceRoot) {
  let parsed;
  try { parsed = JSON.parse(String(requirementsJson || '')); }
  catch (_) { throw new Error('--requirements-json must be valid JSON'); }
  if (!Array.isArray(parsed) || parsed.length < 1 || parsed.length > 32) {
    throw new Error('--requirements-json must contain 1..32 requirement fragments');
  }
  const ids = new Set();
  return parsed.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('requirement fragment must be an object');
    const id = String(item.id || '').trim();
    const summary = String(item.summary || '').trim();
    const acceptance = String(item.acceptance || '').trim();
    if (!SAFE_ID.test(id) || ids.has(id)) throw new Error('requirement ids must be unique stable ids');
    if (!summary || !acceptance) throw new Error('each requirement needs summary and acceptance');
    ids.add(id);
    const suggestedSkills = Array.isArray(item.suggestedSkills)
      ? [...new Set(item.suggestedSkills.filter(value => typeof value === 'string' && value.trim()).map(value => value.trim()))]
      : [];
    const rawStepType = item.stepType === undefined ? '' : String(item.stepType).trim();
    const stepType = rawStepType ? typedStepType(rawStepType) : null;
    for (const field of ['requiredBindings', 'optionalBindings']) {
      if (Object.prototype.hasOwnProperty.call(item, field) && !Array.isArray(item[field])) {
        throw new Error(`${id}.${field} must be an array`);
      }
    }
    const requirement = { id, order: index + 1, summary, acceptance, suggestedSkills };
    if (!rawStepType) return requirement;

    const requiredBindings = normalizeBindingDeclarations([
      ...(stepType.requiredBindings || []),
      ...(item.requiredBindings || []),
    ]);
    const requiredIds = new Set(requiredBindings.map(binding => binding.id));
    const authoredOptionalBindings = normalizeBindingDeclarations(item.optionalBindings || []);
    const explicitlyBoundIds = new Set([...requiredIds, ...authoredOptionalBindings.map(binding => binding.id)]);
    const declaredOptionalBindings = normalizeBindingDeclarations([
      ...(stepType.optionalBindings || []),
      ...authoredOptionalBindings,
      ...suggestedSkills.filter(id => !explicitlyBoundIds.has(id)),
    ]);
    rejectConflictingRequiredOptionalBindings(requiredBindings, declaredOptionalBindings);
    const optionalBindings = declaredOptionalBindings.filter(binding => !requiredIds.has(binding.id));
    const forbiddenBinding = [...requiredBindings, ...optionalBindings]
      .find(binding => stepType.forbiddenBindings.includes(binding.id));
    if (forbiddenBinding) throw new Error(`${rawStepType} steps cannot bind ${forbiddenBinding.id}`);
    requirement.stepType = rawStepType;
    requirement.status = 'pending';
    requirement.evidence = null;
    requirement.reasonCode = null;
    requirement.updatedAt = null;
    requirement.requiredBindings = requiredBindings.map(binding => newBinding(binding.id, true, binding.path, workspaceRoot, binding.source));
    requirement.optionalBindings = optionalBindings.map(binding => newBinding(binding.id, false, binding.path, workspaceRoot, binding.source));
    return requirement;
  });
}

function normalizeBindingPath(value) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('binding paths must be non-empty repository-relative strings');
  const normalized = value.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/g, '');
  const parts = normalized.split('/');
  if (!normalized || normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized) ||
      parts.some(part => !part || part === '.' || part === '..') || /[*?\[\]]/.test(normalized)) {
    throw new Error(`binding path must be a concrete repository-relative path: ${value}`);
  }
  return normalized;
}

function normalizeBindingDeclarations(values) {
  const result = [];
  const byId = new Map();
  for (const value of values || []) {
    const bindingId = typeof value === 'string' ? value.trim()
      : value && typeof value === 'object' && typeof value.id === 'string' ? value.id.trim() : '';
    if (!SAFE_ID.test(bindingId)) throw new Error('binding ids must be stable identifier strings');
    const bindingPath = value && typeof value === 'object' && value.path !== undefined && value.path !== null
      ? normalizeBindingPath(value.path)
      : null;
    const source = value && typeof value === 'object' && value.source !== undefined ? value.source : null;
    if (source !== null && source !== 'bundled') throw new Error(`binding ${bindingId} has unsupported source: ${source}`);
    if (source === 'bundled' && bindingPath && bindingPath !== `${bindingId}/SKILL.md`) {
      throw new Error(`bundled binding ${bindingId} must use its registered path ${bindingId}/SKILL.md`);
    }
    if (byId.has(bindingId)) {
      const existing = byId.get(bindingId);
      if (existing.source !== source) throw new Error(`binding ${bindingId} declares conflicting sources`);
      if (existing.path && bindingPath && existing.path !== bindingPath) throw new Error(`binding ${bindingId} declares conflicting paths`);
      if (!existing.path && bindingPath) existing.path = bindingPath;
      continue;
    }
    const declaration = { id: bindingId, path: bindingPath, source };
    byId.set(bindingId, declaration);
    result.push(declaration);
  }
  return result;
}

function effectiveBindingDeclaration(binding) {
  return {
    source: binding.source,
    path: binding.path || (binding.source === 'bundled'
      ? `${binding.id}/SKILL.md`
      : CORE_BINDING_OWNERS[binding.id] ? BINDING_PATHS[binding.id] : null),
  };
}

function rejectConflictingRequiredOptionalBindings(requiredBindings, optionalBindings) {
  const requiredById = new Map(requiredBindings.map(binding => [binding.id, binding]));
  for (const optional of optionalBindings) {
    const required = requiredById.get(optional.id);
    if (!required) continue;
    const requiredEffective = effectiveBindingDeclaration(required);
    const optionalEffective = effectiveBindingDeclaration(optional);
    if (requiredEffective.source !== optionalEffective.source || requiredEffective.path !== optionalEffective.path) {
      throw new Error(`binding ${optional.id} has conflicting required and optional declarations`);
    }
  }
}

function newBinding(id, required, declaredPath = null, workspaceRoot = null, source = null) {
  if (source === 'bundled' && CORE_BINDING_OWNERS[id]) throw new Error(`Core binding ${id} cannot use source bundled`);
  if (declaredPath && BINDING_PATHS[id] && declaredPath !== BINDING_PATHS[id]) {
    throw new Error(`binding ${id} must use its registered path ${BINDING_PATHS[id]}`);
  }
  const bindingPath = declaredPath || (source === 'bundled' ? `${id}/SKILL.md` : BINDING_PATHS[id] || null);
  const resolution = resolveBinding({ id, path: bindingPath, ...(source ? { source } : {}) }, workspaceRoot);
  return {
    id,
    ...(source ? { source } : {}),
    required,
    status: 'pending',
    path: bindingPath,
    availability: resolution.availability,
    resolvedPath: resolution.file,
    evidence: null,
    reasonCode: null,
    updatedAt: null,
  };
}

// A skipped step is resolved: the workflow moves on, and the skip stays visible as a signal.
const RESOLVED_STEP_STATES = new Set(['pass', 'skipped']);

function activeStepRecord(set) {
  if (!set?.stepBindingsEnabled) return null;
  return set.requirements.find(item => item.stepType && !RESOLVED_STEP_STATES.has(item.status)) || null;
}

function activeStepSnapshot(set, workspaceRoot) {
  const step = activeStepRecord(set);
  if (!step) return null;
  const visibleBinding = binding => {
    if (binding.status !== 'loaded') return {
      id: binding.id, ...(binding.source ? { source: binding.source } : {}), status: binding.status, availability: binding.availability,
      path: binding.path, resolvedPath: binding.resolvedPath || null,
    };
    const fresh = isBindingCurrent(binding, workspaceRoot);
    const current = fresh ? null : resolveBinding(binding, workspaceRoot);
    return {
      id: binding.id,
      ...(binding.source ? { source: binding.source } : {}),
      status: fresh ? binding.status : 'pending',
      availability: fresh ? binding.availability : current.availability,
      path: binding.path,
      resolvedPath: fresh ? binding.resolvedPath : null,
    };
  };
  return {
    id: step.id,
    order: step.order,
    stepType: step.stepType,
    summary: step.summary,
    completionCriteria: step.acceptance,
    status: step.status,
    requiredBindings: step.requiredBindings.map(visibleBinding),
    optionalBindings: step.optionalBindings.map(visibleBinding),
  };
}

function refreshLoadedBindings(set, workspaceRoot) {
  if (set.stepBindingsEnabled !== true) return false;
  let stale = false;
  for (const step of set.requirements) {
    for (const binding of [...step.requiredBindings, ...step.optionalBindings]) {
      if (binding.status !== 'loaded') continue;
      if (isBindingCurrent(binding, workspaceRoot)) continue;
      const current = resolveBinding(binding, workspaceRoot);
      binding.status = 'pending';
      binding.availability = current.availability;
      binding.resolvedPath = null;
      delete binding.identity;
      binding.evidence = null;
      binding.reasonCode = 'binding-stale';
      binding.updatedAt = new Date().toISOString();
      if (step.status === 'pass') {
        step.status = 'pending';
        step.evidence = null;
        step.reasonCode = 'binding-stale';
        step.updatedAt = binding.updatedAt;
      }
      stale = true;
    }
  }
  if (stale) {
    syncTypedAggregateObligations(set);
    if (set.phase === 'execution') set.activeStepId = activeStepRecord(set)?.id || null;
  }
  return stale;
}

function recordPlanning(context, requirementsJson, selectedPlan, requestedStrategy, evidence) {
  if (!needsPlanningContract(selectedPlan)) throw new Error('selected workflow does not require a planning contract');
  const loaded = loadObligationSet(context, selectedPlan);
  if (!loaded.set) throw new Error('workflow planning contract unavailable or invalid: ' + loaded.error);
  const requirements = parseRequirements(requirementsJson, context.root);
  const hasTypedSteps = requirements.some(item => item.stepType);
  if (hasTypedSteps && requirements.some(item => !item.stepType)) {
    throw new Error('all requirement fragments must declare stepType when step bindings are used');
  }
  const isFable = String(selectedPlan.strategy || '').startsWith('fable-');
  if (!isFable && !hasTypedSteps) {
    throw new Error(`selected single-agent workflows require ordered stepType values: ${stepTypeIds().join(', ')}`);
  }
  if (!isFable && !requirements.some(item => item.stepType === 'verification')) {
    throw new Error('step-bound workflows require an explicit verification step');
  }
  const requested = String(requestedStrategy || '').trim();
  const planningEvidence = String(evidence || '').trim();
  if (!requested) throw new Error('--strategy is required');
  if (!planningEvidence) throw new Error('--evidence is required');

  const now = new Date().toISOString();
  loaded.set.requirements = requirements;
  loaded.set.stepBindingsEnabled = hasTypedSteps && !isFable;
  loaded.set.activeStepId = null;
  const decompose = loaded.set.obligations.find(item => item.id === 'decompose');
  if (decompose) {
    decompose.status = 'pass';
    decompose.reasonCode = null;
    decompose.evidence = 'requirements:' + requirements.map(item => item.id).join(',');
    decompose.updatedAt = now;
  }

  const blocked = selectedPlan.fallback?.disposition === 'blocked';
  loaded.set.workflowSelection = {
    candidateStrategy: loaded.set.candidateStrategy,
    requestedStrategy: requested,
    confirmedStrategy: blocked ? null : selectedPlan.strategy,
    evidence: planningEvidence,
    confirmedAt: blocked ? null : now,
    disposition: blocked ? 'blocked' : 'confirmed',
    fallback: selectedPlan.fallback || null,
  };
  const compose = loaded.set.obligations.find(item => item.id === 'compose');
  if (compose) {
    compose.status = blocked ? 'blocked' : 'pass';
    compose.reasonCode = blocked ? 'workflow-selection-blocked' : null;
    compose.evidence = planningEvidence;
    compose.updatedAt = now;
  }

  if (blocked) {
    context.workflow.planningWarning = 'workflow-selection-blocked';
    delete context.workflow.pendingPlan;
  } else {
    loaded.set.phase = 'planned';
    delete context.workflow.planningWarning;
    if (selectedPlan.strategy !== context.workflow.workflowPlan.strategy ||
        JSON.stringify(selectedPlan) !== JSON.stringify(context.workflow.workflowPlan)) {
      context.workflow.pendingPlan = selectedPlan;
    } else {
      delete context.workflow.pendingPlan;
    }
  }

  atomicWriteJson(obligationPath(context.sessionDir), loaded.set);
  return { set: loaded.set, blocked, selectedPlan };
}

function materializeExecutionObligations(context, plan) {
  if (!needsGenericExecutionObligations(plan)) return null;
  const loaded = loadObligationSet(context, plan);
  if (!loaded.set) throw new Error('workflow planning contract unavailable or invalid: ' + loaded.error);
  if (planningUnresolved(context, plan).length) throw new Error('requirements/workflow planning must be resolved before start');
  const existing = new Map(loaded.set.obligations.map(item => [item.id, item]));
  for (const item of executionObligations(plan, loaded.set.stepBindingsEnabled === true)) {
    if (!existing.has(item.id)) loaded.set.obligations.push(newObligation(item));
    else if (loaded.set.stepBindingsEnabled === true) {
      const current = existing.get(item.id);
      current.suggestedSkills = [];
    }
  }
  syncTypedAggregateObligations(loaded.set);
  loaded.set.phase = 'execution';
  loaded.set.activeStrategy = plan.strategy;
  loaded.set.revision = context.workflow.revision;
  loaded.set.activeStepId = activeStepRecord(loaded.set)?.id || null;
  stepSignals.stampActivation(loaded.set, new Date().toISOString());
  atomicWriteJson(obligationPath(context.sessionDir), loaded.set);
  return loaded.set;
}

function validateObligationSet(context, set, plan = context.workflow?.pendingPlan || context.workflow?.workflowPlan) {
  if (!set || set.schemaVersion !== OBLIGATION_SCHEMA_VERSION) return 'schema-invalid';
  if (set.workflowId !== context.workflow?.workflowId || set.sessionId !== context.sessionId) return 'correlation-invalid';
  if (!plan || set.tier !== plan.tier) return 'plan-mismatch';
  if (!Array.isArray(set.requirements) || !Array.isArray(set.obligations) || set.obligations.length === 0) return 'obligations-invalid';
  const ids = new Set();
  for (const obligation of set.obligations) {
    if (!obligation || !SAFE_ID.test(obligation.id || '') || ids.has(obligation.id)) return 'obligation-id-invalid';
    ids.add(obligation.id);
    if (!['pending', 'pass', 'escaped', 'blocked'].includes(obligation.status)) return 'obligation-status-invalid';
  }
  if (set.stepBindingsEnabled === true) {
    const registered = stepTypeIndex();
    if (set.requirements.some(item => !item || !registered.has(item.stepType) ||
        !['pending', 'pass', 'blocked', 'skipped'].includes(item.status) || !Array.isArray(item.requiredBindings) ||
        !Array.isArray(item.optionalBindings))) return 'steps-invalid';
    for (const step of set.requirements) {
      for (const binding of [...step.requiredBindings, ...step.optionalBindings]) {
        if (!binding || !SAFE_ID.test(binding.id || '') || !['pending', 'loaded', 'not-needed', 'unavailable'].includes(binding.status)) {
          return 'step-binding-invalid';
        }
        if (binding.path !== null && typeof binding.path === 'string') {
          try { if (normalizeBindingPath(binding.path) !== binding.path) return 'step-binding-path-invalid'; }
          catch (_) { return 'step-binding-path-invalid'; }
        } else if (binding.path !== null) return 'step-binding-path-invalid';
        if (binding.resolvedPath !== undefined && binding.resolvedPath !== null && typeof binding.resolvedPath !== 'string') return 'step-binding-path-invalid';
        if (binding.status === 'loaded' && !binding.path && !binding.resolvedPath) return 'step-binding-unknown-loaded';
      }
      if (step.status === 'pass' && (!step.evidence ||
          step.requiredBindings.some(binding => binding.status !== 'loaded') ||
          step.optionalBindings.some(binding => !['loaded', 'not-needed'].includes(binding.status)))) {
        return 'step-resolution-invalid';
      }
      if (step.status === 'skipped' && (set.activeStrategy !== stepSignals.STRATEGY ||
          !Object.prototype.hasOwnProperty.call(stepSignals.SKIP_REASONS, step.skipReason) ||
          stepSignals.UNSKIPPABLE_STEP_TYPES.has(step.stepType))) {
        return 'step-skip-invalid';
      }
    }
    if (set.phase === 'execution' && set.activeStepId !== (activeStepRecord(set)?.id || null)) return 'active-step-invalid';
  }
  return null;
}

function loadObligationSet(context, plan) {
  const set = readJson(obligationPath(context.sessionDir));
  const error = validateObligationSet(context, set, plan);
  const staleBindings = !error && refreshLoadedBindings(set, context.root);
  return { set: error ? null : set, error, staleBindings: Boolean(staleBindings) };
}

function planningUnresolved(context, plan = context.workflow?.pendingPlan || context.workflow?.workflowPlan) {
  if (!needsPlanningContract(plan)) return [];
  const loaded = loadObligationSet(context, plan);
  if (!loaded.set) return ['planning:' + (loaded.error || 'missing')];
  const unresolved = [];
  for (const id of ['decompose', 'compose']) {
    const obligation = loaded.set.obligations.find(item => item.id === id);
    if (!obligation) unresolved.push(id + ':missing');
    else if (obligation.status !== 'pass' || !obligation.evidence) unresolved.push(id + ':' + obligation.status);
  }
  if (!loaded.set.requirements.length) unresolved.push('requirements:empty');
  if (loaded.set.workflowSelection?.confirmedStrategy !== plan.strategy ||
      loaded.set.workflowSelection?.disposition !== 'confirmed') {
    unresolved.push('workflow-selection:unconfirmed');
  }
  return [...new Set(unresolved)];
}

function updateObligation(context, obligationId, disposition, options = {}) {
  if (!SAFE_ID.test(obligationId || '')) throw new Error('--obligation-id must be a stable obligation id');
  if (!['pass', 'escaped', 'blocked'].includes(disposition)) throw new Error('--disposition must be pass, escaped, or blocked');
  if (['decompose', 'compose'].includes(obligationId)) throw new Error('planning obligations are resolved through the plan command');
  const plan = context.workflow?.pendingPlan || context.workflow?.workflowPlan;
  const loaded = loadObligationSet(context, plan);
  if (!loaded.set) throw new Error('workflow obligation contract unavailable or invalid: ' + loaded.error);
  const obligation = loaded.set.obligations.find(item => item.id === obligationId);
  if (!obligation) throw new Error('unknown workflow obligation: ' + obligationId);
  const evidence = String(options.evidence || '').trim();
  if (!evidence) throw new Error('--evidence is required for every obligation disposition');
  const reasonCode = String(options.reasonCode || '').trim() || null;
  const scope = String(options.scope || '').trim() || null;
  if (disposition === 'escaped') {
    if (!obligation.escapable) throw new Error('this obligation cannot be escaped');
    const requiredOptions = requiredDispositionOptions('obligation', disposition);
    if (requiredOptions.includes('reasonCode') && !ALLOWED_ESCAPE_REASONS.has(reasonCode)) {
      throw new Error('escaped obligations require workflow-uncovered-scope or host-capability-unavailable');
    }
    if (requiredOptions.includes('scope') && !scope) throw new Error('--scope is required when escaping an obligation');
  }
  if (requiredDispositionOptions('obligation', disposition).includes('reasonCode') && !reasonCode) {
    throw new Error('--reason-code is required when blocking an obligation');
  }
  obligation.status = disposition;
  obligation.evidence = evidence;
  obligation.reasonCode = reasonCode;
  obligation.scope = scope;
  obligation.updatedAt = new Date().toISOString();
  atomicWriteJson(obligationPath(context.sessionDir), loaded.set);
  return obligation;
}

function updateBinding(context, stepId, bindingId, disposition, options = {}) {
  if (!SAFE_ID.test(stepId || '') || !SAFE_ID.test(bindingId || '')) throw new Error('step and binding ids must be stable identifiers');
  if (!['loaded', 'not-needed', 'unavailable'].includes(disposition)) {
    throw new Error('--disposition must be loaded, not-needed, or unavailable');
  }
  const plan = context.workflow?.pendingPlan || context.workflow?.workflowPlan;
  const loaded = loadObligationSet(context, plan);
  if (!loaded.set) throw new Error('workflow obligation contract unavailable or invalid: ' + loaded.error);
  if (!loaded.set.stepBindingsEnabled) throw new Error('workflow has no active-step binding contract');
  const step = activeStepRecord(loaded.set);
  if (!step || step.id !== stepId) throw new Error('bindings may only be resolved for the active step');
  const binding = [...step.requiredBindings, ...step.optionalBindings].find(item => item.id === bindingId);
  if (!binding) throw new Error('binding is not declared on the active step');
  const evidence = String(options.evidence || '').trim();
  if (!evidence) throw new Error('--evidence is required for every binding disposition');
  if (binding.required && disposition === 'not-needed') throw new Error('required bindings cannot be marked not-needed');
  if (!binding.required && disposition === 'unavailable') throw new Error('optional bindings require loaded or not-needed disposition');
  if (disposition === 'loaded') {
    const resolution = resolveBinding(binding, context.root);
    if (resolution.availability !== 'available') {
      const reasonCode = resolution.availability === 'unknown' ? 'binding-path-unknown' : 'binding-path-missing';
      if (binding.required) {
        binding.status = 'unavailable';
        binding.availability = resolution.availability;
        binding.resolvedPath = null;
        binding.evidence = evidence;
        binding.reasonCode = reasonCode;
        binding.updatedAt = new Date().toISOString();
        atomicWriteJson(obligationPath(context.sessionDir), loaded.set);
      }
      throw new Error(resolution.availability === 'unknown'
        ? `${binding.required ? 'required' : 'optional'} binding ${binding.id} has no registered load path`
        : `${binding.required ? 'required' : 'optional'} binding ${binding.id} path ${binding.path || binding.id} does not resolve to a readable file`);
    }
    binding.availability = 'available';
    binding.resolvedPath = resolution.file;
    binding.identity = bindingIdentity(binding, context.root);
  } else {
    delete binding.identity;
  }
  binding.status = disposition;
  binding.evidence = evidence;
  binding.reasonCode = disposition === 'unavailable' ? String(options.reasonCode || 'binding-unavailable') : null;
  binding.updatedAt = new Date().toISOString();
  atomicWriteJson(obligationPath(context.sessionDir), loaded.set);
  return { binding, activeStep: activeStepSnapshot(loaded.set, context.root) };
}

function syncTypedAggregateObligations(set) {
  if (set.stepBindingsEnabled !== true || !Array.isArray(set.obligations)) return;
  const steps = set.requirements.filter(item => item?.stepType);
  const groups = [
    {
      id: 'execute',
      steps: steps.filter(step => step.stepType !== 'verification'),
      evidencePrefix: 'typed-execution-steps',
    },
    {
      id: 'verify',
      steps: steps.filter(step => step.stepType === 'verification'),
      evidencePrefix: 'typed-verification-steps',
    },
  ];
  const now = new Date().toISOString();
  for (const group of groups) {
    const noExecutionStep = group.id === 'execute' && group.steps.length === 0;
    const obligation = set.obligations.find(item => item.id === group.id);
    if (!obligation) continue;
    const resolved = step => (step.status === 'pass' && step.evidence) || step.status === 'skipped';
    if (!noExecutionStep && (!group.steps.length || !group.steps.every(resolved))) {
      if (obligation.status === 'pass') {
        obligation.status = 'pending';
        obligation.evidence = null;
        obligation.reasonCode = null;
        obligation.scope = null;
        obligation.updatedAt = now;
      }
      continue;
    }
    obligation.status = 'pass';
    obligation.evidence = noExecutionStep
      ? 'typed-execution-steps:none (verification-only workflow)'
      : `${group.evidencePrefix}:${group.steps.map(step => step.status === 'skipped' ? `${step.id}(skipped:${step.skipReason})` : step.id).join(',')}`;
    obligation.reasonCode = null;
    obligation.scope = null;
    obligation.updatedAt = now;
  }
}

function updateStep(context, stepId, disposition, options = {}) {
  if (!SAFE_ID.test(stepId || '')) throw new Error('--step-id must be a stable requirement id');
  if (!['pass', 'blocked', 'skipped'].includes(disposition)) throw new Error('--disposition must be pass, blocked, or skipped');
  const plan = context.workflow?.pendingPlan || context.workflow?.workflowPlan;
  const loaded = loadObligationSet(context, plan);
  if (!loaded.set) throw new Error('workflow obligation contract unavailable or invalid: ' + loaded.error);
  if (loaded.staleBindings) atomicWriteJson(obligationPath(context.sessionDir), loaded.set);
  if (!loaded.set.stepBindingsEnabled) throw new Error('workflow has no active-step contract');
  const step = activeStepRecord(loaded.set);
  if (!step || step.id !== stepId) throw new Error('only the active step may receive a disposition');
  const signalsApply = loaded.set.activeStrategy === stepSignals.STRATEGY;
  const evidence = String(options.evidence || '').trim();
  // A skip is answered by its choice; free text is optional there.
  if (!evidence && disposition !== 'skipped') throw new Error('--evidence is required for every step disposition');
  const reasonCode = String(options.reasonCode || '').trim() || null;
  if (requiredDispositionOptions('step', disposition).includes('reasonCode') && !reasonCode) {
    throw new Error('--reason-code is required when blocking a step');
  }
  const skipReason = String(options.skipReason || '').trim() || null;
  if (disposition === 'skipped') {
    if (!signalsApply) throw new Error(`only ${stepSignals.STRATEGY} workflows accept skipped step dispositions`);
    if (stepSignals.UNSKIPPABLE_STEP_TYPES.has(step.stepType)) {
      throw new Error(`${step.stepType} steps cannot be skipped; record blocked with a reason-code instead`);
    }
    if (!Object.prototype.hasOwnProperty.call(stepSignals.SKIP_REASONS, skipReason)) {
      throw new Error(`--skip-reason is required when skipping a step: ${Object.keys(stepSignals.SKIP_REASONS).join('|')}`);
    }
  } else if (skipReason) {
    throw new Error('--skip-reason is only accepted with --disposition skipped');
  }
  if (disposition === 'pass') {
    refreshLoadedBindings(loaded.set, context.root);
    const unresolvedRequired = step.requiredBindings.filter(binding => binding.status !== 'loaded');
    const unresolvedOptional = step.optionalBindings.filter(binding => !['loaded', 'not-needed'].includes(binding.status));
    if (unresolvedRequired.length || unresolvedOptional.length) {
      const ids = [...unresolvedRequired, ...unresolvedOptional].map(binding => binding.id);
      throw new Error('resolve active-step bindings before passing the step: ' + ids.join(', '));
    }
  }
  step.status = disposition;
  step.evidence = evidence || null;
  step.reasonCode = reasonCode;
  step.updatedAt = new Date().toISOString();
  if (disposition === 'skipped') step.skipReason = skipReason;
  else delete step.skipReason;
  if (signalsApply) {
    step.signals = stepSignals.stepSignals(step, stepSignals.readFacts(context.sessionDir, context.workflow.workflowId), step.updatedAt);
  }
  syncTypedAggregateObligations(loaded.set);
  loaded.set.activeStepId = activeStepRecord(loaded.set)?.id || null;
  if (signalsApply) stepSignals.stampActivation(loaded.set, step.updatedAt);
  atomicWriteJson(obligationPath(context.sessionDir), loaded.set);
  return { step, activeStep: activeStepSnapshot(loaded.set, context.root) };
}

function unresolvedObligations(context) {
  const plan = context.workflow?.pendingPlan || context.workflow?.workflowPlan;
  if (!needsPlanningContract(plan)) return [];
  const unresolved = planningUnresolved(context, plan);
  const loaded = loadObligationSet(context, plan);
  if (!loaded.set) return unresolved;
  if (!['running', 'satisfied', 'blocked', 'failed'].includes(context.workflow.state)) {
    unresolved.push('execution:not-started');
  }
  if (needsGenericExecutionObligations(plan)) {
    for (const obligation of loaded.set.obligations.filter(item => ['execute', 'verify'].includes(item.id))) {
      if (obligation.status === 'pending') unresolved.push(obligation.id + ':pending');
      else if (obligation.status === 'blocked') unresolved.push(obligation.id + ':blocked');
      else if (!obligation.evidence) unresolved.push(obligation.id + ':evidence-missing');
      else if (obligation.status === 'escaped' && (!obligation.escapable || !ALLOWED_ESCAPE_REASONS.has(obligation.reasonCode) || !obligation.scope)) {
        unresolved.push(obligation.id + ':escape-invalid');
      }
    }
  }
  if (loaded.set.stepBindingsEnabled === true) {
    const activeStep = activeStepRecord(loaded.set);
    if (activeStep) {
      if (activeStep.status === 'blocked') unresolved.push('step:' + activeStep.id + ':blocked');
      else unresolved.push('step:' + activeStep.id + ':pending');
      for (const binding of activeStep.requiredBindings) {
        if (binding.status !== 'loaded') unresolved.push('binding:' + activeStep.id + ':' + binding.id + ':' + binding.status);
      }
      for (const binding of activeStep.optionalBindings) {
        if (!['loaded', 'not-needed'].includes(binding.status)) {
          unresolved.push('optional-binding:' + activeStep.id + ':' + binding.id + ':' + binding.status);
        }
      }
    }
  }
  return [...new Set(unresolved)];
}

module.exports = {
  OBLIGATION_FILE,
  ALLOWED_ESCAPE_REASONS,
  conditionalDispositionRequirements,
  loadStepTypeRegistry,
  stepTypeIds,
  validateStepTypeRegistry,
  obligationPath,
  needsPlanningContract,
  needsGenericExecutionObligations,
  initializePlanningContract,
  recordPlanning,
  materializeExecutionObligations,
  loadObligationSet,
  planningUnresolved,
  updateObligation,
  updateBinding,
  updateStep,
  refreshLoadedBindings,
  activeStepSnapshot,
  unresolvedObligations,
};

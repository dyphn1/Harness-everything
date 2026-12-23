#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { resolveSkillRoot } = require('./lib/skill-root');
const { currentName } = require('./lib/stored-names');

const REQUIRED_FIELDS = ['goal', 'task', 'passCondition', 'agent', 'checkCommand'];
const ID_PATTERN = /^[A-Za-z0-9._-]+$/;
const CORE_ROOT = path.resolve(__dirname, '..');
const MANIFEST_FILE = path.join(CORE_ROOT, 'providers.json');
const SLOT_OWNERS = { 'stage.deriveDefaults': ['harness-everything'], 'stage.writeSet.compare': ['harness-everything'] };
const CONTRACT_VERSIONS = { 'stage.deriveDefaults': 1, 'stage.writeSet.compare': 1 };

function providerManifestIssues(manifest, ownerRoots) {
  const errors = [];
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) return ['provider manifest must be an object'];
  if (manifest.schemaVersion !== 1) errors.push(`unsupported provider manifest schemaVersion: ${manifest.schemaVersion}`);
  if (!Array.isArray(manifest.providers)) return [...errors, 'provider manifest providers must be an array'];
  const slots = new Set();
  const entries = new Set();
  const rowsByOwner = new Map();
  for (const row of manifest.providers) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) { errors.push('provider row must be an object'); continue; }
    const { slot, ownerSkill, entry, contractVersion } = row;
    if (!Object.hasOwn(SLOT_OWNERS, slot)) errors.push(`unknown provider slot: ${slot}`);
    else if (!SLOT_OWNERS[slot].includes(ownerSkill)) errors.push(`provider slot ${slot} does not allow owner ${ownerSkill}`);
    if (slots.has(slot)) errors.push(`duplicate provider slot: ${slot}`);
    slots.add(slot);
    if (typeof entry !== 'string' || !entry || path.posix.isAbsolute(entry) || path.win32.isAbsolute(entry) || entry.includes('\\') || entry.split('/').some(part => !part || part === '.' || part === '..') || !entry.startsWith('scripts/providers/') || entry.split('/').length !== 3) {
      errors.push(`invalid provider entry path: ${entry}`);
    }
    if (entries.has(entry)) errors.push(`duplicate provider entry: ${entry}`);
    entries.add(entry);
    if (contractVersion !== CONTRACT_VERSIONS[slot]) errors.push(`unsupported provider contractVersion for ${slot}: ${contractVersion}`);
    const roots = ownerRoots.filter(candidate => candidate.id === ownerSkill);
    if (!roots.length) { errors.push(`missing provider owner: ${ownerSkill}`); continue; }
    if (roots.length !== 1) { errors.push(`ambiguous provider owner: ${ownerSkill}`); continue; }
    const ownerRoot = roots[0].root;
    if (!rowsByOwner.has(ownerSkill)) rowsByOwner.set(ownerSkill, { root: ownerRoot, entries: new Set() });
    if (typeof entry === 'string') rowsByOwner.get(ownerSkill).entries.add(entry);
    if (typeof entry !== 'string' || !entry.startsWith('scripts/providers/') || entry.split('/').length !== 3 || entry.includes('\\') || path.posix.isAbsolute(entry) || path.win32.isAbsolute(entry) || entry.split('/').some(part => !part || part === '.' || part === '..')) continue;
    const absolute = path.resolve(ownerRoot, entry);
    const relative = path.relative(ownerRoot, absolute);
    if (relative.startsWith('..') || path.isAbsolute(relative)) { errors.push(`provider entry escapes owner root: ${entry}`); continue; }
    let current = ownerRoot;
    for (const part of relative.split(path.sep)) {
      current = path.join(current, part);
      const stat = fs.lstatSync(current, { throwIfNoEntry: false });
      if (!stat) { errors.push(`missing provider entry: ${entry}`); break; }
      if (stat.isSymbolicLink()) { errors.push(`symlinked provider entry: ${entry}`); break; }
      if (current === absolute && !stat.isFile()) errors.push(`provider entry is not a regular file: ${entry}`);
      else if (current !== absolute && !stat.isDirectory()) errors.push(`provider entry parent is not a directory: ${entry}`);
    }
  }
  for (const slot of Object.keys(SLOT_OWNERS)) if (!slots.has(slot)) errors.push(`missing required provider slot: ${slot}`);
  for (const owner of ownerRoots) {
    const ownerSkill = owner.id;
    const data = rowsByOwner.get(ownerSkill) || { root: owner.root, entries: new Set() };
    const dir = path.join(data.root, 'scripts/providers');
    const diskEntries = [];
    function walk(directory) {
      if (!fs.existsSync(directory)) return;
      for (const item of fs.readdirSync(directory, { withFileTypes: true })) {
        const full = path.join(directory, item.name);
        if (item.isSymbolicLink()) { errors.push(`symlink in provider directory for ${ownerSkill}: ${path.relative(data.root, full).split(path.sep).join('/')}`); continue; }
        if (item.isDirectory()) walk(full);
        else if (item.isFile()) diskEntries.push(path.relative(data.root, full).split(path.sep).join('/'));
        else errors.push(`non-regular entry in provider directory for ${ownerSkill}: ${path.relative(data.root, full).split(path.sep).join('/')}`);
      }
    }
    walk(dir);
    for (const entry of diskEntries) if (!data.entries.has(entry)) errors.push(`unregistered provider file: ${entry}`);
    for (const entry of data.entries) if (!diskEntries.includes(entry) && !errors.some(error => error === `missing provider entry: ${entry}`)) errors.push(`provider entry is not a registered file under ${ownerSkill}: ${entry}`);
  }
  return errors;
}

function ownerRootsFrom(options = {}) {
  if (Array.isArray(options.skillRoots)) return options.skillRoots;
  return [{ id: 'harness-everything', root: options.ownerRoot || CORE_ROOT }];
}

function validateProviderManifest(manifest, options = {}) {
  let value = manifest;
  const errors = [];
  if (value === undefined) {
    try { value = JSON.parse(fs.readFileSync(options.manifestFile || MANIFEST_FILE, 'utf8')); }
    catch (error) { return { ok: false, errors: [`cannot read provider manifest: ${error.message}`] }; }
  }
  errors.push(...providerManifestIssues(value, ownerRootsFrom(options)));
  return { ok: errors.length === 0, errors };
}

function registeredProvider(slot) {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_FILE, 'utf8'));
  const validation = validateProviderManifest(manifest);
  if (!validation.ok) throw new Error(validation.errors.join('; '));
  const row = manifest.providers.find(provider => provider.slot === slot);
  if (!row) throw new Error(`missing required provider slot: ${slot}`);
  const ownerRoot = ownerRootsFrom().find(owner => owner.id === row.ownerSkill).root;
  return require(path.join(ownerRoot, row.entry));
}

function deriveStageDefaults(stages, ctx = {}) {
  try {
    const result = registeredProvider('stage.deriveDefaults').deriveDefaults(stages, ctx);
    if (!result || typeof result !== 'object' || !Array.isArray(result.unavailable) || !Array.isArray(result.derived) || (result.stages !== null && !Array.isArray(result.stages))) throw new Error('malformed derivation provider result');
    return result;
  } catch (error) {
    return { stages, unavailable: [], derived: [], errors: [{ stageId: null, field: 'provider.stage.deriveDefaults', message: error.message }] };
  }
}

function releaseProviderManifest({ skillRoots } = {}) {
  const manifestFile = path.join(CORE_ROOT, 'providers.json');
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8')); }
  catch (error) { return { ok: false, errors: [`cannot read provider manifest: ${error.message}`] }; }
  const roots = skillRoots || [{ id: 'harness-everything', root: CORE_ROOT }];
  return { ...validateProviderManifest(manifest, { skillRoots: roots }), manifest };
}

function compareWriteSet(input) {
  try {
    const result = registeredProvider('stage.writeSet.compare').compare(input);
    if (!result || !['checked', 'mismatch', 'unavailable', 'error'].includes(result.status) ||
        (['checked', 'mismatch'].includes(result.status) && !Array.isArray(result.paths)) ||
        (result.status === 'unavailable' && typeof result.reason !== 'string') ||
        (result.status === 'error' && typeof result.error !== 'string')) throw new Error('malformed write-set provider result');
    return result;
  } catch (error) {
    return { status: 'error', error: error.message };
  }
}

function validateStageSpec(stages, ctx = {}) {
  const defaults = deriveStageDefaults(stages, ctx);
  const errors = [...(defaults.errors || [])];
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

  if (currentName('workflows', plan.strategy) === 'fable-parallel' && plan.parallelism?.allowed !== false) {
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

module.exports = { deriveStageDefaults, validateStageSpec, validateProviderManifest, releaseProviderManifest, compareWriteSet };

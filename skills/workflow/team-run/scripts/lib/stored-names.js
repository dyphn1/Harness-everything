'use strict';

// These values are saved or set on user machines, so every reader accepts the old and the new name. npm run plugin:sync copies this file
// into the skills that ship standalone; ci/state-stored-names-behavior.test.js checks the
// lists against rename-map.json.
const NAMES = {
  workflows: {
    'direct-single': 'solo-direct',
    'iterative-single': 'solo-iterate',
    'fable-staged': 'team-staged',
    'fable-parallel': 'team-parallel',
    'fable-multi-agent-workspace': 'team-workspace'
  },
  profiles: { orchestrator: 'deep', reasoning: 'standard', mechanical: 'light' },
  agents: {
    'fable-orchestrator': 'coordinator',
    'fable-verifier': 'reviewer',
    'fable-worker-sonnet': 'worker-standard',
    'fable-worker-haiku': 'worker-light'
  },
  prohibitions: { fable: 'team' },
  memory: { 'persist-via-self-evolve': 'persist-via-experience-review' },
  variablePrefixes: { HARNESS_SYSTEM_ONE_: 'HARNESS_PREDICTOR_' },
  variables: {
    FABLE_HOST_ID: 'HARNESS_HOST_ID',
    FABLE_WORKSPACE_ROOT: 'HARNESS_WORKSPACE_ROOT',
    FABLE_AUDIT_FILE: 'HARNESS_TEAM_AUDIT_FILE'
  }
};

// Kinds whose values the code already writes under the new name; the others still use the old one.
const RENAMED = new Set(['workflows', 'profiles', 'agents', 'prohibitions', 'memory']);

function currentName(kind, value) {
  if (RENAMED.has(kind)) return Object.hasOwn(NAMES[kind], value) ? NAMES[kind][value] : value;
  const entry = Object.entries(NAMES[kind]).find(([, next]) => next === value);
  return entry ? entry[0] : value;
}

const TEAM_WORKFLOWS = new Set(Object.entries(NAMES.workflows).filter(([, next]) => next.startsWith('team-')).flat());

function isTeamWorkflow(value) {
  return TEAM_WORKFLOWS.has(value);
}

function currentPlan(plan) {
  if (!plan || typeof plan !== 'object') return plan;
  const result = { ...plan, strategy: currentName('workflows', plan.strategy) };
  if (plan.memory && typeof plan.memory === 'object') {
    result.memory = { ...plan.memory, write: currentName('memory', plan.memory.write) };
  }
  return result;
}

// Takes the new variable name; the old variable is read when the new one is unset or empty.
function readVariable(name, env = process.env) {
  if (env[name]) return env[name];
  const exact = Object.entries(NAMES.variables).find(([, next]) => next === name);
  if (exact) return env[exact[0]];
  const prefix = Object.entries(NAMES.variablePrefixes).find(([, next]) => name.startsWith(next));
  return prefix ? env[prefix[0] + name.slice(prefix[1].length)] : undefined;
}

// Independent review counts only when this agent did it, under its old or new name.
function isReviewer(agent) {
  return currentName('agents', agent) === 'reviewer';
}

module.exports = { NAMES, currentName, currentPlan, isReviewer, isTeamWorkflow, readVariable };

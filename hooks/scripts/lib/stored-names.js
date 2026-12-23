'use strict';

// Workflow, profile, prohibition and memory values are saved on user machines, so
// every reader accepts the old and the new name. npm run plugin:sync copies this file
// into the skills that ship standalone; ci/mechanism-stored-names.test.js checks the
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
  prohibitions: { fable: 'team' },
  memory: { 'persist-via-self-evolve': 'persist-via-experience-review' }
};

// The code still works with the old names; the batch that renames the values flips this.
function currentName(kind, value) {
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

module.exports = { NAMES, currentName, currentPlan, isTeamWorkflow };

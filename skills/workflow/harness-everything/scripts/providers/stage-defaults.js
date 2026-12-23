'use strict';

const { isReviewer } = require('../lib/stored-names');

const fs = require('fs');
const path = require('path');

const REQUIRED_FIELDS = ['goal', 'task', 'passCondition', 'agent', 'checkCommand'];

function unavailableItem(stageId, field) {
  return { stageId: stageId || null, field };
}

function deriveDefaults(stages, ctx = {}) {
  const unavailable = [];
  const derived = [];
  const result = Array.isArray(stages) ? stages.map(stage => ({ ...stage })) : stages;
  const plan = ctx.workflowPlan || ctx;
  const verification = plan.verification || ctx.verification || {};
  const strategy = plan.strategy ?? ctx.strategy;
  const parallelism = plan.parallelism ?? ctx.parallelism;
  const independent = verification.independent ?? ctx.verification?.independent;
  const suggestedSkills = ctx.suggestedSkills ?? plan.suggestedSkills;
  const verifyGate = path.join(__dirname, '..', 'project-verify.js');
  const checkCommand = fs.existsSync(verifyGate) ? `node "${verifyGate}" --json` : null;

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

  result.forEach((stage, index) => {
    if (!stage || typeof stage !== 'object' || Array.isArray(stage)) return;
    for (const [field, source, key, value] of [
      ['stageId', 'stage-validate.js', 'ordinal', `stage-${index + 1}`],
      ['dependsOn', 'stage-validate.js', 'previous-stage', index === 0 ? [] : [result[index - 1].stageId]],
      ['checkCommand', 'project-verify.js', '--json', checkCommand],
      ['optionalBindings', 'workflow-run.json', 'suggestedSkills',
        Array.isArray(suggestedSkills) && suggestedSkills.length ? suggestedSkills.map(skill => typeof skill === 'string' ? skill : skill.id).filter(Boolean) : null],
    ]) {
      const current = stage[field];
      if (current !== undefined && current !== null && !(typeof current === 'string' && !current.trim())) continue;
      if (value === null || value === undefined) continue;
      stage[field] = value;
      derived.push({ stageId: stage.stageId || `stage-${index + 1}`, field, source, key });
    }
    for (const field of REQUIRED_FIELDS) {
      if (typeof stage[field] !== 'string' || !stage[field].trim()) unavailable.push(unavailableItem(stage.stageId || `stage-${index + 1}`, field));
    }
  });

  if (independent === true && !result.some(stage => stage && isReviewer(stage.agent))) {
    const stageId = `stage-${result.length + 1}`;
    const verifier = { stageId, agent: 'reviewer', checkCommand, writeSet: [], dependsOn: result.map(stage => stage && stage.stageId).filter(Boolean) };
    result.push(verifier);
    derived.push({ stageId, field: 'stageId', source: 'stage-validate.js', key: 'ordinal' });
    for (const field of ['agent', 'writeSet', 'dependsOn']) derived.push({ stageId, field, source: 'workflow-run.json', key: 'verification.independent' });
    if (checkCommand) derived.push({ stageId, field: 'checkCommand', source: 'project-verify.js', key: '--json' });
    for (const field of REQUIRED_FIELDS) if (typeof verifier[field] !== 'string' || !verifier[field].trim()) unavailable.push(unavailableItem(stageId, field));
  }

  return { stages: result, unavailable, derived };
}

module.exports = { deriveDefaults };

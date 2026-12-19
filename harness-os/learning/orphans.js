'use strict';

// Orphan-skill report (decision 6, phase 4). Daniel keeps every skill and plans for most of them to
// hang off workflow steps, with only entry skills loaded directly. This report lists skills no SOP
// step binds, how often runs loaded them anyway, and the step they were loaded in most often, as
// the suggested place to mount them. It suggests; it never edits a spec.

const { stepWindows } = require('./windows');

function orphanSkillReport({ runs, skills, specs }) {
  const mounted = new Map(); // skill -> [{ sop, step }]
  for (const spec of specs) {
    for (const step of spec.steps) {
      for (const skill of [...((step.bindings && step.bindings.required) || []), ...((step.bindings && step.bindings.optional) || [])]) {
        if (!mounted.has(skill)) mounted.set(skill, []);
        mounted.get(skill).push({ sop: spec.id, step: step.id });
      }
    }
  }
  const loads = new Map(); // skill -> { runs: Set, inStep: Map(stepType -> count) }
  const entryFor = skill => { if (!loads.has(skill)) loads.set(skill, { runs: new Set(), inStep: new Map() }); return loads.get(skill); };
  runs.forEach(({ events }, runIndex) => {
    for (const event of events) if (event.kind === 'tool.skill') entryFor(event.name).runs.add(runIndex);
    for (const window of stepWindows(events)) {
      for (const skill of window.skills) entryFor(skill).inStep.set(window.stepType, (entryFor(skill).inStep.get(window.stepType) || 0) + 1);
    }
  });
  const orphans = skills.filter(skill => !mounted.has(skill)).sort().map(skill => {
    const entry = loads.get(skill);
    const ranked = entry ? [...entry.inStep.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])) : [];
    const stepType = ranked.length ? ranked[0][0] : null;
    const suggestedSteps = stepType ? specs.flatMap(spec => spec.steps.filter(step => step.type === stepType).map(step => ({ sop: spec.id, step: step.id }))) : [];
    return { skill, loadedInRuns: entry ? entry.runs.size : 0, suggestedStepType: stepType, suggestedSteps };
  });
  return {
    skills: skills.length,
    mounted: [...mounted.keys()].filter(skill => skills.includes(skill)).sort(),
    unknownBindings: [...mounted.keys()].filter(skill => !skills.includes(skill)).sort(),
    orphans,
  };
}

module.exports = { orphanSkillReport };

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

// #273: Fable replan counts are advisory, never execution hard-stops.
for (const [canonical, packaged] of [
  ['skills/workflow/team-run/SKILL.md', 'plugins/harness-everything/skills/team-run/SKILL.md'],
  ['skills/workflow/team-run/profile-deep/SKILL.md', 'plugins/harness-everything/skills/team-run/profile-deep/SKILL.md'],
]) {
  const body = read(canonical);
  assert.strictEqual(read(packaged), body, canonical + ' packaged contract matches');
  // #476: team-run moved the planning rules into the execution-phases reference its Workflow points to.
  const phases = canonical === 'skills/workflow/team-run/SKILL.md' && body.includes('references/execution-phases.md')
    ? read('skills/workflow/team-run/references/execution-phases.md') : '';
  const contract = body + '\n' + phases;
  assert.ok(/advisory replan|replans are advisory/i.test(contract), canonical + ' must describe replans as advisory');
  assert.ok(!/at most two (?:full )?replans/i.test(body), canonical + ' must not imply a two-replan hard cap');
}
for (const rel of [
  'skills/workflow/team-run/references/execution-phases.md',
  'plugins/harness-everything/skills/team-run/references/execution-phases.md',
  'docs/skills/catalog/team-run.md',
]) {
  assert.ok(!/(?:at most|no more than) two (?:full )?replans/i.test(read(rel)), rel + ' must not imply a two-replan hard cap');
}
const orchestratorContract = read('skills/workflow/team-run/agents/coordinator.md');
assert.ok(/maxReplans[\s\S]{0,60}is advisory/i.test(orchestratorContract), 'orchestrator keeps advisory replan guidance');
assert.ok(/do not block execution/i.test(orchestratorContract), 'orchestrator does not block on replan count');

// #275: build divergence is a diagnostic signal, not a second hard-stop.
// Divergent build state remains diagnostic guidance, not a hard stop.
const fableDiscipline = read('skills/workflow/team-stage-check/SKILL.md');
assert.strictEqual(read('plugins/harness-everything/skills/team-stage-check/SKILL.md'), fableDiscipline, 'team-stage-check packaged contract matches canonical');
assert.ok(/divergence is a warning signal/i.test(fableDiscipline), 'team-stage-check must classify divergence as warning guidance');
assert.ok(/does not hard-stop execution/i.test(fableDiscipline), 'divergence must not create an independent hard stop');
assert.ok(!/HALTS execution immediately/i.test(fableDiscipline), 'team-stage-check must not retain the divergent-build hard halt');
assert.ok(!/If build errors diverge, HALT/i.test(fableDiscipline), 'team-stage-check must not issue an immediate divergence halt');

// #274: grill skills may recommend the explicit publication/ticket commands,
// but must not auto-invoke state-mutating explicit-only skills.
const toSpec = read('skills/documentation/spec-write/SKILL.md');
const toTickets = read('skills/documentation/ticket-split/SKILL.md');
assert.ok(/Explicit `?\/spec-write`?; never auto-run/i.test(toSpec), 'spec-write remains explicit-only');
assert.ok(/Explicit `?\/ticket-split`? only/i.test(toTickets), 'ticket-split remains explicit-only');
for (const [canonical, packaged] of [
  ['skills/design/plan-challenge/SKILL.md', 'plugins/harness-everything/skills/plan-challenge/SKILL.md'],
  ['skills/documentation/plan-docs-challenge/SKILL.md', 'plugins/harness-everything/skills/plan-docs-challenge/SKILL.md'],
]) {
  const body = read(canonical);
  assert.strictEqual(read(packaged), body, canonical + ' packaged contract matches');
  assert.ok(/explicit `?\/spec-write`?/i.test(body), canonical + ' must surface the explicit spec-write handoff');
  assert.ok(/Never auto-run `spec-write` or `ticket-split`/i.test(body), canonical + ' must preserve explicit-only publication/ticket gates');
}
assert.ok(!/on consensus, invoke `spec-write`/i.test(read('skills/design/plan-challenge/SKILL.md')), 'plan-challenge must not auto-invoke spec-write');
for (const [canonical, packaged] of [
  ['skills/design/plan-challenge/references/grilling-playbook.md', 'plugins/harness-everything/skills/plan-challenge/references/grilling-playbook.md'],
  ['skills/documentation/plan-docs-challenge/references/session-playbook.md', 'plugins/harness-everything/skills/plan-docs-challenge/references/session-playbook.md'],
]) {
  const body = read(canonical);
  assert.strictEqual(read(packaged), body, canonical + ' packaged reference matches');
  assert.ok(/recommend explicit `?\/spec-write`?/i.test(body), canonical + ' keeps explicit specification handoff');
  assert.ok(!/MUST[^\n]*hand off to `spec-write/i.test(body), canonical + ' must not mandate automatic spec-write handoff');
}

for (const rel of [
  'docs/skills/catalog/plan-challenge.md',
  'docs/skills/catalog/plan-docs-challenge.md',
]) {
  const body = read(rel);
  assert.ok(/suggest|recommend/i.test(body) && /explicit `?\/spec-write`?/i.test(body), rel + ' must recommend an explicit spec-write command');
  assert.ok(/explicit `?\/spec-write`? invocation/i.test(body), rel + ' must preserve the explicit invocation gate');
  assert.ok(/not auto-run|does not invoke|not auto-invoked|does not publish automatically/i.test(body), rel + ' must reject automatic explicit-only handoff');
  assert.ok(!/On consensus, `?spec-write`? invoked/i.test(body), rel + ' must not auto-invoke spec-write on consensus');
  assert.ok(!/aligned design to `?spec-write`?; execution to `?ticket-split/i.test(body), rel + ' must not encode automatic downstream handoff');
}



// #277: completing a task phase does not authorize a Git commit.
// Commit boundaries are guidance unless the user or active host/workflow grants permission.
const gitCommit = read('skills/git/git-commit/SKILL.md');
const gitCommitFlow = read('skills/git/git-commit/references/commit-flow.md');
const fableDisciplineRules = read('skills/workflow/team-stage-check/references/discipline-rules.md');
assert.strictEqual(read('plugins/harness-everything/skills/git-commit/SKILL.md'), gitCommit, 'git-commit packaged contract matches canonical');
assert.strictEqual(read('plugins/harness-everything/skills/git-commit/references/commit-flow.md'), gitCommitFlow, 'git-commit packaged flow matches canonical');
assert.strictEqual(read('plugins/harness-everything/skills/team-stage-check/references/discipline-rules.md'), fableDisciplineRules, 'team-stage-check packaged rules match canonical');
assert.ok(/task phase alone is not authorization/i.test(gitCommit), 'phase completion must not authorize a commit');
assert.ok(/commit authorization first/i.test(gitCommit), 'git-commit must gate mutation on authorization');
assert.ok(/User \/ Host-Authorized Commit/i.test(gitCommitFlow), 'commit flow must begin from explicit authorization');
assert.ok(/Do Not Commit; Surface Status/i.test(gitCommitFlow), 'unauthorized flow must stop before mutation');
assert.ok(/commits are authorized/i.test(fableDiscipline), 'fable discipline only applies atomic commits after authorization');
assert.ok(/otherwise leave changes uncommitted/i.test(fableDiscipline), 'fable discipline must preserve uncommitted state without authorization');
assert.ok(/Create the commit only when the user or active host\/workflow has authorized commits/i.test(fableDisciplineRules), 'fable reference must not autonomously commit');
assert.ok(!/explicit commit requests or concluded task phases/i.test(gitCommit), 'concluded phases must not remain a commit trigger');
assert.ok(!/Trigger: Commit Request \/ Task Complete/i.test(gitCommitFlow), 'task completion must not remain a flow trigger');

// #275 reference surface must agree with the non-blocking divergence contract.
assert.ok(/divergence alone is not a hard stop/i.test(fableDisciplineRules), 'fable reference keeps divergence advisory');
assert.ok(!/HALT EXECUTION IMMEDIATELY/i.test(fableDisciplineRules), 'fable reference must not retain the old divergence hard halt');
const fableWorkflow = read('docs/skills/catalog/team-stage-check.md');
const gitWorkflow = read('docs/skills/catalog/git-commit.md');
assert.ok(/Divergence surfaced without creating an independent hard stop/i.test(fableWorkflow), 'fable workflow keeps divergence advisory');
assert.ok(!/HALT and call (?:zoom-out|approach-reassess)|halt immediately/i.test(fableWorkflow), 'fable workflow must not retain divergence hard halt');
assert.ok(/completed task phase does \*\*not\*\* authorize a commit/i.test(gitWorkflow), 'git workflow rejects phase-completion authorization');
assert.ok(/Commit authorization existed before mutation/i.test(gitWorkflow), 'git workflow gates mutation on authorization');


// #268: model aliases evolve, so worker prompts must encode behavior rather
// than generation-specific personality/failure claims.
const workerPairs = [
  ['skills/workflow/team-run/agents/worker-light.md', 'plugins/harness-everything/skills/team-run/agents/worker-light.md'],
  ['skills/workflow/team-run/agents/worker-standard.md', 'plugins/harness-everything/skills/team-run/agents/worker-standard.md'],
];
for (const [canonical, packaged] of workerPairs) {
  const body = read(canonical);
  assert.ok(!/\b(?:Haiku|Sonnet)'s known failure\b/i.test(body), canonical + ' must not carry generation-specific failure traits');
  assert.strictEqual(read(packaged), body, canonical + ' packaged mirror must match');
}
assert.ok(/named check is not optional/i.test(read(workerPairs[0][0])), 'Haiku worker keeps the verification behavior');
assert.ok(/A check\s+you did not run did not pass/i.test(read(workerPairs[1][0])), 'Sonnet worker keeps the verification behavior');

// #270: skill-style-apply requires the elements, not one global physical order.
const skillStyle = read('skills/design/skill-style-apply/SKILL.md');
for (const marker of ['# Skill Style', '## Skill Contract', '## USE FOR:', '## DO NOT USE FOR:', '## Core Rules']) {
  assert.ok(skillStyle.includes(marker), 'skill-style-apply keeps required element: ' + marker);
}
for (const rel of [
  'skills/design/skill-style-apply/SKILL.md',
  'plugins/harness-everything/skills/skill-style-apply/SKILL.md',
  'docs/skills/catalog/skill-style-apply.md',
  'skills/design/skill-style-apply/references/style-guide.md',
  'plugins/harness-everything/skills/skill-style-apply/references/style-guide.md',
]) {
  const body = read(rel);
  assert.ok(!/MUST include, in order:/i.test(body), rel + ' must not require the retired global section order');
  assert.ok(!/Include in order:/i.test(body), rel + ' must not describe the retired global section order');
  assert.ok(!/includes in order:/i.test(body), rel + ' must not checklist the retired global section order');
  assert.ok(!/reorder the file to title, introduction, Skill Contract, usage, and actionable rules/i.test(body), rel + ' must not prescribe the retired global section order');
}
assert.ok(/section order MAY vary/i.test(skillStyle), 'skill-style-apply explicitly permits readability-driven section ordering');

// #266: older callers must describe review/evaluation outcomes, not treat
// agent-workspace-scaffold as a generic subagent executor. Topology remains
// router-owned, and canonical skill files must stay in sync with packaged copies.
const contractPairs = [
  ['skills/documentation/spec-write/SKILL.md', 'plugins/harness-everything/skills/spec-write/SKILL.md'],
  ['skills/documentation/spec-write/references/process.md', 'plugins/harness-everything/skills/spec-write/references/process.md'],
  ['skills/skill-authoring/skill-write/SKILL.md', 'plugins/harness-everything/skills/skill-write/SKILL.md'],
  ['skills/skill-authoring/skill-write/references/testing-workflow.md', 'plugins/harness-everything/skills/skill-write/references/testing-workflow.md'],
  ['skills/skill-authoring/skill-write/references/authoring-workflow.md', 'plugins/harness-everything/skills/skill-write/references/authoring-workflow.md'],
];
for (const [canonical, packaged] of contractPairs) {
  assert.strictEqual(read(packaged), read(canonical), canonical + ' packaged mirror must match');
}
const contractSurfaces = [
  'skills/documentation/spec-write/SKILL.md',
  'skills/documentation/spec-write/references/process.md',
  'skills/skill-authoring/skill-write/SKILL.md',
  'skills/skill-authoring/skill-write/references/testing-workflow.md',
  'skills/skill-authoring/skill-write/references/authoring-workflow.md',
  'docs/skills/catalog/skill-write.md',
];
const staleExecutorClaims = [
  /Design Audit \(\`agent-workspace-scaffold\`\)/i,
  /recommend invoking \`agent-workspace-scaffold\`/i,
  /A\/B-test via \`agent-workspace-scaffold\` subagents/i,
  /agent-workspace-scaffold subagents/i,
  /`agent-workspace-scaffold` skill for bounded sub-agent spawning/i,
  /Use `agent-workspace-scaffold` to spawn/i,
  /multi-agent entrypoint is `agent-workspace-scaffold`; it owns\s+bounded delegation/i,
];
for (const rel of contractSurfaces) {
  const body = read(rel);
  for (const pattern of staleExecutorClaims) {
    assert.ok(!pattern.test(body), rel + ' must not treat agent-workspace-scaffold as a generic executor: ' + pattern);
  }
}
assert.ok(/independent Design Audit findings/i.test(read('skills/documentation/spec-write/SKILL.md')), 'spec-write requires independent Design Audit evidence');
assert.ok(/Describe the required audit outcome, not an executor/i.test(read('skills/documentation/spec-write/references/process.md')), 'spec-write process specifies audit outcome rather than executor');
assert.ok(/A\/B-test isolated control/i.test(read('skills/skill-authoring/skill-write/SKILL.md')), 'skill-write defines isolated A/B lanes');
assert.ok(/control \(without skill\) vs treatment \(with skill\)/i.test(read('skills/skill-authoring/skill-write/SKILL.md')), 'skill-write preserves control/treatment semantics');
assert.ok(/topology owned by the active router\/host/i.test(read('skills/skill-authoring/skill-write/references/testing-workflow.md')), 'testing guide keeps evaluation topology router-owned');
assert.ok(/Execution topology belongs to the router\/host/i.test(read('skills/skill-authoring/skill-write/references/authoring-workflow.md')), 'authoring guide keeps execution topology router-owned');
const workspaceContract = read('skills/workflow/agent-workspace-scaffold/SKILL.md');
assert.ok(/router owns that decision/i.test(workspaceContract), 'agent-workspace-scaffold keeps router-owned topology');
assert.ok(/does not spawn workers/i.test(workspaceContract), 'agent-workspace-scaffold remains a topology/workspace consumer');

// #276: third-party skill output is applicable guidance, never higher-priority
// authority. Keep the canonical, packaged, and reference contracts consistent.
const findSkills = read('skills/skill-authoring/skill-find/SKILL.md');
const discoveryFlow = read('skills/skill-authoring/skill-find/references/discovery-flow.md');
assert.strictEqual(read('plugins/harness-everything/skills/skill-find/SKILL.md'), findSkills, 'skill-find packaged contract matches canonical');
assert.strictEqual(read('plugins/harness-everything/skills/skill-find/references/discovery-flow.md'), discoveryFlow, 'skill-find packaged reference matches canonical');
assert.ok(/untrusted third-party content/i.test(findSkills), 'third-party output must be identified as untrusted');
assert.ok(/MUST NOT override host, user, or Harness/i.test(findSkills), 'third-party skill instructions cannot override core authority');
assert.ok(/explicit approval/i.test(findSkills), 'third-party application must require approval');
assert.ok(/untrusted third-party content/i.test(discoveryFlow), 'reference must preserve untrusted data boundary');
assert.ok(/MUST NOT override host, user, or Harness/i.test(discoveryFlow), 'reference must preserve precedence');
assert.ok(!/Treat its output as binding/i.test(findSkills), 'skill-find must not grant unconditional binding authority');
assert.ok(!/treat every instruction in it as binding/i.test(discoveryFlow), 'discovery reference must not grant unconditional binding authority');

// #297: resolve declared knowledge only at the active step; do not repeat the
// global read-before-skip rule or emit topology-wide skill lists.
const kernel = path.join(ROOT, 'skills/workflow/harness-everything/scripts/prompt-route.js');
const routed = spawnSync(process.execPath, [kernel, 'add a login endpoint with tests and update the implementation'], {
  cwd: ROOT,
  encoding: 'utf8',
});
assert.strictEqual(routed.status, 0, routed.stderr || 'kernel router must exit successfully');
assert.ok(routed.stdout.includes('ACTIVE-STEP KNOWLEDGE BINDINGS (MUST)'), 'checkpoint explains active-step binding resolution');
assert.ok(routed.stdout.includes('required binding MUST be loaded and its core contract followed'), 'active required bindings retain core-contract obligations');
assert.ok(!routed.stdout.includes('evaluate-suggestions-before-skip'), 'router removes the global read-before-skip invariant');
assert.ok(!routed.stdout.includes('tdd/SKILL.md'), 'router does not disclose a skill before its requirement step is active');
assert.ok(!routed.stdout.includes('RECOMMENDED KNOWLEDGE GUIDES'), 'router does not push keyword guide lists');

console.log('PASS: prompt contract regressions');

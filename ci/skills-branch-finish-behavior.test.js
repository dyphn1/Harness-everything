// Refs #631
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const actionGate = require('../hooks/scripts/action-gate');

const root = path.resolve(__dirname, '..');
const skill = fs.readFileSync(path.join(root, 'skills/git/branch-finish/SKILL.md'), 'utf8');
const table = actionGate.loadRuleTable(path.join(root, 'hooks/scripts/action-gate-rules.json'));
const priorStateHome = process.env.HARNESS_STATE_HOME;
const stateHome = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-finish-branch-'));
process.env.HARNESS_STATE_HOME = stateHome;
process.on('exit', () => {
  if (priorStateHome === undefined) delete process.env.HARNESS_STATE_HOME;
  else process.env.HARNESS_STATE_HOME = priorStateHome;
  fs.rmSync(stateHome, { recursive: true, force: true });
});

function createPullRequestPayload(required) {
  return {
    hook_event_name: 'PreToolUse',
    session_id: 'finish-branch-fixture',
    turn_id: 'finish-branch-turn',
    tool_use_id: `finish-branch-${required ? 'required' : 'host'}`,
    tool_name: 'mcp__codex_apps__github__create_pull_request',
    tool_input: {
      repository_full_name: 'example/harness',
      base: 'main',
      head: 'feature/branch-finish',
      title: 'Finish branch readiness',
      body: 'Prepared with current verification evidence.',
    },
    permission_mode: 'default',
    cwd: root,
    workflowPlan: {
      actionGate: {
        required,
        reasonCodes: required ? ['external-side-effect'] : [],
        disposition: required ? 'pending-approval' : null,
      },
    },
  };
}

function readinessPath(decision, hostApproval, publish) {
  if (decision.kind !== 'allow' || hostApproval !== true) {
    return { readiness: 'ready', publication: 'publication blocked / not authorized', pullRequest: null };
  }
  return { readiness: 'ready', publication: 'published', pullRequest: publish() };
}

const blockedDecision = actionGate.evaluatePreToolUse(createPullRequestPayload(true), {
  host: 'codex',
  ruleTable: table,
});
assert.equal(blockedDecision.kind, 'block', 'an unsatisfied required action gate blocks PR creation');
let publicationCalls = 0;
const blocked = readinessPath(blockedDecision, false, () => {
  publicationCalls++;
  return 'https://example.invalid/pull/1';
});
assert.equal(blocked.publication, 'publication blocked / not authorized');
assert.equal(blocked.readiness, 'ready', 'readiness is retained when publication is blocked');
assert.equal(blocked.pullRequest, null);
assert.equal(publicationCalls, 0, 'blocked readiness performs zero publication calls');

const hostDecision = actionGate.evaluatePreToolUse(createPullRequestPayload(false), {
  host: 'codex',
  ruleTable: table,
});
assert.equal(hostDecision.kind, 'allow', 'routine PR creation does not add a new Harness gate');
const authorized = readinessPath(hostDecision, true, () => {
  publicationCalls++;
  return 'https://example.invalid/pull/1';
});
assert.equal(authorized.publication, 'published');
assert.equal(authorized.readiness, 'ready');
assert.equal(authorized.pullRequest, 'https://example.invalid/pull/1', 'authorized path records PR evidence');
assert.equal(publicationCalls, 1, 'publication is called only after host authorization');

assert.doesNotMatch(skill, /force[- ]push/i, 'skill text does not direct force-pushing');
assert.doesNotMatch(skill, /merge\s+(?:into|to)\s+(?:the\s+)?(?:target|main|master)\b/i,
  'skill text does not direct a target-branch merge');
assert.doesNotMatch(skill, /npm run (?:verify:all|plugin:sync)|origin\/main/,
  'skill does not prescribe Harness-repository commands or a fixed base branch');
assert.match(skill, /project(?:'s| repository).*?(?:checks|generators)|repository(?:'s| rules)/i,
  'skill points to project-owned checks or generators');

console.log('PASS: branch-finish gate and publication evidence controls');

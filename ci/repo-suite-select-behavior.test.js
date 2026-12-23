// Refs #402
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { selectAffectedSuites } = require('../scripts/suite-select');

const helperRows = [
  'ci/skills-root-packaging.test.js',
  'ci/skills-binding-resolver-packaging.test.js',
  'ci/hosts-codex-prompt-pass-behavior.test.js',
];
const resolverRows = [
  'ci/workflow-plan-consumers.test.js',
  'ci/routing-workflow-replay-packaging.test.js',
  'ci/team-binding-layout-packaging.test.js',
  'ci/routing-bundled-binding-packaging.test.js',
  'ci/routing-binding-upgrade-behavior.test.js',
];
const helperPaths = [
  'scripts/lib/skill-root.js',
  'plugins/harness-everything/scripts/lib/skill-root.js',
  'plugins/harness-everything/skills/experience-bootstrap/scripts/lib/skill-root.js',
  'plugins/harness-everything/skills/agent-evaluate/scripts/lib/skill-root.js',
  'plugins/harness-everything/skills/team-run/scripts/lib/skill-root.js',
  'plugins/harness-everything/skills/skill-find/scripts/lib/skill-root.js',
  'plugins/harness-everything/skills/harness-everything/scripts/lib/skill-root.js',
  'plugins/harness-everything/skills/agent-workspace-scaffold/scripts/lib/skill-root.js',
  'plugins/harness-everything/skills/security-review/scripts/lib/skill-root.js',
  'plugins/harness-everything/skills/experience-review/scripts/lib/skill-root.js',
  'plugins/harness-everything/skills/spec-write/scripts/lib/skill-root.js',
  'plugins/harness-everything/skills/change-verify/scripts/lib/skill-root.js',
  'plugins/harness-everything/skills/workflow/team-run/scripts/lib/skill-root.js',
  'plugins/harness-everything/skills/workflow/harness-everything/scripts/lib/skill-root.js',
  'plugins/harness-everything/skills/workflow/agent-workspace-scaffold/scripts/lib/skill-root.js',
  'skills/documentation/spec-write/scripts/lib/skill-root.js',
  'skills/learning/experience-bootstrap/scripts/lib/skill-root.js',
  'skills/learning/experience-review/scripts/lib/skill-root.js',
  'skills/skill-authoring/skill-find/scripts/lib/skill-root.js',
  'skills/verification/agent-evaluate/scripts/lib/skill-root.js',
  'skills/verification/security-review/scripts/lib/skill-root.js',
  'skills/verification/change-verify/scripts/lib/skill-root.js',
  'skills/workflow/team-run/scripts/lib/skill-root.js',
  'skills/workflow/harness-everything/scripts/lib/skill-root.js',
  'skills/workflow/agent-workspace-scaffold/scripts/lib/skill-root.js',
];
const resolverPaths = [
  'hooks/scripts/lib/binding-resolver.js',
  'plugins/harness-everything/hooks/scripts/lib/binding-resolver.js',
];

const expectedHelpers = helperRows.slice().sort();
const expectedResolvers = helperRows.concat(resolverRows).sort();
const selected = (paths) => selectAffectedSuites(paths);

assert.deepStrictEqual(selected(['scripts/lib/skill-root.js']), expectedHelpers,
  'canonical helper yields the helper consumers, including the retained witness');
assert.deepStrictEqual(selected(['hooks/scripts/lib/binding-resolver.js']), expectedResolvers,
  'canonical resolver yields workflow-plan and source/package replay consumers');

for (const alias of helperPaths.slice(1)) {
  assert.deepStrictEqual(selected([alias]), expectedHelpers, `helper alias maps explicitly: ${alias}`);
}
for (const alias of resolverPaths.slice(1)) {
  assert.deepStrictEqual(selected([alias]), expectedResolvers, `resolver alias maps explicitly: ${alias}`);
}

const allPaths = helperPaths.concat(resolverPaths);
const union = expectedResolvers;
assert.deepStrictEqual(
  Object.keys(require('../scripts/suite-select').AFFECTED_SUITE_MAP).sort(),
  allPaths.slice().sort(),
  'the finite alias map exactly matches the tracked resolver/helper inventory',
);
assert.deepStrictEqual(selected(allPaths), union, 'all mapped paths yield the deduplicated union');
assert.deepStrictEqual(selected(allPaths.slice().reverse()), union, 'input order does not change suite order');
assert.deepStrictEqual(selected([allPaths[0], allPaths[0], allPaths[allPaths.length - 1]]), union,
  'duplicate paths do not duplicate suite rows');
for (const suite of union) {
  assert.ok(fs.existsSync(path.join(__dirname, '..', suite)), `mapped suite exists: ${suite}`);
}

assert.deepStrictEqual(selected(['docs/unrelated.md', 'scripts/lib/skill-root-extra.js']), [],
  'unrelated and similarly named paths select no suites');

console.log('repo-suite-select-behavior: curated aliases and deterministic selection hold');

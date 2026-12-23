'use strict';

const HELPER_SUITES = Object.freeze([
  'ci/mechanism-590-skill-root.test.js',
  'ci/mechanism-590-skill-location.test.js',
  'ci/mechanism-codex-prompt-pass-through.test.js',
]);

const RESOLVER_SUITES = Object.freeze([
  ...HELPER_SUITES,
  'ci/workflow-plan-consumers.test.js',
  'ci/mechanism-2an-workflow-replay.test.js',
  'ci/mechanism-590-bindings.test.js',
  'ci/mechanism-590-bundled-binding.test.js',
  'ci/mechanism-590-upgrade-identity.test.js',
]);

const AFFECTED_SUITE_MAP = Object.freeze({
  'hooks/scripts/lib/binding-resolver.js': RESOLVER_SUITES,
  'plugins/harness-everything/hooks/scripts/lib/binding-resolver.js': RESOLVER_SUITES,
  'scripts/lib/skill-root.js': HELPER_SUITES,
  'plugins/harness-everything/scripts/lib/skill-root.js': HELPER_SUITES,
  'plugins/harness-everything/skills/experience-bootstrap/scripts/lib/skill-root.js': HELPER_SUITES,
  'plugins/harness-everything/skills/agent-evaluate/scripts/lib/skill-root.js': HELPER_SUITES,
  'plugins/harness-everything/skills/team-run/scripts/lib/skill-root.js': HELPER_SUITES,
  'plugins/harness-everything/skills/skill-find/scripts/lib/skill-root.js': HELPER_SUITES,
  'plugins/harness-everything/skills/harness-everything/scripts/lib/skill-root.js': HELPER_SUITES,
  'plugins/harness-everything/skills/agent-workspace-scaffold/scripts/lib/skill-root.js': HELPER_SUITES,
  'plugins/harness-everything/skills/security-review/scripts/lib/skill-root.js': HELPER_SUITES,
  'plugins/harness-everything/skills/experience-review/scripts/lib/skill-root.js': HELPER_SUITES,
  'plugins/harness-everything/skills/spec-write/scripts/lib/skill-root.js': HELPER_SUITES,
  'plugins/harness-everything/skills/change-verify/scripts/lib/skill-root.js': HELPER_SUITES,
  'plugins/harness-everything/skills/workflow/team-run/scripts/lib/skill-root.js': HELPER_SUITES,
  'plugins/harness-everything/skills/workflow/harness-everything/scripts/lib/skill-root.js': HELPER_SUITES,
  'plugins/harness-everything/skills/workflow/agent-workspace-scaffold/scripts/lib/skill-root.js': HELPER_SUITES,
  'skills/documentation/spec-write/scripts/lib/skill-root.js': HELPER_SUITES,
  'skills/learning/experience-bootstrap/scripts/lib/skill-root.js': HELPER_SUITES,
  'skills/learning/experience-review/scripts/lib/skill-root.js': HELPER_SUITES,
  'skills/skill-authoring/skill-find/scripts/lib/skill-root.js': HELPER_SUITES,
  'skills/verification/agent-evaluate/scripts/lib/skill-root.js': HELPER_SUITES,
  'skills/verification/security-review/scripts/lib/skill-root.js': HELPER_SUITES,
  'skills/verification/change-verify/scripts/lib/skill-root.js': HELPER_SUITES,
  'skills/workflow/team-run/scripts/lib/skill-root.js': HELPER_SUITES,
  'skills/workflow/harness-everything/scripts/lib/skill-root.js': HELPER_SUITES,
  'skills/workflow/agent-workspace-scaffold/scripts/lib/skill-root.js': HELPER_SUITES,
});

function selectAffectedSuites(changedPaths) {
  const selected = new Set();
  for (const changedPath of changedPaths) {
    const suites = Object.hasOwn(AFFECTED_SUITE_MAP, changedPath)
      ? AFFECTED_SUITE_MAP[changedPath]
      : null;
    if (suites) suites.forEach(suite => selected.add(suite));
  }
  return [...selected].sort();
}

module.exports = { AFFECTED_SUITE_MAP, selectAffectedSuites };

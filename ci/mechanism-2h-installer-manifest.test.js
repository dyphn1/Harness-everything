const fs = require('fs');
const path = require('path');
const helper = require('./test-helper');

console.log('\n[2h] Installer manifest and skill bookkeeping...');

const manifestMockWs = helper.tempDir('.mechanism-test-manifest-ws');
fs.mkdirSync(manifestMockWs, { recursive: true });

const manifestHelper = require('../scripts/lib/manifest');
const skillsHelper = require('../scripts/lib/skills');
const testManifestPath = path.join(manifestMockWs, 'manifest.json');

// 1. Verify readManifest of non-existent path
const initialManifest = manifestHelper.readManifest(testManifestPath);
helper.check(
  '2h. readManifest returns fallback structure when file does not exist',
  initialManifest.package === 'harness-everything' && Array.isArray(initialManifest.skills) && initialManifest.skills.length === 0,
  `Got: ${JSON.stringify(initialManifest)}`
);

// 2. Verify recordSkillInstall writes and serializes correctly
manifestHelper.recordSkillInstall(testManifestPath, '1.0.0', 'test-skill', '/path/to/test-skill');
const writtenManifest = manifestHelper.readManifest(testManifestPath);
helper.check(
  '2h. recordSkillInstall successfully records skill information',
  writtenManifest.version === '1.0.0' &&
    writtenManifest.skills.length === 1 &&
    writtenManifest.skills[0].id === 'test-skill' &&
    writtenManifest.skills[0].dirPath === '/path/to/test-skill',
  `Got: ${JSON.stringify(writtenManifest)}`
);

// 3. Verify recordGeneratedSkill and removeGeneratedSkill
manifestHelper.recordGeneratedSkill(testManifestPath, 'gen-skill', '/path/to/gen-skill', 'desc', ['trigger']);
const withGenerated = manifestHelper.readManifest(testManifestPath);
helper.check(
  '2h. recordGeneratedSkill successfully records generated skill with triggers',
  withGenerated.generated &&
    withGenerated.generated.length === 1 &&
    withGenerated.generated[0].id === 'gen-skill' &&
    withGenerated.generated[0].triggers.includes('trigger'),
  `Got: ${JSON.stringify(withGenerated)}`
);

manifestHelper.removeGeneratedSkill(testManifestPath, '/path/to/gen-skill');
const afterRemoveGen = manifestHelper.readManifest(testManifestPath);
helper.check(
  '2h. removeGeneratedSkill removes generated skill correctly',
  afterRemoveGen.generated && afterRemoveGen.generated.length === 0,
  `Got: ${JSON.stringify(afterRemoveGen)}`
);

// 4. Verify isHarnessSkillDir matches correct author
const mockSkillPath = path.join(manifestMockWs, 'mock-skill-folder');
fs.mkdirSync(mockSkillPath, { recursive: true });
const mockSkillMdPath = path.join(mockSkillPath, 'SKILL.md');

fs.writeFileSync(mockSkillMdPath, '---\nauthor: Miya Daniel\n---\n', 'utf8');
const isHarness = skillsHelper.isHarnessSkillDir(mockSkillPath);
helper.check(
  '2h. isHarnessSkillDir detects Harness author correctly',
  isHarness === true,
  `Expected true but got false`
);

// Regression: spec-compliant frontmatter (author nested under metadata:) must
// also be recognized. Guards the getMeta parser in scripts/lib/skills.js.
fs.writeFileSync(mockSkillMdPath, '---\nname: spec-skill\ndescription: x\nlicense: Apache-2.0\nmetadata:\n  author: Miya Daniel\n  version: 0.3.3\n---\n', 'utf8');
const isHarnessSpec = skillsHelper.isHarnessSkillDir(mockSkillPath);
helper.check(
  '2h. isHarnessSkillDir detects author under metadata: (spec format)',
  isHarnessSpec === true,
  `Expected true but got false`
);

fs.writeFileSync(mockSkillMdPath, '---\nauthor: Outsider\n---\n', 'utf8');
const isNotHarness = skillsHelper.isHarnessSkillDir(mockSkillPath);
helper.check(
  '2h. isHarnessSkillDir returns false for foreign authors',
  isNotHarness === false,
  `Expected false but got true`
);

// 5. Verify removeSkillFromManifest removes skill and deletes empty manifest
manifestHelper.removeSkillFromManifest(testManifestPath, '/path/to/test-skill');
helper.check(
  '2h. removeSkillFromManifest cleans up or unlinks empty manifest',
  !fs.existsSync(testManifestPath),
  `Manifest file still exists after removing all entries!`
);

// 6. Verify Fable agent definitions install into the native Claude agent
// directory, preserve a conflicting user file, and are manifest tracked.
const agentTargetDir = path.join(manifestMockWs, 'agents');
const agentManifestPath = path.join(manifestMockWs, 'agent-manifest.json');
fs.mkdirSync(agentTargetDir, { recursive: true });
const conflictPath = path.join(agentTargetDir, 'fable-orchestrator.md');
fs.writeFileSync(conflictPath, '---\nname: fable-orchestrator\n---\nuser-owned\n', 'utf8');
skillsHelper.installAgentsToTarget({
  target: { path: agentTargetDir, label: 'test-agents/', manifestPath: agentManifestPath },
  harnessSourceDir: path.join(__dirname, '..'),
  packageVersion: '1.0.0'
});
const installedAgents = manifestHelper.readManifest(agentManifestPath).agents;
helper.check(
  '2h. Fable agents are manifest tracked without overwriting a conflicting file',
  installedAgents.length === 3 &&
    fs.readFileSync(conflictPath, 'utf8').includes('user-owned') &&
    fs.existsSync(path.join(agentTargetDir, 'fable-verifier.md')),
  `Got: ${JSON.stringify(installedAgents)}`
);

for (const agent of [...installedAgents]) {
  skillsHelper.removeAgent({ ...agent, manifestPath: agentManifestPath });
}
helper.check(
  '2h. Removing Fable agents removes only tracked files and manifest state',
  fs.existsSync(conflictPath) && !fs.existsSync(agentManifestPath),
  `Agent conflict or manifest was removed unexpectedly`
);

const identicalPath = path.join(agentTargetDir, 'fable-verifier.md');
fs.copyFileSync(path.join(__dirname, '..', 'skills', 'workflow', 'fable-mode', 'agents', 'fable-verifier.md'), identicalPath);
skillsHelper.installAgentsToTarget({
  target: { path: agentTargetDir, label: 'test-agents/', manifestPath: agentManifestPath },
  harnessSourceDir: path.join(__dirname, '..'),
  packageVersion: '1.0.0'
});
const secondInstall = manifestHelper.readManifest(agentManifestPath).agents;
helper.check(
  '2h. Pre-existing identical agent is not claimed as Harness-owned',
  secondInstall.length === 2,
  `Got: ${JSON.stringify(secondInstall)}`
);
for (const agent of [...secondInstall]) {
  skillsHelper.removeAgent({ ...agent, manifestPath: agentManifestPath });
}
helper.check(
  '2h. Pre-existing identical agent survives tracked-agent removal',
  fs.existsSync(conflictPath) && fs.existsSync(identicalPath),
  `A pre-existing agent was removed unexpectedly`
);

fs.rmSync(manifestMockWs, { recursive: true, force: true });

helper.finish();

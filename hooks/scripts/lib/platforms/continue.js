const path = require('path');
const fs = require('fs');
const { harnessSkillPatterns } = require('../skill-patterns');

// The reviewed official Continue documentation establishes `.continue/rules/`,
// not a native `SKILL.md` discovery contract. Keep these paths as explicit
// installer adapter targets without claiming that Continue will load them.
module.exports = {
  name: 'continue',
  label: 'Continue.dev',
  getHarnessDir(workspaceRoot) {
    return path.join(workspaceRoot, '.continue', 'harness-everything');
  },
  getStateDir(workspaceRoot) {
    return path.join(this.getHarnessDir(workspaceRoot), 'state');
  },
  getSkillsDir(workspaceRoot) {
    return path.join(workspaceRoot, '.continue', 'skills');
  },
  getIgnorePatterns(workspaceRoot) {
    return ['.continue/harness-everything/', ...harnessSkillPatterns(path.join(workspaceRoot, '.continue', 'skills'), '.continue/skills')];
  },
  isMatch(pattern, trimmedLine) {
    if (trimmedLine === '.continue/' || trimmedLine === '.continue') {
      return true;
    }
    if (pattern === '.continue/harness-everything/') {
      return trimmedLine === '.continue/harness-everything' ||
             trimmedLine === '.continue/harness-everything/';
    }
    return trimmedLine === pattern || trimmedLine === pattern.replace(/\/$/, '');
  },
  isInstalled(workspaceRoot, userHome, isGlobal) {
    if (isGlobal) {
      return fs.existsSync(path.join(userHome, '.continue', 'rules', 'harness.md'));
    }
    return fs.existsSync(path.join(workspaceRoot, '.continue', 'rules', 'harness.md'));
  },
  getSkillsTarget({ workspaceRoot, userHome, isGlobal, manifest }) {
    if (isGlobal) {
      const continueDir = path.join(userHome, '.continue');
      return {
        path: path.join(continueDir, 'skills'),
        label: '~/.continue/skills/',
        manifestPath: manifest.getManifestPath(continueDir),
      };
    } else {
      const continueDir = path.join(workspaceRoot, '.continue');
      return {
        path: path.join(continueDir, 'skills'),
        label: '.continue/skills/',
        manifestPath: manifest.getManifestPath(continueDir),
      };
    }
  },
  install({ isGlobal, targetWorkspaceRoot, userHome, advisory, workspaceRoot }) {
    const targetFile = isGlobal ? path.join(userHome, '.continue', 'rules', 'harness.md') : path.join(targetWorkspaceRoot, '.continue', 'rules', 'harness.md');
    advisory.installContinueRule(targetFile, isGlobal ? '~/.continue/rules/harness.md' : '.continue/rules/harness.md');
  },
  uninstall({ removeLocal, removeGlobal, workspaceRoot, userHome, cleanEmptyDirs }) {
    const advisory = require('../../../../scripts/lib/advisory-text');
    if (removeLocal) {
      advisory.removeContinueRule(path.join(workspaceRoot, '.continue', 'rules', 'harness.md'));
      cleanEmptyDirs(path.join(workspaceRoot, '.continue', 'rules'), [workspaceRoot, userHome]);
    }
    if (removeGlobal) {
      advisory.removeContinueRule(path.join(userHome, '.continue', 'rules', 'harness.md'));
      cleanEmptyDirs(path.join(userHome, '.continue', 'rules'), [userHome]);
    }
  }
};

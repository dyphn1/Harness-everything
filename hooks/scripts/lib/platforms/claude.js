const path = require('path');
const fs = require('fs');

const CLAUDE_PLUGIN_ROOT_TOKEN = '${CLAUDE_PLUGIN_ROOT}';

// Removes legacy static-skill subfolders left behind by the pre-0.2.2 bug
// that installed skills to .claude/harness-everything/skills/ instead of the
// native .claude/skills/, WITHOUT touching skills/generated/ - experience-review
// stores the user's own dynamically-generated skills there (see
// skill-write/SKILL.md §4), and a blind recursive rmSync on the whole
// skills/ folder would silently delete that accumulated learning.
function cleanupLegacySkillsDir(oldSkillsDir) {
  if (!fs.existsSync(oldSkillsDir)) return;
  try {
    const entries = fs.readdirSync(oldSkillsDir, { withFileTypes: true });
    let removedAny = false;
    for (const entry of entries) {
      if (entry.name === 'generated') continue;
      const { isHarnessSkillDir, isShippedSkillName } = require('../../../../scripts/lib/skills');
      if (!entry.isDirectory() || !isShippedSkillName(entry.name) || !isHarnessSkillDir(path.join(oldSkillsDir, entry.name))) {
        console.warn(`  ⚠️ Kept a file that Harness did not write: ${path.join(oldSkillsDir, entry.name)}`);
        continue;
      }
      fs.rmSync(path.join(oldSkillsDir, entry.name), { recursive: true, force: true });
      removedAny = true;
    }
    if (fs.readdirSync(oldSkillsDir).length === 0) fs.rmdirSync(oldSkillsDir);
    if (removedAny) console.log(`  🧹 Cleaned up legacy incorrect local skills folder at: .claude/harness-everything/skills/ (preserved skills/generated/ - experience-review's own dynamic skills)`);
  } catch (e) {
    console.warn(`  ⚠️ Failed to clean up legacy skills folder: ${e.message}`);
  }
}

function resolveClaudeHookCommand(command, harnessSourceDir) {
  return command.replace(/^node\s+"?([^"\s]+)"?/, (match, scriptPath) => {
    let abs;
    if (scriptPath === CLAUDE_PLUGIN_ROOT_TOKEN || scriptPath.startsWith(`${CLAUDE_PLUGIN_ROOT_TOKEN}/`) || scriptPath.startsWith(`${CLAUDE_PLUGIN_ROOT_TOKEN}\\`)) {
      const relative = scriptPath
        .slice(CLAUDE_PLUGIN_ROOT_TOKEN.length)
        .replace(/^[/\\]+/, '');
      abs = path.join(harnessSourceDir, relative);
    } else {
      abs = path.isAbsolute(scriptPath) ? scriptPath : path.join(harnessSourceDir, scriptPath);
    }
    return `node "${abs}"`;
  });
}

// Claude Code has native project-skill directory: .claude/skills/.
// Runtime state converges into .claude/harness-everything/.
module.exports = {
  name: 'claude',
  label: 'Claude Code',
  getHarnessDir(workspaceRoot) { return path.join(workspaceRoot, '.claude', 'harness-everything'); },
  getStateDir(workspaceRoot) { return path.join(this.getHarnessDir(workspaceRoot), 'state'); },
  getSkillsDir(workspaceRoot) { return path.join(workspaceRoot, '.claude', 'skills'); },
  getIgnorePatterns(workspaceRoot) {
    const patterns = ['.claude/harness-everything/'];
    const skillsDir = path.join(workspaceRoot, '.claude', 'skills');
    if (fs.existsSync(skillsDir)) {
      try {
        const entries = fs.readdirSync(skillsDir, { withFileTypes: true });
        for (const entry of entries) {
          if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
          const skillMdPath = path.join(skillsDir, entry.name, 'SKILL.md');
          if (!fs.existsSync(skillMdPath)) continue;
          const content = fs.readFileSync(skillMdPath, 'utf8');
          const authorLine = content.split('\n').find(line => line.trim().startsWith('author:'));
          if (authorLine && authorLine.includes('Miya Daniel')) patterns.push(`.claude/skills/${entry.name}${entry.isSymbolicLink() ? '' : '/'}`); // git takes a link for a file
        }
      } catch (e) {
        // Fallback or ignore to prevent breaking execution
      }
    }
    // Agent names such as reviewer are common, so only files the installer recorded count as ours.
    const agentsDir = path.join(workspaceRoot, '.claude', 'agents');
    try {
      const { agents = [] } = JSON.parse(fs.readFileSync(path.join(this.getHarnessDir(workspaceRoot), 'manifest.json'), 'utf8'));
      for (const { filePath } of agents) {
        if (path.dirname(filePath) === agentsDir && fs.existsSync(filePath)) patterns.push(`.claude/agents/${path.basename(filePath)}`);
      }
    } catch (e) {
      // No manifest means no agents installed here.
    }
    return patterns;
  },
  isMatch(pattern, trimmedLine) {
    if (trimmedLine === '.claude/' || trimmedLine === '.claude') return true;
    if (pattern === '.claude/harness-everything/') {
      return trimmedLine === '.claude/harness-everything' || trimmedLine === '.claude/harness-everything/';
    }
    return trimmedLine === pattern || trimmedLine === pattern.slice(0, -1);
  },
  isInstalled(workspaceRoot, userHome, isGlobal) {
    return fs.existsSync(path.join(isGlobal ? userHome : workspaceRoot, '.claude', 'settings.json'));
  },
  getSkillsTarget({ workspaceRoot, userHome, isGlobal, manifest }) {
    const claudeDir = isGlobal ? path.join(userHome, '.claude') : path.join(workspaceRoot, '.claude');
    return {
      path: path.join(claudeDir, 'skills'),
      label: isGlobal ? '~/.claude/skills/' : '.claude/skills/',
      manifestPath: manifest.getManifestPath(claudeDir)
    };
  },
  getAgentsTarget({ workspaceRoot, userHome, isGlobal, manifest }) {
    const claudeDir = isGlobal ? path.join(userHome, '.claude') : path.join(workspaceRoot, '.claude');
    return {
      path: path.join(claudeDir, 'agents'),
      label: isGlobal ? '~/.claude/agents/' : '.claude/agents/',
      manifestPath: manifest.getManifestPath(claudeDir)
    };
  },
  install({ isGlobal, targetWorkspaceRoot, harnessSourceDir, harnessRuntimeRoot = harnessSourceDir, packageVersion, claudeHooks, manifest }) {
    const userHome = require('os').homedir();
    const claudeDir = isGlobal ? path.join(userHome, '.claude') : path.join(targetWorkspaceRoot, '.claude');
    if (!fs.existsSync(claudeDir)) {
      fs.mkdirSync(claudeDir, { recursive: true });
      console.log(`  Created ${isGlobal ? '~/.claude' : '.claude'} directory`);
    }
    const claudeSettingsFile = path.join(claudeDir, 'settings.json');
    let claudeConfig = {};
    let before = '';
    if (fs.existsSync(claudeSettingsFile)) {
      try {
        before = fs.readFileSync(claudeSettingsFile, 'utf8');
        claudeConfig = JSON.parse(before);
      } catch (e) {
        throw new Error(`Refusing to modify malformed ${isGlobal ? '~/' : ''}.claude/settings.json: ${e.message}`);
      }
    }

    const sourceHooksFile = path.join(harnessRuntimeRoot, 'hooks', 'hooks.json');
    if (fs.existsSync(sourceHooksFile)) {
      const sourceHooksObj = JSON.parse(fs.readFileSync(sourceHooksFile, 'utf8'));
      const resolvedHooks = {};
      for (const [hookType, hookList] of Object.entries(sourceHooksObj.hooks || {})) {
        resolvedHooks[hookType] = hookList.map(hookItem => {
          const cloned = JSON.parse(JSON.stringify(hookItem));
          if (cloned.hooks) {
            cloned.hooks = cloned.hooks.map(h => {
              if (h.type === 'command' && h.command) {
                h.command = resolveClaudeHookCommand(h.command, harnessRuntimeRoot);
              }
              return h;
            });
          }
          cloned.harness = { package: manifest.PACKAGE_NAME, version: packageVersion, author: manifest.HARNESS_AUTHOR };
          return cloned;
        });
      }
      claudeHooks.mergeHarnessHooks(claudeConfig, resolvedHooks);
    }

    fs.writeFileSync(claudeSettingsFile, require('../../../../scripts/lib/claude-hooks').settingsText(claudeConfig, before), 'utf8');
    console.log(`  ✅ Claude Code hooks: ${isGlobal ? '~/' : ''}.claude/settings.json`);
    cleanupLegacySkillsDir(path.join(claudeDir, 'harness-everything', 'skills'));
  },
  uninstall({ removeLocal, removeGlobal, workspaceRoot, userHome, claudeHooks, cleanEmptyDirs }) {
    if (removeLocal) {
      const localSettingsFile = path.join(workspaceRoot, '.claude', 'settings.json');
      claudeHooks.removeHarnessHooks(localSettingsFile);
      cleanupLegacySkillsDir(path.join(workspaceRoot, '.claude', 'harness-everything', 'skills'));
    }
    if (removeGlobal) {
      const globalSettingsFile = path.join(userHome, '.claude', 'settings.json');
      claudeHooks.removeHarnessHooks(globalSettingsFile);
      cleanEmptyDirs(path.join(userHome, '.claude'), [userHome]);
    }
  },
  resolveHookCommand(command, harnessSourceDir) {
    return resolveClaudeHookCommand(command, harnessSourceDir);
  }
};

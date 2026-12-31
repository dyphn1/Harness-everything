#!/usr/bin/env node
/**
 * Lightweight, non-intrusive installer for Harness OS.
 * Detects the local project layout (Claude Code, Cursor, etc.)
 * and merges the Harness hook definitions safely without destroying user configs.
 *
 * Placement rule: a platform's own native file/folder (`.claude/settings.json`,
 * `.cursorrules`, `.cursor/skills/`, etc.) is never moved - it lives exactly
 * where that platform expects it. Anything Harness itself needs that has no
 * native home (install manifest, runtime hook state, and - only for Claude,
 * which has no native project-skill directory - the installed skill copies)
 * converges into one exclusively-owned subfolder per platform:
 * `<platform-dir>/harness-everything/`. Nothing else ever creates a directory
 * literally named "harness-everything", so it can be added or removed as a
 * unit without touching anything else in that platform's directory.
 *
 * This file only orchestrates the install/uninstall flow (CLI parsing,
 * interactive prompts, sequencing). Each concern it delegates to lives in
 * scripts/lib/: skill discovery & manifest-tracked install/removal
 * (lib/skills.js, lib/manifest.js), Claude Code hook merge/removal
 * (lib/claude-hooks.js), advisory-file injection for hookless platforms
 * (lib/advisory-text.js), .gitignore/empty-dir housekeeping (lib/gitignore.js),
 * and the terminal picker widgets (lib/prompts.js).
 */

const fs = require('fs');
const path = require('path');

const { getWorkspaceRoot, getWorkspaceStateDir, getUserPromptsDir, displayPath } = require('./lib/workspace');
const packageCommand = args => require('../v2/lib/paths').packageCommand(args); // loaded only when a hint is printed
const { interactiveSelect, interactiveSingleSelect } = require('./lib/prompts');
const advisory = require('./lib/advisory-text');
const claudeHooks = require('./lib/claude-hooks');
const manifest = require('./lib/manifest');
const skills = require('./lib/skills');
const { ensureWorkspaceGitignorePatterns, removeWorkspaceExcludePatterns, listWorktreeRoots, cleanEmptyDirs } = require('./lib/gitignore');

const userHome = require('os').homedir();
const isInHome = skill => skill.scope.startsWith('global');
// One skill can lie in several folders: a copy for all hosts and a link for each host.
const countSkills = list => new Set(list.map(skill => `${isInHome(skill)} ${skill.id}`)).size;
const detectedWorkspaceRoot = getWorkspaceRoot();
// Global installs are valid outside a repository, but the module still needs
// a non-null path while it evaluates local-detection helpers. Keep this
// fallback private to global mode; main() rejects non-global work from a
// directory whose workspace identity cannot be resolved.
const workspaceRoot = detectedWorkspaceRoot || path.resolve(process.cwd());
const harnessPackageRoot = path.resolve(__dirname, '..');
const harnessSourceDir = fs.existsSync(path.join(harnessPackageRoot, 'plugin.json')) &&
  fs.existsSync(path.join(harnessPackageRoot, 'skills'))
  ? path.join(harnessPackageRoot, 'skills')
  : harnessPackageRoot;
const packageManifestPath = fs.existsSync(path.join(harnessPackageRoot, 'package.json'))
  ? path.join(harnessPackageRoot, 'package.json')
  : path.join(harnessPackageRoot, 'plugin.json');
const packageVersion = require(packageManifestPath).version;

function installedLocalIgnorePatterns(workspaceRoot, selected = {}) {
  const patterns = [];
  for (const root of listWorktreeRoots(workspaceRoot)) {
    for (const platform of platformModules) {
      let installed = root === workspaceRoot && selected[platform.name];
      try {
        installed ||= typeof platform.isInstalled === 'function' && platform.isInstalled(root, userHome, false);
      } catch (_) { installed = true; } // an entry too many hides nothing of the user; a missing one lets `git add -A` take our files
      if (!installed || typeof platform.getIgnorePatterns !== 'function') continue;
      for (const pattern of platform.getIgnorePatterns(root)) if (!patterns.includes(pattern)) patterns.push(pattern);
    }
    const cursorRules = path.join(root, '.cursorrules');
    if (fs.existsSync(cursorRules) && fs.readFileSync(cursorRules, 'utf8').includes('<!-- The Harness installer made this file. Without other content, uninstall removes it. -->')) {
      if (!patterns.includes('.cursorrules')) patterns.push('.cursorrules');
    }
  }
  return patterns;
}

let platformModules = [];
try {
  platformModules = require(path.join(__dirname, '../hooks/scripts/lib/platforms'));
} catch (e) {
  platformModules = []; // Best-effort - gitignore hints and state cleanup degrade gracefully without it.
}

const OPTIONS = {
  install: ['--local', '--claude', '--cursor', '--copilot', '--codex', '--continue', '--hermes', '--all', '--global', '-g', '--yes', '-y', '--no-skills', '--symlink', '--copy', '--skill', '--skills'],
  add: ['--global', '-g', '--yes', '-y', '--symlink', '--copy', '--skill', '--skills'],
  uninstall: ['--local', '--global', '-g', '--skills', '--yes', '-y'],
};

async function main() {
  const args = process.argv;
  const command = args[2] || 'install'; // 'install', 'add', 'skills', etc.
  // A mistyped option must not start a different install than the one that was meant.
  const unknown = args.slice(3).find(arg => arg.startsWith('-') && !(OPTIONS[['skill', 'skills'].includes(command) ? 'add' : command] || OPTIONS.install).includes(arg));
  if (unknown) throw new Error(`unknown option ${unknown}; see ${packageCommand(`${command} --help`)}`);

  // Reject an invalid source registration before platform files, manifests or
  // installed copies can be changed. Uninstall remains usable after removal.
  if (command !== 'uninstall') skills.validateReleaseInventory(harnessSourceDir);

  const isInteractive = process.stdin.isTTY && process.stdout.isTTY;
  const hasClaudeFlag = args.includes('--claude');
  const hasCursorFlag = args.includes('--cursor');
  const hasCopilotFlag = args.includes('--copilot');
  const hasCodexFlag = args.includes('--codex');
  const hasContinueFlag = args.includes('--continue');
  const hasHermesFlag = args.includes('--hermes');
  const hasAllFlag = args.includes('--all');
  const hasGlobalFlag = args.includes('--global') || args.includes('-g');
  if (command === 'install' && hasGlobalFlag && args.includes('--local')) throw new Error('Choose either --local or --global.');
  const hasYesFlag = args.includes('-y') || args.includes('--yes');
  // Self-heal repair mode: configure the platform touchpoints (advisory text,
  // hooks settings, gitignore patterns) WITHOUT copying any skills into the
  // workspace - skill installation is an explicit user choice, never a
  // side effect of a background repair.
  const hasNoSkillsFlag = args.includes('--no-skills');
  if (!detectedWorkspaceRoot && !hasGlobalFlag) {
    throw new Error(command === 'uninstall'
      ? 'this folder is not in a git repository; run it in the project, or pass --global for your home folder'
      : 'this folder is not in a git repository; run it in a project, or pass --global to install in your home folder');
  }
  const hasAnyPlatformFlag = hasClaudeFlag || hasCursorFlag || hasCopilotFlag || hasCodexFlag || hasContinueFlag || hasHermesFlag || hasAllFlag;
  // #49: default 'auto' tries a junction (Windows) / symlink (elsewhere) into
  // one canonical per-scope copy and silently falls back to an independent
  // physical copy per target if that fails. --copy/--symlink override the
  // auto-detection explicitly - --symlink surfaces a link failure as an
  // error instead of silently falling back, since the user asked for it.
  const linkMode = args.includes('--copy') ? 'copy' : args.includes('--symlink') ? 'symlink' : 'auto';

  let requestedSkills = ['add', 'skill', 'skills'].includes(command)
    ? args.slice(3).filter(arg => !arg.startsWith('-'))
    : [];

  args.forEach((arg, i) => {
    if (!['--skill', '--skills'].includes(arg) || command === 'uninstall') return;
    const name = args[i + 1];
    if (name && !name.startsWith('-')) requestedSkills.push(name);
    else throw new Error(`${arg} needs a name; see ${packageCommand(`${command} --help`)}`);
  });

  const claudeExists = fs.existsSync(path.join(workspaceRoot, '.claude'));
  const cursorExists = fs.existsSync(path.join(workspaceRoot, '.cursorrules'));
  const copilotExists = fs.existsSync(path.join(workspaceRoot, '.github', 'copilot-instructions.md')) || fs.existsSync(path.join(workspaceRoot, '.github'));
  const codexExists = fs.existsSync(path.join(workspaceRoot, 'AGENTS.md'));
  const continueExists = fs.existsSync(path.join(workspaceRoot, '.continue'));
  const hermesExists = fs.existsSync(path.join(workspaceRoot, '.hermes.md'));
  const detectedAny = claudeExists || cursorExists || copilotExists || codexExists || continueExists || hermesExists;

  if (command === 'uninstall') {
    await runUninstall({ hasYesFlag, args, isInteractive });
    return;
  }

  let targets = {
    claude: false,
    cursor: false,
    copilot: false,
    codex: false,
    continue: false,
    hermes: false
  };
  let chosenSkills = [];
  let isGlobal = hasGlobalFlag;

  const chooseRequested = () => {
    const availableSkills = skills.getAvailableSkills(harnessSourceDir);
    for (const skillName of requestedSkills) {
      const id = skills.currentSkillId(harnessSourceDir, skillName);
      if (id && availableSkills.includes(id)) {
        if (id !== skillName) console.log(`Skill "${skillName}" is now "${id}".`);
        if (!chosenSkills.includes(id)) chosenSkills.push(id);
      } else {
        console.error(`⚠️ Skill "${skillName}" not found. Skipping.`);
      }
    }
    if (chosenSkills.length === 0) throw new Error(`none of these skills exists; "${packageCommand('add')}" without a name shows them`);
  };

  const runInteractively = isInteractive && !hasYesFlag && !hasAnyPlatformFlag && (['install', 'skill', 'skills'].includes(command) && requestedSkills.length === 0);

  if (runInteractively) {
    console.log('Harness Everything: setup');

    // Step 1: Choose platforms
    const steps = hasNoSkillsFlag ? 2 : 3;
    console.log(`\nStep 1 of ${steps}: which hosts do you use?`);
    const platformItems = [
      { id: 'claude', name: `Claude Code (hooks)${claudeExists ? ' - found here' : ''}`, checked: claudeExists || !detectedAny },
      { id: 'cursor', name: `Cursor (.cursorrules)${cursorExists ? ' - found here' : ''}`, checked: cursorExists },
      { id: 'copilot', name: `GitHub Copilot (.github/copilot-instructions.md)${copilotExists ? ' - found here' : ''}`, checked: copilotExists },
      { id: 'codex', name: `Codex (AGENTS.md)${codexExists ? ' - found here' : ''}`, checked: codexExists },
      { id: 'continue', name: `Continue.dev (.continue/rules)${continueExists ? ' - found here' : ''}`, checked: continueExists },
      { id: 'hermes', name: `Hermes Agent (.hermes.md)${hermesExists ? ' - found here' : ''}`, checked: hermesExists }
    ];
    const selectedPlatforms = await interactiveSelect(platformItems);
    selectedPlatforms.forEach(p => {
      targets[p.id] = p.checked;
    });
    if (!selectedPlatforms.some(p => p.checked)) {
      console.log('No host selected. Nothing was installed.');
      return;
    }

    // Step 2: Choose skills
    if (!hasNoSkillsFlag) {
      const availableSkills = skills.getAvailableSkills(harnessSourceDir);
      console.log('\nStep 2 of 3: which skills?');
      const skillItems = availableSkills.map(s => {
        const info = skills.getSkillInfo(harnessSourceDir, s);
        // Pre-check all skills (install all by default)
        const required = skills.REQUIRED_CORE_SKILLS.includes(s);
        return {
          id: s,
          name: required ? `${s} (required)` : s,
          description: info ? info.description : '',
          required,
          checked: true
        };
      });
      const selectedSkills = await interactiveSelect(skillItems, 12);
      chosenSkills = selectedSkills.filter(s => s.checked).map(s => s.id);
    }

    // Step 3: Choose global vs local location
    console.log(`\nStep ${steps} of ${steps}: where?`);
    const locationItems = [
      { id: 'local', name: 'This project', checked: true },
      { id: 'global', name: 'Your home folder, for all projects', checked: false }
    ];
    const chosenLocationId = await interactiveSingleSelect(locationItems);
    isGlobal = chosenLocationId === 'global';
  } else {
    // Non-interactive/bypass mode
    isGlobal = hasGlobalFlag;

    if (['add', 'skill', 'skills'].includes(command)) {
      if (requestedSkills.length > 0) {
        chooseRequested();
      } else if (command === 'add') {
        for (const id of skills.getAvailableSkills(harnessSourceDir)) console.log(`${id}: ${skills.getSkillInfo(harnessSourceDir, id)?.description || ''}`.slice(0, 110));
        console.log(`\nNothing was installed. Add some with "${packageCommand('add <name>')}", or all with "${packageCommand('install')}".`);
        return;
      } else {
        chosenSkills = skills.getAvailableSkills(harnessSourceDir);
      }

      if (!isGlobal) {
        targets.claude = claudeExists;
        targets.cursor = cursorExists;
        targets.copilot = copilotExists;
        targets.codex = codexExists;
        targets.continue = continueExists;
        targets.hermes = hermesExists;
        if (!detectedAny) {
          targets.claude = true;
        }
      }
    } else {
      if (hasAnyPlatformFlag) {
        if (hasAllFlag) {
          targets.claude = true;
          targets.cursor = true;
          targets.copilot = true;
          targets.codex = true;
          targets.continue = true;
          targets.hermes = true;
        } else {
          targets.claude = hasClaudeFlag;
          targets.cursor = hasCursorFlag;
          targets.copilot = hasCopilotFlag;
          targets.codex = hasCodexFlag;
          targets.continue = hasContinueFlag;
          targets.hermes = hasHermesFlag;
        }
      } else {
        if (detectedAny) {
          targets.claude = claudeExists;
          targets.cursor = cursorExists;
          targets.copilot = copilotExists;
          targets.codex = codexExists;
          targets.continue = continueExists;
          targets.hermes = hermesExists;
        } else {
          targets.claude = true;
        }
      }
      if (hasNoSkillsFlag) chosenSkills = [];
      else if (requestedSkills.length > 0) chooseRequested();
      else chosenSkills = skills.getAvailableSkills(harnessSourceDir);
    }
  }

  // Ensure harness-everything is ALWAYS included in chosenSkills
  if (!hasNoSkillsFlag) {
    for (const required of skills.REQUIRED_CORE_SKILLS) {
      if (!chosenSkills.includes(required)) chosenSkills.push(required);
    }
  }

  // If no targets selected at all, exit
  if (!targets.claude && !targets.cursor && !targets.copilot && !targets.codex && !targets.continue && !targets.hermes && !isGlobal) {
    console.log('No host selected. Nothing was installed.');
    process.exit(0);
  }

  const targetWorkspaceRoot = isGlobal ? path.join(userHome, '.agents') : workspaceRoot;

  console.log(`\nInstalling Harness ${packageVersion} in ${isGlobal ? 'your home folder' : 'this project'}`);

  let claudeHooksSkipped = false;
  for (const platform of platformModules) {
    if (targets[platform.name] && typeof platform.install === 'function') {
      const result = platform.install({
        isGlobal,
        targetWorkspaceRoot,
        harnessSourceDir,
        harnessRuntimeRoot: harnessPackageRoot,
        packageVersion,
        getUserPromptsDir,
        advisory,
        claudeHooks,
        manifest,
        userHome,
        workspaceRoot
      });
      if (platform.name === 'claude' && result?.hooksSkipped) claudeHooksSkipped = true;
    }
  }

  // Install chosen skills. Every platform's skills stay at that platform's
  // own native location (unchanged) EXCEPT Claude, which has its copy under
  // .claude/skills/. Each platform's manifest.json tracks its own.
  if (chosenSkills.length > 0) {
    const targetDirs = [];
    const addedPaths = new Set();
    for (const platform of platformModules) {
      if (targets[platform.name]) {
        if (typeof platform.getSkillsTarget === 'function') {
          const tgt = platform.getSkillsTarget({ workspaceRoot, userHome, isGlobal, manifest });
          if (tgt && tgt.path && !addedPaths.has(tgt.path)) {
            targetDirs.push(tgt);
            addedPaths.add(tgt.path);
          }
        }
      }
    }

    const canonicalDir = skills.getCanonicalSkillsDir({ isGlobal, workspaceRoot, userHome });
    // Without a host the copy in the shared folder is the installation, with a record of its own.
    if (!targetDirs.length) targetDirs.push({ path: canonicalDir, label: '~/.agents/skills/', manifestPath: manifest.getManifestPath(path.join(userHome, '.agents')) });
    skills.installSkillsToTargets({ chosenSkills, targetDirs, harnessSourceDir, packageVersion, canonicalDir, linkMode, workspaceRoot, userHome });

    // Claude Code discovers named agents from .claude/agents/, not from a
    // nested skill directory. Keep the source copies in team-run for plugin
    // distribution, and also install them into Claude's native agent folder.
    if (chosenSkills.includes('team-run') && targets.claude) {
      const claudePlatform = platformModules.find(platform => platform.name === 'claude');
      if (claudePlatform && typeof claudePlatform.getAgentsTarget === 'function') {
        const agentTarget = claudePlatform.getAgentsTarget({ workspaceRoot, userHome, isGlobal, manifest });
        skills.installAgentsToTarget({ target: agentTarget, harnessSourceDir, packageVersion });
      }
    }
  }

  if (!isGlobal) {
    const patternsToIgnore = installedLocalIgnorePatterns(workspaceRoot, targets);
    if (patternsToIgnore.length === 0) {
      // Fallback if platform modules failed to load entirely.
      if (targets.claude) patternsToIgnore.push('.claude/harness-everything/');
      if (targets.cursor) patternsToIgnore.push('.cursor/harness-everything/', '.cursor/skills/');
      if (targets.copilot) patternsToIgnore.push('.github/harness-everything/', '.github/skills/');
      if (targets.codex) patternsToIgnore.push('.codex/harness-everything/', '.codex/skills/');
      if (targets.continue) patternsToIgnore.push('.continue/harness-everything/', '.continue/skills/');
    }

    // The local canonical skills store (#49) is new territory - .agents/
    // wasn't previously a Harness-owned local directory - so it needs its
    // own ignore pattern rather than relying on any platform's own list.
    if (chosenSkills.length > 0 && linkMode !== 'copy') {
      const canonicalDir = skills.getCanonicalSkillsDir({ isGlobal: false, workspaceRoot, userHome });
      if (fs.existsSync(canonicalDir)) {
        patternsToIgnore.push('.agents/skills/');
      }
    }

    ensureWorkspaceGitignorePatterns(workspaceRoot, patternsToIgnore);
  }

  // Only Claude Code gets hooks from this installer; the other hosts read rules and skills.
  console.log(`\nDone. ${targets.claude && !claudeHooksSkipped ? 'Start a new Claude Code session: the next larger request shows a Harness Status block.' : 'Start a new session so that the host reads what was installed.'}`);
  console.log(`Check it:  ${packageCommand(`verify-install${isGlobal ? ' --global' : ''}`)}\nRemove it: ${packageCommand('uninstall')}`);
  // Last, so that the list of skills does not push it off the screen.
  if (claudeHooksSkipped) {
    const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    console.log(`
WARN Claude Code hooks were NOT installed: npx runs from a cache that npm can delete.
     To get the hooks, use one of these:
       Plugin, for all projects:
         ${npx} harness-everything update
       ${isGlobal ? 'Hooks in your home folder' : 'Only this project'}:
         ${npm} install -g harness-everything
         harness install --claude${isGlobal ? ' --global' : ' --local'}`);
  }
}

async function runUninstall({ hasYesFlag, args, isInteractive }) {
  const localHarnessDirs = platformModules
    .filter(p => typeof p.getHarnessDir === 'function')
    .map(p => p.getHarnessDir(workspaceRoot));

  const localInstalled = fs.existsSync(path.join(workspaceRoot, '.harness')) || // legacy pre-reorg root
                         localHarnessDirs.some(d => fs.existsSync(d)) ||
                         fs.existsSync(path.join(workspaceRoot, '.claude', 'settings.json')) ||
                         fs.existsSync(path.join(workspaceRoot, '.cursorrules')) ||
                         fs.existsSync(path.join(workspaceRoot, '.github', 'copilot-instructions.md')) ||
                         fs.existsSync(path.join(workspaceRoot, 'AGENTS.md')) ||
                         fs.existsSync(path.join(workspaceRoot, '.continue', 'rules', 'harness.md')) ||
                         fs.existsSync(path.join(workspaceRoot, '.hermes.md'));

  const globalAgentsDir = path.join(userHome, '.agents');
  const globalHarnessDir = manifest.getHarnessDir(globalAgentsDir);
  const globalInstalled = fs.existsSync(globalHarnessDir) ||
                          fs.existsSync(path.join(userHome, '.claude', 'settings.json')) ||
                          fs.existsSync(path.join(userHome, '.cursorrules')) ||
                          fs.existsSync(path.join(userHome, '.continue', 'rules', 'harness.md')) ||
                          fs.existsSync(path.join(getUserPromptsDir(), 'harness.instructions.md')) ||
                          fs.existsSync(path.join(getUserPromptsDir(), 'harness.agent.md'));

  const installedSkills = skills.getInstalledSkills(workspaceRoot, userHome);
  const installedAgents = skills.getInstalledAgents(workspaceRoot, userHome);

  console.log('Harness Everything: uninstall');

  let removeLocal = false;
  let removeGlobal = false;
  let removeSkills = false;
  let inHome; // where skills go; the menu follows the places chosen there
  let inProject;

  const hasLocalFlag = args.includes('--local');
  const hasGlobalUninstallFlag = args.includes('--global') || args.includes('-g');
  const hasSkillsUninstallFlag = args.includes('--skills');
  // #48: any explicit scope flag wins over the interactive menu, even with a
  // TTY attached - so `uninstall --local --global --skills` actually does
  // what it says instead of being silently swapped for the checkbox menu
  // (where only -y previously had that effect). Only a truly bare `uninstall`
  // (no flags at all) still goes interactive when a TTY is available.
  const hasAnyScopeFlag = hasYesFlag || hasLocalFlag || hasGlobalUninstallFlag || hasSkillsUninstallFlag;
  const runInteractively = isInteractive && !hasAnyScopeFlag;

  if (!runInteractively && !hasAnyScopeFlag) {
    // #48: no flags AND no interactive terminal to fall back on - this used
    // to silently do nothing while still printing "UNINSTALL COMPLETE!".
    // Fail loudly instead so a non-TTY invocation (npx in some shells/CI/
    // piped input) never looks like a successful no-op.
    console.error('Uninstall failed: say what to remove, because there is no terminal for the menu.');
    console.error(`  this project:                       ${packageCommand('uninstall --local --skills')}`);
    console.error(`  this project and your home folder:  ${packageCommand('uninstall --local --global --skills')}`);
    process.exit(1);
  }

  if (runInteractively) {
    const choices = [];
    if (localInstalled) {
      choices.push({ id: 'local', name: 'Hooks and rules of this project', checked: true });
    }
    if (globalInstalled) {
      choices.push({ id: 'global', name: 'Hooks and rules in your home folder (all projects)', checked: false });
    }

    if (choices.length > 0) {
      console.log('\nWhat should be removed?');
      const selectedScopes = await interactiveSelect(choices);
      removeLocal = selectedScopes.some(s => s.id === 'local' && s.checked);
      removeGlobal = selectedScopes.some(s => s.id === 'global' && s.checked);
    } else {
      console.log('\nNo hooks or rules of Harness were found here or in your home folder.');
    }

    if (installedSkills.length > 0) {
      const inHome = countSkills(installedSkills.filter(isInHome));
      const places = [[countSkills(installedSkills.filter(s => !isInHome(s))), 'in this project'], [inHome, 'in your home folder']].filter(([n]) => n).map(([n, where]) => `${n} ${where}`);
      console.log(`\nSkills: ${places.join(', ')}. Remove them?`);
      const skillChoiceItems = [
        { id: 'all', name: 'Remove all', checked: true },
        { id: 'select', name: 'Choose the ones to remove', checked: false },
        { id: 'none', name: 'Keep them', checked: false }
      ];
      const skillAction = await interactiveSingleSelect(skillChoiceItems);

      if (skillAction === 'all') {
        removeSkills = true;
      } else if (skillAction === 'select') {
        const selectSkillItems = installedSkills.map(s => ({
          id: s.dirPath,
          name: `${s.id} (${s.scope})`,
          checked: true,
          _entry: s
        }));
        const chosenSkillsToRemove = await interactiveSelect(selectSkillItems);
        console.log(`  ✅ ${countSkills(chosenSkillsToRemove.filter(item => item.checked).map(item => item._entry))} skills removed`);
        for (const item of chosenSkillsToRemove) {
          if (item.checked) {
            skills.removeSkill(item._entry, { workspaceRoot, userHome });
            cleanEmptyDirs(item._entry.parentPath, [workspaceRoot, userHome]);
          }
        }
      }
    }
  } else {
    // Only the options say where; what is installed there changes nothing. Without a place it is this
    // project: a "yes" never reaches the home folder, which every project shares.
    inHome = hasGlobalUninstallFlag;
    inProject = hasLocalFlag || !hasGlobalUninstallFlag;
    removeLocal = hasLocalFlag || (hasYesFlag && inProject);
    removeGlobal = hasGlobalUninstallFlag;
    removeSkills = hasYesFlag || hasSkillsUninstallFlag;
  }

  if (removeLocal) {
    console.log('\nRemoving Harness from this project');

    for (const platform of platformModules) {
      if (typeof platform.uninstall === 'function') {
        platform.uninstall({
          removeLocal: true,
          removeGlobal: false,
          workspaceRoot,
          userHome,
          getUserPromptsDir,
          cleanEmptyDirs,
          claudeHooks
        });
      }

      if (typeof platform.getStateDir === 'function') {
        // Legacy per-workspace state dir (pre-#42) - almost always already
        // gone by the time uninstall runs, since the first hook invocation
        // after the fix migrates it into the global home below. Kept as a
        // no-op-in-the-common-case safety net for a workspace that was
        // never actually used since upgrading.
        const stateDir = platform.getStateDir(workspaceRoot);
        if (fs.existsSync(stateDir)) {
          fs.rmSync(stateDir, { recursive: true, force: true });
          console.log(`  ✅ Removed local ${path.relative(workspaceRoot, stateDir).replace(/\\/g, '/')}/ directory`);
        }
      }
    }

    // Runtime state for this workspace now lives outside it entirely, under
    // ~/.agents/harness-everything/workspaces/<key>/ (issue #42) - remove
    // this workspace's slice of it too, so uninstalling doesn't leave an
    // orphaned global state dir behind.
    const globalWorkspaceStateDir = getWorkspaceStateDir(workspaceRoot);
    if (fs.existsSync(globalWorkspaceStateDir)) {
      fs.rmSync(globalWorkspaceStateDir, { recursive: true, force: true });
      console.log(`  ✅ State of this project: ${displayPath(globalWorkspaceStateDir)}`);
    }

    // Early versions kept a manifest and skill copies in .harness/. Today the project's own lessons and
    // verify.json live there, so only a manifest of ours goes; old skill copies are in the list of skills below.
    const legacyHarnessDir = path.join(workspaceRoot, '.harness');
    const legacyManifest = path.join(legacyHarnessDir, 'manifest.json');
    if (fs.lstatSync(legacyHarnessDir, { throwIfNoEntry: false })?.isDirectory()) {
      let owner = null;
      try { owner = JSON.parse(fs.readFileSync(legacyManifest, 'utf8')).package; } catch { /* not there, or not ours */ }
      if (owner === 'harness-everything') fs.rmSync(legacyManifest);
      cleanEmptyDirs(legacyHarnessDir, [workspaceRoot, userHome]);
    }

    // Remove Harness's local-only ignore section (.git/info/exclude) and any
    // legacy banner block older installers appended to the working-tree
    // .gitignore. Only ever touches Harness-owned lines.
    removeWorkspaceExcludePatterns(workspaceRoot, installedLocalIgnorePatterns(workspaceRoot));

    const localAgents = installedAgents.filter(entry => entry.scope.startsWith('local'));
    for (const agent of localAgents) skills.removeAgent(agent);
    if (localAgents.length) console.log(`  ✅ ${localAgents.length} agents removed`);
    cleanEmptyDirs(path.join(workspaceRoot, '.claude', 'agents'), [workspaceRoot, userHome]);
  }

  if (removeGlobal) {
    console.log('\nRemoving Harness from your home folder');

    for (const platform of platformModules) {
      if (typeof platform.uninstall === 'function') {
        platform.uninstall({
          removeLocal: false,
          removeGlobal: true,
          workspaceRoot,
          userHome,
          getUserPromptsDir,
          cleanEmptyDirs,
          claudeHooks
        });
      }
    }

    // ~/.agents is a shared directory - other tools or the user's own files
    // may live there. Never touch it directly; only clean up the
    // harness-everything/ subfolder (manifest bookkeeping) and the skills/
    // subfolder this package exclusively owns, and only once each is
    // actually empty (manifest.json is removed automatically by the
    // skills-removal step below once no skills remain in it).
    cleanEmptyDirs(path.join(globalAgentsDir, 'skills'), [userHome]);
    cleanEmptyDirs(globalHarnessDir, [userHome]);

    const globalAgents = installedAgents.filter(entry => entry.scope.startsWith('global'));
    for (const agent of globalAgents) skills.removeAgent(agent);
    if (globalAgents.length) console.log(`  ✅ ${globalAgents.length} agents removed`);
    cleanEmptyDirs(path.join(userHome, '.claude', 'agents'), [workspaceRoot, userHome]);
    cleanEmptyDirs(globalHarnessDir, [userHome]);
  }

  if (removeSkills && installedSkills.length > 0) {
    // This block is only reached via a bulk "remove everything detected"
    // path (interactive "all", or the non-interactive -y/--skills bypass) -
    // never via the interactive per-item picker, which already removes
    // exactly what the user checked. A bulk sweep must not reach into the
    // real global home directory unless the user separately opted into
    // global scope (same rule as the config removal above). Every entry in
    // `installedSkills` is already manifest-tracked (or, for legacy
    // installs, author-marker-verified) - see lib/skills.js - so this never
    // touches a skill Harness didn't install.
    const skillsToRemove = installedSkills.filter(s => isInHome(s) ? inHome ?? removeGlobal : inProject ?? (removeLocal || !removeGlobal));
    const kept = installedSkills.filter(s => !skillsToRemove.includes(s));
    const keptInHome = countSkills(kept.filter(isInHome)), keptHere = countSkills(kept.filter(s => !isInHome(s)));

    const removed = [];
    for (const skill of skillsToRemove) {
      // pathPresent (not bare existsSync) so a dangling link - its canonical
      // target already gone - still gets its manifest row cleaned up instead
      // of being silently skipped forever.
      if (skills.pathPresent(skill.dirPath)) {
        skills.removeSkill(skill, { workspaceRoot, userHome });
        removed.push(skill);
        cleanEmptyDirs(skill.parentPath, [workspaceRoot, userHome]);
      }
    }
    console.log(`  ✅ ${countSkills(removed)} skills removed`);
    if (keptInHome) console.log(`  ${keptInHome} skills in your home folder stay; --global removes those too.`);
    if (keptHere) console.log(`  ${keptHere} skills in this project stay; --local removes those too.`);
  }

  // Final sweep: a platform's harness-everything/ dir (manifest + Claude's
  // skill copies) may have only just become empty above - either through the
  // bulk removeSkills block or the interactive per-item picker, both of
  // which clean up the skill's own parent dir but not necessarily this one.
  // Always safe to run unconditionally: cleanEmptyDirs only ever removes a
  // directory that's genuinely empty.
  for (const platform of platformModules) {
    if (typeof platform.getHarnessDir !== 'function') continue;
    cleanEmptyDirs(platform.getHarnessDir(workspaceRoot), [workspaceRoot, userHome]);
  }
  cleanEmptyDirs(path.join(workspaceRoot, '.claude'), [workspaceRoot, userHome]);

  // Canonical skills store (#49) - removeSkill() above already deletes each
  // now-unreferenced canonical copy as its last link goes; this just tidies
  // up the now-empty .agents/skills/ (and .agents/ itself, if nothing else
  // put anything there). Runs here rather than inside the removeLocal/
  // removeGlobal blocks above because skill removal itself happens later,
  // in the removeSkills block below those - running any earlier would find
  // the directory still populated.
  if (removeLocal) {
    cleanEmptyDirs(skills.getCanonicalSkillsDir({ isGlobal: false, workspaceRoot, userHome }), [workspaceRoot, userHome]);
  }
  if (removeGlobal) {
    cleanEmptyDirs(skills.getCanonicalSkillsDir({ isGlobal: true, workspaceRoot, userHome }), [userHome]);
  }

  console.log(process.exitCode ? '\nNot everything could be removed: repair the file that is named above, then run this again.' : '\nDone. Your own content was left as it is.');
}

main().catch(err => {
  console.error(`${process.argv[2] === 'uninstall' ? 'Uninstall' : 'Install'} failed: ${err.message}`);
  process.exit(1);
});

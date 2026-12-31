#!/usr/bin/env node
/**
 * Verify a Harness installation against this package source.
 *
 * The install manifest records where Harness copied each skill. This command
 * checks its package version, every recorded skill, and the complete file
 * tree, so an old install is reported as stale instead of looking healthy.
 */

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { getWorkspaceRoot, getUserPromptsDir, displayPath } = require('./lib/workspace');
const manifest = require('./lib/manifest');
const skillTools = require('./lib/skills');
const advisory = require('./lib/advisory-text');
const { isShippedCommand, isShippedAgent, guidanceHash } = require('./lib/shipped');
const { isPackagingNoise } = require('./lib/packaging-noise');
const { packageCommand } = require('../v2/lib/paths');

const sourceRoot = path.resolve(__dirname, '..');
const packageVersion = require(path.join(sourceRoot, 'package.json')).version;
const sourceLayout = fs.existsSync(path.join(sourceRoot, '.claude-plugin', 'plugin.json')) ? 'source' : 'flat';
const sourceInventory = skillTools.getSkillInventory(sourceRoot, { layout: sourceLayout });
if (!Array.isArray(sourceInventory)) {
  throw new Error(`Invalid ${sourceLayout} skill tree: ${sourceInventory.errors.map(error => error.message).join('; ')}`);
}
const sourceSkillDirs = new Map(sourceInventory.map(entry => [entry.id, path.join(sourceRoot, entry.dir)]));
const userHome = os.homedir();
const pluginHosts = ['claude', 'codex', 'agy', 'opencode'];

function verifyPlugin(host) {
  const plan = { host, changes: [] };
  const cwd = process.cwd();
  try {
    process.chdir(userHome); // this is about the user plugin, whatever the project has of its own
    const opencode = host === 'opencode' && require('./lib/update-opencode');
    if (opencode && !opencode.installed()) return null;
    if (opencode) opencode.update(['--dry-run', '--json'], plan);
    else if (require('./update').planPlugin(host, ['--dry-run', '--json'], plan, true) === false) return null;
  } catch (error) {
    if (/CLI was not found\./.test(error.message)) return null;
    return { host, error: error.message || 'plugin could not be checked' };
  } finally {
    process.chdir(cwd);
  }
  if (plan.action === 'install') return null;
  if (plan.action === 'keep' && !plan.recovery) return { host, version: plan.version, current: true };
  return { host, error: plan.version && plan.version !== packageVersion
    ? `version ${plan.version} is installed, this package is ${packageVersion}` : `its files are not those of ${packageVersion}` };
}

function fileTreeHash(root) {
  if (!fs.existsSync(root)) return null;
  const files = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (isPackagingNoise(entry.name)) continue; // never copied, so no difference
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) files.push(path.relative(root, full).replace(/\\/g, '/') + ':' + crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex'));
    }
  }
  walk(root);
  return crypto.createHash('sha256').update(files.sort().join('\n')).digest('hex');
}

function availableSkills() {
  return new Set(sourceSkillDirs.keys());
}

function isHarnessSkill(dir) {
  const skillMd = path.join(dir, 'SKILL.md');
  if (!fs.existsSync(skillMd)) return false;
  const raw = fs.readFileSync(skillMd, 'utf8');
  return /(?:^|\n)\s*author:\s*["']?Miya Daniel["']?/m.test(raw);
}

// `linked`: folders that hold the one copy behind the links of another host.
function verifyManifest(manifestPath, expectedSkillRoot, linked = new Set()) {
  const failures = [], notes = [];
  if (!fs.existsSync(manifestPath)) {
    const known = availableSkills();
    const legacy = expectedSkillRoot && fs.existsSync(expectedSkillRoot)
      ? fs.readdirSync(expectedSkillRoot, { withFileTypes: true })
        .filter(entry => (entry.isDirectory() || entry.isSymbolicLink()) && known.has(entry.name) && !linked.has(path.join(expectedSkillRoot, entry.name)) && isHarnessSkill(path.join(expectedSkillRoot, entry.name)))
        .map(entry => entry.name)
      : [];
    if (!legacy.length) return { checked: false, failures, notes };
    failures.push(`STALE untracked installation: ${legacy.length} Harness skill copy/copies have no manifest`);
    for (const id of legacy) {
      if (fileTreeHash(sourceSkillDirs.get(id)) !== fileTreeHash(path.join(expectedSkillRoot, id))) {
        failures.push(`STALE tree: ${id} differs from source`);
      }
    }
    return { checked: true, failures, notes };
  }
  let raw = null;
  try { raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); } catch { /* reported below */ }
  if (!Array.isArray(raw?.skills)) {
    failures.push('the record of the installation cannot be read. Write it again: ' + packageCommand('install'));
    return { checked: true, failures, notes };
  }
  const data = manifest.readManifest(manifestPath);
  if (data.package !== manifest.PACKAGE_NAME) failures.push(`manifest package is ${data.package || '(missing)'}`);
  if (data.version !== packageVersion) failures.push(`STALE version: installed ${data.version || '(missing)'}, source ${packageVersion}`);
  const known = availableSkills();
  const recordedPaths = new Set();
  for (const entry of data.skills || []) {
    const dir = entry.dirPath;
    recordedPaths.add(path.resolve(dir || ''));
    if (!entry.id || !known.has(entry.id)) {
      failures.push(`unknown or removed skill in manifest: ${entry.id || '(missing id)'}`);
      continue;
    }
    if (!dir || !fs.existsSync(dir)) {
      failures.push(`missing installed skill: ${entry.id}`);
      continue;
    }
    const sourceHash = fileTreeHash(sourceSkillDirs.get(entry.id));
    const installedHash = fileTreeHash(dir);
    if (sourceHash !== installedHash) failures.push(`STALE tree: ${entry.id} differs from source`);
  }
  const agentSourceRoot = path.join(sourceRoot, 'skills/workflow/team-run/agents');
  for (const entry of data.agents || []) {
    const source = path.join(agentSourceRoot, path.basename(entry.filePath || ''));
    if (!entry.filePath || !fs.existsSync(source)) continue;
    const name = path.basename(entry.filePath);
    const text = fs.existsSync(entry.filePath) ? fs.readFileSync(entry.filePath, 'utf8') : null;
    // A file that the user changed or removed is their choice, not a broken installation.
    if (text === null) notes.push(`agent ${name} was removed`);
    else if (guidanceHash(text) === guidanceHash(fs.readFileSync(source, 'utf8'))) continue;
    else if (isShippedAgent(text) || entry.sha256 === guidanceHash(text)) failures.push(`STALE agent: ${name} is from an older version. Run the install again`);
    else notes.push(`agent ${name} was changed by hand and is kept; it may be from an older version`);
  }
  if (expectedSkillRoot && fs.existsSync(expectedSkillRoot)) {
    for (const entry of fs.readdirSync(expectedSkillRoot, { withFileTypes: true })) {
      const dir = path.join(expectedSkillRoot, entry.name);
      // Beside other records a link can be the user's own; with an empty record nobody knows it.
      if ((entry.isDirectory() || (!data.skills.length && entry.isSymbolicLink())) && isHarnessSkill(dir) && !linked.has(path.resolve(dir)) && !recordedPaths.has(path.resolve(dir))) {
        failures.push(`untracked Harness skill copy: ${entry.name}`);
      }
    }
  }
  if (!data.skills.length && !failures.some(text => text.startsWith('untracked'))) return { checked: false, failures: [], notes: [] }; // agents alone are no installation
  return { checked: true, failures, notes };
}

function configuredFiles(root) {
  const has = (file, test) => { try { return test(fs.readFileSync(path.join(root, file), 'utf8')); } catch { return false; } };
  return ['.claude/settings.json', 'AGENTS.md', '.cursorrules', '.github/copilot-instructions.md', '.continue/rules/harness.md', '.hermes.md']
    .filter(file => has(file, file.endsWith('.json') ? hasHooks : text => advisory.guidanceBlocks(text).length > 0));
}

// Guidance of an older version, and text that only looks like ours.
function guidanceState(root) {
  const current = advisory.advisoryInstructions.trim().replace(/\r\n/g, '\n');
  const state = { stale: [], changed: [] };
  for (const file of ['AGENTS.md', '.cursorrules', '.github/copilot-instructions.md', '.continue/rules/harness.md', '.hermes.md']) {
    let text;
    try { text = fs.readFileSync(path.join(root, file), 'utf8'); } catch (_) { continue; }
    if (!text.split('\n').some(line => line.startsWith(`# ${advisory.MARKER}`))) continue; // a mention is no guidance
    const blocks = advisory.guidanceBlocks(text);
    if (!blocks.length) state.changed.push(file);
    else if (blocks.some(block => text.slice(...block).replace(/\r\n/g, '\n') !== current)) state.stale.push(file);
  }
  return state;
}

// A hook counts when it runs a script of ours that is really there.
function hasHooks(text) {
  return Object.values(JSON.parse(text).hooks || {}).flat().some(group => (group?.hooks || []).some(hook => {
    const [, quoted, bare] = /"([^"]+\.js)"|\s([^\s"]+\.js)(?:\s|$)/.exec(hook?.command || '') || [];
    const script = quoted || bare;
    return isShippedCommand(hook, group) && script && fs.existsSync(script);
  }));
}

function parseArgs() {
  const args = process.argv.slice(2);
  const unknown = args.find((arg, i) => !['--global', '--root', '--manifest'].includes(arg) && !['--root', '--manifest'].includes(args[i - 1]));
  if (unknown) {
    console.error(`Verification failed: unknown option ${unknown}; see ${packageCommand('verify-install --help')}`);
    process.exit(1);
  }
  const bare = ['--root', '--manifest'].find(name => args.includes(name) && (!args[args.indexOf(name) + 1] || args[args.indexOf(name) + 1].startsWith('--')));
  if (bare) {
    console.error(`Verification failed: ${bare} needs a path; see ${packageCommand('verify-install --help')}`);
    process.exit(1);
  }
  const value = (name) => {
    const i = args.indexOf(name);
    return i === -1 ? undefined : args[i + 1];
  };
  return {
    root: value('--root') ? path.resolve(value('--root')) : getWorkspaceRoot(),
    fixedRoot: args.includes('--root'),
    manifestPath: value('--manifest') ? path.resolve(value('--manifest')) : undefined,
    global: args.includes('--global'),
  };
}

function main() {
  const options = parseArgs();
  if (!options.root && !options.global && !options.manifestPath) {
    console.error('Verification failed: this folder is not in a git repository. Run it in the project, or pass --global or --root <folder>.');
    process.exit(1);
  }
  const targets = options.manifestPath
    ? [{ manifestPath: options.manifestPath, skillRoot: path.dirname(options.manifestPath).replace(/harness-everything$/, 'skills') }]
    : options.global
      ? ['.claude', '.agents', '.continue', '.hermes'].map(home => ({ manifestPath: manifest.getManifestPath(path.join(userHome, home)), skillRoot: path.join(userHome, home, 'skills') }))
      : [
        ['.claude', '.claude/skills'], ['.cursor', '.cursor/skills'], ['.github', '.github/skills'],
        ['.codex', '.codex/skills'], ['.continue', '.continue/skills'], ['.hermes', '.hermes/skills'],
      ].map(([home, skillsPath]) => ({
        manifestPath: manifest.getManifestPath(path.join(options.root, home)),
        skillRoot: path.join(options.root, skillsPath),
      }));
  const linked = new Set(targets.flatMap(target => manifest.readManifest(target.manifestPath).skills.map(entry => entry.canonicalPath).filter(Boolean).map(dir => path.resolve(dir))));
  const plugins = options.manifestPath || options.fixedRoot ? [] : pluginHosts.map(verifyPlugin).filter(Boolean);
  let checked = 0;
  let failures = 0;
  for (const target of targets) {
    const result = verifyManifest(target.manifestPath, target.skillRoot, linked);
    if (!result.checked) continue;
    checked++;
    console.log(`Checking ${displayPath(target.manifestPath, options.root || undefined)}...`);
    for (const note of result.notes) console.error(`  NOTE ${note}`);
    if (result.failures.length) {
      result.failures.forEach(failure => console.error(`  FAIL ${failure}`));
      failures += result.failures.length;
    } else console.log('  PASS version and skill tree match source.');
  }
  for (const plugin of plugins) {
    if (plugin.current) console.log(`Checking ${plugin.host} user plugin (${plugin.version})... PASS`);
    else {
      // Beside a checked project installation the plugin of the user is a remark, not a failure of the project.
      const remark = checked && !options.global;
      console.error(`  ${remark ? 'NOTE' : 'FAIL'} ${plugin.host} user plugin: ${plugin.error}. Run ${packageCommand(`update --host ${plugin.host}`)}`);
      if (!remark) failures++;
    }
  }
  // An install with --no-skills has no manifest: its hooks and rules are what can be seen.
  const configured = checked || options.manifestPath ? [] : configuredFiles(options.global ? userHome : options.root);
  const guidance = options.manifestPath ? { stale: [], changed: [] } : guidanceState(options.global ? userHome : options.root);
  for (const file of guidance.stale) console.error(`  FAIL STALE guidance: ${file} is from an older version. Run ${packageCommand('update')}`);
  for (const file of guidance.changed) console.error(`  NOTE ${file} has Harness guidance that was changed by hand or is very old. It is kept; compare it by hand.`);
  failures += guidance.stale.length;
  if (!checked) configured.push(...guidance.changed.filter(file => !configured.includes(file)));
  if (options.global && !checked) {
    // Hermes has no global rules file; its installation is only noted.
    if (fs.existsSync(path.join(userHome, '.agents', 'harness-everything', 'hermes-global.json'))) configured.push('Hermes (noted only, it has no global rules)');
    // Codex and Copilot get their global rules through the prompts folder of VS Code.
    for (const [name, text] of [['harness.agent.md', advisory.buildCodexGlobalContent()], ['harness.instructions.md', advisory.buildCopilotGlobalContent()]]) {
      const file = path.join(getUserPromptsDir(), name);
      if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) configured.push(displayPath(file));
    }
  }
  if (configured.length && !failures) {
    console.log(`Hooks or rules: ${configured.join(', ')}.${plugins.length ? '' : ' No skills are installed.'}`);
    console.log('INSTALL VERIFICATION PASSED.');
    return;
  }
  const claude = path.join(options.global ? userHome : options.root || '', '.claude');
  if (!options.manifestPath && fs.existsSync(manifest.getManifestPath(claude)) && !configuredFiles(path.dirname(claude)).includes('.claude/settings.json')) {
    console.error(`  FAIL Claude Code has the skills but no hooks of Harness. Run ${packageCommand('update')}`);
    failures++;
  }
  if (!checked && !plugins.length) {
    console.error('No Harness installation manifest found. Install Harness before verifying it.');
    process.exit(1);
  }
  if (!checked && !configured.length && !options.global && options.root) console.log('This project has no installation of its own; what was checked are the plugins of the user.');
  if (failures) {
    console.error(`INSTALL VERIFICATION FAILED: ${failures} problem(s).`);
    process.exit(1);
  }
  console.log(`INSTALL VERIFICATION PASSED: ${checked} manifest(s), ${plugins.filter(plugin => plugin.current).length} user plugin(s).`);
}

if (require.main === module) main();
module.exports = { fileTreeHash, verifyManifest };

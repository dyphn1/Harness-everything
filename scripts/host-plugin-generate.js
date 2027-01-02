#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { isPackagingNoise } = require('./lib/packaging-noise');
const { assertRegularTree } = require('./lib/regular-tree');

const rootArg = process.argv.indexOf('--root');
const ROOT = rootArg >= 0 ? path.resolve(process.argv[rootArg + 1]) : path.resolve(__dirname, '..');
const skillTools = require('./lib/skills');
let inventory;
try {
  inventory = skillTools.validateReleaseInventory(ROOT, {
    requireEvals: fs.existsSync(path.join(ROOT, 'evals')),
  });
} catch (error) {
  if (error.code !== 'ERR_PROVIDER_VALIDATOR_UNAVAILABLE') throw error;
  console.error(error.message);
  process.exitCode = 1;
  return;
}
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude-plugin', 'plugin.json'), 'utf8'));
const fableSkill = inventory.find(entry => entry.id === 'team-run');
if (!fableSkill) throw new Error('Invalid source skill tree: team-run is not registered');
const fableAgentsDir = path.join(ROOT, fableSkill.dir, 'agents');
const derivedAgents = fs.readdirSync(fableAgentsDir, { withFileTypes: true })
  .filter(entry => entry.isFile() && entry.name.endsWith('.md'))
  .map(entry => `./${fableSkill.dir}/agents/${entry.name}`).sort();
manifest.skills = inventory.map(entry => `./${entry.dir}`);
manifest.agents = derivedAgents;
fs.writeFileSync(path.join(ROOT, '.claude-plugin', 'plugin.json'), `${JSON.stringify(manifest, null, 2)}\n`);
const pluginSkillsRoot = path.join(ROOT, 'plugins', 'harness-everything', 'skills');
const pluginRoot = path.join(ROOT, 'plugins', 'harness-everything');
const pluginHooksRoot = path.join(pluginRoot, 'hooks');
const sourceHooksScriptsRoot = path.join(ROOT, 'hooks', 'scripts');
const MATERIALIZED_SKILL_ROOT_IDS = [
  'harness-everything', 'team-run', 'agent-workspace-scaffold', 'experience-review',
  'experience-bootstrap', 'skill-find', 'agent-evaluate', 'security-review',
  'change-verify', 'spec-write',
];
const skillRootSource = path.join(ROOT, 'scripts/lib/skill-root.js');
const STORED_NAMES_IDS = ['harness-everything', 'team-run', 'experience-review'];

function normalizeText(file) {
  const bytes = fs.readFileSync(file);
  // Skills and hooks are text, but keeping binary assets byte-preserving makes
  // this copier safe if a referenced asset is added later.
  if (bytes.includes(0)) return;
  const normalized = bytes.toString('utf8').replace(/\r\n/g, '\n');
  fs.writeFileSync(file, normalized, 'utf8');
}

function normalizeTree(root) {
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) normalizeTree(full);
    else if (entry.isFile()) normalizeText(full);
  }
}

function syncTree(source, destination) {
  // Fail closed before touching the destination: a symlink would be copied as
  // a link into this checkout (or dereferenced), and the package would no
  // longer be self-contained.
  assertRegularTree(source, {
    skip: isPackagingNoise,
    label: full => path.relative(ROOT, full).replace(/\\/g, '/'),
  });
  fs.rmSync(destination, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  if (fs.statSync(source).isDirectory()) {
    fs.cpSync(source, destination, { recursive: true, filter: src => !isPackagingNoise(path.basename(src)) });
    normalizeTree(destination);
  } else {
    fs.copyFileSync(source, destination);
    normalizeText(destination);
  }
}

fs.mkdirSync(pluginSkillsRoot, { recursive: true });

const sharedGuideIds = ['maintenance', 'writing-craft'];
const sharedGuideConsumers = ['plan-docs-challenge', 'repo-docs-write', 'spec-write', 'ticket-split'];
for (const id of sharedGuideConsumers) {
  const skill = inventory.find(entry => entry.id === id);
  if (!skill) throw new Error(`Shared guide consumer is not registered: ${id}`);
  for (const guide of sharedGuideIds) {
    syncTree(
      path.join(ROOT, 'skills/documentation/references', `${guide}.md`),
      path.join(ROOT, skill.dir, 'references/documentation/_shared', `${guide}.md`),
    );
  }
}

const expected = new Set();
for (const entry of inventory) {
  const source = path.join(ROOT, entry.dir);
  const name = entry.id;
  const destination = path.join(pluginSkillsRoot, name);
  expected.add(name);
  if (MATERIALIZED_SKILL_ROOT_IDS.includes(name)) {
    syncTree(skillRootSource, path.join(source, 'scripts/lib/skill-root.js'));
  }
  if (STORED_NAMES_IDS.includes(name)) {
    syncTree(path.join(sourceHooksScriptsRoot, 'lib/stored-names.js'), path.join(source, 'scripts/lib/stored-names.js'));
  }
  if (name === 'harness-everything') {
    for (const file of ['observations.js', 'command-name.js', 'hash.js']) syncTree(path.join(sourceHooksScriptsRoot, 'lib', file), path.join(source, 'scripts/lib', file));
  }
  syncTree(source, destination);
  console.log(`synced ${name}`);
}

for (const name of fs.readdirSync(pluginSkillsRoot)) {
  if (!expected.has(name)) fs.rmSync(path.join(pluginSkillsRoot, name), { recursive: true, force: true });
}

// The predictor router uses the hand-off reader as a shared runtime module.
syncTree(path.join(ROOT, 'scripts', 'handoff-write.js'),
  path.join(pluginRoot, 'scripts', 'handoff-write.js'));

// The Claude hook definitions are host-specific, but their enforcement
// scripts are shared. Package the scripts plus the small runtime libraries
// they require so every OpenAI hook is self-contained under PLUGIN_ROOT.
const packageHookScriptsRoot = path.join(pluginHooksRoot, 'scripts');
syncTree(sourceHooksScriptsRoot, packageHookScriptsRoot);

const packageWorkspace = path.join(packageHookScriptsRoot, 'lib', 'workspace.js');
syncTree(path.join(ROOT, 'scripts', 'lib', 'workspace.js'), packageWorkspace);
fs.writeFileSync(packageWorkspace, fs.readFileSync(packageWorkspace, 'utf8').replace("require('../../hooks/scripts/lib/hash')", "require('./hash')"), 'utf8');

// The lesson carrier reads the board and the stored experiences through the shared v2 runtime.
for (const dir of ['bin', 'lib', 'hooks']) syncTree(path.join(ROOT, 'v2', dir), path.join(pluginRoot, 'v2', dir));

// Self-heal delegates to the installer. Package the installer and all of its
// small local libraries under the plugin root so a published plugin does not
// reach back into the source checkout.
syncTree(path.join(ROOT, 'scripts', 'harness-install.js'), path.join(pluginRoot, 'scripts', 'harness-install.js'));
syncTree(path.join(ROOT, 'scripts', 'lib'), path.join(pluginRoot, 'scripts', 'lib'));

// Contract-integrity is shared runtime, not a directly-routed 27th skill.
// Package it under the plugin root and rewrite its one canonical TDD import
// to the packaged skill tree.
const packageContractRoot = path.join(pluginRoot, 'contract-integrity');
const packageContractAudit = path.join(packageContractRoot, 'scripts', 'audit.js');
syncTree(path.join(ROOT, 'contract-integrity', 'scripts', 'audit.js'), packageContractAudit);
syncTree(path.join(ROOT, 'contract-integrity', 'scripts', 'node-probe-adapter.js'), path.join(packageContractRoot, 'scripts', 'node-probe-adapter.js'));
syncTree(path.join(ROOT, 'contract-integrity', 'ADAPTERS.md'), path.join(packageContractRoot, 'ADAPTERS.md'));
const contractAuditSource = fs.readFileSync(packageContractAudit, 'utf8');
const sourceImport = "require('../../skills/development/tdd/scripts/quality-gate')";
if (contractAuditSource.split(sourceImport).length - 1 !== 1) {
  throw new Error(`Expected exactly one ${sourceImport} import to rewrite`);
}
fs.writeFileSync(
  packageContractAudit,
  contractAuditSource.replace(sourceImport, "require('../../skills/tdd/scripts/quality-gate')"),
  'utf8'
);

// The source hook state module is shared with Claude and uses the repository
// layout. Rewrite only that import in the packaged copy; all other relative
// imports remain inside the package tree.
const packageState = path.join(packageHookScriptsRoot, 'lib', 'harness-state.js');
const stateSource = fs.readFileSync(packageState, 'utf8');
fs.writeFileSync(
  packageState,
  stateSource.replace("require('../../../scripts/lib/workspace')", "require('./workspace')"),
  'utf8'
);

const packageSessionStart = path.join(pluginHooksRoot, 'session-start.js');
syncTree(path.join(sourceHooksScriptsRoot, 'codex-session-start.js'), packageSessionStart);
const sessionSource = fs.readFileSync(packageSessionStart, 'utf8');
fs.writeFileSync(
  packageSessionStart,
  sessionSource.replace("require('./lib/harness-state')", "require('./scripts/lib/harness-state')"),
  'utf8'
);

// Antigravity (AGY) plugin synchronization: do not bundle this repository's
// project-specific AGENTS.md as a global plugin rule (it injects into
// unrelated repos and double-injects inside Harness-everything). Purge any
// stale generated rules/AGENTS.md left from earlier versions.
const packageRulesRoot = path.join(pluginRoot, 'rules');
fs.rmSync(path.join(packageRulesRoot, 'AGENTS.md'), { force: true });
if (fs.existsSync(packageRulesRoot) && fs.readdirSync(packageRulesRoot).length === 0) {
  fs.rmdirSync(packageRulesRoot);
}

const agyManifestPath = path.join(pluginRoot, '.antigravity-plugin', 'plugin.json');
if (fs.existsSync(agyManifestPath)) {
  const agyManifest = JSON.parse(fs.readFileSync(agyManifestPath, 'utf8'));
  const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  if (agyManifest.version !== rootPkg.version) {
    agyManifest.version = rootPkg.version;
    fs.writeFileSync(agyManifestPath, JSON.stringify(agyManifest, null, 2) + '\n', 'utf8');
  }
}

console.log(`OpenAI and AGY plugin skills and runtime synchronized: ${expected.size} skills`);

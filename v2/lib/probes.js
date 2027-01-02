'use strict';

// I2 / H1 (2026-12-19): the mechanism-level symptoms seen in one session (v1 and v2 both injecting
// on every prompt, a v1 plugin cache behind the checked-out version, v2 hooks pointing at a
// development checkout) are checked on each session start, and reported only when something is
// wrong. `harness doctor` prints every probe, passing or not. Read-only: nothing is changed.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { repoRoot, packageCommand } = require('./paths');

const PACKAGE_JSON = path.resolve(__dirname, '..', '..', 'package.json');

function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }

function semverParts(v) { const m = /^(\d+)\.(\d+)\.(\d+)/.exec(String(v || '')); return m ? m.slice(1).map(Number) : null; }
function semverLess(a, b) {
  const x = semverParts(a); const y = semverParts(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] < y[i];
  return false;
}

function hookCommands(settings) {
  const out = [];
  for (const entries of Object.values((settings && settings.hooks) || {})) {
    for (const entry of Array.isArray(entries) ? entries : []) for (const h of (entry && entry.hooks) || []) if (h && typeof h.command === 'string') out.push(h.command);
  }
  return out;
}

// Settings a host reads hooks from: the person's own, then the project's.
function hookFiles(host, { cwd, env }) {
  const home = env.HOME || env.USERPROFILE || os.homedir();
  if (host === 'codex') return [path.join(env.CODEX_HOME || path.join(home, '.codex'), 'hooks.json'), path.join(cwd, '.codex', 'hooks.json')];
  return [env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), path.join(cwd, '.claude')]
    .flatMap(dir => ['settings.json', 'settings.local.json'].map(name => path.join(dir, name)));
}

function matcherCovers(matcher, tool) {
  if (!tool || !matcher || matcher === '*') return true;
  try { return new RegExp(`^(?:${matcher})$`).test(tool); } catch { return false; }
}

// Commands registered for one event, and for one tool when it is given.
function commandsFor(host, { event, tool, cwd, env }) {
  return hookFiles(host, { cwd, env }).flatMap(file => {
    const entries = readJson(file)?.hooks?.[event];
    return hookCommands({ hooks: { [event]: (Array.isArray(entries) ? entries : []).filter(entry => matcherCovers(entry?.matcher, tool)) } });
  });
}

// True when someone registered the v2 hooks themselves for this event and tool.
function v2HooksRegistered(host, { event, tool, cwd = process.cwd(), env = process.env }) {
  const script = host === 'codex' ? /v2[\\/]hooks[\\/]codex\.js/ : /v2[\\/]hooks[\\/]claude-code\.js/;
  return commandsFor(host, { event, tool, cwd, env }).some(command => script.test(command));
}

function installedV1Versions(claudeDir) {
  const cache = path.join(claudeDir, 'plugins', 'cache');
  const versions = [];
  let markets = [];
  try { markets = fs.readdirSync(cache); } catch { return versions; }
  for (const market of markets) {
    const dir = path.join(cache, market, 'harness-everything');
    try { for (const v of fs.readdirSync(dir)) if (semverParts(v)) versions.push(v); } catch { /* not this marketplace */ }
  }
  return versions.sort((a, b) => (semverLess(a, b) ? -1 : semverLess(b, a) ? 1 : 0));
}

// Returns [{ id, ok, message }]. `home` and `packageVersion` are for tests.
function probes({ home = os.homedir(), packageVersion = (readJson(PACKAGE_JSON) || {}).version } = {}) {
  const claudeDir = path.join(home, '.claude');
  const settings = readJson(path.join(claudeDir, 'settings.json')) || {};
  const commands = hookCommands(settings);
  const v2Hooks = commands.filter(c => /v2[\\/]hooks[\\/]claude-code\.js/.test(c));
  const v1Enabled = Object.entries(settings.enabledPlugins || {}).some(([key, on]) => on === true && /^harness-everything@/.test(key));
  const versions = installedV1Versions(claudeDir);
  const newest = versions[versions.length - 1] || null;
  const results = [];
  results.push({
    id: 'v1-v2-both-inject',
    ok: !(v1Enabled && v2Hooks.length),
    message: 'v1 plugin and v2 hooks are both on: every prompt gets the v1 router and the v2 header. Keep one, or know that A/B numbers mix both.',
  });
  results.push({
    id: 'v1-cache-behind',
    ok: !(v1Enabled && newest && packageVersion && semverLess(newest, packageVersion)),
    message: `v1 plugin cache ${newest} is behind this checkout's ${packageVersion}: update the plugin.`,
  });
  const dev = v2Hooks.find(c => !/[\\/]plugins[\\/]cache[\\/]/.test(c) && !/\$\{CLAUDE_PLUGIN_ROOT\}/.test(c));
  results.push({
    id: 'v2-hooks-dev-checkout',
    ok: !dev,
    message: 'v2 hooks in ~/.claude/settings.json run from a development checkout, not an installed package: a branch switch there changes what every session runs.',
  });
  return results;
}

function newVariableName(name, map) {
  if (map.variables[name]) return map.variables[name];
  const prefix = Object.keys(map.variablePrefixes).find(p => name.startsWith(p));
  return prefix ? map.variablePrefixes[prefix] + name.slice(prefix.length) : null;
}

// Old names left on this machine. Only `harness doctor` runs these: old names keep working, so a
// session start should not repeat them. A name is reported once this package ships the new one.
function nameProbes({ home = os.homedir(), cwd = process.cwd(), env = process.env, packageRoot = path.dirname(PACKAGE_JSON), map = require('../../scripts/lib/rename-map').loadRenameMap(packageRoot) } = {}) {
  const { renamedHookId } = require('../../scripts/lib/rename-map');
  const { isNpxCachePath } = require('../../scripts/lib/claude-hooks');
  const exists = (...parts) => fs.existsSync(path.join(packageRoot, ...parts));
  const skillsRoot = path.join(packageRoot, 'skills');
  const parents = [skillsRoot];
  try { for (const name of fs.readdirSync(skillsRoot)) parents.push(path.join(skillsRoot, name)); } catch { /* no skills here */ }
  const skillShips = id => parents.some(dir => fs.existsSync(path.join(dir, id, 'SKILL.md')));
  const agentShips = id => parents.some(dir => ['team-run', 'team-run'].some(skill => fs.existsSync(path.join(dir, skill, 'agents', `${id}.md`))));

  const files = [...new Set([home, cwd].flatMap(dir => ['settings.json', 'settings.local.json'].map(name => path.join(dir, '.claude', name))))];
  const settings = files.map(file => ({ file, value: readJson(file) })).filter(s => s.value && typeof s.value === 'object');
  const found = { variables: [], skills: [], hooks: [], missing: [], npx: [], agents: [] };

  const sources = [{ file: 'the environment', vars: env }, ...settings.map(s => ({ file: s.file, vars: s.value.env || {} }))];
  for (const { file, vars } of sources) {
    for (const name of Object.keys(vars)) {
      const next = newVariableName(name, map);
      if (next) found.variables.push(`${name} -> ${next} (${file})`);
    }
  }
  for (const { file, value } of settings) {
    for (const rule of Object.values(value.permissions || {}).flat()) {
      const match = /^Skill\((?:harness-everything:)?([a-z0-9-]+)/.exec(String(rule));
      const next = match && Object.hasOwn(map.skills, match[1]) && map.skills[match[1]];
      if (next && skillShips(next)) found.skills.push(`${match[1]} -> ${next} (${file})`);
    }
    for (const hook of Object.values(value.hooks || {}).flat()) {
      const next = renamedHookId(hook && hook.id, map);
      if (next && (exists('hooks', 'scripts', `${next.split(':')[2]}.js`))) found.hooks.push(`${hook.id} -> ${next} (${file})`);
    }
  }
  const hookSources = [
    ...settings.map(entry => ({ ...entry, claude: true })),
    { file: path.join(home, '.codex', 'hooks.json'), value: readJson(path.join(home, '.codex', 'hooks.json')), claude: false },
  ];
  for (const { file, value, claude } of hookSources) {
    for (const command of hookCommands(value)) {
      const script = (/"([^"]+\.js)"/.exec(command) || /'([^']+\.js)'/.exec(command) || /(\S+\.js)\b/.exec(command) || [])[1];
      if (!script || !/harness/i.test(script)) continue;
      if (claude && isNpxCachePath(script)) found.npx.push(`${script} (${file})`);
      else if (path.isAbsolute(script) && !fs.existsSync(script)) found.missing.push(`${script} (${file})`);
    }
  }
  for (const dir of new Set([home, cwd])) {
    for (const [old, next] of Object.entries(map.agents)) {
      const file = path.join(dir, '.claude', 'agents', `${old}.md`);
      if (agentShips(next) && fs.existsSync(file)) found.agents.push(`${file} -> ${next}`);
    }
  }

  const probe = (id, items, fix) => ({ id, ok: !items.length, message: `${items.join('; ')}. ${fix}` });
  return [
    probe('old-variable-names', found.variables, 'Update Harness on every host first, because an older version reads only the old names. Then rename them where they are set.'),
    probe('old-skill-names', found.skills, 'Rename them in that file; a host does not apply a rule written for the old name.'),
    probe('old-hook-ids', found.hooks, `Run ${packageCommand('update', env)} to migrate the hooks.`),
    probe('missing-hook-files', found.missing, `Run ${packageCommand('update', env)} for Claude Code or ${packageCommand('update --host codex', env)} for Codex.`),
    probe('npx-cache-hooks', found.npx, `Run ${packageCommand('update', env)} to remove the old hooks after verifying the plugin.`),
    probe('old-agent-files', found.agents, `Run ${packageCommand('install --claude --local', env)} again (use --global for the home folder) to replace them.`),
  ];
}

// Codex runs hooks from a copied runtime, which stays at its version until it is refreshed.
function codexRuntimeProbe({ home = os.homedir(), env = process.env, packageVersion = (readJson(PACKAGE_JSON) || {}).version } = {}) {
  let state;
  try { state = require('../../scripts/codex-hooks-manage').status({ codexHome: env.CODEX_HOME || path.join(home, '.codex') }); } catch (error) {
    return { id: 'codex-hook-runtime', ok: false, message: `could not be read: ${error.message}. Run ${packageCommand('codex-hooks status', env)}.` };
  }
  return {
    id: 'codex-hook-runtime',
    ok: !(state.installed && semverLess(state.packageVersion, packageVersion)),
    message: `the copied Codex hooks are ${state.packageVersion}, this package is ${packageVersion}. Run ${packageCommand('update --host codex', env)}; Codex may ask to trust the hooks again.`,
  };
}

// #732: lessons can be stored while no registered hook reads them before an action. Only `harness doctor` runs this.
function deliveryProbe({ home = os.homedir(), cwd = process.cwd(), env = process.env } = {}) {
  const active = dir => {
    try { return fs.readdirSync(dir).some(name => name.endsWith('.json') && readJson(path.join(dir, name))?.status === 'active'); } catch { return false; }
  };
  const root = repoRoot(cwd) || cwd;
  const at = { event: 'PreToolUse', cwd: root, env: { ...env, HOME: home } };
  const reads = script => fs.existsSync(path.join(path.dirname(script), 'lib', 'work-context.js'));
  const registered = ['claude-code', 'codex'].some(host => v2HooksRegistered(host, at) || commandsFor(host, at).some(command => {
    const script = /"([^"]+[\\/](?:(?:codex-)?experience-deliver|hooks-run)\.js)"/.exec(command);
    return script && reads(script[1]);
  }));
  const plugin = () => {
    if (!hookFiles('claude-code', at).some(file => Object.entries(readJson(file)?.enabledPlugins || {}).some(([key, on]) => on === true && /^harness-everything@/.test(key)))) return false;
    const claudeDir = env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
    const cache = path.join(claudeDir, 'plugins', 'cache');
    const newest = installedV1Versions(claudeDir).at(-1);
    return Boolean(newest) && fs.readdirSync(cache).some(market => reads(path.join(cache, market, 'harness-everything', newest, 'hooks', 'scripts', 'experience-deliver.js')));
  };
  return {
    id: 'experiences-not-delivered',
    ok: ![path.join(env.HARNESS_HOME || path.join(home, '.harness'), 'experiences'), path.join(root, '.harness', 'experiences')].some(active) || registered || plugin(),
    message: `active experiences are stored, but no Claude Code or Codex hook on this machine reads them. Run ${packageCommand('update', env)} for Claude Code or ${packageCommand('update --host codex', env)} for Codex.`,
  };
}

function problemLines(opts) {
  try { return probes(opts).filter(p => !p.ok).map(p => `Harness check: ${p.message}`); } catch { return []; }
}

module.exports = { probes, nameProbes, codexRuntimeProbe, deliveryProbe, v2HooksRegistered, problemLines, semverLess, installedV1Versions };

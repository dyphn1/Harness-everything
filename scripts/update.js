'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createInterface } = require('node:readline');
const { isDeepStrictEqual } = require('node:util');
const { randomUUID } = require('node:crypto');
const { createContext, listAgyBackups, queryClaudePlugin, queryCodexPlugin, removeAgyBackups, sync } = require('./plugin-sync');
const { assertCompleteHostPackage, referencedScripts } = require('./lib/host-package');
const { settingsText, migrateHarnessHooks, isNpxCachePath } = require('./lib/claude-hooks');
const { semverLess } = require('../v2/lib/probes');
const { version } = require('../package.json');
const { packageCommand } = require('../v2/lib/paths');
const expectedHooks = require('../hooks/hooks.json').hooks;
const rules = require('./lib/update-rules');
const opencode = require('./lib/update-opencode');
const pluginHosts = ['claude', 'codex', 'agy', 'opencode'];

const id = 'harness-everything@harness-everything';
const dirs = new Set([
  path.resolve(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')),
  path.resolve('.claude')
]);

// JSON.parse silently drops duplicate keys. Check the validated tokens before rewriting.
function parseSettings(text, file) {
  const config = JSON.parse(text);
  const stack = [];
  for (const match of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (match[0] === '{') stack.push(new Set());
    else if (match[0] === '}') stack.pop();
    else if (match[1]) {
      const key = JSON.parse(match[0].slice(0, -1));
      const keys = stack.at(-1);
      if (keys.has(key)) throw new Error('Duplicate settings key in ' + file);
      keys.add(key);
    }
  }
  return config;
}

function readSettings(file) {
  let stat;
  try {
    stat = fs.lstatSync(file);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  if (!stat.isFile() || stat.nlink !== 1 || !fs.lstatSync(path.dirname(file)).isDirectory()) {
    throw new Error('Expected a regular, unlinked settings file at ' + file);
  }
  const text = fs.readFileSync(file, 'utf8');
  const config = parseSettings(text, file);
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('Invalid settings in ' + file);
  if (config.disableAllHooks || config.enabledPlugins?.[id] === false) {
    throw new Error('Enable the Harness plugin and hooks in ' + file + ' before updating.');
  }
  const commands = migrateHarnessHooks(config, file);
  return { file, text, mode: stat.mode, commands, next: settingsText(config, text) };
}

function settings() {
  return [...dirs].flatMap(dir => ['settings.json', 'settings.local.json'].map(name =>
    readSettings(path.join(dir, name)))).filter(Boolean);
}

function pluginState(state) {
  if (!state.known || !state.payload) throw new Error('Claude Code must support claude plugin list --json. Update Claude Code first.');
  if (!state.value) return null;
  const plugin = state.plugin;
  if (plugin?.id !== id || plugin.scope !== 'user' || plugin.enabled !== true) {
    throw new Error('Check the enabled user plugin with claude plugin list --json. Enable it with claude plugin enable ' + id + ' --scope user.');
  }
  return plugin;
}

function healthy(plugin) {
  if (!plugin || !/^\d+\.\d+\.\d+$/.test(plugin.version) || semverLess(plugin.version, version)) return false;
  const root = plugin.installPath;
  if (!root || !path.isAbsolute(root) || isNpxCachePath(root)) return false;
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, '.claude-plugin', 'plugin.json'), 'utf8'));
    if (manifest.name !== 'harness-everything' || manifest.version !== plugin.version) return false;
    const registration = JSON.parse(fs.readFileSync(path.join(root, 'hooks', 'hooks.json'), 'utf8'));
    if (!isDeepStrictEqual(registration.hooks, expectedHooks)) return false;
    const scripts = referencedScripts(registration.hooks);
    return scripts.length > 0 && scripts.every(script => !script.split('/').includes('..') &&
      fs.statSync(path.join(root, script)).isFile());
  } catch {
    return false;
  }
}

function checkUnchanged({ file, text, mode }) {
  const current = readSettings(file);
  if (current?.text !== text || current.mode !== mode) throw new Error('Settings changed during update. Review ' + file);
}

function replaceSettings(item) {
  const { file, next, mode } = item;
  const temp = file + '.' + randomUUID() + '.tmp';
  const fd = fs.openSync(temp, 'wx', mode);
  try {
    try {
      fs.writeFileSync(fd, next);
      fs.fchmodSync(fd, mode);
    } finally {
      fs.closeSync(fd);
    }
    checkUnchanged(item);
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

async function confirm() {
  if (!process.stdin.isTTY) return false;
  const input = createInterface({ input: process.stdin, output: process.stderr });
  try {
    process.stderr.write('Apply the listed updates and removals? Type yes to continue: ');
    for await (const line of input) return line.trim() === 'yes';
    return false;
  } finally {
    input.close();
  }
}

function pluginPlan(host, context, discover = false) {
  if (host === 'claude') {
    const state = queryClaudePlugin(context);
    const changes = settings().filter(item => item.commands.length);
    if (discover && !state.known && !changes.length) return { changes };
    const plugin = pluginState(state);
    return { plugin, current: healthy(plugin), changes };
  }
  if (host === 'codex') {
    const state = queryCodexPlugin(context);
    const hooks = require('./codex-hooks-manage').status();
    if (discover && !state.known && !hooks.installed) return { changes: [] };
    if (!state.known || !state.payload) throw new Error(`codex plugin list failed: ${state.error || 'it gave no JSON'}. Start codex once if it never ran here, or update it if it does not know the command.`);
    const plugin = state.plugin;
    if (plugin?.enabled === false) throw new Error('Enable Harness in Codex first.');
    const current = plugin && hooks.healthy && hooks.packageVersion === plugin.version && !semverLess(plugin.version, version);
    return { plugin, current, changes: [] };
  }
  const project = path.resolve('.agents/plugins/harness-everything');
  if (fs.existsSync(project)) throw new Error('Review the project plugin at ' + project + ' before installing a user copy.');
  const target = context.agyTarget;
  if (!fs.existsSync(target)) return { plugin: null, current: false, changes: [] };
  let plugin;
  try {
    plugin = assertCompleteHostPackage(target);
  } catch (error) {
    const file = path.join(target, '.antigravity-plugin', 'plugin.json');
    if (!fs.existsSync(file)) throw error;
    plugin = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (plugin.name !== 'harness-everything') throw error;
    return { plugin, current: false, changes: [] };
  }
  return { plugin, current: !semverLess(plugin.version, version), changes: [] };
}

function restoreAgyBackup(target, backup) {
  const failed = path.join(path.dirname(path.dirname(target)), `.${path.basename(target)}.${process.pid}.${Date.now()}.failed`);
  if (fs.existsSync(target)) fs.renameSync(target, failed);
  try {
    fs.renameSync(backup, target);
  } catch (error) {
    if (!fs.existsSync(target) && fs.existsSync(failed)) fs.renameSync(failed, target);
    throw error;
  }
  if (fs.existsSync(failed)) {
    try { fs.rmSync(failed, { recursive: true, force: true }); }
    catch (error) { console.warn(`[warning] AGY rollback succeeded, but failed update cleanup failed at ${failed}: ${error.code || error.message}`); }
  }
}

function planPlugin(host, args, result, discover) {
  const json = args.includes('--json');
  const agyTarget = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'harness-everything');
  const context = createContext({ host, json, agyTarget });
  if (discover && host === 'agy' && !fs.existsSync(agyTarget)) return false;
  if (!context.commandAvailable(host)) {
    if (discover && host === 'codex' && !require('./codex-hooks-manage').status().installed) return false;
    if (discover && host === 'claude' && !settings().some(item => item.commands.length)) return false;
    throw new Error(`The ${host} CLI was not found. Install it, check ${host} --version, then run this command again.`);
  }
  const { plugin, current, changes } = pluginPlan(host, context, discover);
  if (discover && !plugin && !changes.length) return false;
  result.version = plugin?.version || null;
  result.action = current ? 'keep' : plugin ? 'update' : 'install';
  result.changes = changes.map(({ file, commands }) => ({ file, commands }));
  if (!json) {
    console.log(host + ' user plugin: ' + result.action + ' (' + (result.version || 'absent') + (result.action === 'update' && result.version === version ? ', its files or hooks differ from this package' : '') + ')');
    for (const { file, commands } of result.changes) console.log(file + ' — remove ' + commands.length + ' hook(s)\n' + commands.join('\n'));
  }
  let hasAgyBackups = false;
  if (host === 'agy') {
    result.target = agyTarget;
    if (!current) result.changes.push(agyTarget);
    const backups = listAgyBackups(agyTarget);
    hasAgyBackups = backups.length > 0;
    result.changes.push(...backups);
    if (!json) for (const backup of backups) console.log('AGY stale backup cleanup: ' + backup);
  }
  if (host === 'codex' && !current) result.next = 'Open /hooks in Codex and trust one set of hooks.';
  result.requiresConsent = changes.length > 0 || (host === 'agy' && ((Boolean(plugin) && !current) || hasAgyBackups));
  return () => {
    if (!current) {
      const [outcome] = sync({ host, json, agyTarget, preserveBackup: host === 'agy' }).results;
      if (outcome.status !== 'synchronized') throw new Error(outcome.error || outcome.reason);
      let updated;
      try {
        updated = pluginPlan(host, context);
        if (!updated.current) throw new Error('Check the user plugin and hook files with ' + packageCommand('update --host ' + host + ' --dry-run') + '.');
      } catch (error) {
        if (outcome.backup) {
          try { restoreAgyBackup(agyTarget, outcome.backup); }
          catch (rollbackError) { throw new Error(`${error.message} AGY rollback failed: ${rollbackError.message}`); }
        }
        throw error;
      }
      result.version = updated.plugin.version;
    } else if (host === 'agy' && !pluginPlan(host, context).current) {
      throw new Error('Check the user plugin and hook files with ' + packageCommand('update --host agy --dry-run') + '.');
    }
    if (host === 'agy') removeAgyBackups(agyTarget);
    for (const item of changes) checkUnchanged(item);
    for (const item of changes) replaceSettings(item);
  };
}

async function main(args) {
  const index = args.indexOf('--host');
  const aliases = [...pluginHosts.map(name => '--' + name), ...rules.hosts];
  const alias = args.find(arg => aliases.includes(arg));
  const host = index < 0 ? alias?.slice(2) : args.splice(index, 2)[1];
  if (alias && index < 0) args.splice(args.indexOf(alias), 1);
  // `--host codex` means the plugin; only its project installation has rules of its own.
  const rulesHost = rules.hosts.includes('--' + host) && (host !== 'codex' || args.includes('--local'));
  const json = args.includes('--json');
  const result = { host: host || 'all', status: 'blocked', changes: [] };
  const print = () => {
    if (json) console.log(JSON.stringify(result));
    else console.log(result.status + (result.message ? ': ' + result.message : ''));
  };
  if ((index >= 0 && !host) || (host && !pluginHosts.includes(host) && !rulesHost) ||
      args.some(arg => !['--json', '--dry-run', '--yes', '-y'].includes(arg) && !(rulesHost && ['--local', '--global'].includes(arg)))) {
    result.message = 'See ' + packageCommand('update --help') + '.';
    print();
    return 2;
  }
  try {
    const selected = host ? [{ name: host, isRules: rulesHost }] : [
      ...pluginHosts.map(name => ({ name, isRules: false })),
      ...rules.hosts.map(flag => ({ name: flag.slice(2), isRules: true }))
    ];
    const plans = [];
    const shared = new Set();
    const apply = [];
    for (const { name, isRules } of selected) {
      const item = { host: name, changes: [] };
      let action;
      if (isRules) {
        action = rules.run(args, item, !host, shared);
      } else if (name === 'opencode') {
        if (!host && !opencode.installed()) continue;
        opencode.update([...args, '--dry-run'], item);
        item.requiresConsent = item.action === 'update' || Boolean(item.recovery);
        action = () => opencode.update(args, item);
      } else {
        action = planPlugin(name, args, item, !host);
      }
      if (action === false) continue;
      apply.push(action);
      plans.push(item);
    }
    if (!plans.length) throw new Error('No Harness installation found. Choose a host with ' + packageCommand('install --help') + '.');
    if (plans.length === 1) Object.assign(result, plans[0]);
    else {
      result.installs = plans;
      result.changes = plans.flatMap(item => item.changes);
      result.next = plans.map(item => item.next).filter(Boolean).join(' ');
    }
    if (args.includes('--dry-run')) {
      result.status = 'preview';
      result.message = 'Nothing was changed. Without --dry-run the same command applies the plan.';
      print();
      return 0;
    }
    if (!args.includes('--yes') && !args.includes('-y') && plans.some(item => item.requiresConsent)) {
      if (json || !await confirm()) {
        throw new Error('Review the plan and run ' + packageCommand('update --yes') + ' to approve.');
      }
    }
    for (const action of apply) action();
    if (plans.length === 1) Object.assign(result, plans[0]);
    const doctor = spawnSync(process.execPath, [path.join(__dirname, '..', 'bin', 'cli.js'), 'doctor'], { encoding: 'utf8' });
    result.doctor = doctor.stdout || doctor.stderr;
    if (!json) process.stdout.write(result.doctor);
    // The plans above have checked their own result. Of the findings, only broken hooks spoil an update (#835).
    const broken = ['missing-hook-files', 'npx-cache-hooks', ...(plans.some(item => item.host === 'codex') ? ['codex-hook-runtime'] : [])];
    const warnings = [...result.doctor.matchAll(/^WARN ([\w-]+)/gm)].map(match => match[1]);
    if (doctor.status !== 0 && (!warnings.length || warnings.some(id => broken.includes(id)))) throw new Error('Review the findings from ' + packageCommand('doctor') + '.');
    result.status = result.next ? 'trust-required' : 'current';
    result.message = result.next || 'Harness is current. Start a new session to load changes.';
    for (const item of plans) if (item.backup) result.message += ' Previous plugin retained at ' + item.backup;
    print();
    return 0;
  } catch (error) {
    result.message = error.message;
    print();
    return 1;
  }
}

if (require.main === module) main(process.argv.slice(2)).then(status => { process.exitCode = status; });

module.exports = { planPlugin };

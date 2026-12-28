'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { isDeepStrictEqual } = require('node:util');
const { randomUUID } = require('node:crypto');
const { createContext, queryClaudePlugin, queryCodexPlugin, sync } = require('./plugin-sync');
const { assertCompleteHostPackage, referencedScripts } = require('./lib/host-package');
const { settingsText, migrateHarnessHooks, isNpxCachePath } = require('./lib/claude-hooks');
const { semverLess } = require('../v2/lib/probes');
const { version } = require('../package.json');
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

function pluginState(context) {
  const state = queryClaudePlugin(context);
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

function confirm(prompt = 'Remove the listed hooks after verifying the user plugin?') {
  if (!process.stdin.isTTY) return false;
  process.stderr.write(prompt + ' Type yes to continue: ');
  const answer = Buffer.alloc(64);
  return answer.toString('utf8', 0, fs.readSync(0, answer)).trim() === 'yes';
}

function pluginPlan(host, context) {
  if (host === 'claude') {
    const plugin = pluginState(context);
    return { plugin, current: healthy(plugin), changes: settings().filter(item => item.commands.length) };
  }
  if (host === 'codex') {
    const state = queryCodexPlugin(context);
    if (!state.known || !state.payload) throw new Error('Check codex plugin list --json. Update Codex if the command is unavailable.');
    const plugin = state.plugin;
    if (plugin?.enabled === false) throw new Error('Enable Harness in Codex first.');
    const hooks = require('./codex-hooks-manage').status();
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

function planPlugin(host, args, result, discover) {
  const json = args.includes('--json');
  const agyTarget = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'harness-everything');
  const context = createContext({ host, json, agyTarget });
  if (discover && host === 'agy' && !fs.existsSync(agyTarget)) return false;
  if (!context.commandAvailable(host)) {
    if (discover && host === 'codex' && !require('./codex-hooks-manage').status().installed) return false;
    if (discover && host === 'claude' && !settings().some(item => item.commands.length)) return false;
    throw new Error('Install the host CLI and check ' + host + ' --version.');
  }
  const { plugin, current, changes } = pluginPlan(host, context);
  if (discover && !plugin && !changes.length) return false;
  result.version = plugin?.version || null;
  result.action = current ? 'keep' : plugin ? 'update' : 'install';
  result.changes = changes.map(({ file, commands }) => ({ file, commands }));
  if (!json) {
    console.log(host + ' user plugin: ' + result.action + ' (' + (result.version || 'absent') + ')');
    for (const { file, commands } of result.changes) console.log(file + ' — remove ' + commands.length + ' hook(s)\n' + commands.join('\n'));
  }
  if (host === 'agy') {
    result.target = agyTarget;
    if (!current) result.changes.push(agyTarget);
  }
  if (host === 'codex') result.next = 'Open /hooks in Codex and trust one set of hooks.';
  return () => {
    if (changes.length && !args.includes('--yes') && !args.includes('-y') && (json || !confirm())) {
      throw new Error('No changes made. Review the plan and run harness update --yes to approve.');
    }
    if (!current) {
      if (host === 'agy' && plugin && !args.includes('--yes') && !args.includes('-y') &&
          (json || !confirm('Replace the Antigravity plugin and keep a backup?'))) {
        throw new Error('Review the existing plugin at ' + agyTarget + ' and run harness update --host agy --yes to replace it.');
      }
      const [outcome] = sync({ host, json, agyTarget, preserveBackup: host === 'agy' }).results;
      if (outcome.status !== 'synchronized') throw new Error(outcome.error || outcome.reason);
      const updated = pluginPlan(host, context);
      if (!updated.current) throw new Error('Check the user plugin and hook files with harness update --host ' + host + ' --dry-run.');
      result.version = updated.plugin.version;
      if (outcome.backup) result.backup = outcome.backup;
    }
    for (const item of changes) checkUnchanged(item);
    for (const item of changes) replaceSettings(item);
  };
}

function main(args) {
  const index = args.indexOf('--host');
  const aliases = [...pluginHosts.map(name => '--' + name), ...rules.hosts];
  const alias = args.find(arg => aliases.includes(arg));
  const host = index < 0 ? alias?.slice(2) : args.splice(index, 2)[1];
  if (alias && index < 0) args.splice(args.indexOf(alias), 1);
  const rulesHost = rules.hosts.includes('--' + host);
  const json = args.includes('--json');
  const result = { host: host || 'all', status: 'blocked', changes: [] };
  const print = () => {
    if (json) console.log(JSON.stringify(result));
    else console.log(result.status + (result.message ? ': ' + result.message : ''));
  };
  if ((index >= 0 && !host) || (host && !pluginHosts.includes(host) && !rulesHost) ||
      args.some(arg => !['--json', '--dry-run', '--yes', '-y'].includes(arg) && !(rulesHost && ['--local', '--global'].includes(arg)))) {
    result.message = 'See harness update --help.';
    print();
    return 2;
  }
  try {
    const selected = host ? [host] : [...pluginHosts, ...rules.hosts.map(flag => flag.slice(2))];
    const plans = [];
    const apply = [];
    for (const name of selected) {
      const item = { host: name, changes: [] };
      let action;
      if (rules.hosts.includes('--' + name)) {
        action = rules.run(['--' + name, ...args], item, !host);
      } else if (name === 'opencode') {
        if (!host && !opencode.installed()) continue;
        opencode.update([...args, '--dry-run'], item);
        action = () => opencode.update(args, item, () => confirm('Replace the listed OpenCode V2 files?'));
      } else {
        action = planPlugin(name, args, item, !host);
      }
      if (action === false) continue;
      apply.push(action);
      plans.push(item);
    }
    if (!plans.length) throw new Error('No Harness installation found. Choose a host with harness install --help.');
    if (plans.length === 1) Object.assign(result, plans[0]);
    else {
      result.installs = plans;
      result.changes = plans.flatMap(item => item.changes);
      result.next = plans.map(item => item.next).filter(Boolean).join(' ');
    }
    if (args.includes('--dry-run')) {
      result.status = 'preview';
      print();
      return 0;
    }
    if (plans.length > 1 && !args.includes('--yes') && !args.includes('-y') &&
        plans.some(item => item.changes.length || item.action === 'update')) {
      if (json || !confirm('Apply the listed updates and removals?')) {
        throw new Error('Review the plan and run harness update --yes to approve.');
      }
      args.push('--yes');
    }
    for (const action of apply) action();
    if (plans.length === 1) Object.assign(result, plans[0]);
    const doctor = spawnSync(process.execPath, [path.join(__dirname, '..', 'bin', 'cli.js'), 'doctor'], { encoding: 'utf8' });
    result.doctor = doctor.stdout || doctor.stderr;
    if (!json) process.stdout.write(result.doctor);
    if (doctor.status !== 0) throw new Error('Review the findings from harness doctor.');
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

process.exitCode = main(process.argv.slice(2));

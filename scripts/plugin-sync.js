#!/usr/bin/env node
'use strict';

/**
 * Synchronize the native Harness Everything plugin on Claude Code and Codex.
 *
 * This is deliberately separate from harness-install.js: harness-install.js manages the
 * portable skills layout, while this command talks to each host's native
 * marketplace/plugin CLI. The installed-state branch is intentionally
 * explicit: an existing plugin is updated, never silently re-added.
 */

const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { assertCompleteHostPackage } = require('./lib/host-package');

const CHECKOUT_PACKAGE = plugin => path.resolve(__dirname, '..', 'plugins', plugin);

function isCompleteHostPackage(packageRoot, plugin) {
  try {
    assertCompleteHostPackage(packageRoot, { name: plugin });
    return true;
  } catch (error) {
    if (error.code === 'ERR_INCOMPLETE_HOST_PACKAGE') return false;
    throw error;
  }
}

const DEFAULTS = Object.freeze({
  marketplace: 'harness-everything',
  plugin: 'harness-everything',
  repository: process.env.HARNESS_PLUGIN_REPOSITORY || 'dyphn1/Harness-everything',
  ref: process.env.HARNESS_PLUGIN_REF || 'main'
});

// Windows CLIs that ship as a .cmd/.bat shim are not executable via the same
// direct CreateProcess call Node uses for a .exe, and — unlike a real shell —
// Node's non-shell spawnSync does not search PATHEXT-suffixed candidates for
// a bare command name at all. When more than one `codex`/`claude` is on
// PATH (an npm shim plus a separately installed .exe is a common pairing),
// the non-shell spawn silently resolves whichever entry happens to be a real
// .exe, regardless of PATH order — so an unrelated, older standalone install
// can shadow a newer npm-updated shim with no error to signal it.
//
// resolveOnPath() replicates what a real shell / `where.exe` does instead:
// walk PATH directories in order, and within each directory try PATHEXT
// extensions in order, returning the first match. Directory order wins over
// extension preference, exactly like cmd.exe and PowerShell's own lookup, so
// the result matches what typing the command in a terminal would run.
function resolveOnPath(command, { pathValue = process.env.PATH || process.env.Path || '', pathExt = process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD' } = {}) {
  if (path.isAbsolute(command)) return fs.existsSync(command) ? command : null;

  const dirs = pathValue.split(path.delimiter).filter(Boolean);
  const extensions = pathExt.split(';').map(ext => ext.trim()).filter(Boolean);
  const hasKnownExtension = extensions.some(ext => command.toLowerCase().endsWith(ext.toLowerCase()));

  for (const dir of dirs) {
    if (hasKnownExtension) {
      const candidate = path.join(dir, command);
      if (fs.existsSync(candidate)) return candidate;
      continue;
    }
    for (const ext of extensions) {
      const candidate = path.join(dir, command + ext);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return null;
}

// A .bat/.cmd target is not a Win32 executable image; Windows requires the
// cmd.exe interpreter to run one at all, the same way a shebang-less script
// needs an explicit interpreter on POSIX. This is the one case a shell is
// unavoidable, and only that resolved file is passed to it — never the bare
// command name or user-controlled arguments re-interpreted as a command line.
const SHELL_REQUIRED_EXTENSIONS = new Set(['.bat', '.cmd']);

function runResolved(resolved, args, options) {
  const ext = path.extname(resolved).toLowerCase();
  if (SHELL_REQUIRED_EXTENSIONS.has(ext)) {
    const comspec = process.env.ComSpec || process.env.COMSPEC || 'cmd.exe';
    return spawnSync(comspec, ['/d', '/c', resolved, ...args], options);
  }
  return spawnSync(resolved, args, options);
}

function defaultRunner(command, args) {
  const options = {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  };

  if (process.platform === 'win32') {
    const resolved = resolveOnPath(command);
    if (resolved) {
      const result = runResolved(resolved, args, options);
      return {
        status: result.status === null ? 1 : result.status,
        stdout: result.stdout || '',
        stderr: result.stderr || '',
        error: result.error || null
      };
    }
  }

  let result = spawnSync(command, args, options);

  // Resolution above only checks the filesystem; if PATH itself could not be
  // read, or the command is reachable through a mechanism resolveOnPath does
  // not model (e.g. an App Execution Alias), fall back to letting the shell
  // do its own resolution rather than failing outright.
  if (process.platform === 'win32' && result.error && ['EACCES', 'EINVAL', 'ENOENT'].includes(result.error.code)) {
    const comspec = process.env.ComSpec || process.env.COMSPEC || 'cmd.exe';
    result = spawnSync(comspec, ['/d', '/c', command, ...args], options);
  }

  return {
    status: result.status === null ? 1 : result.status,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    error: result.error || null
  };
}

function shellQuote(value) {
  const text = String(value);
  return /^[A-Za-z0-9_./:@%+=,-]+$/.test(text) ? text : JSON.stringify(text);
}

function commandLine(command, args) {
  return [command, ...args].map(shellQuote).join(' ');
}

function parseJsonOutput(output) {
  const text = String(output || '').trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch (_) {
    // Some host versions print a short status line before one-line JSON.
    const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    for (let index = lines.length - 1; index >= 0; index--) {
      try {
        return JSON.parse(lines[index]);
      } catch (__) {
        // Keep looking for the machine-readable line.
      }
    }
  }
  return null;
}

function collectObjects(value, out = [], keyHint = '') {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => collectObjects(entry, out, String(index)));
  } else if (value && typeof value === 'object') {
    out.push({ value, keyHint });
    for (const [key, child] of Object.entries(value)) collectObjects(child, out, key);
  }
  return out;
}

function collectStrings(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach(entry => collectStrings(entry, out));
  else if (value && typeof value === 'object') Object.values(value).forEach(entry => collectStrings(entry, out));
  return out;
}

function exactString(value, expected) {
  return typeof value === 'string' && value.trim() === expected;
}

function findMarketplace(payload, marketplace) {
  if (collectStrings(payload).some(value => exactString(value, marketplace))) return true;
  return collectObjects(payload).some(({ value }) => {
    const candidates = [
      value.name,
      value.marketplace,
      value.marketplaceName,
      value.slug,
      value.id,
      value.source && value.source.name,
      value.source && value.source.id
    ];
    return candidates.some(candidate => exactString(candidate, marketplace));
  });
}

function findPlugin(payload, plugin, marketplace) {
  if (findPluginEntry(payload, plugin, marketplace)) return true;
  if (hasExplicitUninstalledPlugin(payload, plugin, marketplace)) return false;
  return collectStrings(payload).some(value => value.trim() === `${plugin}@${marketplace}`);
}

function pluginEntryMatches(value, keyHint, plugin, marketplace) {
  const pluginId = `${plugin}@${marketplace}`;
  const identifiers = [value.id, value.pluginId, value.identifier, keyHint];
  if (identifiers.some(candidate => exactString(candidate, pluginId))) return true;
  const names = [value.name, value.plugin, value.pluginName];
  if (!names.some(candidate => exactString(candidate, plugin))) return false;
  const sources = [
    value.marketplace,
    value.marketplaceName,
    value.source && value.source.name,
    value.source && value.source.id
  ].filter(Boolean);
  return sources.length === 0 || sources.some(source => exactString(source, marketplace));
}

function findPluginEntry(payload, plugin, marketplace) {
  return collectObjects(payload).find(({ value, keyHint }) =>
    value.installed !== false && pluginEntryMatches(value, keyHint, plugin, marketplace)
  )?.value || null;
}

function hasExplicitUninstalledPlugin(payload, plugin, marketplace) {
  return collectObjects(payload).some(({ value, keyHint }) =>
    value.installed === false && pluginEntryMatches(value, keyHint, plugin, marketplace)
  );
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function textHasMarketplace(output, marketplace) {
  const expression = new RegExp(`(^|[\\s"'])${escapeRegExp(marketplace)}($|[\\s"'@])`, 'm');
  return expression.test(String(output || ''));
}

function textHasPlugin(output, plugin, marketplace) {
  const text = String(output || '');
  if (text.includes(`${plugin}@${marketplace}`)) return true;
  const expression = new RegExp(`(^|[\\s"'])${escapeRegExp(plugin)}($|[\\s"'@])`, 'm');
  return expression.test(text);
}

function resultError(result) {
  const detail = [result && result.stderr, result && result.stdout, result && result.error && result.error.message]
    .map(value => String(value || '').trim())
    .find(Boolean);
  return detail || `exit status ${result && result.status !== undefined ? result.status : 'unknown'}`;
}

function createContext(options = {}) {
  const runner = options.runner || defaultRunner;
  const log = options.log || (message => (options.json ? console.warn(message) : console.log(message)));
  const warn = options.warn || (message => console.warn(message));
  const context = {
    ...DEFAULTS,
    ...options,
    runner,
    log,
    warn,
    dryRun: Boolean(options.dryRun),
    hasCustomProbe: Boolean(options.commandAvailable || options.runner),
    commandAvailable: options.commandAvailable || (command => {
      const result = runner(command, ['--version'], { probe: true });
      return result && result.status === 0 && !result.error;
    })
  };
  context.codexHooksInstall = options.codexHooksInstall || (installOptions => require('./codex-hooks-manage').install({
    ...installOptions,
    codexHome: options.codexHome,
    env: options.env
  }));
  context.repositorySource = options.repositorySource || (
    /^https?:\/\//.test(context.repository) || /^git@/.test(context.repository)
      ? context.repository
      : `https://github.com/${context.repository}.git`
  );
  return context;
}

function invoke(context, command, args, { mutate = false, label = command, warnOnFailure = true } = {}) {
  const rendered = commandLine(command, args);
  if (mutate && context.dryRun) {
    context.log(`[dry-run] ${rendered}`);
    return { status: 0, stdout: '', stderr: '', dryRun: true };
  }
  const result = context.runner(command, args, { label });
  if (warnOnFailure && (!result || result.status !== 0)) {
    context.warn(`[failed] ${rendered}\n  ${resultError(result)}`);
  }
  return result || { status: 1, stdout: '', stderr: 'runner returned no result' };
}

function query(context, command, args) {
  return context.runner(command, args, { query: true }) || { status: 1, stdout: '', stderr: 'runner returned no result' };
}

function resultText(result) {
  return [result && result.stderr, result && result.stdout, result && result.error && result.error.message]
    .map(value => String(value || ''))
    .join('\n');
}

// Host CLIs disagree on how they reject an option they never implemented:
// commander-based CLIs (Claude) say "unknown option '--json'", while
// clap-based CLIs (Codex) say "unexpected argument '--json' found". Both mean
// the same thing, so compatibility retries must recognize either wording.
function hasUnsupportedOption(result, option) {
  const output = resultText(result);
  const name = escapeRegExp(option);
  return [
    `unknown option\\s+['"]?${name}['"]?`,
    `unrecognized option\\s+['"]?${name}['"]?`,
    `unexpected argument\\s+['"]?${name}['"]?`,
    `found argument\\s+['"]?${name}['"]?`
  ].some(pattern => new RegExp(pattern, 'i').test(output));
}

// A host build that never shipped the subcommand is a capability boundary, not
// a transient failure, so it must be reported differently from a broken call.
function hasUnsupportedSubcommand(result, subcommand) {
  const expression = new RegExp(
    `(unrecognized|unknown|invalid)\\s+(sub)?command\\s+['"]?${escapeRegExp(subcommand)}['"]?`,
    'i'
  );
  return expression.test(resultText(result));
}

// Optional arguments are dropped one at a time so a host that implements only
// some of them still reaches a command it accepts.
function runHostMutation(context, command, baseArgs, optionalArgs, label) {
  let args = [...baseArgs, ...optionalArgs];
  let attempt = 0;

  while (true) {
    const result = invoke(context, command, args, {
      mutate: true,
      label: attempt === 0 ? label : `${label} compatibility retry`,
      warnOnFailure: false
    });
    if (result.status === 0) return result;

    const unsupported = optionalArgs.find(option => args.includes(option) && hasUnsupportedOption(result, option));
    if (!unsupported) {
      context.warn(`[failed] ${commandLine(command, args)}\n  ${resultError(result)}`);
      return result;
    }

    args = args.filter(arg => arg !== unsupported);
    attempt += 1;
    context.warn(`[notice] ${command} CLI does not support ${unsupported}; retrying ${label} without that option.`);
  }
}

function runClaudePluginMutation(context, action, pluginId) {
  return runHostMutation(
    context,
    'claude',
    ['plugin', action, pluginId, '--scope', 'user'],
    ['--yes', '--json'],
    `claude plugin ${action}`
  );
}

function listState(context, { command, jsonArgs, plainArgs, detectJson, detectText }) {
  const jsonResult = query(context, command, jsonArgs);
  if (jsonResult.status === 0) {
    const payload = parseJsonOutput(jsonResult.stdout);
    if (payload !== null) return { known: true, value: detectJson(payload), payload, result: jsonResult };
  }

  const plainResult = query(context, command, plainArgs);
  if (plainResult.status === 0 && String(plainResult.stdout || '').trim()) {
    return { known: true, value: detectText(plainResult.stdout), result: plainResult, error: resultError(jsonResult) };
  }

  return {
    known: false,
    value: false,
    attempts: [jsonResult, plainResult],
    error: `${resultError(jsonResult)}; fallback: ${resultError(plainResult)}`
  };
}

function queryClaudeMarketplace(context) {
  return listState(context, {
    command: 'claude',
    jsonArgs: ['plugin', 'marketplace', 'list', '--json'],
    plainArgs: ['plugin', 'marketplace', 'list'],
    detectJson: payload => findMarketplace(payload, context.marketplace),
    detectText: output => textHasMarketplace(output, context.marketplace)
  });
}

function queryClaudePlugin(context) {
  const state = listState(context, {
    command: 'claude',
    jsonArgs: ['plugin', 'list', '--json'],
    plainArgs: ['plugin', 'list'],
    detectJson: payload => findPlugin(payload, context.plugin, context.marketplace),
    detectText: output => textHasPlugin(output, context.plugin, context.marketplace)
  });
  return { ...state, plugin: state.payload ? findPluginEntry(state.payload, context.plugin, context.marketplace) : null };
}

function queryCodexMarketplace(context) {
  return listState(context, {
    command: 'codex',
    jsonArgs: ['plugin', 'marketplace', 'list', '--json'],
    plainArgs: ['plugin', 'marketplace', 'list'],
    detectJson: payload => findMarketplace(payload, context.marketplace),
    detectText: output => textHasMarketplace(output, context.marketplace)
  });
}

function queryCodexPlugin(context) {
  const query = (jsonArgs, plainArgs) => listState(context, {
    command: 'codex',
    jsonArgs,
    plainArgs,
    detectJson: payload => findPluginEntry(payload, context.plugin, context.marketplace) ||
      (findPlugin(payload, context.plugin, context.marketplace) ? { detected: true } : null),
    detectText: output => textHasPlugin(output, context.plugin, context.marketplace)
  });
  let state = query(
    ['plugin', 'list', '--marketplace', context.marketplace, '--json'],
    ['plugin', 'list', '--marketplace', context.marketplace]
  );

  // Older Codex builds may not accept --marketplace on plugin list. A full
  // list still lets us fail closed while supporting those builds when JSON is
  // available.
  if (!state.known) {
    state = query(['plugin', 'list', '--json'], ['plugin', 'list']);
  }
  if (state.known) {
    state.plugin = state.value && typeof state.value === 'object' ? state.value : null;
    state.value = Boolean(state.plugin || state.value);
  }
  return state;
}

function ensureClaudeMarketplace(context) {
  const state = queryClaudeMarketplace(context);
  if (!state.known) context.warn(`[notice] Claude marketplace state is unavailable; ensuring ${context.marketplace} is configured.`);
  if (!state.known || !state.value) {
    const added = invoke(context, 'claude', [
      'plugin', 'marketplace', 'add', context.repository,
      '--scope', 'user'
    ], { mutate: true, label: 'claude marketplace add' });
    if (added.status !== 0) return { ok: false, error: resultError(added) };
  }
  return { ok: true };
}

function ensureCodexMarketplace(context) {
  const state = queryCodexMarketplace(context);
  if (!state.known) context.warn(`[notice] Codex marketplace state is unavailable; ensuring ${context.marketplace} is configured.`);
  if (!state.known || !state.value) {
    const added = runHostMutation(
      context,
      'codex',
      ['plugin', 'marketplace', 'add', context.repositorySource, '--ref', context.ref],
      ['--json'],
      'codex marketplace add'
    );
    if (added.status !== 0) return { ok: false, error: resultError(added) };
  }
  return { ok: true };
}

function refreshClaudeMarketplace(context) {
  const updated = invoke(context, 'claude', [
    'plugin', 'marketplace', 'update', context.marketplace
  ], { mutate: true, label: 'claude marketplace update' });
  return updated.status === 0
    ? { ok: true }
    : { ok: false, error: resultError(updated) };
}

function addCodexPlugin(context) {
  return runHostMutation(
    context,
    'codex',
    ['plugin', 'add', `${context.plugin}@${context.marketplace}`],
    ['--json'],
    'codex plugin install'
  );
}

function refreshCodexMarketplace(context) {
  const upgraded = runHostMutation(
    context,
    'codex',
    ['plugin', 'marketplace', 'upgrade', context.marketplace],
    ['--json'],
    'codex marketplace upgrade'
  );
  return upgraded.status === 0
    ? { ok: true }
    : { ok: false, error: resultError(upgraded) };
}

function verifyPlugin(context, host, queryPlugin) {
  if (context.dryRun) return { ok: true, skipped: true };
  const state = queryPlugin(context);
  if (!state.known) return { ok: false, error: `${host} plugin state could not be verified: ${state.error}` };
  if (!state.value) return { ok: false, error: `${host} reports ${context.plugin}@${context.marketplace} is not installed after synchronization` };
  return { ok: true, state };
}

function syncClaude(context) {
  if (!context.commandAvailable('claude')) return { host: 'claude', status: 'skipped', reasonCode: 'cli-not-found', reason: 'claude CLI not found' };
  const marketplace = ensureClaudeMarketplace(context);
  if (!marketplace.ok) return { host: 'claude', status: 'failed', error: marketplace.error };
  const installed = queryClaudePlugin(context);
  if (!installed.known) return { host: 'claude', status: 'failed', error: `Claude plugin state could not be determined: ${installed.error}` };
  const refreshed = refreshClaudeMarketplace(context);
  if (!refreshed.ok) return { host: 'claude', status: 'failed', error: refreshed.error };

  const action = installed.value ? 'update' : 'install';
  const result = runClaudePluginMutation(
    context,
    action,
    `${context.plugin}@${context.marketplace}`
  );
  if (result.status !== 0) return { host: 'claude', status: 'failed', error: resultError(result) };

  const verification = verifyPlugin(context, 'Claude', queryClaudePlugin);
  if (!verification.ok) return { host: 'claude', status: 'failed', error: verification.error };
  return { host: 'claude', status: context.dryRun ? 'dry-run' : 'synchronized', action, version: verification.state?.plugin?.version };
}

function refreshCodexCompatibilityHooks(context, sourcePluginRoot) {
  if (context.dryRun) return { ok: true, result: { status: 'dry-run', entries: 0, trustChanged: false } };
  if (!sourcePluginRoot) {
    return { ok: false, error: 'Codex did not report the installed plugin source path; refusing to copy hooks from the sync package' };
  }
  try {
    const result = context.codexHooksInstall({ sourcePluginRoot });
    if (!result || !['installed', 'updated'].includes(result.status)) {
      return { ok: false, error: 'Codex compatibility-hook installer returned an unexpected result' };
    }
    return { ok: true, result };
  } catch (error) {
    return { ok: false, error: error && error.message ? error.message : String(error) };
  }
}

// #706: the Harness marketplace installs from a `git-subdir` source (the
// generated host-plugin branch). Compatibility hooks are copied from the same
// url, ref or sha and path that Codex reports, fetched into a temporary
// directory; never from the sync checkout or a path resolved against the CWD.
const GIT_SOURCE_URL = /^(?:https:\/\/|ssh:\/\/|file:\/\/|git@[A-Za-z0-9.-]+:)/;

function codexGitSubdirPluginRoot(source, plugin) {
  const { url, path: subdir, ref, sha } = source;
  if (typeof url !== 'string' || !GIT_SOURCE_URL.test(url)) {
    return { ok: false, error: 'Codex git-subdir plugin source must report an https, ssh or file URL' };
  }
  const selector = typeof sha === 'string' && sha ? sha : ref;
  if (typeof selector !== 'string' || !/^[A-Za-z0-9._/-]+$/.test(selector) || selector.startsWith('-')) {
    return { ok: false, error: 'Codex git-subdir plugin source must report a ref or sha' };
  }
  if (typeof subdir !== 'string' || !subdir.trim() || path.isAbsolute(subdir)) {
    return { ok: false, error: 'Codex git-subdir plugin source must report a repository-relative path' };
  }
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-codex-source-'));
  const cleanup = () => fs.rmSync(work, { recursive: true, force: true });
  const git = args => spawnSync('git', args, { encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  const checkout = path.join(work, 'source');
  let result = git(['init', '--quiet', checkout]);
  if (result.status === 0) result = git(['-C', checkout, 'fetch', '--quiet', '--depth', '1', '--', url, selector]);
  if (result.status === 0) result = git(['-C', checkout, 'checkout', '--quiet', '--detach', 'FETCH_HEAD']);
  if (result.error || result.status !== 0) {
    cleanup();
    return { ok: false, error: `could not fetch the Codex git-subdir plugin source: ${((result.stderr || '') + (result.error ? result.error.message : '')).trim()}` };
  }
  const root = path.resolve(checkout, subdir);
  const inside = path.relative(checkout, root);
  if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) {
    cleanup();
    return { ok: false, error: 'Codex git-subdir plugin source path leaves the repository' };
  }
  const version = plugin && typeof plugin.version === 'string' ? plugin.version : null;
  if (version) {
    let fetched = null;
    try { fetched = JSON.parse(fs.readFileSync(path.join(root, '.codex-plugin', 'plugin.json'), 'utf8')).version; } catch (_) {}
    if (fetched !== version) {
      cleanup();
      return { ok: false, versionMismatch: true, error: `fetched git-subdir plugin version ${fetched || 'unknown'} does not match the installed version ${version}` };
    }
  }
  return { ok: true, path: root, cleanup };
}

function codexLocalPluginRoot(plugin) {
  const source = plugin && plugin.source;
  if (!source || typeof source !== 'object') {
    return { ok: false, error: 'Codex did not report a tagged installed plugin source' };
  }
  if (source.source === 'git-subdir') return codexGitSubdirPluginRoot(source, plugin);
  if (source.source !== 'local') {
    const variant = typeof source.source === 'string' ? source.source : 'missing';
    return { ok: false, error: `Codex installed plugin source variant "${variant}" is unsupported; compatibility hooks require source "local" or "git-subdir"` };
  }
  if (typeof source.path !== 'string' || !source.path.trim() || !path.isAbsolute(source.path)) {
    return { ok: false, error: 'Codex local plugin source must report an absolute filesystem path' };
  }
  return { ok: true, path: source.path };
}

function syncCodex(context) {
  if (!context.commandAvailable('codex')) return { host: 'codex', status: 'skipped', reasonCode: 'cli-not-found', reason: 'codex CLI not found' };
  const marketplace = ensureCodexMarketplace(context);
  if (!marketplace.ok) return { host: 'codex', status: 'failed', error: marketplace.error };
  const installed = queryCodexPlugin(context);
  if (!installed.known) {
    // A Codex build that ships only `codex plugin marketplace` cannot report
    // or change plugin state at all. The marketplace source is now registered,
    // which is everything this build supports, so report the host boundary
    // instead of a generic failure.
    if ((installed.attempts || []).some(attempt => hasUnsupportedSubcommand(attempt, 'list'))) {
      return {
        host: 'codex',
        status: 'skipped',
        reasonCode: 'host-capability-boundary',
        reason: `this Codex CLI has no \`codex plugin list\` command, so plugin state cannot be read; ${context.marketplace} is registered as a marketplace source — enable the plugin from Codex, or upgrade the Codex CLI to a build that ships \`codex plugin list\`/\`codex plugin add\``
      };
    }
    return { host: 'codex', status: 'failed', error: `Codex plugin state could not be determined: ${installed.error}` };
  }

  let action;
  let result;
  if (installed.value) {
    // Codex currently refreshes an installed marketplace plugin through the
    // marketplace upgrade command. `plugin add` runs only below, when the
    // upgrade left the plugin at another version than its source.
    action = 'update';
    result = refreshCodexMarketplace(context);
    if (result.ok) result = { status: 0, stdout: '', stderr: '' };
    else result = { status: 1, stdout: '', stderr: result.error };
  } else {
    action = 'install';
    result = refreshCodexMarketplace(context);
    if (result.ok) {
      result = addCodexPlugin(context);
    } else {
      result = { status: 1, stdout: '', stderr: result.error };
    }
  }
  if (result.status !== 0) return { host: 'codex', status: 'failed', error: resultError(result) };

  let verification = verifyPlugin(context, 'Codex', queryCodexPlugin);
  if (!verification.ok) return { host: 'codex', status: 'failed', error: verification.error };
  let localSource = context.dryRun ? { ok: true, path: null } : codexLocalPluginRoot(verification.state && verification.state.plugin);
  // Codex skips the plugin when its marketplace is already current, yet exits 0.
  if (action === 'update' && localSource.versionMismatch) {
    const added = addCodexPlugin(context);
    if (added.status !== 0) return { host: 'codex', status: 'failed', action, error: resultError(added) };
    verification = verifyPlugin(context, 'Codex', queryCodexPlugin);
    if (!verification.ok) return { host: 'codex', status: 'failed', action, error: verification.error };
    localSource = codexLocalPluginRoot(verification.state.plugin);
  }
  if (!localSource.ok) {
    return {
      host: 'codex',
      status: 'failed',
      action,
      error: `Codex plugin ${action} succeeded but compatibility hooks could not be refreshed: ${localSource.error}`
    };
  }
  const sourcePluginRoot = localSource.path;
  let compatHooks;
  try {
    compatHooks = refreshCodexCompatibilityHooks(context, sourcePluginRoot);
  } finally {
    if (localSource.cleanup) localSource.cleanup();
  }
  if (!compatHooks.ok) return { host: 'codex', status: 'failed', action, error: 'Codex plugin ' + action + ' succeeded but compatibility hooks could not be refreshed: ' + compatHooks.error };
  return { host: 'codex', status: context.dryRun ? 'dry-run' : 'synchronized', action, version: verification.state?.plugin?.version, target: localSource.cleanup ? undefined : sourcePluginRoot || undefined, compatHooks: compatHooks.result };
}

function syncAgy(context) {
  const hasAgyCli = context.commandAvailable('agy');
  const projectRoot = context.cwd || (!context.hasCustomProbe ? process.cwd() : null);
  const projectAgentsDir = context.agyProjectRoot || (projectRoot ? path.join(projectRoot, '.agents') : null);
  const globalGeminiDir = context.agyGlobalRoot ||
    (context.agyHome
      ? path.join(context.agyHome, '.gemini')
      : (!context.hasCustomProbe ? path.join(os.homedir(), '.gemini') : null));

  const isExplicitAgy = context.host === 'agy';
  const hasExplicitTarget = Boolean(context.agyTarget);

  const existingProjectTarget = projectAgentsDir &&
    fs.existsSync(path.join(projectAgentsDir, 'plugins', context.plugin, '.antigravity-plugin', 'plugin.json'))
    ? path.join(projectAgentsDir, 'plugins', context.plugin)
    : null;

  const existingGlobalTarget = globalGeminiDir && (
    fs.existsSync(path.join(globalGeminiDir, 'config', 'plugins', context.plugin, '.antigravity-plugin', 'plugin.json')) ||
    fs.existsSync(path.join(globalGeminiDir, 'config', 'plugins', context.plugin, 'plugin.json'))
  ) ? path.join(globalGeminiDir, 'config', 'plugins', context.plugin) : null;

  // Under default --host all, do not select AGY just because an unrelated .agents directory exists.
  // Require AGY CLI (agy), existing AGY config/target, or explicit --host agy.
  if (!isExplicitAgy && !hasAgyCli && !hasExplicitTarget && !existingProjectTarget && !existingGlobalTarget) {
    return {
      host: 'agy',
      status: 'skipped',
      reasonCode: 'cli-not-found',
      reason: 'agy CLI or Antigravity target directory not found'
    };
  }

  const effectiveTarget = context.agyTarget ||
    existingProjectTarget ||
    existingGlobalTarget ||
    (context.agyProjectRoot
      ? path.join(context.agyProjectRoot, 'plugins', context.plugin)
      : path.join(context.agyHome || os.homedir(), '.gemini', 'config', 'plugins', context.plugin));

  const isInstalled = fs.existsSync(path.join(effectiveTarget, 'plugin.json')) ||
                      fs.existsSync(path.join(effectiveTarget, '.antigravity-plugin', 'plugin.json'));

  const action = isInstalled ? 'update' : 'install';

  if (context.dryRun) {
    context.log(`[dry-run] agy plugin ${action} -> ${effectiveTarget}`);
    return { host: 'agy', status: 'dry-run', action, target: effectiveTarget };
  }

  const targetParent = path.dirname(effectiveTarget);
  const stagingDir = `${effectiveTarget}.${process.pid}.${Date.now()}.tmp`;
  const backupDir = `${effectiveTarget}.${process.pid}.${Date.now()}.bak`;

  let generated = null;
  try {
    // #706: a Git checkout tracks only the host manifests and registrations;
    // its package files are generated and may be missing or stale. Install a
    // caller-supplied package; in a checkout, a package staged from the
    // canonical sources for this run; otherwise (npm tarball) the shipped
    // package, or a staged one if it is incomplete.
    let sourcePackage = context.agySourcePackage ? path.resolve(context.agySourcePackage) : CHECKOUT_PACKAGE(context.plugin);
    const inCheckout = fs.existsSync(path.join(__dirname, '..', '.git'));
    if (!context.agySourcePackage && (inCheckout || !isCompleteHostPackage(sourcePackage, context.plugin))) {
      generated = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-agy-package-'));
      sourcePackage = path.join(generated, context.plugin);
      const staged = spawnSync(process.execPath, [path.join(__dirname, 'host-plugin-stage.js'), sourcePackage], { encoding: 'utf8' });
      if (staged.status !== 0) throw new Error(`could not generate the host package: ${(staged.stderr || staged.stdout || '').trim()}`);
    }
    const sourceManifest = assertCompleteHostPackage(sourcePackage, { name: context.plugin });
    fs.mkdirSync(targetParent, { recursive: true });
    fs.cpSync(sourcePackage, stagingDir, { recursive: true });

    if (fs.existsSync(effectiveTarget)) {
      fs.renameSync(effectiveTarget, backupDir);
      try {
        fs.renameSync(stagingDir, effectiveTarget);
        const installedManifest = assertCompleteHostPackage(effectiveTarget, { name: context.plugin });
        if (installedManifest.version !== sourceManifest.version) throw new Error('Installed AGY package version does not match the staged package.');
      } catch (swapErr) {
        if (fs.existsSync(backupDir)) {
          if (fs.existsSync(effectiveTarget)) fs.renameSync(effectiveTarget, stagingDir);
          fs.renameSync(backupDir, effectiveTarget);
        }
        throw swapErr;
      }
    } else {
      fs.renameSync(stagingDir, effectiveTarget);
      const installedManifest = assertCompleteHostPackage(effectiveTarget, { name: context.plugin });
      if (installedManifest.version !== sourceManifest.version) throw new Error('Installed AGY package version does not match the staged package.');
    }

    if (!context.preserveBackup) removeAgyBackups(effectiveTarget, context.warn);

    return { host: 'agy', status: 'synchronized', action, target: effectiveTarget,
      ...(context.preserveBackup && fs.existsSync(backupDir) ? { backup: backupDir } : {}) };
  } catch (err) {
    if (fs.existsSync(stagingDir)) {
      try { fs.rmSync(stagingDir, { recursive: true, force: true }); } catch (_) {}
    }
    return { host: 'agy', status: 'failed', action, error: `AGY plugin ${action} failed: ${err.message}` };
  } finally {
    if (generated) fs.rmSync(generated, { recursive: true, force: true });
  }
}

function isAgyBackupName(target, name) {
  const escaped = path.basename(target).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('^' + escaped + '\\.(?:\\d+\\.\\d+\\.\\d+|\\d+)\\.\\d+\\.bak$').test(name);
}

function agyCleanupLedgerPath(target) {
  return path.join(path.dirname(path.dirname(target)), '.harness-agy-cleanup-pending.json');
}

function agyDirectoryIdentity(directory) {
  const stat = fs.lstatSync(directory, { bigint: true });
  if (!stat.isDirectory()) return null;
  return { deviceId: stat.dev.toString(), fileId: stat.ino.toString() };
}

function matchesAgyPendingEntry(entry, directory) {
  if (!entry) return false;
  const identity = agyDirectoryIdentity(directory);
  return Boolean(identity && entry.deviceId === identity.deviceId && entry.fileId === identity.fileId);
}

function readAgyPendingCleanup(target) {
  const ledger = agyCleanupLedgerPath(target);
  let stat;
  try { stat = fs.lstatSync(ledger); }
  catch (error) { if (error.code === 'ENOENT') return new Map(); throw error; }
  if (!stat.isFile()) return new Map();
  try {
    const parsed = JSON.parse(fs.readFileSync(ledger, 'utf8'));
    if (!Array.isArray(parsed)) return new Map();
    const pending = new Map();
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      if (typeof entry.path !== 'string' || typeof entry.deviceId !== 'string' || typeof entry.fileId !== 'string') continue;
      if (!/^\d+$/.test(entry.deviceId) || !/^\d+$/.test(entry.fileId)) continue;
      const resolved = path.resolve(entry.path);
      pending.set(resolved, { path: resolved, deviceId: entry.deviceId, fileId: entry.fileId });
    }
    return pending;
  } catch {
    return new Map();
  }
}

function writeAgyPendingCleanup(target, pending) {
  const ledger = agyCleanupLedgerPath(target);
  if (pending.size === 0) {
    try { fs.rmSync(ledger, { force: true }); }
    catch (error) { if (error.code !== 'ENOENT' && error.code !== 'EPERM' && error.code !== 'EBUSY') throw error; }
    return;
  }
  const temp = `${ledger}.${process.pid}.${Date.now()}.tmp`;
  fs.mkdirSync(path.dirname(ledger), { recursive: true });
  const entries = [...pending.values()].sort((a, b) => a.path.localeCompare(b.path));
  fs.writeFileSync(temp, JSON.stringify(entries, null, 2) + '\n');
  try {
    fs.renameSync(temp, ledger);
  } catch (error) {
    try { fs.rmSync(temp, { force: true }); } catch (_) {}
    throw error;
  }
}

function agyBackupCandidates(target) {
  const parent = path.dirname(target);
  let names;
  try { names = fs.readdirSync(parent); } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  return names.filter(name => isAgyBackupName(target, name)).map(name => path.join(parent, name)).filter(backup => {
    try { return fs.lstatSync(backup).isDirectory(); }
    catch (error) { if (error.code === 'ENOENT' || error.code === 'EPERM' || error.code === 'EBUSY') return false; throw error; }
  });
}

function listAgyBackups(target) {
  const pending = readAgyPendingCleanup(target);
  return agyBackupCandidates(target).filter(backup => {
    try {
      if (matchesAgyPendingEntry(pending.get(path.resolve(backup)), backup)) return true;
      return isCompleteHostPackage(backup, path.basename(target));
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'EPERM' || error.code === 'EBUSY') return false;
      throw error;
    }
  });
}

function removeAgyBackups(target, warn = message => console.warn(message)) {
  const parent = path.resolve(path.dirname(target));
  const pending = readAgyPendingCleanup(target);
  let changed = false;
  const candidates = agyBackupCandidates(target);
  const candidateSet = new Set(candidates.map(entry => path.resolve(entry)));
  for (const [entryPath, entry] of [...pending.entries()]) {
    if (path.dirname(entryPath) !== parent || !isAgyBackupName(target, path.basename(entryPath))) continue;
    if (!candidateSet.has(entryPath)) {
      try {
        const stat = fs.lstatSync(entryPath, { bigint: true, throwIfNoEntry: false });
        if (stat === undefined) {
          pending.delete(entryPath);
          changed = true;
        } else if (!stat.isDirectory() || stat.dev.toString() !== entry.deviceId || stat.ino.toString() !== entry.fileId) {
          pending.delete(entryPath);
          changed = true;
          warn(`[warning] AGY backup path identity changed at ${entryPath}; preserving its contents and clearing the stale cleanup entry.`);
        }
      } catch (error) {
        if (error.code === 'ENOENT') {
          pending.delete(entryPath);
          changed = true;
        }
      }
    }
  }
  for (const backup of candidates) {
    const resolved = path.resolve(backup);
    const entry = pending.get(resolved);
    let currentIdentity;
    try {
      currentIdentity = agyDirectoryIdentity(resolved);
    } catch (error) {
      if (error.code === 'ENOENT') {
        if (entry && pending.delete(resolved)) changed = true;
        continue;
      }
      warn(`[warning] AGY plugin synchronized, but backup cleanup failed at ${backup}: ${error.code || error.message}`);
      continue;
    }
    if (!currentIdentity) {
      if (entry) {
        pending.delete(resolved);
        changed = true;
        warn(`[warning] AGY backup path identity changed at ${resolved}; preserving its contents and clearing the stale cleanup entry.`);
      }
      continue;
    }
    let tracked = false;
    if (entry) {
      if (entry.deviceId === currentIdentity.deviceId && entry.fileId === currentIdentity.fileId) {
        tracked = true;
      } else {
        pending.delete(resolved);
        changed = true;
        warn(`[warning] AGY backup path identity changed at ${resolved}; preserving its contents and clearing the stale cleanup entry.`);
      }
    }
    try {
      if (!tracked) {
        if (!isCompleteHostPackage(backup, path.basename(target))) continue;
        pending.set(resolved, { path: resolved, deviceId: currentIdentity.deviceId, fileId: currentIdentity.fileId });
        try {
          writeAgyPendingCleanup(target, pending);
        } catch (writeError) {
          pending.delete(resolved);
          throw writeError;
        }
        tracked = true;
        changed = false;
      }
      fs.rmSync(backup, { recursive: true, force: true });
      if (pending.delete(resolved)) changed = true;
    } catch (error) {
      if (error.code === 'ENOENT') {
        if (pending.delete(resolved)) changed = true;
      } else {
        warn(`[warning] AGY plugin synchronized, but backup cleanup failed at ${backup}: ${error.code || error.message}`);
      }
    }
  }
  if (changed) {
    try {
      writeAgyPendingCleanup(target, pending);
    } catch (error) {
      warn(`[warning] AGY backup cleanup ledger update failed at ${agyCleanupLedgerPath(target)}: ${error.code || error.message}`);
    }
  }
}

function parseArgs(argv) {
  const options = { host: 'all', dryRun: false, json: false };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--host') {
      options.host = argv[++index];
      if (!options.host) throw new Error('--host requires all, claude, codex, or agy');
    } else if (arg === '--repository') {
      options.repository = argv[++index];
      if (!options.repository) throw new Error('--repository requires a repository or URL');
    } else if (arg === '--ref') {
      options.ref = argv[++index];
      if (!options.ref) throw new Error('--ref requires a git ref');
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  options.host = String(options.host).toLowerCase();
  if (!['all', 'claude', 'codex', 'agy'].includes(options.host)) throw new Error(`Unsupported host: ${options.host}`);
  return options;
}

function help() {
  return `Usage: harness plugin-sync [options]

Synchronize the native Harness Everything plugin on installed host CLIs.
Existing installations take the explicit update/upgrade path; absent
installations take the install path. Successful Codex sync also refreshes the
local compatibility-hook runtime and user hook entries; Codex trust remains a
separate host review. Antigravity has no host CLI step: the package is copied
to an existing Antigravity plugin directory (project .agents/plugins or
~/.gemini/config/plugins) or, by default, ~/.gemini/config/plugins/harness-everything;
from a Git checkout a fresh package is generated for the copy.

This installs into hosts. To generate the package inside a checkout, use
\`npm run plugin:sync\` instead.

Options:
  --host <all|claude|codex|agy>  Limit synchronization to one host (default: all)
  --repository <repo|url>       Marketplace source (default: dyphn1/Harness-everything)
  --ref <git-ref>               Codex marketplace ref (default: main)
  --dry-run                     Detect state and print mutating commands
  --json                        Print a machine-readable summary
  -h, --help                    Show this help
`;
}

function sync(options, dependencies = {}) {
  const context = createContext({ ...options, ...dependencies });
  const hosts = context.host === 'all' ? ['claude', 'codex', 'agy'] : [context.host];
  // Each host sync is fully synchronous and the marketplace update/refresh
  // step does real network I/O (observed ~10s+ for Claude alone), so without
  // this the terminal stays completely silent until every host finishes —
  // indistinguishable from a hang. This goes to stderr (context.warn), not
  // stdout, so `--json` consumers' stdout stays pure JSON.
  const results = hosts.map(host => {
    context.warn(`[...] ${host}: syncing`);
    if (host === 'claude') return syncClaude(context);
    if (host === 'codex') {
      const result = syncCodex(context);
      const home = process.env.CODEX_HOME;
      // Codex answers every command with a long internal error when CODEX_HOME names a missing folder.
      if (result.status === 'failed' && /CODEX_HOME points to/.test(result.error) && !fs.existsSync(home)) result.error = `CODEX_HOME points to a folder that does not exist: ${home}. Create it, or unset CODEX_HOME.`;
      return result;
    }
    if (host === 'agy') return syncAgy(context);
    return { host, status: 'failed', error: `Unknown host ${host}` };
  });
  const summary = {
    repository: context.repository,
    marketplace: context.marketplace,
    plugin: context.plugin,
    dryRun: context.dryRun,
    results,
    synchronized: results.filter(result => result.status === 'synchronized').length,
    planned: results.filter(result => result.status === 'dry-run').length,
    skipped: results.filter(result => result.status === 'skipped').length,
    failed: results.filter(result => result.status === 'failed').length
  };
  return summary;
}

function main(argv = process.argv.slice(2), dependencies = {}) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    console.error(`[Error] ${error.message}`);
    console.error(help());
    return 2;
  }
  if (options.help) {
    console.log(help());
    return 0;
  }

  const summary = sync(options, dependencies);
  if (options.json) console.log(JSON.stringify(summary, null, 2));
  else {
    for (const result of summary.results) {
      const what = `${result.host}: ${result.action}${result.version ? ' ' + result.version : ''}${result.target ? ' -> ' + result.target : ''}`;
      if (result.status === 'synchronized') console.log(`[ok] ${what}${result.compatHooks ? '; Codex hooks ' + result.compatHooks.status : ''}`);
      else if (result.status === 'dry-run') console.log(`[dry-run] ${what}`);
      else if (result.status === 'skipped') console.log(`[skip] ${result.host}: ${result.reason}`);
      else console.error(`[fail] ${result.host}: ${result.error}`);
      if (result.host === 'codex' && ['synchronized', 'dry-run'].includes(result.status)) console.log('     Codex runs changed hooks only after you trust them: open /hooks in Codex. Trust one copy, not both: with two, every hook runs twice.');
    }
    const completed = summary.synchronized + summary.planned;
    if (completed === 0 && summary.failed === 0) {
      console.error(summary.results.every(result => result.reasonCode === 'cli-not-found')
        ? 'No supported host CLI was found. Install Claude Code, Codex, and/or Antigravity (AGY), then retry.'
        : 'No host plugin was synchronized. Review the skip reasons above.');
    }
  }
  return summary.failed > 0 || (summary.synchronized + summary.planned) === 0 ? 1 : 0;
}

if (require.main === module) process.exitCode = main();

module.exports = {
  DEFAULTS,
  commandLine,
  createContext,
  listAgyBackups,
  removeAgyBackups,
  findMarketplace,
  findPlugin,
  main,
  parseArgs,
  parseJsonOutput,
  resolveOnPath,
  queryClaudePlugin,
  queryCodexPlugin,
  sync,
  textHasMarketplace,
  textHasPlugin
};

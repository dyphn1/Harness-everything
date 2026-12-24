#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const compat = require('../scripts/codex-hooks-manage');

let failed = 0;
function check(condition, message, detail = '') {
  if (condition) console.log('  PASS ' + message);
  else {
    failed++;
    console.error('  FAIL ' + message + (detail ? ' — ' + detail : ''));
  }
}

function read(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function findHarnessEntries(config, runtimeDir) {
  const out = [];
  for (const [event, entries] of Object.entries(config.hooks || {})) {
    for (const entry of entries || []) {
      if (JSON.stringify(entry).toLowerCase().includes(path.resolve(runtimeDir).replace(/\\/g, '\\\\').toLowerCase()) ||
          JSON.stringify(entry).replace(/\\\\/g, '/').toLowerCase().includes(path.resolve(runtimeDir).replace(/\\/g, '/').toLowerCase())) {
        out.push({ event, entry });
      }
    }
  }
  return out;
}

console.log('\n[2al] Codex user-hook compatibility fallback (#122)...');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-codex-hooks-compat-'));
const codexHome = path.join(root, '.codex');
fs.mkdirSync(codexHome, { recursive: true });
const hooksFile = path.join(codexHome, 'hooks.json');
const configFile = path.join(codexHome, 'config.toml');
const userHook = {
  matcher: 'Bash',
  hooks: [{
    type: 'command',
    command: 'node "/user/policy.js"',
    timeout: 7,
    statusMessage: 'User policy',
  }],
};
const original = {
  description: 'user-owned metadata',
  hooks: {
    PreToolUse: [userHook],
    Stop: [{
      hooks: [{ type: 'command', command: 'node "/user/stop.js"', timeout: 5 }],
    }],
  },
};
fs.writeFileSync(hooksFile, JSON.stringify(original, null, 4) + '\n', 'utf8');
fs.writeFileSync(configFile, 'model = "test"\n# user trust/config state\n', 'utf8');
const configBefore = fs.readFileSync(configFile, 'utf8');
const npxRouterPath = '_npx/9abc123def/node_modules/harness-everything/harness-everything/scripts/tier-router.js';
const legacyWindows = {
  type: 'command',
  commandWindows: 'node "C:\\Cache Dir\\' + npxRouterPath.replace(/\//g, '\\') + '"',
};

try {
  const installed = compat.install({ allowUnreleasedSource: true, codexHome });
  check(installed.status === 'installed' && installed.entries > 0,
    'explicit install materializes compatibility entries');
  check(installed.trustChanged === false && fs.readFileSync(configFile, 'utf8') === configBefore,
    'install never changes Codex trust/config.toml state');

  const state = compat.status({ codexHome });
  check(state.installed && state.healthy && state.exactEntriesPresent === state.expectedEntries,
    'status verifies exact installed entry hashes and runtime tree');
  check(state.observationCapture.status === 'configured-unverified' && state.observationCapture.trustRequired,
    'status distinguishes installed hooks from Codex-trusted live capture');

  const config = read(hooksFile);
  check(config.description === original.description &&
    JSON.stringify(config.hooks.PreToolUse[0]) === JSON.stringify(userHook) &&
    config.hooks.Stop.some(entry => entry.hooks?.[0]?.command === 'node "/user/stop.js"'),
    'existing unrelated user hooks and top-level metadata are preserved semantically');

  const manifest = read(path.join(codexHome, 'harness-everything', 'compat-hooks', 'manifest.json'));
  const harnessEntries = findHarnessEntries(config, manifest.runtimeDir);
  check(harnessEntries.length === manifest.entries.length,
    'every compatibility hook command resolves to the Harness-owned runtime copy');
  check(!JSON.stringify(harnessEntries).includes('${PLUGIN_ROOT}') &&
    !JSON.stringify(harnessEntries).includes('${CLAUDE_PLUGIN_ROOT}') &&
    !JSON.stringify(harnessEntries).includes('%PLUGIN_ROOT%'),
    'compatibility entries use literal absolute runtime paths without shell-specific plugin expansion');
  check(fs.existsSync(path.join(manifest.runtimeDir, 'hooks', 'scripts', 'codex-action-gate.js')) &&
    fs.existsSync(path.join(manifest.runtimeDir, 'skills', 'harness-everything', 'scripts', 'prompt-route.js')),
    'compatibility runtime is self-contained for hook and router dependencies');

  const countsBefore = Object.fromEntries(Object.entries(config.hooks).map(([event, entries]) => [event, entries.length]));
  const updated = compat.install({ allowUnreleasedSource: true, codexHome });
  const configAfterUpdate = read(hooksFile);
  const countsAfter = Object.fromEntries(Object.entries(configAfterUpdate.hooks).map(([event, entries]) => [event, entries.length]));
  check(updated.status === 'updated' && JSON.stringify(countsAfter) === JSON.stringify(countsBefore),
    'reinstall/update is idempotent and does not duplicate hook entries');

  configAfterUpdate.hooks.PostToolUse = configAfterUpdate.hooks.PostToolUse || [];
  const addedUserHook = { hooks: [{ type: 'command', command: 'node "/user/later.js"', timeout: 3 }] };
  configAfterUpdate.hooks.PostToolUse.unshift(addedUserHook);
  fs.writeFileSync(hooksFile, JSON.stringify(configAfterUpdate, null, 2) + '\n', 'utf8');
  compat.install({ allowUnreleasedSource: true, codexHome });
  check(read(hooksFile).hooks.PostToolUse.some(entry => entry.hooks?.[0]?.command === 'node "/user/later.js"'),
    'update preserves user hooks added after the initial compatibility install');

  const beforeTamper = fs.readFileSync(hooksFile, 'utf8');
  const tampered = read(hooksFile);
  const currentManifest = read(path.join(codexHome, 'harness-everything', 'compat-hooks', 'manifest.json'));
  let changed = false;
  for (const [event, entries] of Object.entries(tampered.hooks)) {
    for (const entry of entries) {
      if (!changed && JSON.stringify(entry).replace(/\\\\/g, '/').toLowerCase()
          .includes(path.resolve(currentManifest.runtimeDir).replace(/\\/g, '/').toLowerCase())) {
        entry.hooks[0].statusMessage = 'user modified this installed Harness hook';
        changed = true;
      }
    }
  }
  fs.writeFileSync(hooksFile, JSON.stringify(tampered, null, 2) + '\n', 'utf8');
  const tamperedBytes = fs.readFileSync(hooksFile, 'utf8');
  let updateRefused = false;
  try { compat.install({ allowUnreleasedSource: true, codexHome }); } catch (error) { updateRefused = /modified/.test(error.message); }
  check(updateRefused && fs.readFileSync(hooksFile, 'utf8') === tamperedBytes,
    'modified Harness compatibility entry makes update fail closed without rewriting user config');

  let uninstallRefused = false;
  try { compat.uninstall({ codexHome }); } catch (error) { uninstallRefused = /modified/.test(error.message); }
  check(uninstallRefused && fs.readFileSync(hooksFile, 'utf8') === tamperedBytes,
    'modified Harness compatibility entry makes uninstall fail closed rather than deleting user edits');

  // Restore the exact generated config by starting from the pre-tamper bytes.
  fs.writeFileSync(hooksFile, beforeTamper, 'utf8');
  compat.install({ allowUnreleasedSource: true, codexHome });
  const removed = compat.uninstall({ codexHome });
  const finalConfig = read(hooksFile);
  check(removed.status === 'uninstalled' && removed.removed > 0 && removed.trustChanged === false,
    'explicit uninstall removes exact Harness-owned entries without changing trust state');
  check(finalConfig.description === original.description &&
    finalConfig.hooks.PreToolUse.some(entry => entry.hooks?.[0]?.command === 'node "/user/policy.js"') &&
    finalConfig.hooks.Stop.some(entry => entry.hooks?.[0]?.command === 'node "/user/stop.js"') &&
    finalConfig.hooks.PostToolUse.some(entry => entry.hooks?.[0]?.command === 'node "/user/later.js"'),
    'uninstall preserves unrelated pre-existing and later-added user hooks');
  check(fs.readFileSync(configFile, 'utf8') === configBefore,
    'uninstall leaves config.toml/trust state byte-identical');
  check(!fs.existsSync(path.join(codexHome, 'harness-everything', 'compat-hooks', 'manifest.json')),
    'uninstall removes Harness compatibility ownership manifest');

  const emptyHome = path.join(root, 'empty-codex');
  fs.mkdirSync(emptyHome, { recursive: true });
  compat.install({ allowUnreleasedSource: true, codexHome: emptyHome });
  check(fs.existsSync(path.join(emptyHome, 'hooks.json')),
    'compatibility install can create a new hooks.json when none exists');
  compat.uninstall({ codexHome: emptyHome });
  check(!fs.existsSync(path.join(emptyHome, 'hooks.json')),
    'uninstall removes hooks.json only when Harness created it and no user entries remain');

  const marketplaceSource = path.join(root, 'marketplace-plugin');
  const marketplaceHome = path.join(root, 'marketplace-codex');
  fs.cpSync(compat.SOURCE_PLUGIN_ROOT, marketplaceSource, { recursive: true });
  fs.writeFileSync(path.join(marketplaceSource, 'hooks', 'marketplace-source-marker.txt'), 'newer marketplace source\n');
  const marketplaceInstall = compat.install({ allowUnreleasedSource: true, codexHome: marketplaceHome, sourcePluginRoot: marketplaceSource });
  const marketplaceManifest = read(path.join(marketplaceHome, 'harness-everything', 'compat-hooks', 'manifest.json'));
  check(marketplaceInstall.sourcePluginSha256 === compat.treeHash(marketplaceSource) &&
    marketplaceManifest.sourcePluginSha256 === compat.treeHash(marketplaceSource) &&
    fs.readFileSync(path.join(marketplaceManifest.runtimeDir, 'hooks', 'marketplace-source-marker.txt'), 'utf8') === 'newer marketplace source\n',
    'compatibility runtime is copied from the verified installed marketplace source');

  const unrelatedWorkspace = path.join(root, 'unrelated-workspace');
  fs.mkdirSync(unrelatedWorkspace, { recursive: true });
  const installedHooks = read(path.join(marketplaceHome, 'hooks.json'));
  const promptHook = installedHooks.hooks.UserPromptSubmit
    .flatMap(group => group.hooks || [])
    .find(hook => hook.type === 'command' && hook.command?.includes('codex-prompt-route.js'));
  const emittedCommand = process.platform === 'win32' ? promptHook?.commandWindows : promptHook?.command;
  const commandMatch = emittedCommand && /^node "([^"]+codex-prompt-route\.js)"$/.exec(emittedCommand);
  // Physical identity: macOS /var ↔ /private/var and Windows 8.3 aliases name the same root.
  const physical = file => { try { return fs.realpathSync.native(file); } catch (_) { return path.resolve(file); } };
  const samePath = (left, right) => typeof left === 'string' && typeof right === 'string' &&
    (process.platform === 'win32'
      ? physical(left).toLowerCase() === physical(right).toLowerCase()
      : physical(left) === physical(right));
  check(Boolean(commandMatch) && samePath(commandMatch[1], path.join(marketplaceManifest.runtimeDir, 'hooks', 'scripts', 'codex-prompt-route.js')),
    'relocated install emits the prompt adapter from its fingerprinted runtime');
  const isolatedHome = path.join(root, 'relocated-home');
  const sessionId = 'relocated-b3-session';
  const promptInput = JSON.stringify({
    session_id: sessionId,
    turn_id: 'relocated-b3-turn',
    hook_event_name: 'UserPromptSubmit',
    prompt: 'Add a regression test for this checkout.',
    cwd: unrelatedWorkspace,
  });
  const promptEnv = { ...process.env, HOME: isolatedHome, CODEX_HOME: path.join(isolatedHome, '.codex'), HARNESS_STATE_HOME: path.join(isolatedHome, 'state') };
  delete promptEnv.PLUGIN_ROOT;
  delete promptEnv.CLAUDE_PLUGIN_ROOT;
  const runPromptHook = () => spawnSync(process.execPath, [commandMatch?.[1] || ''], {
    cwd: unrelatedWorkspace, env: promptEnv, input: promptInput, encoding: 'utf8', timeout: 30000,
  });
  const relocatedPrompt = runPromptHook();
  check(relocatedPrompt.status === 0, 'relocated prompt adapter exits successfully', relocatedPrompt.stderr || String(relocatedPrompt.error));
  let relocatedContext = '';
  try { relocatedContext = JSON.parse(relocatedPrompt.stdout).hookSpecificOutput.additionalContext; } catch (_) {}
  check(relocatedContext.includes('[Tier Routing Pre-check]') && relocatedContext.includes('HARNESS ROUTING CHECKPOINT'),
    'relocated prompt adapter returns routing context without plugin-root environment variables', relocatedPrompt.stdout);
  const runtimeResolver = path.join(marketplaceManifest.runtimeDir, 'hooks', 'scripts', 'lib', 'binding-resolver.js');
  const identityProbe = spawnSync(process.execPath, ['-e', `
    const resolver = require(${JSON.stringify(runtimeResolver)});
    const artifact = resolver.selectedArtifact();
    const identity = resolver.bindingIdentity({ id: 'review-guidance' });
    process.stdout.write(JSON.stringify({ artifact, identity }));
  `], { cwd: unrelatedWorkspace, env: promptEnv, encoding: 'utf8', timeout: 10000 });
  let identity = null;
  try { identity = JSON.parse(identityProbe.stdout); } catch (_) {}
  const expectedRoot = fs.realpathSync.native(marketplaceManifest.runtimeDir);
  const expectedEntry = path.join(marketplaceManifest.runtimeDir, 'skills', 'harness-everything', 'references', 'triage-and-tiers.md');
  check(identityProbe.status === 0 && samePath(identity?.artifact?.root, marketplaceManifest.runtimeDir) &&
    identity?.artifact?.layout === 'flat' && identity?.identity?.artifactRoot === expectedRoot &&
    identity?.identity?.entry === 'skills/harness-everything/references/triage-and-tiers.md' &&
    identity?.identity?.sha256 === require('crypto').createHash('sha256').update(fs.readFileSync(expectedEntry)).digest('hex'),
    'binding identity records the relocated selected root, flat entry, and copied artifact digest', identityProbe.stderr || identityProbe.stdout);
  const workflowFile = path.join(isolatedHome, 'state', 'workspaces');
  function findWorkflowRecord(directory) {
    if (!fs.existsSync(directory)) return null;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        const found = findWorkflowRecord(file);
        if (found) return found;
      } else if (entry.name === 'workflow-run.json') return file;
    }
    return null;
  }
  const workflowPath = findWorkflowRecord(workflowFile);
  const workflow = workflowPath && read(workflowPath);
  check(workflow?.sessionId === sessionId && workflow?.workflowId && relocatedContext.includes(workflow.workflowId),
    'routing context is correlated with the persisted workflow record', workflowPath || 'workflow-run.json missing');
  fs.rmSync(path.join(marketplaceManifest.runtimeDir, 'skills', 'harness-everything', 'scripts', 'prompt-route.js'));
  const damagedPrompt = runPromptHook();
  check(damagedPrompt.status === 0 && damagedPrompt.stdout.trim() === '',
    'missing router in the selected runtime does not fall back to the readable marketplace source', damagedPrompt.stderr || damagedPrompt.stdout);
  fs.copyFileSync(path.join(marketplaceSource, 'skills', 'harness-everything', 'scripts', 'prompt-route.js'),
    path.join(marketplaceManifest.runtimeDir, 'skills', 'harness-everything', 'scripts', 'prompt-route.js'));
  compat.uninstall({ codexHome: marketplaceHome });

  const duplicateHome = path.join(root, 'duplicate-codex');
  fs.mkdirSync(duplicateHome, { recursive: true });
  compat.install({ allowUnreleasedSource: true, codexHome: duplicateHome });
  const duplicateConfig = read(path.join(duplicateHome, 'hooks.json'));
  duplicateConfig.hooks.PreToolUse.push(JSON.parse(JSON.stringify(duplicateConfig.hooks.PreToolUse[0])));
  fs.writeFileSync(path.join(duplicateHome, 'hooks.json'), JSON.stringify(duplicateConfig, null, 2) + '\n', 'utf8');
  const duplicateBytes = fs.readFileSync(path.join(duplicateHome, 'hooks.json'), 'utf8');
  let duplicateRefused = false;
  try { compat.uninstall({ codexHome: duplicateHome }); } catch (error) { duplicateRefused = /modified/.test(error.message); }
  check(duplicateRefused && fs.readFileSync(path.join(duplicateHome, 'hooks.json'), 'utf8') === duplicateBytes,
    'extra identical Harness hook is treated as user config drift, not silently deleted');

  const removedConfigHome = path.join(root, 'removed-config-codex');
  fs.mkdirSync(removedConfigHome, { recursive: true });
  fs.writeFileSync(path.join(removedConfigHome, 'hooks.json'), JSON.stringify(original, null, 2) + '\n', 'utf8');
  compat.install({ allowUnreleasedSource: true, codexHome: removedConfigHome });
  fs.rmSync(path.join(removedConfigHome, 'hooks.json'), { force: true });
  const removedConfigResult = compat.uninstall({ codexHome: removedConfigHome });
  check(removedConfigResult.status === 'uninstalled' && !fs.existsSync(path.join(removedConfigHome, 'hooks.json')),
    'uninstall never recreates a user hooks.json that was removed after compatibility install');

  const preexistingHome = path.join(root, 'preexisting-identical-codex');
  fs.mkdirSync(preexistingHome, { recursive: true });
  const sourceHash = compat.treeHash(compat.SOURCE_PLUGIN_ROOT);
  const preexistingPaths = compat.pathsFor(preexistingHome, sourceHash);
  const preexistingEntries = compat.sourceHookEntries(preexistingPaths.runtimeDir);
  const preexistingHooks = {};
  for (const record of preexistingEntries) {
    preexistingHooks[record.event] = preexistingHooks[record.event] || [];
    preexistingHooks[record.event].push(JSON.parse(JSON.stringify(record.entry)));
  }
  fs.writeFileSync(path.join(preexistingHome, 'hooks.json'),
    JSON.stringify({ hooks: preexistingHooks }, null, 2) + '\n', 'utf8');
  const preexistingBefore = fs.readFileSync(path.join(preexistingHome, 'hooks.json'), 'utf8');
  const preexistingInstall = compat.install({ allowUnreleasedSource: true, codexHome: preexistingHome });
  const preexistingManifest = read(path.join(preexistingHome, 'harness-everything', 'compat-hooks', 'manifest.json'));
  check(preexistingInstall.status === 'installed' && preexistingManifest.entries.length === 0,
    'byte-identical pre-existing user hooks are reused but never recorded as Harness-owned');
  const preexistingRemoved = compat.uninstall({ codexHome: preexistingHome });
  check(preexistingRemoved.removed === 0 &&
    fs.readFileSync(path.join(preexistingHome, 'hooks.json'), 'utf8') === preexistingBefore,
    'uninstall preserves byte-identical hooks that predated compatibility install');

  const legacyHome = path.join(root, 'legacy-codex');
  fs.mkdirSync(legacyHome);
  const legacyFile = path.join(legacyHome, 'hooks.json');
  const legacyConfigFile = path.join(legacyHome, 'config.toml');
  const direct = { type: 'command', command: 'node "/cache dir/' + npxRouterPath + '"' };
  const customized = { ...direct, commandWindows: 'node "C:\\user\\my-prompt-hook.js"' };
  const chained = { ...direct, command: direct.command + ' && echo custom' };
  const localRouter = { ...direct, command: 'node "/user/scripts/tier-router.js"' };
  const preserved = { matcher: '.*', hooks: [customized, chained, localRouter] };
  const otherEvent = { hooks: [direct] };
  fs.writeFileSync(legacyConfigFile, configBefore);
  fs.writeFileSync(legacyFile, JSON.stringify({ hooks: {
    UserPromptSubmit: [{ ...preserved, hooks: [direct, ...preserved.hooks] }, { hooks: [legacyWindows, direct] }],
    Stop: [otherEvent],
  } }));
  const beforeLegacyStatus = fs.readFileSync(legacyFile, 'utf8');
  const legacyStatus = compat.status({ codexHome: legacyHome });
  assert.strictEqual(legacyStatus.installed, false);
  assert.deepStrictEqual(legacyStatus.legacyTierRouterHooks, [direct, legacyWindows, direct]);
  assert.strictEqual(fs.readFileSync(legacyFile, 'utf8'), beforeLegacyStatus);

  const legacyInstall = compat.install({ allowUnreleasedSource: true, codexHome: legacyHome });
  assert.deepStrictEqual(legacyInstall.legacyTierRouterHooks, legacyStatus.legacyTierRouterHooks);
  assert.deepStrictEqual(compat.status({ codexHome: legacyHome }).legacyTierRouterHooks, legacyStatus.legacyTierRouterHooks);

  const migration = spawnSync(process.execPath, [
    path.join(__dirname, '..', 'bin', 'cli.js'), 'codex-hooks', 'install',
    '--codex-home', legacyHome, '--allow-unreleased-source', '--remove-legacy-tier-router',
  ], { encoding: 'utf8', timeout: 30000 });
  assert.strictEqual(migration.status, 0, migration.stderr || String(migration.error));
  assert.strictEqual(JSON.parse(migration.stdout).removedLegacyTierRouterHooks, 3);
  const migrated = read(legacyFile);
  assert.deepStrictEqual(migrated.hooks.UserPromptSubmit[0], preserved);
  assert.deepStrictEqual(migrated.hooks.Stop[0], otherEvent);
  const promptCommands = migrated.hooks.UserPromptSubmit.slice(1).flatMap(group => group.hooks);
  assert.deepStrictEqual(promptCommands.map(hook => path.posix.basename(hook.command).replace(/"$/, '')),
    ['codex-prompt-route.js', 'observation-record.js', 'codex-experience-deliver.js']);
  assert.strictEqual(fs.readFileSync(legacyConfigFile, 'utf8'), configBefore);
  const migratedStatus = compat.status({ codexHome: legacyHome });
  assert.strictEqual(migratedStatus.healthy, true);
  assert.deepStrictEqual(migratedStatus.legacyTierRouterHooks, []);
  const retried = compat.install({ allowUnreleasedSource: true, codexHome: legacyHome, removeLegacyTierRouter: true });
  assert.strictEqual(retried.removedLegacyTierRouterHooks, 0);
  assert.deepStrictEqual(read(legacyFile), migrated);
  console.log('  PASS opt-in migration removes only legacy prompt handlers, installs one adapter, and is idempotent (#457)');

  const forgedManifestHome = path.join(root, 'forged-manifest-codex');
  fs.mkdirSync(forgedManifestHome, { recursive: true });
  fs.writeFileSync(path.join(forgedManifestHome, 'hooks.json'),
    JSON.stringify({ hooks: { PreToolUse: [userHook] } }, null, 2) + '\n', 'utf8');
  compat.install({ allowUnreleasedSource: true, codexHome: forgedManifestHome });
  const forgedManifestPath = path.join(
    forgedManifestHome, 'harness-everything', 'compat-hooks', 'manifest.json');
  const forgedManifest = read(forgedManifestPath);
  forgedManifest.entries.push({
    event: 'PreToolUse',
    hash: compat.entryHash(userHook),
    entry: userHook,
  });
  fs.writeFileSync(forgedManifestPath, JSON.stringify(forgedManifest, null, 2) + '\n', 'utf8');
  const forgedHooksBefore = fs.readFileSync(path.join(forgedManifestHome, 'hooks.json'), 'utf8');
  let forgedManifestRefused = false;
  try { compat.uninstall({ codexHome: forgedManifestHome }); }
  catch (error) { forgedManifestRefused = /corrupt/.test(error.message); }
  check(forgedManifestRefused &&
    fs.readFileSync(path.join(forgedManifestHome, 'hooks.json'), 'utf8') === forgedHooksBefore,
    'forged manifest ownership fails closed without deleting a user hook');

  const failedInstallHome = path.join(root, 'failed-install-codex');
  fs.mkdirSync(failedInstallHome, { recursive: true });
  const failedInstallHooks = path.join(failedInstallHome, 'hooks.json');
  fs.writeFileSync(failedInstallHooks,
    JSON.stringify({ description: 'must survive', hooks: {
      PreToolUse: [userHook], UserPromptSubmit: [{ hooks: [legacyWindows] }],
    } }, null, 4) + '\n',
    'utf8');
  const failedInstallBefore = fs.readFileSync(failedInstallHooks, 'utf8');
  const failedManifestPath = path.join(
    failedInstallHome, 'harness-everything', 'compat-hooks', 'manifest.json');
  const realRenameSync = fs.renameSync;
  let failedInstallRefused = false;
  fs.renameSync = function injectedManifestFailure(source, destination) {
    if (path.resolve(destination) === path.resolve(failedManifestPath)) {
      throw new Error('injected manifest commit failure');
    }
    return realRenameSync(source, destination);
  };
  try { compat.install({ allowUnreleasedSource: true, codexHome: failedInstallHome, removeLegacyTierRouter: true }); }
  catch (error) { failedInstallRefused = /injected manifest commit failure/.test(error.message); }
  finally { fs.renameSync = realRenameSync; }
  check(failedInstallRefused &&
    fs.readFileSync(failedInstallHooks, 'utf8') === failedInstallBefore &&
    !fs.existsSync(failedManifestPath),
    'failed manifest commit rolls hooks.json back byte-identically');

  const linkedOwnerHome = path.join(root, 'linked-owner-codex');
  const linkedOwnerOutside = path.join(root, 'linked-owner-outside');
  fs.mkdirSync(path.join(linkedOwnerHome, 'harness-everything'), { recursive: true });
  fs.mkdirSync(linkedOwnerOutside, { recursive: true });
  fs.symlinkSync(
    linkedOwnerOutside,
    path.join(linkedOwnerHome, 'harness-everything', 'compat-hooks'),
    process.platform === 'win32' ? 'junction' : 'dir'
  );
  let linkedOwnerRefused = false;
  try { compat.install({ allowUnreleasedSource: true, codexHome: linkedOwnerHome }); }
  catch (error) { linkedOwnerRefused = /linked|outside/.test(error.message); }
  check(linkedOwnerRefused && fs.readdirSync(linkedOwnerOutside).length === 0,
    'linked compatibility owner path cannot redirect writes outside Codex home');

  const malformedHome = path.join(root, 'malformed-codex');
  fs.mkdirSync(malformedHome, { recursive: true });
  const malformed = path.join(malformedHome, 'hooks.json');
  fs.writeFileSync(malformed, '{ this is not json', 'utf8');
  const malformedBefore = fs.readFileSync(malformed, 'utf8');
  let malformedRefused = false;
  try { compat.install({ allowUnreleasedSource: true, codexHome: malformedHome }); } catch (_) { malformedRefused = true; }
  check(malformedRefused && fs.readFileSync(malformed, 'utf8') === malformedBefore,
    'malformed user hooks.json fails closed without replacement');

  const inactive = compat.status({ codexHome: path.join(root, 'not-installed') });
  check(inactive.observationCapture.status === 'inactive' &&
    inactive.observationCapture.reason === 'compatibility-hooks-not-installed',
    'status clearly reports inactive observation capture when hooks are absent');

  const source = read(path.join(compat.SOURCE_PLUGIN_ROOT, 'hooks', 'hooks.json'));
  const sourceCount = Object.values(source.hooks).reduce((sum, entries) => sum + entries.length, 0);
  check(sourceCount === installed.entries,
    'fallback derives from the current packaged hook manifest instead of maintaining a second manual hook inventory');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}

console.log('\n' + (failed === 0 ? 'PASS' : 'FAIL') +
  ': #122 Codex compatibility fallback (' + failed + ' failure' + (failed === 1 ? '' : 's') + ')');
process.exit(failed === 0 ? 0 : 1);

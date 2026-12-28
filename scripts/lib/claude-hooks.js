// Merge/remove Harness's hook entries in a Claude Code settings.json without
// disturbing anything else a user (or another tool) put there.
const fs = require('fs');
const { displayPath } = require('./workspace');
const { loadRenameMap, renamedHookId } = require('./rename-map');

const { isShippedCommand } = require('./shipped');

const hasOurId = group => Boolean(group && String(group.id || '').startsWith('harness:'));
const ownHooks = group => (Array.isArray(group?.hooks) ? group.hooks : []).filter(hook => !isShippedCommand(hook, group));

// A group of ours, or an old one without an id that runs a script of ours.
function isHarnessHook(group) {
  if (!group) return false;
  return hasOurId(group) || (Array.isArray(group.hooks) && group.hooks.some(hook => isShippedCommand(hook, group)));
}

// What stays of a group when ours goes: the hooks that the user added to it.
function withoutOurs(group) {
  return isHarnessHook(group) ? keepUserHooks(group, ownHooks(group)) : [group];
}

function keepUserHooks(group, hooks) {
  if (!hooks.length) return [];
  const { id, harness, description, ...rest } = group;
  return [hasOurId(group) ? { ...rest, hooks } : { ...group, hooks }];
}

// The file keeps its line ends, indentation and last line break.
function settingsText(config, before = '') {
  const indent = /^\{\r?\n([ \t]+)/.exec(before)?.[1] || 2;
  const text = JSON.stringify(config, null, indent) + (/\n$/.test(before) ? '\n' : '');
  return before.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text;
}

function mergeHarnessHooks(claudeConfig, resolvedHooks, renameMap = loadRenameMap()) {
  claudeConfig.hooks = claudeConfig.hooks || {};
  // A hook of ours that does not ship any more would stay beside its replacement, and both would run.
  const shipped = new Set(Object.values(resolvedHooks).flat().map(hook => hook.id));
  for (const [hookType, hookList] of Object.entries(claudeConfig.hooks)) {
    if (!Array.isArray(hookList)) continue;
    const retired = hook => {
      if (hook?.id == null) return isHarnessHook(hook);
      if (!hasOurId(hook) || shipped.has(hook.id)) return false;
      const next = renamedHookId(hook.id, renameMap);
      // A renamed hook stays while this package has no successor for it; one without a successor goes.
      return !next || shipped.has(next) || !Object.hasOwn(renameMap.hooks || {}, hook.id.split(':').at(-1));
    };
    if (!hookList.some(retired)) continue;
    const kept = hookList.flatMap(hook => retired(hook) ? withoutOurs(hook) : [hook]);
    if (kept.length) claudeConfig.hooks[hookType] = kept;
    else delete claudeConfig.hooks[hookType];
  }
  for (const [hookType, hookList] of Object.entries(resolvedHooks)) {
    const existingList = claudeConfig.hooks[hookType] || [];
    const mergedList = [...existingList];
    hookList.forEach(newHook => {
      const existsIdx = mergedList.findIndex(h => h.id === newHook.id);
      if (existsIdx !== -1) {
        // Hooks that the user added keep the matcher that they had.
        mergedList.splice(existsIdx, 1, newHook, ...withoutOurs(mergedList[existsIdx]));
      } else {
        mergedList.push(newHook);
      }
    });
    claudeConfig.hooks[hookType] = mergedList;
  }
  return claudeConfig;
}

// Migration is stricter than uninstall: retain foreign groups and non-command hooks.
function migrateHarnessHooks(config, file) {
  const commands = [];
  for (const [event, groups] of Object.entries(config.hooks || {})) {
    if (!Array.isArray(groups)) throw new Error('Invalid hook groups in ' + file);
    config.hooks[event] = groups.flatMap(group => {
      if (!Array.isArray(group?.hooks)) throw new Error('Invalid hook group in ' + file);
      if (group.id != null && !hasOurId(group)) return [group];
      const kept = group.hooks.filter(hook => {
        if (hook?.type !== 'command' || !isShippedCommand(hook, group)) return true;
        commands.push(hook.command);
        return false;
      });
      return kept.length === group.hooks.length ? [group] : keepUserHooks(group, kept);
    });
    if (groups.length && !config.hooks[event].length) delete config.hooks[event];
  }
  if (config.hooks && !Object.keys(config.hooks).length) delete config.hooks;
  return commands;
}

function removeHarnessHooks(claudeSettingsFile) {
  if (!fs.existsSync(claudeSettingsFile)) return false;
  try {
    const content = fs.readFileSync(claudeSettingsFile, 'utf8');
    let config = JSON.parse(content);
    if (!config.hooks) return false;

    let modified = false;
    for (const [hookType, hookList] of Object.entries(config.hooks)) {
      if (!Array.isArray(hookList)) continue;
      if (hookList.some(isHarnessHook)) modified = true;
      config.hooks[hookType] = hookList.flatMap(withoutOurs);
      if (config.hooks[hookType].length === 0) {
        delete config.hooks[hookType];
      }
    }
    if (Object.keys(config.hooks || {}).length === 0) {
      delete config.hooks;
    }

    if (modified) {
      if (Object.keys(config).length === 0) {
        fs.unlinkSync(claudeSettingsFile);
        console.log(`  ✅ Cleaned up and removed empty Claude settings file: ${displayPath(claudeSettingsFile)}`);
      } else {
        fs.writeFileSync(claudeSettingsFile, settingsText(config, content), 'utf8');
        console.log(`  ✅ Safely removed Harness hooks from Claude settings: ${displayPath(claudeSettingsFile)}`);
      }
      return true;
    }
  } catch (e) {
    console.warn(`  ⚠️ The hooks are still in ${displayPath(claudeSettingsFile)}: ${e.message}`);
    process.exitCode = 1;
  }
  return false;
}

function isNpxCachePath(filePath) {
  return /(?:^|[\\/])_npx(?:[\\/]|$)/.test(String(filePath || ''));
}

module.exports = { migrateHarnessHooks, isHarnessHook, isNpxCachePath, settingsText, mergeHarnessHooks, removeHarnessHooks };

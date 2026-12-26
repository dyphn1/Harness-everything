// Merge/remove Harness's hook entries in a Claude Code settings.json without
// disturbing anything else a user (or another tool) put there.
const fs = require('fs');
const { displayPath } = require('./workspace');
const { loadRenameMap, renamedHookId } = require('./rename-map');

// Every hook this package ships is namespaced "harness:<phase>:<name>" (see
// hooks/hooks.json) specifically so removal can match on that prefix alone.
// To handle legacy installations (pre-0.3.0 or older) where hooks were installed
// without an "id" field, we also check if any command contains keywords like
// "harness-everything" or "harness-skills".
function isHarnessHook(hook) {
  if (!hook) return false;
  if (hook.id && hook.id.startsWith('harness:')) {
    return true;
  }
  if (Array.isArray(hook.hooks)) {
    return hook.hooks.some(h => {
      return isHarnessCommand(h);
    });
  }
  return false;
}

// Old installs wrote no id. Their command runs a script of the package; a name alone proves nothing.
function isHarnessCommand(h) {
  return Boolean(h && typeof h.command === 'string'
    && /harness-(?:everything|skills)[^"'\n]*[\\/]hooks[\\/][^"'\n]*\.(?:js|sh)\b/i.test(h.command));
}

function mergeHarnessHooks(claudeConfig, resolvedHooks, renameMap = loadRenameMap()) {
  claudeConfig.hooks = claudeConfig.hooks || {};
  // A renamed hook would otherwise stay beside its replacement and run twice.
  const shipped = new Set(Object.values(resolvedHooks).flat().map(hook => hook.id));
  for (const [hookType, hookList] of Object.entries(claudeConfig.hooks)) {
    if (!Array.isArray(hookList)) continue;
    const kept = hookList.filter(hook => !shipped.has(renamedHookId(hook && hook.id, renameMap)));
    if (kept.length === hookList.length) continue;
    if (kept.length) claudeConfig.hooks[hookType] = kept;
    else delete claudeConfig.hooks[hookType];
  }
  for (const [hookType, hookList] of Object.entries(resolvedHooks)) {
    const existingList = claudeConfig.hooks[hookType] || [];
    const mergedList = [...existingList];
    hookList.forEach(newHook => {
      const existsIdx = mergedList.findIndex(h => h.id === newHook.id);
      if (existsIdx !== -1) {
        mergedList[existsIdx] = newHook;
      } else {
        mergedList.push(newHook);
      }
    });
    claudeConfig.hooks[hookType] = mergedList;
  }
  return claudeConfig;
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
      config.hooks[hookType] = hookList.flatMap(hook => {
        if (!isHarnessHook(hook)) return [hook];
        modified = true;
        // A group without our id can hold hooks of the user beside ours.
        const own = String(hook.id || '').startsWith('harness:') ? [] : hook.hooks.filter(h => !isHarnessCommand(h));
        return own.length ? [{ ...hook, hooks: own }] : [];
      });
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
        fs.writeFileSync(claudeSettingsFile, JSON.stringify(config, null, 2), 'utf8');
        console.log(`  ✅ Safely removed Harness hooks from Claude settings: ${displayPath(claudeSettingsFile)}`);
      }
      return true;
    }
  } catch (e) {
    console.warn(`  ⚠️ Error cleaning Claude settings file ${displayPath(claudeSettingsFile)}: ${e.message}`);
  }
  return false;
}

module.exports = { isHarnessHook, mergeHarnessHooks, removeHarnessHooks };

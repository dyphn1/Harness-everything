'use strict';

const fs = require('node:fs');
const path = require('node:path');

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    return null;
  }
}

function invalid(root, family, id, reason) {
  return { kind: 'invalid', root, family, id, reason };
}

function segmentsOf(file) {
  const parsed = path.parse(file);
  return { root: parsed.root, parts: file.slice(parsed.root.length).split(path.sep).filter(Boolean) };
}

function hasFile(file) {
  try { return fs.statSync(file).isFile(); } catch (error) { return false; }
}

function resolveSkillRoot(callerFilename) {
  let caller;
  try {
    caller = fs.realpathSync.native(path.resolve(callerFilename));
  } catch (error) {
    return invalid(null, null, null, `Cannot resolve caller file: ${error.message}`);
  }

  const { root: volumeRoot, parts } = segmentsOf(caller);
  const skillMarkers = [];
  for (let index = parts.length - 1; index >= 0; index--) {
    if (parts[index] !== 'skills' || index + 1 >= parts.length) continue;
    const prefix = parts.slice(0, index);
    const candidateRoot = path.join(volumeRoot, ...prefix);

    // Canonical topic tree: skills/<family>/<id>/... with a recognizable repo root.
    if (index + 2 < parts.length) {
      const family = parts[index + 1];
      const id = parts[index + 2];
      const skillDir = path.join(candidateRoot, 'skills', family, id);
      const packageFile = path.join(candidateRoot, 'package.json');
      const pluginFile = path.join(candidateRoot, '.claude-plugin', 'plugin.json');
      const packagePresent = hasFile(packageFile);
      const pluginPresent = hasFile(pluginFile);
      const packageJson = packagePresent ? readJson(packageFile) : null;
      const pluginJson = pluginPresent ? readJson(pluginFile) : null;
      const sourceRecognized = packagePresent || pluginPresent;
      if (sourceRecognized) {
        if (!packageJson || packageJson.name !== 'harness-everything' || !pluginJson || pluginJson.name !== 'harness-everything') {
          return invalid(candidateRoot, family, id, 'Recognized source checkout is missing valid Harness package/plugin markers');
        }
        if (!fs.existsSync(path.join(skillDir, 'SKILL.md'))) return invalid(candidateRoot, family, id, 'Recognized source checkout is missing its skill entry');
        return { kind: 'source', root: candidateRoot, family, id };
      }
    }

    // Generated plugin package: skills/<id>/... inside a recognized package boundary.
    const id = parts[index + 1];
    const skillDir = path.join(candidateRoot, 'skills', id);
    const markerFiles = [
      path.join(candidateRoot, 'plugin.json'),
      path.join(candidateRoot, '.codex-plugin', 'plugin.json'),
      path.join(candidateRoot, '.antigravity-plugin', 'plugin.json'),
    ];
    const presentMarkers = markerFiles.filter(hasFile);
    if (presentMarkers.length) {
      const manifests = presentMarkers.map(readJson);
      if (manifests.some(manifest => !manifest || manifest.name !== 'harness-everything')) return invalid(candidateRoot, null, id, 'Recognized flat package has invalid Harness plugin metadata');
      if (!fs.existsSync(path.join(skillDir, 'SKILL.md'))) return invalid(candidateRoot, null, id, 'Recognized flat package is missing its skill entry');
      return { kind: 'flat', root: candidateRoot, id };
    }

    if (fs.existsSync(path.join(skillDir, 'SKILL.md')) && skillMarkers.length === 0) skillMarkers.push({ skillDir, family: null, id });
  }

  // A standalone copy is identified by its own entry file, never by cwd or a sibling checkout.
  let cursor = path.dirname(caller);
  while (cursor !== path.dirname(cursor)) {
    if (hasFile(path.join(cursor, 'SKILL.md'))) {
      return { kind: 'standalone', skillDir: cursor, id: path.basename(cursor) };
    }
    cursor = path.dirname(cursor);
  }
  if (skillMarkers.length) {
    const marker = skillMarkers[0];
    return invalid(null, marker.family, marker.id, 'Skill is under a skills tree without a recognized Harness package boundary');
  }
  return invalid(null, null, null, 'Caller is not inside a recognizable skill directory');
}

module.exports = { resolveSkillRoot };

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

// Classify one exact artifact root using the same package markers used by
// resolveSkillRoot. Ambiguous or malformed marker sets are invalid; callers
// must not infer a layout from the artifact's directory name or its neighbors.
function classifyArtifactRoot(root) {
  const sourceMarkers = [
    path.join(root, 'package.json'),
    path.join(root, '.claude-plugin', 'plugin.json'),
  ];
  const flatMarkers = [
    path.join(root, 'plugin.json'),
    path.join(root, '.codex-plugin', 'plugin.json'),
    path.join(root, '.antigravity-plugin', 'plugin.json'),
  ];
  const sourcePresent = sourceMarkers.some(hasFile);
  const presentFlatMarkers = flatMarkers.filter(hasFile);
  if (sourcePresent && presentFlatMarkers.length) {
    return { kind: 'invalid', layout: null, reason: 'Artifact has conflicting source and flat Harness package markers' };
  }
  if (sourcePresent) {
    const packageJson = readJson(sourceMarkers[0]);
    const pluginJson = readJson(sourceMarkers[1]);
    if (!packageJson || packageJson.name !== 'harness-everything' ||
        !pluginJson || pluginJson.name !== 'harness-everything') {
      return { kind: 'invalid', layout: 'source', reason: 'Recognized source checkout is missing valid Harness package/plugin markers' };
    }
    return { kind: 'source', root };
  }
  if (presentFlatMarkers.length) {
    const manifests = presentFlatMarkers.map(readJson);
    if (manifests.some(manifest => !manifest || manifest.name !== 'harness-everything')) {
      return { kind: 'invalid', layout: 'flat', reason: 'Recognized flat package has invalid Harness plugin metadata' };
    }
    return { kind: 'flat', root };
  }
  return null;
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
      const artifact = classifyArtifactRoot(candidateRoot);
      if (artifact?.kind === 'invalid') {
        if (artifact.layout === 'flat') return invalid(candidateRoot, null, family, artifact.reason);
        return invalid(candidateRoot, family, id, artifact.reason);
      }
      if (artifact?.kind === 'source') {
        if (!fs.existsSync(path.join(skillDir, 'SKILL.md'))) return invalid(candidateRoot, family, id, 'Recognized source checkout is missing its skill entry');
        return { kind: 'source', root: candidateRoot, family, id };
      }
    }

    // Generated plugin package: skills/<id>/... inside a recognized package boundary.
    const id = parts[index + 1];
    const skillDir = path.join(candidateRoot, 'skills', id);
    const artifact = classifyArtifactRoot(candidateRoot);
    if (artifact?.kind === 'invalid') return invalid(candidateRoot, null, id, artifact.reason);
    if (artifact?.kind === 'flat') {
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

module.exports = { resolveSkillRoot, classifyArtifactRoot };

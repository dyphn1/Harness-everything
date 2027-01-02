'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function skillInventory() {
  const packageRoot = path.resolve(__dirname, '..', '..', '..');
  return require(path.join(packageRoot, 'scripts', 'lib', 'skills'));
}

function hasCoreInventory(root, layout) {
  try {
    const skills = skillInventory();
    return Array.isArray(skills.getSkillInventory(root, { layout })) &&
      skills.skillDir(root, 'harness-everything', { layout }).status === 'present';
  } catch (_) { return false; }
}

function artifactLayout(root) {
  const packageRoot = path.resolve(__dirname, '..', '..', '..');
  let classifyArtifactRoot;
  try {
    ({ classifyArtifactRoot } = require(path.join(packageRoot, 'scripts', 'lib', 'skill-root')));
  } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error;
  }
  let layout;
  if (!classifyArtifactRoot) {
    // Minimal host fixtures and older runtimes may carry the shared skills
    // inventory without skill-root.js. Apply the same colocated marker and
    // metadata checks here; marker presence alone cannot admit an artifact.
    const sourceMarkers = ['package.json', '.claude-plugin/plugin.json'];
    const flatMarkers = ['plugin.json', '.codex-plugin/plugin.json', '.antigravity-plugin/plugin.json'];
    const presentFiles = files => files
      .map(file => path.join(root, file))
      .filter(file => {
        try { return fs.statSync(file).isFile(); } catch (_) { return false; }
      });
    const sourceFiles = presentFiles(sourceMarkers);
    const flatFiles = presentFiles(flatMarkers);
    if (sourceFiles.length && flatFiles.length) return null;
    const validHarnessMarkers = files => files.length > 0 && files.every(file => {
      try { return JSON.parse(fs.readFileSync(file, 'utf8')).name === 'harness-everything'; }
      catch (_) { return false; }
    });
    if (sourceFiles.length) {
      if (sourceFiles.length !== sourceMarkers.length || !validHarnessMarkers(sourceFiles)) return null;
      layout = 'source';
    } else if (flatFiles.length) {
      if (!validHarnessMarkers(flatFiles)) return null;
      layout = 'flat';
    } else return null;
  } else {
    const artifact = classifyArtifactRoot(root);
    if (!artifact || artifact.kind === 'invalid') return null;
    layout = artifact.kind;
  }

  return hasCoreInventory(root, layout) ? layout : null;
}

// These paths are portable binding identities. The selected artifact's
// inventory supplies the physical family/flat directory at resolution time.
const PACKAGED_BINDING_PATHS = Object.freeze({
  tdd: 'tdd/SKILL.md',
  'change-verify': 'change-verify/SKILL.md',
  // Saved plans may still name the skill by its old id; its alias resolves the folder.
  'verification-loop': 'verification-loop/SKILL.md',
  'git-commit': 'git-commit/SKILL.md',
  'security-review': 'security-review/SKILL.md',
  'code-review': 'code-review/SKILL.md',
  'review-guidance': 'harness-everything/references/triage-and-tiers.md',
  'perf-iterate': 'harness-everything/references/perf-iterate.md',
});

const CORE_BINDING_OWNERS = Object.freeze({
  tdd: 'tdd',
  'change-verify': 'change-verify',
  'verification-loop': 'verification-loop',
  'git-commit': 'git-commit',
  'security-review': 'security-review',
  'code-review': 'code-review',
  'review-guidance': 'harness-everything',
  'perf-iterate': 'harness-everything',
});

function selectedArtifact() {
  if (process.env.CLAUDE_PLUGIN_ROOT) {
    const root = path.resolve(process.env.CLAUDE_PLUGIN_ROOT);
    return { root, layout: hasCoreInventory(root, 'source') ? 'source' : null };
  }
  if (process.env.PLUGIN_ROOT) {
    const root = path.resolve(process.env.PLUGIN_ROOT);
    return { root, layout: hasCoreInventory(root, 'flat') ? 'flat' : null };
  }
  const root = path.resolve(__dirname, '..', '..', '..');
  return { root, layout: artifactLayout(root) };
}

function packageRoots() {
  const { root } = selectedArtifact();
  return [root];
}

function readableContainedFile(root, file) {
  try {
    const rootReal = fs.realpathSync.native(root);
    const fileStat = fs.lstatSync(file);
    if (!fileStat.isFile()) return false;
    const fileReal = fs.realpathSync.native(file);
    const relative = path.relative(rootReal, fileReal);
    if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return false;
    fs.accessSync(fileReal, fs.constants.R_OK);
    return fileReal;
  } catch (_) {
    return false;
  }
}

function coreBinding(binding) {
  if (binding.source !== undefined) return null;
  const owner = CORE_BINDING_OWNERS[binding.id];
  if (!owner) return null;
  if (binding.owner !== undefined && binding.owner !== owner) return { invalid: true };
  if (binding.path !== undefined && binding.path !== null && binding.path !== PACKAGED_BINDING_PATHS[binding.id]) {
    return { invalid: true };
  }
  return { owner, identityPath: PACKAGED_BINDING_PATHS[binding.id] };
}

function bundledBinding(binding, artifact) {
  if (!artifact.layout || binding.source !== 'bundled' || CORE_BINDING_OWNERS[binding.id]) {
    return { availability: 'missing', file: null };
  }
  const identityPath = `${binding.id}/SKILL.md`;
  if (binding.path !== undefined && binding.path !== null && binding.path !== identityPath) {
    return { availability: 'missing', file: null };
  }
  const { skillDir } = skillInventory();
  const registration = skillDir(artifact.root, binding.id, { layout: artifact.layout });
  if (registration.status !== 'present') return { availability: 'missing', file: null };
  const file = readableContainedFile(artifact.root, path.join(registration.dir, 'SKILL.md'));
  return file ? { availability: 'available', file } : { availability: 'missing', file: null };
}

function resolveCoreBinding(binding, artifact) {
  if (!artifact.layout) return { availability: 'missing', file: null };
  const spec = coreBinding(binding);
  if (!spec || spec.invalid) return { availability: 'missing', file: null };
  const { skillDir } = skillInventory();
  const registration = skillDir(artifact.root, spec.owner, { layout: artifact.layout });
  if (registration.status !== 'present') return { availability: 'missing', file: null };
  // The identity path is <owner>/<file>; only the folder of the owner differs between layouts. An old id in
  // front of it (verification-loop) is the owner too.
  const relativeFile = path.join(registration.dir, ...spec.identityPath.split('/').slice(1));
  const file = readableContainedFile(artifact.root, relativeFile);
  return file ? { availability: 'available', file } : { availability: 'missing', file: null };
}

function artifactRelease(artifact) {
  const candidates = artifact.layout === 'flat'
    ? ['plugin.json', 'package.json', '.codex-plugin/plugin.json']
    : ['package.json', '.claude-plugin/plugin.json'];
  for (const file of candidates) {
    try {
      const value = JSON.parse(fs.readFileSync(path.join(artifact.root, file), 'utf8'));
      if (typeof value.version === 'string' && value.version.trim()) return value.version.trim();
    } catch (_) { /* try the next package marker */ }
  }
  return null;
}

// Persist a digest of the admitted entry alongside its artifact root and release.
// The root prevents a same-version copy from inheriting credit; the entry digest
// detects same-path replacements even in fixtures or developer builds with no
// version bump.
function bindingIdentity(binding, workspaceRoot) {
  if (!isPackagedBinding(binding)) return null;
  const artifact = selectedArtifact();
  const resolved = binding.source === 'bundled'
    ? bundledBinding(binding, artifact)
    : resolveCoreBinding(binding, artifact);
  if (resolved.availability !== 'available') return null;
  try {
    const root = fs.realpathSync.native(artifact.root);
    const file = fs.realpathSync.native(resolved.file);
    const relative = path.relative(root, file).split(path.sep).join('/');
    const content = fs.readFileSync(file);
    return {
      schemaVersion: 1,
      artifactRoot: root,
      layout: artifact.layout,
      release: artifactRelease(artifact),
      bindingId: binding.id,
      ...(binding.source ? { source: binding.source } : {}),
      entry: relative,
      sha256: crypto.createHash('sha256').update(content).digest('hex'),
    };
  } catch (_) {
    return null;
  }
}

function resolveCoreScript(file) {
  const artifact = selectedArtifact();
  if (!artifact.layout) return null;
  const { skillDir } = skillInventory();
  const registration = skillDir(artifact.root, 'harness-everything', { layout: artifact.layout });
  if (registration.status !== 'present') return null;
  return readableContainedFile(artifact.root, path.join(registration.dir, 'scripts', file)) || null;
}

function readableFile(file) {
  try {
    if (!fs.statSync(file).isFile()) return false;
    fs.accessSync(file, fs.constants.R_OK);
    return true;
  } catch (_) {
    return false;
  }
}

function isPackagedBinding(binding) {
  return binding?.source === 'bundled' || (!!coreBinding(binding) && !coreBinding(binding).invalid);
}

// A Core id is resolved only inside one admitted artifact. User/workspace
// bindings retain their existing workspace-only path and generated-skill flow.
function resolveBinding(binding, workspaceRoot) {
  if (binding.source !== undefined) return bundledBinding(binding, selectedArtifact());
  const core = coreBinding(binding);
  if (core) return resolveCoreBinding(binding, selectedArtifact());
  if (binding.path) {
    const file = workspaceRoot && path.resolve(workspaceRoot, binding.path);
    return file && readableFile(file) ? { availability: 'available', file } : { availability: 'missing', file: null };
  }
  const generatedFile = path.resolve(__dirname, '..', '..', '..', 'scripts', 'lib', 'generated-skills.js');
  if (fs.existsSync(generatedFile)) {
    const generated = require(generatedFile).findGeneratedSkill(binding.id, workspaceRoot);
    if (generated) {
      const file = path.join(generated.dirPath, 'SKILL.md');
      return readableFile(file) ? { availability: 'available', file } : { availability: 'missing', file: null };
    }
  }
  return { availability: 'unknown', file: null };
}

function isBindingCurrent(binding, workspaceRoot) {
  if (binding?.status !== 'loaded' || !binding.resolvedPath) return false;
  const current = resolveBinding(binding, workspaceRoot);
  if (current.availability !== 'available') return false;
  try {
    if (fs.realpathSync.native(current.file) !== fs.realpathSync.native(binding.resolvedPath)) return false;
    if (isPackagedBinding(binding)) {
      const identity = bindingIdentity(binding, workspaceRoot);
      return !!identity && JSON.stringify(identity) === JSON.stringify(binding.identity);
    }
    return true;
  } catch (_) {
    return false;
  }
}

module.exports = { resolveBinding, bindingIdentity, isBindingCurrent, packageRoots, selectedArtifact, resolveCoreScript, isPackagedBinding, PACKAGED_BINDING_PATHS, CORE_BINDING_OWNERS };

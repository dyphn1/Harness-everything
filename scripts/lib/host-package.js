'use strict';
// Completeness contract for a self-contained Codex/Antigravity host package
// (#706). Every consumer that installs a package directory (Codex
// compatibility hooks, Antigravity plugin sync, standalone staging) checks it
// first, so an incomplete generated distribution is refused instead of being
// installed and failing later at hook time.
const fs = require('fs');
const path = require('path');
const { assertRegularTree } = require('./regular-tree');
const { isPackagingNoise } = require('./packaging-noise');

const MANIFESTS = ['plugin.json', '.codex-plugin/plugin.json', '.antigravity-plugin/plugin.json'];
const REGISTRATIONS = ['hooks.json', 'hooks/hooks.json'];
const SCRIPT_REF = /(?:\$\{(?:CLAUDE_)?PLUGIN_ROOT\}|\.)[\\/]([A-Za-z0-9_.\\/-]+?\.(?:c|m)?js)\b/g;

function incomplete(root, detail) {
  const error = new Error(`Incomplete host package at ${root}: ${detail}`);
  error.code = 'ERR_INCOMPLETE_HOST_PACKAGE';
  return error;
}

function stringsIn(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach(item => stringsIn(item, out));
  else if (value && typeof value === 'object') Object.values(value).forEach(item => stringsIn(item, out));
  return out;
}

function isFile(file) {
  try { return fs.lstatSync(file).isFile(); } catch (_) { return false; }
}

function readJson(root, relative) {
  const file = path.join(root, relative);
  if (!isFile(file)) throw incomplete(root, `missing ${relative}`);
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw incomplete(root, `${relative} is not valid JSON (${error.message})`);
  }
}

// Hook scripts that a registration file references, relative to the package root.
function referencedScripts(registration) {
  const scripts = new Set();
  for (const text of stringsIn(registration)) {
    for (const match of text.matchAll(SCRIPT_REF)) scripts.add(match[1].replace(/\\/g, '/'));
  }
  return [...scripts].sort();
}

function assertCompleteHostPackage(packageRoot, { name = 'harness-everything' } = {}) {
  const root = path.resolve(packageRoot);
  let stat;
  try { stat = fs.lstatSync(root); } catch (_) { throw incomplete(root, 'package directory does not exist'); }
  if (!stat.isDirectory()) throw incomplete(root, 'package root is not a directory');
  assertRegularTree(root, { skip: isPackagingNoise, label: full => path.relative(root, full).replace(/\\/g, '/') || '.' });

  const manifests = MANIFESTS.map(relative => [relative, readJson(root, relative)]);
  for (const [relative, manifest] of manifests) {
    if (manifest.name !== name) throw incomplete(root, `${relative} names ${JSON.stringify(manifest.name)}, expected ${JSON.stringify(name)}`);
  }
  const versions = new Set(manifests.map(([, manifest]) => manifest.version));
  if (versions.size !== 1 || typeof manifests[0][1].version !== 'string') {
    throw incomplete(root, `manifest versions disagree (${manifests.map(([r, m]) => `${r}=${m.version}`).join(', ')})`);
  }

  const codex = manifests[1][1];
  const skillsDir = path.join(root, String(codex.skills || './skills/'));
  let skills = [];
  try {
    skills = fs.readdirSync(skillsDir, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && isFile(path.join(skillsDir, entry.name, 'SKILL.md')))
      .map(entry => entry.name).sort();
  } catch (_) { /* reported below */ }
  if (skills.length === 0) throw incomplete(root, `no skills with SKILL.md under ${codex.skills || './skills/'}`);
  if (path.posix.normalize(String(codex.hooks || '')).replace(/^\.\//, '') !== REGISTRATIONS[1]) {
    throw incomplete(root, `.codex-plugin/plugin.json hooks must point at ./${REGISTRATIONS[1]}`);
  }

  const scripts = new Set();
  for (const relative of REGISTRATIONS) {
    for (const script of referencedScripts(readJson(root, relative))) {
      const resolved = path.resolve(root, script);
      const inside = path.relative(root, resolved);
      if (inside.startsWith('..') || path.isAbsolute(inside)) throw incomplete(root, `${relative} references ${script} outside the package`);
      if (!isFile(resolved)) throw incomplete(root, `${relative} references missing hook script ${script}`);
      scripts.add(script);
    }
  }
  if (scripts.size === 0) throw incomplete(root, 'hook registrations reference no scripts');
  return { root, version: manifests[0][1].version, skills, scripts: [...scripts].sort() };
}

module.exports = { MANIFESTS, REGISTRATIONS, assertCompleteHostPackage, referencedScripts };

'use strict';

// I2 / H1 (2026-12-19): the mechanism-level symptoms seen in one session (v1 and v2 both injecting
// on every prompt, a v1 plugin cache behind the checked-out version, v2 hooks pointing at a
// development checkout) are checked on each session start, and reported only when something is
// wrong. `harness doctor` prints every probe, passing or not. Read-only: nothing is changed.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PACKAGE_JSON = path.resolve(__dirname, '..', '..', 'package.json');

function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }

function semverParts(v) { const m = /^(\d+)\.(\d+)\.(\d+)/.exec(String(v || '')); return m ? m.slice(1).map(Number) : null; }
function semverLess(a, b) {
  const x = semverParts(a); const y = semverParts(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] < y[i];
  return false;
}

function hookCommands(settings) {
  const out = [];
  for (const entries of Object.values((settings && settings.hooks) || {})) {
    for (const entry of Array.isArray(entries) ? entries : []) for (const h of (entry && entry.hooks) || []) if (h && typeof h.command === 'string') out.push(h.command);
  }
  return out;
}

function installedV1Versions(claudeDir) {
  const cache = path.join(claudeDir, 'plugins', 'cache');
  const versions = [];
  let markets = [];
  try { markets = fs.readdirSync(cache); } catch { return versions; }
  for (const market of markets) {
    const dir = path.join(cache, market, 'harness-everything');
    try { for (const v of fs.readdirSync(dir)) if (semverParts(v)) versions.push(v); } catch { /* not this marketplace */ }
  }
  return versions.sort((a, b) => (semverLess(a, b) ? -1 : semverLess(b, a) ? 1 : 0));
}

// Returns [{ id, ok, message }]. `home` and `packageVersion` are for tests.
function probes({ home = os.homedir(), packageVersion = (readJson(PACKAGE_JSON) || {}).version } = {}) {
  const claudeDir = path.join(home, '.claude');
  const settings = readJson(path.join(claudeDir, 'settings.json')) || {};
  const commands = hookCommands(settings);
  const v2Hooks = commands.filter(c => /v2[\\/]hooks[\\/]claude-code\.js/.test(c));
  const v1Enabled = Object.entries(settings.enabledPlugins || {}).some(([key, on]) => on === true && /^harness-everything@/.test(key));
  const versions = installedV1Versions(claudeDir);
  const newest = versions[versions.length - 1] || null;
  const results = [];
  results.push({
    id: 'v1-v2-both-inject',
    ok: !(v1Enabled && v2Hooks.length),
    message: 'v1 plugin and v2 hooks are both on: every prompt gets the v1 router and the v2 header. Keep one, or know that A/B numbers mix both.',
  });
  results.push({
    id: 'v1-cache-behind',
    ok: !(v1Enabled && newest && packageVersion && semverLess(newest, packageVersion)),
    message: `v1 plugin cache ${newest} is behind this checkout's ${packageVersion}: update the plugin.`,
  });
  const dev = v2Hooks.find(c => !/[\\/]plugins[\\/]cache[\\/]/.test(c) && !/\$\{CLAUDE_PLUGIN_ROOT\}/.test(c));
  results.push({
    id: 'v2-hooks-dev-checkout',
    ok: !dev,
    message: 'v2 hooks in ~/.claude/settings.json run from a development checkout, not an installed package: a branch switch there changes what every session runs.',
  });
  return results;
}

function problemLines(opts) {
  try { return probes(opts).filter(p => !p.ok).map(p => `Harness check: ${p.message}`); } catch { return []; }
}

module.exports = { probes, problemLines, semverLess, installedV1Versions };

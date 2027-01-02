'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const SECRETS_FILE = '(?<![\\w.-])(?:\\.env(?!\\.(?:example|sample|template|dist)\\b)(?:\\.[\\w-]+)?|id_(?:rsa|dsa|ecdsa|ed25519)|[\\w.-]+\\.(?:pem|key|p12|pfx|jks|keystore)|\\.(?:npmrc|netrc|pgpass|pypirc|git-credentials|zshrc|zshenv|zprofile|bashrc|bash_profile|bash_login|profile|envrc)|\\.aws/credentials|\\.kube/config|credentials\\.json|service[-_]?account[\\w-]*\\.json)(?![\\w.-])';
const CACHES = new Set(['node_modules', '__pycache__', 'dist', 'build', 'bin', 'coverage', 'target', '.cache', '.build-cache', '.pytest_cache', '.mypy_cache', '.ruff_cache', '.tox', '.nox', '.next', '.nuxt', '.turbo', '.parcel-cache', '.gradle', '.nyc_output']);
const ROOT_CACHE = new WeakMap(), REAL_CACHE = new WeakMap();
const windowsPath = value => /^[A-Za-z]:[\\/]/.test(String(value || ''));
const apiFor = (value, platform) => platform === 'win32' || windowsPath(value) ? path.win32 : path;
const key = (value, api) => api.normalize(value).replace(/[\\/]+$/, '')[api === path.win32 ? 'toLowerCase' : 'toString']();
const fold = (value, api) => (api === path.win32 ? String(value).toLowerCase() : String(value));

function absolute(value, context = {}) {
  const platform = context.platform || process.platform;
  let text = String(value || '');
  if (platform === 'win32') text = text.replace(/^\\?\/([a-z])(?=\/|$)/i, (_, drive) => `${drive.toUpperCase()}:`).replace(/^([a-z]):$/i, '$1:\\');
  const api = apiFor(text, platform), cwd = String(context.cwd || process.cwd());
  return api.resolve(apiFor(cwd, platform) === api ? cwd : api.parse(text).root, text);
}

// What is at a path, asked once for each command. Below a folder that is not there is nothing. Under the
// automatic mounts of macOS (/home) one look at the disk takes about 15 ms.
const STAT_CACHE = new WeakMap();
function statOf(at, context, api) {
  let cache = STAT_CACHE.get(context);
  if (!cache) STAT_CACHE.set(context, cache = new Map());
  if (!cache.has(at)) {
    const parent = api.dirname(at);
    let found = null;
    if (parent === at || statOf(parent, context, api)) try { found = fs.statSync(at); } catch (_) { /* Nothing there. */ }
    cache.set(at, found);
  }
  return cache.get(at);
}
const isDirectory = (at, context) => Boolean(at && statOf(at, context, apiFor(at, context.platform || process.platform))?.isDirectory());

function real(value, context = {}) {
  const api = apiFor(value, context.platform || process.platform), tail = [];
  let at = absolute(value, context), cache = REAL_CACHE.get(context);
  if (!cache && context && typeof context === 'object') REAL_CACHE.set(context, cache = new Map());
  const asked = at;
  while (!cache?.has(at) && !statOf(at, context, api)) { const parent = api.dirname(at); if (parent === at) return api.resolve(at, ...tail); tail.unshift(api.basename(at)); at = parent; }
  if (cache?.has(at)) at = cache.get(at);
  else { const raw = at; try { at = fs.realpathSync.native(at); } catch (_) { /* Keep lexical path if unreadable. */ } cache?.set(raw, at); }
  const found = api.resolve(at, ...tail);
  cache?.set(asked, found);
  return found;
}

function within(target, root, platform) {
  const api = apiFor(target, platform), relative = api.relative(fold(root, api), fold(target, api));
  return !relative || (relative !== '..' && !relative.startsWith(`..${api.sep}`) && !api.isAbsolute(relative));
}

function repository(cwd, context) {
  const api = apiFor(cwd, context.platform);
  for (let at = absolute(cwd, context); ; at = api.dirname(at)) {
    const marker = api.join(at, '.git');
    if (fs.existsSync(marker)) try {
      const gitDir = fs.statSync(marker).isFile() ? api.resolve(at, fs.readFileSync(marker, 'utf8').trim().replace(/^gitdir:\s*/i, '')) : marker;
      const file = api.join(gitDir, 'commondir');
      return { root: at, common: fs.existsSync(file) ? api.resolve(gitDir, fs.readFileSync(file, 'utf8').trim()) : gitDir };
    } catch (_) { return { root: at, common: null }; }
    if (api.dirname(at) === at) return null;
  }
}

function configRoots(context, home, platform) {
  const api = apiFor(home, platform), roots = [], exceptions = [];
  try {
    const file = api.join(context.harnessHome || process.env.HARNESS_HOME || api.join(home, '.harness'), 'config.json');
    for (const item of JSON.parse(fs.readFileSync(file, 'utf8')).scratch || []) if (typeof item === 'string') (item.startsWith('!') ? exceptions : roots).push(absolute(item.replace(/^!/, ''), context));
  } catch (_) { /* No user scratch list. */ }
  return { roots, exceptions };
}

function hostRoots(context, home, platform) {
  const roots = [], env = context.env || process.env, payload = context.payload || {};
  const read = (file, field) => { try { return JSON.parse(fs.readFileSync(file, 'utf8'))[field] || {}; } catch (_) { return {}; } };
  const claude = read(path.join(env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'settings.json'), 'permissions').additionalDirectories || [];
  roots.push(...claude.filter(item => typeof item === 'string'));
  try {
    const list = /(?:^|\n)\s*writable_roots\s*=\s*\[([\s\S]*?)\]/m.exec(fs.readFileSync(path.join(env.CODEX_HOME || path.join(home, '.codex'), 'config.toml'), 'utf8'))?.[1] || '';
    for (const item of list.matchAll(/"((?:\\.|[^"\\])*)"/g)) roots.push(item[1].replace(/\\(["\\])/g, '$1'));
  } catch (_) { /* No Codex config. */ }
  const extra = payload.workspacePaths || payload.tool_input?.workspacePaths || payload.args?.workspacePaths || payload.toolCall?.args?.workspacePaths;
  if (Array.isArray(extra)) roots.push(...extra.filter(item => typeof item === 'string'));
  return roots.map(item => absolute(item, { ...context, platform }));
}

// TMPDIR can be another folder: on macOS it is in /var/folders, and Claude Code puts its scratch folder in /tmp.
const SHARED_TEMP = ['/tmp', '/var/tmp'];
// What lies here can be made again, by its definition (XDG). Owner, 2027-01-02: no question for it.
const CACHE_HOME = '.cache';

function rootsFor(context = {}) {
  if (ROOT_CACHE.has(context)) return ROOT_CACHE.get(context);
  const platform = context.platform || process.platform, cwd = absolute(context.cwd || process.cwd(), { ...context, platform });
  const api = apiFor(cwd, platform), home = absolute(context.homeDir || os.homedir(), { ...context, platform });
  const repo = repository(cwd, { ...context, platform }), roots = [repo?.root || cwd];
  if (repo?.common) try {
    for (const name of fs.readdirSync(api.join(repo.common, 'worktrees'))) try {
      roots.push(api.dirname(absolute(fs.readFileSync(api.join(repo.common, 'worktrees', name, 'gitdir'), 'utf8').trim(), { ...context, platform })));
    } catch (_) { /* An unread worktree is not a safe root. */ }
  } catch (_) { /* No linked worktrees. */ }
  const temp = context.tempDir || os.tmpdir(), config = configRoots(context, home, platform);
  const scratchRaw = [context.sessionDir && api.join(context.sessionDir, 'scratch'), context.payload?.scratchpad_path, context.payload?.scratchpadPath, context.payload?.harness?.scratchpadPath, (context.env || process.env).HARNESS_SCRATCH_DIR, ...config.roots];
  if (platform === 'win32') scratchRaw.push(api.resolve(cwd, '/tmp'));
  const canonicalHome = real(home, { ...context, platform });
  const clean = (list, allowHome = false) => list.filter(Boolean).map(root => real(root, { ...context, platform })).filter(root => key(root, api) !== key(api.parse(root).root, api) && (allowHome || !within(canonicalHome, root, platform)));
  const scratch = [...clean([temp, ...(platform === 'win32' ? [] : SHARED_TEMP)], true), ...clean(scratchRaw)];
  // A link at this place would open the folder that it points to.
  const cacheHome = api.join(canonicalHome, CACHE_HOME), cache = key(real(cacheHome, { ...context, platform }), api) === key(cacheHome, api) ? [cacheHome] : [];
  const result = { api, home: canonicalHome, cache, roots: [...clean([...roots, ...hostRoots(context, home, platform), ...cache]), ...scratch], scratch, exceptions: config.exceptions.map(root => real(root, { ...context, platform })) };
  ROOT_CACHE.set(context, result);
  return result;
}

const rootHolds = (root, target, home, platform) => within(target, root, platform) && !(within(target, home, platform) && within(home, root, platform));

function inScratch(absolutePath, context = {}) {
  const { home, scratch, exceptions } = rootsFor(context), target = real(absolutePath, context), platform = context.platform || process.platform;
  return scratch.some(root => rootHolds(root, target, home, platform)) && !exceptions.some(root => within(target, root, platform) || within(root, target, platform));
}

const insideSafeRoot = (target, context = {}) => { const { home, roots } = rootsFor(context); return roots.some(root => rootHolds(root, real(target, context), home, context.platform || process.platform)); };
const isSecret = value => new RegExp(SECRETS_FILE, 'i').test(String(value || '').replace(/\\/g, '/'));

function placeOf(absolutePath, context = {}) {
  const { api, home, roots, cache, exceptions } = rootsFor(context), target = real(absolutePath, context), norm = key(target, api);
  if (isSecret(target) || target.split(/[\\/]/).some(part => part.toLowerCase() === '.git')) return 'protected';
  if (exceptions.some(root => within(target, root, context.platform) || within(root, target, context.platform))) return 'protected';
  if (norm === key(home, api) || within(home, target, context.platform) || api.dirname(target) === target) return 'protected';
  if (within(target, home, context.platform)) {
    const first = api.relative(home, target).split(api.sep)[0], hidden = api.join(home, first);
    if (first.startsWith('.') && !(cache.length && fold(first, api) === CACHE_HOME) && !roots.some(root => key(root, api) !== key(hidden, api) && within(root, hidden, context.platform) && within(target, root, context.platform))) return 'protected';
  }
  if (cache.some(root => within(target, root, context.platform)) && roots.some(root => within(root, target, context.platform))) return 'protected'; // a working folder lies in it
  if (roots.some(root => rootHolds(root, target, home, context.platform))) return roots.some(root => norm === key(root, api)) ? 'protected' : 'safe';
  return roots.some(root => within(root, target, context.platform)) ? 'protected' : 'other';
}

function containsProtected(folder, context = {}) {
  const cached = rootsFor(context).cache.some(root => within(real(folder, context), root, context.platform)); // a clone in there is a copy
  // A folder named build or dist is no proof in ~/.cache, where a folder can have any name.
  const skipped = name => (cached ? name === 'node_modules' : CACHES.has(name));
  if (skipped(apiFor(folder, context.platform || process.platform).basename(folder))) return false;
  let seen = 0;
  const visit = dir => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return false; }
    for (const entry of entries) {
      if (++seen > 2000) return false;
      if (skipped(entry.name)) continue;
      if (entry.name.toLowerCase() === '.git') { if (cached) continue; return true; }
      if (isSecret(`${path.basename(dir)}/${entry.name}`)) return true; // .aws/credentials is known by both
      if (entry.isDirectory() && visit(path.join(dir, entry.name))) return true;
    }
    return false;
  };
  return visit(folder);
}

module.exports = { SHARED_TEMP, SECRETS_FILE, absolute, apiFor, containsProtected, inScratch, insideSafeRoot, isDirectory, isSecret, placeOf, rootsFor, within };

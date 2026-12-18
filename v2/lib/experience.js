'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { harnessHome, repoRoot, stateDir } = require('./paths');

const TOOL_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const INVALID_INVOCATION_RE = /\b(unknown option|unrecognized (?:option|flag|argument)|invalid (?:option|flag)|command not found|ENOENT|deprecated|removed)\b/i;
const STOP_TOKENS = new Set([
  'the', 'and', 'for', 'with', 'option', 'flag', 'argument', 'command',
  'unknown', 'invalid', 'unrecognized', 'not', 'found', 'enoent', 'deprecated',
  'removed', 'error', 'failed', 'on', 'in', 'to', 'of', 'is', 'are',
]);

function validate(obj) {
  const errors = [];
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return ['entry must be an object'];
  if (typeof obj.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(obj.id)) errors.push('id must be kebab-case');
  if (!['machine', 'repo'].includes(obj.scope)) errors.push('scope must be machine or repo');
  if (!['active', 'draft', 'stale'].includes(obj.status)) errors.push('status must be active, draft, or stale');
  if (!obj.address || typeof obj.address !== 'object' || Array.isArray(obj.address)) errors.push('address is required');
  else {
    const a = obj.address;
    if (!Array.isArray(a.phase) || !a.phase.length || a.phase.some(x => !['session-start', 'pre-action', 'stop'].includes(x))) errors.push('address.phase must contain valid phases');
    if (a.action !== undefined && (!Array.isArray(a.action) || a.action.some(x => !['Bash', 'PowerShell', 'Edit', 'Write'].includes(x)))) errors.push('address.action must contain valid actions');
    for (const key of ['command', 'command_not', 'path', 'content', 'content_not', 'repo']) {
      if (a[key] !== undefined && typeof a[key] !== 'string') errors.push(`address.${key} must be a regex string`);
      else if (typeof a[key] === 'string') { try { new RegExp(a[key], 'i'); } catch { errors.push(`address.${key} has invalid regex`); } }
    }
    for (const key of ['worktree', 'os', 'host']) if (a[key] !== undefined && (!Array.isArray(a[key]) || a[key].some(x => typeof x !== 'string'))) errors.push(`address.${key} must be a string array`);
    if (a.phase?.includes('pre-action') && !['command', 'path', 'content'].some(k => typeof a[k] === 'string')) errors.push('pre-action address needs command, path, or content');
  }
  if (typeof obj.text !== 'string' || obj.text.length > 300) errors.push('text must be a string of at most 300 characters');
  if (typeof obj.witness !== 'string' || obj.witness.length > 200) errors.push('witness must be a string of at most 200 characters');
  if (obj.status === 'active') {
    if (typeof obj.text !== 'string' || !obj.text.trim() || obj.text.trim().startsWith('TODO:')) errors.push('active entry requires non-placeholder text');
    if (typeof obj.witness !== 'string' || !obj.witness.trim()) errors.push('active entry requires non-empty witness');
  }
  if (typeof obj.source !== 'string' || !obj.source) errors.push('source is required');
  return errors;
}

function readJsonObject(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function overlayFile(cwd, env) {
  return path.join(stateDir(cwd, env), 'stale.json');
}

function readStaleOverlay(cwd = process.cwd(), env = process.env) {
  return readJsonObject(overlayFile(cwd, env));
}

function markRuntimeStale(cwd = process.cwd(), id, reason = 'stale', evidence = '', env = process.env) {
  const file = overlayFile(cwd, env);
  const overlay = readStaleOverlay(cwd, env);
  overlay[id] = {
    ts: new Date().toISOString(),
    reason: reason || 'stale',
    evidence: evidence ? String(evidence).slice(0, 300) : '',
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(overlay, null, 2) + '\n');
  return overlay[id];
}

function resolveEnvOpt(opts) {
  if (!opts || typeof opts !== 'object') return process.env;
  if ('env' in opts) return opts.env || process.env;
  if ('HARNESS_HOME' in opts || 'PATH' in opts || 'Path' in opts) return opts;
  return process.env;
}

function markStaleOnDisk(cwd = process.cwd(), id, reason, opts = {}) {
  const env = resolveEnvOpt(opts);
  const root = repoRoot(cwd);
  const repoFile = root ? path.join(root, '.harness', 'experiences', `${id}.json`) : null;
  const machineFile = path.join(harnessHome(env), 'experiences', `${id}.json`);
  const target = repoFile && fs.existsSync(repoFile) ? repoFile : fs.existsSync(machineFile) ? machineFile : null;
  if (!target) return null;

  const entry = JSON.parse(fs.readFileSync(target, 'utf8'));
  entry.status = 'stale';
  if (typeof reason === 'string' && reason.trim()) entry.stale_reason = reason.trim();
  fs.writeFileSync(target, JSON.stringify(entry, null, 2) + '\n');

  const file = overlayFile(cwd, env);
  const overlay = readStaleOverlay(cwd, env);
  if (Object.hasOwn(overlay, id)) {
    delete overlay[id];
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(overlay, null, 2) + '\n');
  }
  return entry;
}

function buildToolSpawnEnv(env) {
  if (!env || env === process.env) return process.env;
  if (process.platform !== 'win32') return env;
  // Preserve Windows shell roots when tests pass a minimal env (e.g. { HARNESS_HOME, PATH }) without leaking PATH.
  const copy = { ...env };
  if (copy.ComSpec === undefined && process.env.ComSpec) copy.ComSpec = process.env.ComSpec;
  if (copy.SystemRoot === undefined && process.env.SystemRoot) copy.SystemRoot = process.env.SystemRoot;
  return copy;
}

function evaluateExpires(entry, { cwd = process.cwd(), env = process.env } = {}) {
  if (!entry || !entry.expires || typeof entry.expires !== 'object' || Array.isArray(entry.expires)) {
    return { expired: false };
  }
  const exp = entry.expires;

  if (typeof exp.tool === 'string' && exp.tool) {
    const cacheFile = path.join(harnessHome(env), 'cache', 'tool-versions.json');
    const cache = readJsonObject(cacheFile);
    const now = Date.now();
    let cached = cache[exp.tool];
    if (!cached || typeof cached !== 'object' || typeof cached.ts !== 'number' || now - cached.ts < 0 || now - cached.ts >= TOOL_CACHE_TTL_MS) {
      const res = spawnSync(exp.tool, ['--version'], {
        env: buildToolSpawnEnv(env),
        encoding: 'utf8',
        shell: process.platform === 'win32',
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 5000,
      });
      const ok = !res.error && res.status === 0;
      const version = [res.stdout || '', res.stderr || ''].filter(Boolean).join('\n').trim();
      cached = { ts: now, ok, version };
      cache[exp.tool] = cached;
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify(cache, null, 2) + '\n');
    }
    if (!cached.ok) {
      return { expired: true, reason: 'expires:tool', evidence: `${exp.tool} missing or exited non-zero` };
    }
    if (typeof exp.version_re === 'string') {
      let re;
      try {
        re = new RegExp(exp.version_re);
      } catch {
        return { expired: true, reason: 'expires:tool', evidence: `invalid version_re: ${exp.version_re}` };
      }
      if (!re.test(cached.version || '')) {
        return { expired: true, reason: 'expires:tool', evidence: `${exp.tool} version "${cached.version || ''}" did not match /${exp.version_re}/` };
      }
    }
  }

  if (exp.path_exists !== undefined) {
    const paths = Array.isArray(exp.path_exists) ? exp.path_exists : typeof exp.path_exists === 'string' ? [exp.path_exists] : [];
    const root = repoRoot(cwd);
    for (const p of paths) {
      if (typeof p !== 'string' || !p || !root || !fs.existsSync(path.join(root, p))) {
        return { expired: true, reason: 'expires:path_exists', evidence: `missing path: ${p}` };
      }
    }
  }

  return { expired: false };
}

function readStore(dir, scope, mtimes) {
  if (!fs.existsSync(dir)) return [];
  let names;
  try { names = fs.readdirSync(dir).filter(name => name.endsWith('.json')).sort(); } catch { return []; }
  const results = [];
  for (const name of names) {
    const file = path.join(dir, name);
    try {
      const entry = JSON.parse(fs.readFileSync(file, 'utf8'));
      const errors = validate(entry);
      const validStatus = entry.status === 'active' || entry.status === 'stale';
      if (errors.length || entry.id !== name.slice(0, -5) || entry.scope !== scope || !validStatus) {
        throw new Error(errors.join('; ') || 'filename, scope, or status mismatch');
      }
      if (mtimes) {
        try { mtimes.set(entry.id, fs.statSync(file).mtimeMs); } catch {}
      }
      results.push(entry);
    } catch (error) {
      process.stderr.write(`Harness: skipped ${file} (${error.message})\n`);
    }
  }
  return results;
}

function loadRaw({ cwd = process.cwd(), env = process.env } = {}) {
  const root = repoRoot(cwd);
  const mtimes = new Map();
  const machine = readStore(path.join(harnessHome(env), 'experiences'), 'machine', mtimes);
  const repo = root ? readStore(path.join(root, '.harness', 'experiences'), 'repo', mtimes) : [];
  const byId = new Map(machine.map(entry => [entry.id, entry]));
  for (const entry of repo) byId.set(entry.id, entry);
  return { entries: [...byId.values()], byId, mtimes };
}

function load({ cwd = process.cwd(), env = process.env, includeStale = false } = {}) {
  const { entries, mtimes } = loadRaw({ cwd, env });
  if (includeStale) return entries;

  const overlay = readStaleOverlay(cwd, env);
  const active = [];
  for (const entry of entries) {
    if (entry.status !== 'active') continue;
    const ov = Object.hasOwn(overlay, entry.id) ? overlay[entry.id] : null;
    if (ov && typeof ov.ts === 'string') {
      const ovTs = Date.parse(ov.ts);
      const mtimeMs = mtimes.get(entry.id);
      if (Number.isFinite(ovTs) && typeof mtimeMs === 'number' && Math.trunc(mtimeMs) <= ovTs) {
        continue;
      }
    }
    const exp = evaluateExpires(entry, { cwd, env });
    if (exp.expired) {
      markRuntimeStale(cwd, entry.id, exp.reason, exp.evidence || exp.reason, env);
      continue;
    }
    active.push(entry);
  }
  return active;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractContradictionTokens(errStr, cmdStr) {
  const tokens = new Set();
  const add = (tok) => {
    if (typeof tok !== 'string') return;
    const clean = tok.trim().toLowerCase();
    if (!clean || STOP_TOKENS.has(clean)) return;
    if (!clean.startsWith('-') && clean.length < 2) return;
    tokens.add(clean);
  };

  for (const flag of errStr.match(/--[a-z0-9-]+/gi) || []) add(flag);

  for (const m of errStr.matchAll(/["'`]([^"'`\r\n]{1,64})["'`]/g)) {
    const inner = m[1].trim();
    if (!inner) continue;
    if (/^-[a-z0-9-]$/i.test(inner) || /^--[a-z0-9-]+$/i.test(inner)) add(inner);
    else if (!/\s/.test(inner)) add(inner);
  }

  for (const re of [
    /([A-Za-z0-9._-]+):\s*command not found/gi,
    /\bspawn(?:Sync)?\s+([A-Za-z0-9._-]+)\s+ENOENT\b/gi,
    /\b([A-Za-z0-9._-]+)\s+is not recognized\b/gi,
  ]) {
    for (const m of errStr.matchAll(re)) add(m[1]);
  }

  if (typeof cmdStr === 'string' && cmdStr.trim()) {
    const parts = cmdStr.trim().split(/\s+/);
    for (const part of parts.slice(0, 3)) {
      const stripped = part.replace(/^["']|["']$/g, '');
      if (!stripped || stripped.includes('=')) continue;
      const base = path.basename(stripped);
      if (!base || STOP_TOKENS.has(base.toLowerCase())) continue;
      if (new RegExp(`(?:^|[^a-z0-9_.-])${escapeRegExp(base)}(?=$|[^a-z0-9_.-])`, 'i').test(errStr)) {
        add(base);
      }
    }
  }

  return [...tokens];
}

function tokenInEntry(token, entry) {
  const haystack = `${entry.text || ''}\n${entry.witness || ''}`;
  const boundary = token.startsWith('-')
    ? new RegExp(`(?:^|[^a-z0-9-])${escapeRegExp(token)}(?=$|[^a-z0-9-])`, 'i')
    : new RegExp(`(?:^|[^a-z0-9_.-])${escapeRegExp(token)}(?=$|[^a-z0-9_.-])`, 'i');
  return boundary.test(haystack);
}

function detectCounterExample(delivered, failureRecOrEvent, errorText) {
  const errStr = String(
    errorText !== undefined
      ? errorText
      : (failureRecOrEvent && (failureRecOrEvent.error ?? failureRecOrEvent.skeleton)) || ''
  );
  if (!INVALID_INVOCATION_RE.test(errStr)) return [];

  const list = Array.isArray(delivered) ? delivered : [];
  if (!list.length) return [];

  const cwd = failureRecOrEvent && typeof failureRecOrEvent.cwd === 'string' ? failureRecOrEvent.cwd : null;
  const env = (failureRecOrEvent && failureRecOrEvent.env) || process.env;
  let byId = null;
  const entries = [];
  for (const item of list) {
    if (typeof item === 'string') {
      if (!byId && cwd) byId = loadRaw({ cwd, env }).byId;
      const found = byId && byId.get(item);
      if (found) entries.push(found);
    } else if (item && typeof item === 'object' && item.id) {
      entries.push(item);
    }
  }
  if (!entries.length) return [];

  const cmdStr = failureRecOrEvent && (failureRecOrEvent.cmd ?? failureRecOrEvent.command);
  const tokens = extractContradictionTokens(errStr, cmdStr);
  if (!tokens.length) return [];

  const evidence = errStr.trim().replace(/\s+/g, ' ').slice(0, 200);
  const hits = [];
  const seen = new Set();
  for (const entry of entries) {
    if (seen.has(entry.id)) continue;
    if (tokens.some(tok => tokenInEntry(tok, entry))) {
      seen.add(entry.id);
      hits.push({ id: entry.id, reason: 'counter-example', evidence });
    }
  }

  if (cwd && hits.length) {
    for (const hit of hits) markRuntimeStale(cwd, hit.id, hit.reason, hit.evidence, env);
  }
  return hits;
}

function matches(exps, event) {
  return exps.map(entry => {
    const a = entry.address;
    for (const [key, actual] of Object.entries(a)) {
      if (key === 'phase' || key === 'action' || key === 'worktree' || key === 'os' || key === 'host') {
        const value = key === 'phase' ? event.phase : key === 'action' ? event.action : event.fp?.[key];
        if (!actual.includes(key === 'action' && value === 'MultiEdit' ? 'Edit' : value)) return null;
      } else {
        const negative = key.endsWith('_not');
        const field = key.replace(/_not$/, '');
        const value = field === 'repo' ? event.fp?.repo_name : event[field];
        if (typeof value !== 'string') return null;
        let re;
        try { re = new RegExp(actual, 'i'); } catch { return null; }
        if (negative ? re.test(value) : !re.test(value)) return null;
      }
    }
    return entry;
  }).filter(Boolean);
}

function match(exps, event, { limit = 3 } = {}) {
  return matches(exps, event).sort((a, b) => Object.keys(b.address).length - Object.keys(a.address).length || a.id.localeCompare(b.id)).slice(0, limit);
}

function render(exps) { return exps.map(e => `- ${e.text} (witness: ${e.witness})`).join('\n'); }

module.exports = {
  load,
  validate,
  match,
  render,
  evaluateExpires,
  readStaleOverlay,
  markRuntimeStale,
  markStaleOnDisk,
  detectCounterExample,
};

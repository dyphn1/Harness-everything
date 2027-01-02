'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const spawnSync = (...args) => require('node:child_process').spawnSync(...args); // loaded when a program starts
const { harnessHome, repoRoot, stateDir, superproject } = require('./paths');

const TOOL_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const INVALID_INVOCATION_RE = /\b(unknown option|unrecognized (?:option|flag|argument)|invalid (?:option|flag)|command not found|spawn(?:Sync)?\s+\S+\s+ENOENT)\b/i;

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
  // expires.tool is executed, and a cloned repository can carry experiences.
  if (obj.scope === 'repo' && obj.expires?.tool !== undefined) errors.push('expires.tool is only allowed for scope machine');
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
  if (!fs.existsSync(harnessHome(env))) return {}; // a look creates no folder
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
      // Windows needs a shell to run .cmd tools; one string, because Node warns on stderr about args with a shell.
      const [file, args] = process.platform === 'win32' ? [`${exp.tool} --version`, []] : [exp.tool, ['--version']];
      const res = spawnSync(file, args, {
        cwd: os.homedir(), // cmd.exe looks in the current folder first, and that is the repository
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

function readStore(dir, scope, mtimes, quiet) {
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
      if (!quiet) process.stderr.write(`Harness: skipped ${file} (${error.message})\n`);
    }
  }
  return results;
}

function loadRaw({ cwd = process.cwd(), env = process.env, quiet = false } = {}) {
  const root = repoRoot(cwd);
  const mtimes = new Map();
  const machine = readStore(path.join(harnessHome(env), 'experiences'), 'machine', mtimes, quiet);
  const repo = root ? readStore(path.join(root, '.harness', 'experiences'), 'repo', mtimes, quiet) : [];
  const byId = new Map(machine.map(entry => [entry.id, entry]));
  // Rules of a superproject also hold in its submodules; the nearer repository wins.
  const outer = [];
  for (let up = root && superproject(root); up; up = superproject(up)) {
    outer.unshift(...readStore(path.join(up, '.harness', 'experiences'), 'repo', mtimes, quiet));
  }
  for (const entry of [...outer, ...repo]) byId.set(entry.id, entry);
  return { entries: [...byId.values()], byId, mtimes };
}

function load({ cwd = process.cwd(), env = process.env, includeStale = false, quiet = false } = {}) {
  const { entries, mtimes } = loadRaw({ cwd, env, quiet });
  if (includeStale || !entries.length) return entries;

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

function extractContradictionTokens(errorText) {
  const tokens = new Set();
  for (const flag of errorText.match(/--[a-z0-9-]+/gi) || []) tokens.add(flag.toLowerCase());
  for (const match of errorText.matchAll(/(?:^|\s)["'`]([^"'`\r\n]{1,64})["'`]/g)) {
    const token = match[1].trim();
    if (token && !/\s/.test(token)) tokens.add(token.toLowerCase());
  }
  for (const re of [/([A-Za-z0-9._-]+):\s*command not found/gi, /\bspawn(?:Sync)?\s+([A-Za-z0-9._-]+)\s+ENOENT\b/gi]) {
    for (const match of errorText.matchAll(re)) tokens.add(match[1].toLowerCase());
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

function detectCounterExample(entries, errorText, command) {
  // In a chain nobody knows which part printed the error, so only a single command, after cd, can contradict.
  const alone = typeof command === 'string' && !/[;|&\n]/.test(command.trim().replace(/^cd\s[^;&|\n]*&&/, '')
    .replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, '').replace(/\d?>&\d|&>/g, ''));
  if (!alone) return [];
  const lines = String(errorText || '').split(/\r?\n/).filter(line => INVALID_INVOCATION_RE.test(line));
  if (!lines.length) return [];
  const hits = [];
  const seen = new Set();
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (!entry || !entry.id || seen.has(entry.id)) continue;
    let addressed = false;
    try { addressed = typeof entry.address?.command === 'string' && new RegExp(entry.address.command, 'i').test(commandForMatch(command)); } catch {}
    const line = addressed && lines.find(text => extractContradictionTokens(text).some(token => tokenInEntry(token, entry)));
    if (line) {
      seen.add(entry.id);
      hits.push({ id: entry.id, reason: 'counter-example', evidence: line.trim().slice(0, 200) });
    }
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

// V4: an experience addressed to a command (`codex exec`, `agy -p`) fired when that text was only
// data: a heredoc body, or a quoted pattern given to grep, ps, echo and the like. Before a command
// is matched, heredoc bodies are dropped and quoted arguments of those inspect commands are
// removed. Command names and flags stay, so an experience about `grep -P` still matches.
const INSPECT_RE = /^(?:grep|egrep|fgrep|rg|ag|ack|pgrep|pkill|ps|echo|printf|cat|less|more|head|tail|awk|sed|find|fd|jq|git\s+(?:grep|log|show))\b/;
function splitShellSegments(str) {
  const parts = [];
  let start = 0;
  let quote = null;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (quote === "'") {
      if (ch === "'") quote = null;
    } else if (quote === '"') {
      if (ch === '\\' && i + 1 < str.length) i += 1;
      else if (ch === '"') quote = null;
    } else if (ch === '\\' && i + 1 < str.length) {
      i += 1;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    } else if ((ch === '|' && str[i + 1] === '|') || (ch === '&' && str[i + 1] === '&')) {
      parts.push(str.slice(start, i), str.slice(i, i + 2));
      i += 1;
      start = i + 1;
    } else if (ch === ';' || ch === '|' || ch === '\n') {
      parts.push(str.slice(start, i), ch);
      start = i + 1;
    }
  }
  parts.push(str.slice(start));
  return parts;
}

function commandForMatch(command) {
  if (typeof command !== 'string' || !command) return command;
  const noHeredoc = command.replace(/<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1[^\n]*\n[\s\S]*?\n[ \t]*\2[ \t]*(?=\n|$)/g, '<<$2');
  return splitShellSegments(noHeredoc).map(part => {
    const trimmed = part.trim().replace(/^(?:[A-Za-z_]\w*=\S*\s+)*/, '');
    return INSPECT_RE.test(trimmed) ? part.replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, "''") : part;
  }).join('');
}

function match(exps, event, { limit = 3 } = {}) {
  return matches(exps, event).sort((a, b) => Object.keys(b.address).length - Object.keys(a.address).length || a.id.localeCompare(b.id)).slice(0, limit);
}

function render(exps) { return exps.map(e => `- ${e.text} (witness: ${e.witness})`).join('\n'); }

module.exports = {
  commandForMatch,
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

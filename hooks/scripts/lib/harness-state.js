#!/usr/bin/env node
// Shared path resolution for Harness runtime state (hook JSON,
// handoff/verification timestamps, etc).
//
// Lives under a single user-global root - `getWorkspaceStateDir()` from
// scripts/lib/workspace.js, i.e. `~/.agents/harness-everything/workspaces/
// <slug-hash>/state/` - keyed by the workspace's real (symlink-resolved)
// path, NEVER by process.cwd() at invocation time. Earlier versions rooted
// state under `<workspace>/.claude/harness-everything/state/` (or the
// per-platform equivalent from hooks/scripts/lib/platforms/), which silently
// re-materialized in whatever directory a script happened to be invoked
// from - a test fixture, a worktree, a submodule - because the underlying
// workspace-root walk falls back to bare process.cwd() when no `.git`
// ancestor exists. Rooting at a fixed global location instead of a
// cwd-derived one closes that hole entirely (issue #42); migrateLegacyState()
// below moves any state a pre-fix install already scattered into a
// workspace, once, the first time that workspace is seen again.
//
// Session state keys under `sessions/<id>/` so two sessions open on the same
// workspace never share (and stomp) each other's edit/verify timestamps.
// Invocations with no session_id (manual terminal runs,
// VERIFICATION.md recipes) fall into a fixed `sessions/default/` bucket
// rather than a random one, so manual testing stays predictable.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { getWorkspaceRoot, getWorkspaceStateDir, rememberWorkspaces, resolveWorkspaceIdentity, getSessionId } = require('../../../scripts/lib/workspace');

const CURRENT_SESSION_FILE = 'current-session';
const DEFAULT_SESSION = 'default';
const MIGRATION_MARKER = '.migrated-from';

function sessionDirectoryName(sessionId) {
  const value = String(sessionId || DEFAULT_SESSION)
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 128);
  return value || DEFAULT_SESSION;
}

function isInside(folder, file) {
  const real = value => { try { return fs.realpathSync.native(value); } catch { return path.resolve(value); } };
  const relative = path.relative(real(folder), real(file));
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function detectHost(payload = {}, hints = {}, env = process.env) {
  const direct = String((payload && (payload.host || payload.runtime)) || '').toLowerCase();
  if (['claude', 'codex', 'opencode'].includes(direct)) return direct;
  // Hook-process-only roots set by each host for its own hook subprocesses,
  // never inherited by child agents started inside that host.
  if (env.PLUGIN_ROOT) return 'codex';
  if (env.CLAUDE_PLUGIN_ROOT) return 'claude';
  // User hooks of Codex get no such variable, but their copy lives in the folder of Codex.
  if (isInside(env.CODEX_HOME || path.join(os.homedir(), '.codex'), __dirname)) return 'codex';
  if ((hints && hints.codex) || (payload && (payload.turn_id || payload.last_agent_message))) return 'codex';
  // Inherited host shell/session variables (fallback outside plugin hook roots).
  if (env.CLAUDE === '1' || env.CLAUDE || env.CLAUDECODE === '1' || env.CLAUDECODE ||
      env.CLAUDE_CODE === 'true' || env.CLAUDE_CODE_ENTRYPOINT) return 'claude';
  if (env.CODEX_HOME || env.CODEX_THREAD_ID || env.CODEX === '1' || env.CODEX || env.OPENAI_CODEX === '1') return 'codex';
  return 'unknown';
}

function detectActivePlatform(wsRoot, env = process.env) {
  // 1. Explicit environment variables - hook-process signals first, then inherited host vars.
  const host = detectHost({}, {}, env);
  if (host !== 'unknown') return host;

  const root = wsRoot || getWorkspaceRoot();
  if (env.CURSOR === '1' || env.CURSOR || env.CURSOR_AGENT) return 'cursor';
  if (env.COPILOT === '1' || env.COPILOT || env.GITHUB_COPILOT_CHAT === 'true') return 'copilot';
  if (env.CONTINUE === '1' || env.CONTINUE) return 'continue';

  // 2. Workspace configuration presence - which platform's config actually
  //    lives here beats inferring from the terminal program.
  if (fs.existsSync(path.join(root, '.claude', 'settings.json'))) return 'claude';
  if (fs.existsSync(path.join(root, '.cursorrules'))) return 'cursor';
  if (fs.existsSync(path.join(root, '.github', 'copilot-instructions.md'))) return 'copilot';
  if (fs.existsSync(path.join(root, '.continue'))) return 'continue';
  if (fs.existsSync(path.join(root, 'AGENTS.md'))) return 'codex';
  if (fs.existsSync(path.join(root, '.hermes.md'))) return 'hermes';

  // 3. Weak terminal inference, last resort only.
  if (env.TERM_PROGRAM === 'vscode') return 'copilot';

  return 'claude'; // Default global fallback
}

// Runtime hooks must NEVER touch .gitignore - that file is install/uninstall
// territory (scripts/harness-install.js -> lib/gitignore.js). Rewriting it on every
// hook invocation caused repeated diffs and surprised users mid-session.

// Move state a pre-#42 install left inside the workspace (under
// any platform's old `<workspaceRoot>/.<platform>/harness-everything/state/`
// - LEGACY_STATE_DIRS) into the new global
// location. Tries every platform's legacy dir, not just the currently
// detected one, since a workspace may have been used under a different
// platform (or misdetected) before this fix landed. The destination may
// already exist: migration merges every source into it without overwriting
// newer state. A source is removed only after its complete merge succeeds;
// failed/conflicting sources remain in place so a later invocation can retry.
// The folders of platforms/*.getStateDir(), which a test compares. Every hook process looks here, and loading
// the installers of all platforms for these names took 2 to 3 ms in each.
const LEGACY_STATE_DIRS = [
  '.harness/multi-agent', '.claude/harness-everything/state', '.cursor/harness-everything/state', '.github/harness-everything/state',
  '.codex/harness-everything/state', '.continue/harness-everything/state', '.hermes/harness-state',
];

function migrateLegacyState(wsRoot, newStateDir) {
  const results = [];
  if (!wsRoot) return results;
  const seen = new Set();
  for (const relative of LEGACY_STATE_DIRS) {
    const legacyDir = path.join(wsRoot, relative);
    if (!fs.existsSync(legacyDir) || path.resolve(legacyDir) === path.resolve(newStateDir)) continue;
    const legacyKey = path.resolve(legacyDir).toLowerCase();
    if (seen.has(legacyKey)) continue;
    seen.add(legacyKey);
    const target = path.basename(legacyDir) === 'multi-agent'
      ? path.join(newStateDir, 'multi-agent')
      : newStateDir;
    try {
      mergeLegacyTree(legacyDir, target);
      fs.rmSync(legacyDir, { recursive: true, force: true });
      try { appendMigrationMarker(newStateDir, legacyDir); } catch (markerError) {
        // The source has already been removed; a missing breadcrumb must not
        // be reported as a preserved source or make the migration retry.
      }
      results.push({ source: legacyDir, status: 'migrated' });
    } catch (err) {
      // Preserve the legacy source. A partial merge is safe to retry because
      // identical destination files are skipped and conflicting files cause
      // the source to remain available for manual recovery.
      results.push({ source: legacyDir, status: 'preserved', error: err.message });
    }
  }
  if (results.some(result => result.status === 'preserved')) {
    writeMigrationReport(newStateDir, results);
  }
  return results;
}

function mergeLegacyTree(source, target) {
  const sourceStat = fs.lstatSync(source);
  if (!sourceStat.isDirectory()) throw new Error(`legacy state is not a directory: ${source}`);
  fs.mkdirSync(target, { recursive: true });

  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (entry.isDirectory()) {
      if (pathExists(to) && !fs.lstatSync(to).isDirectory()) {
        throw new Error(`legacy state conflicts with a file: ${to}`);
      }
      mergeLegacyTree(from, to);
      continue;
    }
    if (!entry.isFile()) {
      throw new Error(`unsupported legacy state entry (preserved): ${from}`);
    }
    if (pathExists(to)) {
      if (!fs.lstatSync(to).isFile() || !filesEqual(from, to)) {
        throw new Error(`legacy state conflicts with existing state: ${to}`);
      }
      continue;
    }
    fs.mkdirSync(path.dirname(to), { recursive: true });
    try {
      fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
    } catch (err) {
      // A concurrent migration may have won the exclusive create. Accept it
      // only when the resulting file is byte-for-byte identical; never let a
      // race overwrite newer state.
      if (err.code !== 'EEXIST' || !filesEqual(from, to)) throw err;
    }
  }
}

function pathExists(target) {
  try { fs.lstatSync(target); return true; } catch (err) { return false; }
}

function filesEqual(left, right) {
  try { return fs.readFileSync(left).equals(fs.readFileSync(right)); } catch (err) { return false; }
}

function appendMigrationMarker(newStateDir, legacyDir) {
  fs.mkdirSync(newStateDir, { recursive: true });
  const marker = path.join(newStateDir, MIGRATION_MARKER);
  const prior = fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8') : '';
  const line = `${legacyDir}\t${new Date().toISOString()}\n`;
  if (!prior.split('\n').some(existing => existing.startsWith(`${legacyDir}\t`))) {
    fs.writeFileSync(marker, prior + line, 'utf8');
  }
}

function writeMigrationReport(newStateDir, results) {
  try {
    const reportPath = path.join(path.dirname(newStateDir), 'migration-report.json');
    let report = { version: 1, sources: [] };
    if (fs.existsSync(reportPath)) {
      try { report = JSON.parse(fs.readFileSync(reportPath, 'utf8')); } catch (err) { /* replace malformed report */ }
    }
    const bySource = new Map((report.sources || []).map(entry => [entry.source, entry]));
    for (const result of results) bySource.set(result.source, { ...result, updatedAt: new Date().toISOString() });
    report.sources = [...bySource.values()];
    report.updatedAt = new Date().toISOString();
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
  } catch (err) {
    // The source directory remains the recovery record when the report itself
    // cannot be written (for example, a read-only state home).
  }
}

// For a process that ends after its event: the workspace of the session is found, and old state is looked for, once.
let migrated = null;
function rememberState() { rememberWorkspaces(); migrated ??= new Set(); }

function getStateRoot(root, context) {
  const wsRoot = root || getWorkspaceRoot(context);
  const stateDir = path.join(getWorkspaceStateDir(wsRoot), 'state');
  if (!migrated?.has(stateDir)) migrateLegacyState(wsRoot, stateDir);
  migrated?.add(stateDir);
  return stateDir;
}

function getSessionDir(root, sessionId, context) {
  const resolvedRoot = root || getWorkspaceRoot(context || (typeof sessionId === 'object' ? sessionId : undefined));
  if (sessionId && typeof sessionId === 'object') sessionId = getSessionId(sessionId);
  const dir = path.join(getStateRoot(resolvedRoot), 'sessions', sessionDirectoryName(sessionId));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function listSessionDirs(root, context) {
  const sessionsRoot = path.join(getStateRoot(root, context), 'sessions');
  try {
    return fs.readdirSync(sessionsRoot, { withFileTypes: true })
      .filter(e => e.isDirectory())
      .map(e => path.join(sessionsRoot, e.name));
  } catch (err) {
    return [];
  }
}

function writeCurrentSession(root, sessionId) {
  if (!sessionId) return;
  try {
    const wsRoot = root || getWorkspaceRoot();
    const stateRoot = getStateRoot(wsRoot);
    fs.mkdirSync(stateRoot, { recursive: true });
    fs.writeFileSync(path.join(stateRoot, CURRENT_SESSION_FILE), sessionId, 'utf8');
  } catch (err) {
    // Session binding is best effort; state pointer failure must not break startup.
  }
}

function readCurrentSession(root) {
  try {
    const id = fs.readFileSync(path.join(getStateRoot(root), CURRENT_SESSION_FILE), 'utf8').trim();
    return id || null;
  } catch (err) {
    return null;
  }
}

// Bootstrap-time housekeeping: nothing purges stale session directories the
// way an OS temp dir would, so SessionStart drops ones untouched for a while.
function pruneStaleSessions(root, maxAgeMs = 14 * 24 * 60 * 60 * 1000) {
  const now = Date.now();
  for (const dir of listSessionDirs(root)) {
    try {
      if (now - fs.statSync(dir).mtimeMs > maxAgeMs) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    } catch (err) {
      // Ignore - worst case a stale dir lingers until the next prune.
    }
  }
}

module.exports = {
  DEFAULT_SESSION,
  sessionDirectoryName,
  getWorkspaceRoot,
  getSessionId,
  rememberState,
  resolveWorkspaceIdentity,
  detectHost,
  detectActivePlatform,
  getStateRoot,
  getSessionDir,
  listSessionDirs,
  LEGACY_STATE_DIRS,
  migrateLegacyState,
  writeCurrentSession,
  readCurrentSession,
  pruneStaleSessions,
};

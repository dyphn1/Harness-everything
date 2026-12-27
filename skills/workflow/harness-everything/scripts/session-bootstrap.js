#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { getHarnessRoot, requireHarnessState, requireWorkspace } = require('./runtime-paths');
const {
  getWorkspaceRoot,
  getSessionId,
  getSessionDir,
  writeCurrentSession,
  pruneStaleSessions,
} = requireHarnessState();

// SessionStart hooks receive a payload with session_id via stdin, same as
// every other hook. Read it synchronously up front - bootstrap has no
// tool-call latency to protect, so there's no fast-path tradeoff here - but
// skip entirely on an interactive TTY (manual run) where reading fd 0 would
// just hang waiting for input that's never coming.
let payload = null;
if (!process.stdin.isTTY) {
  try {
    const raw = fs.readFileSync(0, 'utf8');
    payload = JSON.parse(raw);
  } catch (err) {
    // No payload piped in, or invalid JSON - fall back to 'default'.
  }
}
const sessionId = getSessionId(payload);

const root = getWorkspaceRoot(payload);

// Guard: only materialize state in a workspace that actually has Harness
// installed. Without this, running a Claude session in any random folder
// (or using the agent for non-engineering chat) would still create
// state directories and session files there. A workspace counts as
// managed when it is a git repo AND carries at least one Harness install
// marker - or IS the harness-everything source repo itself (so manual
// VERIFICATION.md runs keep working after a fresh clone).
// A file of the same name is common; only our text in it, or our manifest, shows an installation.
const HOST_FILES = {
  claude: ['.claude', '.claude/settings.json'], cursor: ['.cursor', '.cursorrules'], copilot: ['.github', '.github/copilot-instructions.md'],
  codex: ['.codex', 'AGENTS.md'], continue: ['.continue', '.continue/rules/harness.md'], hermes: ['.hermes', '.hermes.md'],
};
function installedFor(wsRoot, host) {
  const [home, file] = HOST_FILES[host];
  if (fs.existsSync(path.join(wsRoot, home, 'harness-everything', 'manifest.json'))) return true;
  try { return /Harness OS|harness:/.test(fs.readFileSync(path.join(wsRoot, file), 'utf8')); } catch { return false; }
}

function isManagedWorkspace(wsRoot) {
  if (!wsRoot || !fs.existsSync(path.join(wsRoot, '.git'))) return false; // null outside a repository
  if (fs.existsSync(path.join(wsRoot, 'harness-everything', 'scripts', 'session-bootstrap.js'))) return true;
  const markers = [
    path.join(wsRoot, '.claude', 'settings.json'),
    path.join(wsRoot, '.cursorrules'),
    path.join(wsRoot, '.github', 'copilot-instructions.md'),
    path.join(wsRoot, 'AGENTS.md'),
    path.join(wsRoot, '.continue', 'rules', 'harness.md'),
    path.join(wsRoot, '.hermes.md'),
  ];
  return markers.some(m => fs.existsSync(m)) || Object.keys(HOST_FILES).some(host => installedFor(wsRoot, host));
}

if (!isManagedWorkspace(root)) {
  // Stay completely silent: hooks must never surprise the user with files
  // or output in workspaces Harness was never installed into.
  process.exit(0);
}
console.log("Starting Harness...");

// Nothing purges old session directories the way an OS temp dir would -
// drop ones untouched for a while so .claude/harness-everything/state/sessions/ doesn't
// grow forever.
pruneStaleSessions(root);

// CLI tools that can't see a session_id resolve the current session through
// this pointer.
writeCurrentSession(root, sessionId);

const harnessDir = getSessionDir(root, sessionId);

// Same reasoning: a stale subagent-scope baseline from a previous session
// would make the first Task burst of this session diff against the wrong
// starting point.
const subagentScopeFile = path.join(harnessDir, 'subagent-scope-state.json');
if (fs.existsSync(subagentScopeFile)) {
  try {
    fs.unlinkSync(subagentScopeFile);
  } catch (err) {
    // Ignore.
  }
}

// Self-heal audit: report missing platform integration touchpoints so the
// model (per harness-everything SKILL.md) repairs them via install-repair.js.
// Audit-and-report only - bootstrap never writes these files itself, so a
// user who intentionally removed one isn't fought every session start.
try {
  const MARKER = 'Harness OS Guidance (Advisory)';
  const HOOK_ID = 'harness:pre:session-bootstrap';
  const workspaceRoot = getWorkspaceRoot(payload);
  const contains = (p, needle) => {
    try { return fs.readFileSync(p, 'utf8').includes(needle); } catch (e) { return false; }
  };

  const isClaudeEnv = process.env.CLAUDECODE === '1' || process.env.CLAUDE_CODE === 'true' || process.env.SHELL?.includes('claude-code') || false;
  const isCursorEnv = process.env.TERM_PROGRAM === 'cursor' || process.env.CURSOR_SANDBOX !== undefined || false;
  const isCopilotEnv = process.env.GITHUB_COPILOT_CHAT === 'true' || process.env.COPILOT_AGENT === '1' || process.env.AI_AGENT?.includes('copilot') || process.env.TERM_PROGRAM === 'vscode' || process.env.VSCODE_PID !== undefined || false;

  const hasClaude = installedFor(workspaceRoot, 'claude');
  const hasCursor = installedFor(workspaceRoot, 'cursor');
  const hasCopilot = installedFor(workspaceRoot, 'copilot');
  const hasCodex = installedFor(workspaceRoot, 'codex');

  const activePlatforms = {
    claude: isClaudeEnv || hasClaude,
    cursor: isCursorEnv || hasCursor,
    copilot: (!isClaudeEnv && !isCursorEnv && isCopilotEnv) || hasCopilot,
    codex: hasCodex
  };

  // If no platforms are active, fallback to current environment
  const hasAnyActive = Object.values(activePlatforms).some(v => v);
  if (!hasAnyActive) {
    if (isClaudeEnv) {
      activePlatforms.claude = true;
    } else if (isCursorEnv) {
      activePlatforms.cursor = true;
    } else {
      activePlatforms.copilot = true;
    }
  }

  const missing = [];
  if (activePlatforms.claude && !contains(path.join(workspaceRoot, '.claude', 'settings.json'), HOOK_ID)) {
    missing.push('.claude/settings.json (Claude Code hooks)');
  }
  if (activePlatforms.cursor && !contains(path.join(workspaceRoot, '.cursorrules'), MARKER)) {
    missing.push('.cursorrules (Cursor)');
  }
  if (activePlatforms.copilot && !contains(path.join(workspaceRoot, '.github', 'copilot-instructions.md'), MARKER)) {
    missing.push('.github/copilot-instructions.md (Copilot)');
  }
  if (activePlatforms.codex && !contains(path.join(workspaceRoot, 'AGENTS.md'), MARKER)) {
    missing.push('AGENTS.md (Codex)');
  }

  // Identity, not path: __dirname/../.. is the INSTALLED copy's root, so an
  // npx/global install auditing the harness checkout itself compares two
  // different paths and wrongly advises a repair that install-repair then skips
  // (issue #40). Required lazily so a missing lib can never break session start.
  const { isHarnessRepo } = requireWorkspace();
  const auditingSelf = isHarnessRepo(workspaceRoot)
    || path.resolve(workspaceRoot) === path.resolve(getHarnessRoot());
  // A plugin registers the hooks itself: the repair would register each of them twice (#761).
  // The variable can belong to another plugin, so it has to name this copy.
  const pluginRoot = process.env.CLAUDE_PLUGIN_ROOT;
  const fromPlugin = Boolean(pluginRoot)
    && fs.realpathSync.native(pluginRoot) === fs.realpathSync.native(getHarnessRoot());

  const installedHere = Object.keys(HOST_FILES).some(host => installedFor(workspaceRoot, host));
  if (missing.length > 0 && installedHere && !auditingSelf && !fromPlugin) {
    console.log(`\n[Self-Heal] Missing integration touchpoints: ${missing.join(', ')}`);
    console.log(`[Self-Heal] Repair (idempotent): node "${path.join(__dirname, 'install-repair.js')}"`);
  }
} catch (err) {
  // Audit is best-effort; never block session start.
}

// Check for handoff/state checkpoint from previous session
const handoffFile = path.join(harnessDir, 'handoff-state.json');
if (fs.existsSync(handoffFile)) {
  try {
    const handoff = JSON.parse(fs.readFileSync(handoffFile, 'utf8'));
    if (handoff.status === 'failed') {
      const exitStr = handoff.exitCode ? ` (exit code ${handoff.exitCode})` : '';
      const border = "─".repeat(60);
      console.log(`\n┌${border}┐`);
      console.log(`│             Harness OS - Handoff Checkpoint              │`);
      console.log(`├${border}┤`);
      console.log(`│ - Last active action failed${exitStr.padEnd(30)} │`);
      console.log(`│ - Action: ${String(handoff.tool || 'unknown').padEnd(46)} │`);
      console.log(`│ - Last error output snippet:                             │`);
      
      const snippet = handoff.errorSummary || 'No snippet available';
      const lines = snippet.split('\n').map(l => l.trim()).filter(Boolean).slice(-3);
      if (lines.length > 0) {
        lines.forEach(line => {
          const paddedLine = line.slice(0, 54).padEnd(54);
          console.log(`│     > ${paddedLine} │`);
        });
      } else {
        console.log(`│     > None                                               │`);
      }
      console.log(`├${border}┤`);
      console.log(`│ Hint: Use this context to continue resolving the issue   │`);
      console.log(`│       efficiently or start on a new path.                │`);
      console.log(`└${border}┘\n`);
    }
  } catch (err) {
    // Ignore malformed files
  }
}

console.log("Harness is ready.");

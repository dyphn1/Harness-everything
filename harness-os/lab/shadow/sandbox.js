'use strict';

// The sandbox both arms of a shadow replay run in: a throwaway git repository, a throwaway HOME and
// harness state home, and an environment with every HARNESS_* / CLAUDE* variable of the caller
// removed, so neither the replay nor the user's real state can leak into the other.
// Tool calls are never executed. Their effect on files is simulated: a successful write tool
// appends one placeholder line to the mapped file (never the original content), and a successful
// git commit commits the sandbox. Shell commands that change files are not simulated.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const WRITE_TOOLS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit']);
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: cleanEnv({}) });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${(result.stderr || '').trim()}`);
  return result.stdout.trim();
}

function cleanEnv(extra) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    // NODE_TEST_CONTEXT: a test runner above us would turn child `node --test` runs into subtests.
    if (/^(HARNESS_|CLAUDE|CODEX_|GIT_)/.test(key) || key === 'NODE_TEST_CONTEXT') continue;
    env[key] = value;
  }
  return { ...env, GIT_TERMINAL_PROMPT: '0', ...extra };
}

function createSandbox() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hos-shadow-')));
  const repo = path.join(root, 'repo');
  const home = path.join(root, 'home');
  const state = path.join(root, 'state');
  for (const dir of [repo, home, state]) fs.mkdirSync(dir, { recursive: true });
  git(repo, ['init', '-q']);
  git(repo, ['config', 'user.email', 'shadow@replay.invalid']);
  git(repo, ['config', 'user.name', 'shadow replay']);
  git(repo, ['config', 'commit.gpgsign', 'false']);
  fs.writeFileSync(path.join(repo, 'README.md'), 'shadow replay sandbox\n');
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-qm', 'sandbox']);
  const env = cleanEnv({ HOME: home, USERPROFILE: home, HARNESS_STATE_HOME: state, CLAUDE_PROJECT_DIR: repo });
  return { root, repo, home, state, env, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Points every path under the session's repository at the sandbox repo. `from` is one root or a
// list of roots: the repository's top level and its linked worktrees (decision 85), so a session
// that started in a subdirectory, moved its cwd, or worked in another worktree of the same repo is
// replayed in one tree. Each call keeps its own cwd, mapped the same way.
function rootVariants(root) {
  const trimmed = root.replace(/[\\/]+$/, '');
  return [...new Set([trimmed, trimmed.replace(/\\/g, '/')])];
}

function mapPayload(payload, from, toCwd) {
  let text = JSON.stringify(payload);
  const roots = (Array.isArray(from) ? from : [from]).filter(Boolean).flatMap(rootVariants).sort((a, b) => b.length - a.length);
  const flags = /^[a-zA-Z]:/.test(roots[0] || '') ? 'gi' : 'g';
  for (const root of roots) {
    if (root === toCwd) continue;
    text = text.replace(new RegExp(`${escapeRegExp(JSON.stringify(root).slice(1, -1))}(?=$|["\\\\/])`, flags), JSON.stringify(toCwd).slice(1, -1));
  }
  const mapped = JSON.parse(text);
  const own = typeof mapped.cwd === 'string' ? path.resolve(mapped.cwd) : null;
  mapped.cwd = own && inside(toCwd, own) ? own : toCwd;
  if (mapped.cwd !== toCwd) { try { fs.mkdirSync(mapped.cwd, { recursive: true }); } catch (_) { mapped.cwd = toCwd; } }
  return mapped;
}

// The repository roots a session's first cwd belongs to, when that directory exists here: its top
// level and every linked worktree. Falls back to the cwd itself (a transcript from another machine).
function repoRoots(cwd) {
  if (!cwd) return [];
  try {
    if (!fs.existsSync(cwd)) return [cwd];
    const run = args => spawnSync('git', args, { cwd, encoding: 'utf8', env: cleanEnv({}) });
    const top = run(['rev-parse', '--show-toplevel']);
    if (top.status !== 0) return [cwd];
    const roots = [path.resolve(top.stdout.trim())];
    const list = run(['worktree', 'list', '--porcelain']);
    if (list.status === 0) for (const line of list.stdout.split('\n')) if (line.startsWith('worktree ')) roots.push(path.resolve(line.slice(9).trim()));
    return [...new Set(roots)];
  } catch (_) {
    return [cwd];
  }
}

function inside(repo, file) {
  const relative = path.relative(repo, file);
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function patchedFiles(text) {
  return [...String(text || '').matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm)].map(match => match[1].trim());
}

function isCommit(command) {
  return /(^|[;&|]\s*|\s)git\s+(-[^\s]+\s+)*commit\b/.test(String(command || ''));
}

// Simulates what a successful tool call did to the working tree. Returns what changed.
function applyEffect(sandbox, call, counter) {
  const { payload } = call;
  if (call.hook !== 'PostToolUse') return null;
  const tool = payload.tool_name;
  const input = payload.tool_input || {};
  const files = [];
  if (WRITE_TOOLS.has(tool)) files.push(input.file_path || input.notebook_path || input.path);
  if (tool === 'apply_patch') files.push(...patchedFiles(typeof input === 'string' ? input : input.command || input.input || input.patch));
  const written = [];
  let failed = 0;
  for (const file of files.filter(Boolean)) {
    const absolute = path.isAbsolute(file) ? file : path.resolve(payload.cwd || sandbox.repo, file);
    if (!inside(sandbox.repo, absolute) || absolute.includes(`${path.sep}.git${path.sep}`)) continue;
    // A placeholder can collide with an earlier one (a file where a directory is needed later, or a
    // path the OS refuses). Skip that file instead of failing the whole session (decision 87).
    try {
      fs.mkdirSync(path.dirname(absolute), { recursive: true });
      fs.appendFileSync(absolute, `replay write ${counter}\n`);
      written.push(path.relative(sandbox.repo, absolute));
    } catch (_) { failed += 1; }
  }
  if (!written.length && failed) return { kind: 'write-skipped', files: failed };
  if (written.length) return { kind: 'write', files: written.length };
  if (SHELL_TOOLS.has(tool) && isCommit(input.command)) {
    try {
      git(sandbox.repo, ['add', '-A']);
      git(sandbox.repo, ['commit', '-q', '--allow-empty', '--no-verify', '-m', `replay commit ${counter}`]);
      return { kind: 'commit' };
    } catch (_) { return { kind: 'commit-skipped' }; }
  }
  return null;
}

module.exports = { WRITE_TOOLS, SHELL_TOOLS, cleanEnv, createSandbox, mapPayload, repoRoots, applyEffect, isCommit, inside };

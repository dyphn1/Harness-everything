#!/usr/bin/env node
/**
 * Harness Everything CLI
 * Behavior and orchestration runtime for AI coding agents
 */

const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const args = process.argv.slice(2);
const command = args[0];

if (!command || command === '--help' || command === '-h') {
  showHelp();
  process.exit(0);
}

if (command === '--version' || command === '-v' || command === 'version') {
  showVersion();
  process.exit(0);
}

switch (command) {
  case 'install':
  case 'add':
  case 'skill':
  case 'skills':
  case 'uninstall':
    runInstaller(args.slice(1));
    break;
  case 'test':
  case 'self-regression':
    runSelfRegression();
    break;
  case 'next':
    runNext(args.slice(1));
    break;
  case 'verify':
    // Bare `verify` is the project gate; these two forms record a witness (DIST-008).
    if (recordsWitness(args)) runCore(args);
    else runVerify();
    break;
  case 'doctor':
  case 'sense':
  case 'exp':
  case 'board':
    runCore(args);
    break;
  case 'verify-install':
    runInstallVerification(args.slice(1));
    break;
  case 'codex-hooks':
    runCodexHooksCompat(args.slice(1));
    break;
  case 'plugin-sync':
    runPluginSync(args.slice(1));
    break;
  case 'pr-wait':
    runScript('pr-wait.js', args.slice(1));
    break;
  case 'worktree':
    runScript('worktree-create.js', args.slice(1));
    break;
  case 'push':
    runScript('branch-push.js', args.slice(1));
    break;
  case 'ps':
    runScript('process-list.js', args.slice(1));
    break;
  default:
    console.error(`[Error] Unknown command: "${command}"`);
    showHelp();
    process.exit(1);
}

function showVersion() {
  const pkgPath = path.resolve(__dirname, '..', 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  console.log(pkg.version);
}

function showHelp() {
  console.log(`
Harness Everything - Behavior and Orchestration Runtime CLI

Usage:
  npx harness-everything <command> [options]
  harness <command> [options]
  npx.cmd harness-everything <command> [options]  # Windows PowerShell

Examples:
  npx harness-everything install
  harness install
  harness --version

Dev/testing (GitHub source):
  npx github:dyphn1/Harness-everything <command> [options]

Windows PowerShell note:
  Use npx.cmd so restrictive ExecutionPolicy cannot redirect this command to npx.ps1.
  Harness does not require changing ExecutionPolicy.
  
Commands:
  install            Install Harness Everything hooks & skills into the local repository
                     Options:
                       --claude      Install Claude Code hooks (.claude/settings.json)
                       --cursor      Install Cursor project rules (.cursorrules)
                       --copilot     Install Copilot Chat instructions (.github/copilot-instructions.md)
                       --codex       Install Codex agents layout (AGENTS.md)
                       --continue    Install Continue.dev rules (.continue/rules/harness.md)
                       --hermes      Install Hermes Agent instructions (.hermes.md, local scope only)
                       --all         Install all of the above platforms
                       -g, --global  Install to home directory (~/.agents) instead of local repository
                       -y, --yes     Bypass interactive menu and use auto-detection
                       --symlink     Force linking every platform's skill dir to one canonical
                                     copy (junction on Windows, symlink elsewhere) - errors
                                     instead of falling back if a link can't be created
                       --copy        Force an independent physical copy per platform (skip the
                                     canonical store entirely) - use when links aren't supported
                                     (default: try a link automatically, fall back to --copy
                                     behavior silently on failure)
  add/skills/skill   Add/install modular skills into the local workspace
                     Usage:
                       npx harness-everything add [skill-names...]
                       Options:
                         -g, --global      Install skills to home directory (~/.agents/skills)
                         --symlink/--copy  See 'install' above
                       (Runs interactively if no skill names are specified)
  uninstall          Remove Harness Everything hooks, advisory files & skills
                     Options:
                       --local       Remove from local workspace
                       -g, --global  Also remove from home directory (~/.agents, etc.)
                       --skills      Remove installed skills
                       -y, --yes     Bypass interactive menu (local + skills only,
                                     unless --global is also passed)
                     Passing ANY of the above flags (even with -y omitted) always runs
                     non-interactively against exactly what you passed - e.g.
                     'uninstall --local --global --skills' removes both scopes and all
                     skills in one run, with no menu. Only a bare 'uninstall' with no
                     flags goes interactive, and only when run in a real terminal; with
                     no flags and no interactive terminal available, it exits with an
                     error instead of silently doing nothing.
  self-regression    Run syntax and routing checks before committing changes (alias: test)
  next "<prompt>"    Print the Harness Kernel routing recommendation for a prompt:
                     tier/rationale + mandatory invariants + normalized knowledge signals.
                     Hookless platforms can call this explicitly at the start of software
                     work; hosts with UserPromptSubmit hooks receive it automatically.
  doctor             Check this machine for old names, missing hook files and
                     version gaps. Reports only; names the command that fixes each.
  verify-install     Compare installed Harness manifests and skill trees with
                     this package source; stale versions or missing files fail.
  codex-hooks        Explicit Codex user-hook compatibility fallback for hosts
                     that fail to mount enabled plugin-bundled hooks.
                     Usage: harness codex-hooks <install|status|uninstall>
                     [--codex-home <path>] [--allow-unreleased-source]
                     Install option: --remove-legacy-tier-router
                     Does not trust hooks or modify Codex config.toml.
  plugin-sync        Install or update the native Harness plugin on Claude Code
                     and Codex. Existing installations always take the update
                     path. Supports --host, --dry-run, and --json.
  worktree <branch>  Create a linked worktree from the default branch and set it up: the package
                     script worktree:setup, or the locked install. Options: --from, --path
  push               Run the package script push:gate, push the current branch, and check
                     that the remote has the same commit. Never forces.
  pr-wait <number>   Wait for the checks of a pull request on its current commit. Starts jobs
                     again that never got a runner, stops at a real failure or a conflict.
                     Options: --repo owner/name, --minutes 90, --interval 60
  ps <text>          Find processes by a text in their command line. Prints number, age and
                     program name only, because command lines can hold keys.
  verify             Run the pre-delivery verification gate (lint/test from the
                     nearest package.json). Exits non-zero if checks fail. This is
                     the explicit stand-in for a hard stop gate on platforms where
                     no equivalent hook is active - call it before declaring a task complete.
                       verify -- <command>  Run one command and record its result
                       verify --item <id>   Run a card's accept command and record it
  board              Work board for this repository, kept in ~/.harness, not in the repo
                     Usage: harness board <init|add|show|view|next|confirm|done|count>
                       init [--overview "<text>"] [--force]
                       add <id> --json <file|->   show [--json]   view <id>   done <id>
  sense              Print the environment and the lessons that apply here [--json]
  exp                Review stored lessons
                     Usage: harness exp <list|approve|reject|stale>

  version            Show the CLI version

Options:
  --help, -h         Show this help text
  --version, -v      Show the CLI version
`);
}

function runInstaller(installArgs) {
  const installerPath = path.resolve(__dirname, '..', 'scripts', 'harness-install.js');
  if (fs.existsSync(installerPath)) {
    require(installerPath);
  } else {
    console.error("[Error] Installer script not found at scripts/harness-install.js");
    process.exit(1);
  }
}

function runSelfRegression() {
  const regressionPath = path.resolve(__dirname, '..', 'skills', 'learning', 'experience-review', 'scripts', 'self-regression.js');
  if (fs.existsSync(regressionPath)) {
    const result = spawnSync('node', [regressionPath], { stdio: 'inherit' });
    process.exit(result.status);
  } else {
    console.error("[Error] Self-regression script not found.");
    process.exit(1);
  }
}

// Both wrappers resolve scripts relative to this CLI's own package install
// (not the caller's cwd), so they work identically regardless of which
// platform-specific directory (.codex/skills/, .cursor/skills/, ...) a copy
// of the harness-everything skill also happens to be sitting in.
function runNext(nextArgs) {
  const routerPath = path.resolve(__dirname, '..', 'skills', 'workflow', 'harness-everything', 'scripts', 'prompt-route.js');
  if (!fs.existsSync(routerPath)) {
    console.error("[Error] Harness kernel router not found at skills/workflow/harness-everything/scripts/prompt-route.js");
    process.exit(1);
  }
  const prompt = nextArgs.join(' ');
  const result = spawnSync('node', [routerPath, prompt], { stdio: 'inherit' });
  process.exit(result.status === null ? 1 : result.status);
}

function runVerify() {
  const gatePath = path.resolve(__dirname, '..', 'skills', 'workflow', 'harness-everything', 'scripts', 'project-verify.js');
  if (!fs.existsSync(gatePath)) {
    console.error("[Error] Verify gate script not found at skills/workflow/harness-everything/scripts/project-verify.js");
    process.exit(1);
  }
  const result = spawnSync('node', [gatePath], { stdio: 'inherit' });
  process.exit(result.status === null ? 1 : result.status);
}

// A form without its operand stays the project gate, as before. Options after `--` belong to the command.
function recordsWitness(verifyArgs) {
  const sep = verifyArgs.indexOf('--');
  const own = sep < 0 ? verifyArgs : verifyArgs.slice(0, sep);
  const item = own.indexOf('--item');
  return (sep >= 0 && sep + 1 < verifyArgs.length) || (item >= 0 && item + 1 < own.length);
}

// The code behind these commands lives in v2/; the commands themselves are the public surface (DIST-008).
function runCore(coreArgs) {
  const script = path.resolve(__dirname, '..', 'v2', 'bin', 'harness.js');
  const result = spawnSync(process.execPath, [script, ...coreArgs], { stdio: 'inherit' });
  process.exit(result.status === null ? 1 : result.status);
}

function runInstallVerification(verifyArgs) {
  const script = path.resolve(__dirname, '..', 'scripts', 'install-verify.js');
  if (!fs.existsSync(script)) {
    console.error('[Error] Install verification script not found.');
    process.exit(1);
  }
  const result = spawnSync('node', [script, ...verifyArgs], { stdio: 'inherit' });
  process.exit(result.status === null ? 1 : result.status);
}

function runCodexHooksCompat(compatArgs) {
  const script = path.resolve(__dirname, '..', 'scripts', 'codex-hooks-manage.js');
  if (!fs.existsSync(script)) {
    console.error('[Error] Codex hooks compatibility script not found.');
    process.exit(1);
  }
  const result = spawnSync('node', [script, ...compatArgs], { stdio: 'inherit' });
  process.exit(result.status === null ? 1 : result.status);
}

function runScript(name, scriptArgs) {
  const result = spawnSync(process.execPath, [path.resolve(__dirname, '..', 'scripts', name), ...scriptArgs], { stdio: 'inherit' });
  process.exit(result.status === null ? 1 : result.status);
}

function runPluginSync(pluginArgs) {
  const script = path.resolve(__dirname, '..', 'scripts', 'plugin-sync.js');
  if (!fs.existsSync(script)) {
    console.error('[Error] Native plugin synchronization script not found.');
    process.exit(1);
  }
  const result = spawnSync('node', [script, ...pluginArgs], { stdio: 'inherit' });
  process.exit(result.status === null ? 1 : result.status);
}

#!/usr/bin/env node
/**
 * Self-healing installation audit for Harness OS.
 *
 * Audits the six platform integration touchpoints in the current workspace.
 * Read-only callers use --check. Repair mode is explicit: only a direct run
 * without --check may delegate to the idempotent installer.
 *
 * environment-sense uses the read-only path; ordinary Discover/preflight
 * must never backfill hooks or advisory files as a side effect.
 *
 * Usage:
 *   node install-repair.js            Audit and repair anything missing.
 *   node install-repair.js --check    Audit only; report, never write.
 *   node install-repair.js --force-self  Allow repairing harness-everything repo
 *                                   itself (skipped by default to avoid
 *                                   polluting this repo with generated files).
 *
 * Repair strategy: delegate to scripts/harness-install.js rather than duplicating
 * its logic - the installer merges hooks by id and appends advisory text only
 * when its marker is absent, so re-running it is always safe.
 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { getHarnessRoot, requireWorkspace } = require('./runtime-paths');

function resolveLocalRuntime(checkOnly) {
  try {
    const { getWorkspaceRoot, isHarnessRepo } = requireWorkspace();
    return { getWorkspaceRoot, isHarnessRepo, harnessSourceDir: getHarnessRoot() };
  } catch (err) {
    const message = err && err.message ? err.message : String(err);
    if (!/Harness runtime root not found/.test(message)) throw err;

    if (checkOnly) {
      console.log('[Harness Self-Heal Audit]');
      console.log('  SKIPPED  Local repair runtime unavailable on this distribution surface.');
      console.log('\nRead-only audit skipped; no workspace files were changed.');
      return null;
    }

    console.error('Cannot repair: local Harness installer/runtime is unavailable on this distribution surface.');
    process.exit(1);
  }
}

const MARKER = 'Harness OS Guidance (Advisory)';
const HOOK_ID = 'harness:pre:session-bootstrap';

function fileContains(filePath, needle) {
  try {
    return fs.readFileSync(filePath, 'utf8').includes(needle);
  } catch (err) {
    return false;
  }
}

// "Missing" and "present but not ours" are different states and lead to
// different user actions. Reporting a hand-written AGENTS.md as MISSING is
// what made this audit untrustworthy in its own repo (issue #40).
function auditMarkerFile(filePath) {
  if (!fs.existsSync(filePath)) return { ok: false, detail: 'not created' };
  if (fileContains(filePath, MARKER)) return { ok: true };
  return { ok: false, detail: 'present, no Harness advisory block' };
}

// Presence of the hook id alone is not enough: the skills repo may have been
// MOVED since install (it already happened once - harness-everything to
// miya.daniel/skills), leaving settings.json full of absolute paths to dead
// scripts while still "containing" the id. Verify every harness hook command
// points at a script that actually exists on disk.
function auditClaudeHooks(workspaceRoot) {
  const settingsPath = path.join(workspaceRoot, '.claude', 'settings.json');
  let settings;
  try {
    settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
  } catch (err) {
    return { ok: false, detail: 'not installed' };
  }
  const commands = [];
  for (const list of Object.values(settings.hooks || {})) {
    for (const item of list) {
      if (typeof item.id === 'string' && item.id.startsWith('harness:')) {
        (item.hooks || []).forEach(h => {
          if (h.type === 'command' && h.command) commands.push(h.command);
        });
      }
    }
  }
  if (commands.length === 0) return { ok: false, detail: 'not installed' };
  for (const cmd of commands) {
    // Current commands are `node "<script>" [args]`. Two older quoting styles never
    // had arguments; stripping the prefix and all quotes yields their script path.
    const quoted = /^node\s+"([^"]+\.js)"(?=\s|$)/.exec(cmd);
    const scriptPath = quoted ? quoted[1] : cmd.replace(/^node\s+/, '').replace(/"/g, '').trim();
    if (!fs.existsSync(scriptPath)) {
      return { ok: false, detail: `stale script path: ${scriptPath}` };
    }
  }
  return { ok: true };
}

function auditWorkspace(workspaceRoot) {
  // 1. 環境變數偵測 (Environment Detection)
  //    NOTE: TERM_PROGRAM=vscode / VSCODE_PID are deliberately NOT treated as
  //    Copilot signals - Claude Code's integrated terminal reports vscode too,
  //    and treating it as Copilot made install-repair backfill .github/ artifacts
  //    (and copy every global skill into the project) for Claude-driven repos.
  //    Only explicit Copilot runtime signals count here.
  const isClaudeEnv = process.env.CLAUDECODE === '1' || process.env.CLAUDE_CODE === 'true' || process.env.CLAUDE === '1' || false;
  const isCursorEnv = process.env.TERM_PROGRAM === 'cursor' || process.env.CURSOR_SANDBOX !== undefined || false;
  const isCopilotEnv = process.env.GITHUB_COPILOT_CHAT === 'true' || process.env.COPILOT_AGENT === '1' || (process.env.AI_AGENT?.includes('copilot') ?? false);

  // 2. 專案現存檔案偵測 (Workspace File Detection)
  const hasClaudeFiles = fs.existsSync(path.join(workspaceRoot, '.claude'));
  const hasCursorFiles = fs.existsSync(path.join(workspaceRoot, '.cursorrules')) || fs.existsSync(path.join(workspaceRoot, '.cursor'));
  const hasCopilotFiles = fs.existsSync(path.join(workspaceRoot, '.github', 'copilot-instructions.md'));
  const hasCodexFiles = fs.existsSync(path.join(workspaceRoot, 'AGENTS.md'));
  const hasContinueFiles = fs.existsSync(path.join(workspaceRoot, '.continue'));
  const hasHermesFiles = fs.existsSync(path.join(workspaceRoot, '.hermes.md'));

  // 3. 決定哪些平台是「活躍」的（已初始化或目前正在使用該環境）
  const activePlatforms = {
    claude: isClaudeEnv || hasClaudeFiles,
    cursor: isCursorEnv || hasCursorFiles,
    copilot: (!isClaudeEnv && !isCursorEnv && isCopilotEnv) || hasCopilotFiles,
    codex: hasCodexFiles,
    continue: hasContinueFiles,
    hermes: hasHermesFiles
  };

  // 如果偵測完，沒有任何活躍平台（全新專案第一次執行 install-repair），只在有明確
  // 環境訊號時提供預設平台；否則不修復 - 寧可不做也不要猜測並汙染工作區。
  const hasAnyActive = Object.values(activePlatforms).some(v => v);
  if (!hasAnyActive) {
    if (isClaudeEnv) {
      activePlatforms.claude = true;
    } else if (isCursorEnv) {
      activePlatforms.cursor = true;
    } else if (isCopilotEnv) {
      activePlatforms.copilot = true;
    }
  }

  const checks = [];

  if (activePlatforms.claude) {
    const claudeHooks = auditClaudeHooks(workspaceRoot);
    checks.push({
      label: 'Claude Code hooks (.claude/settings.json)' + (claudeHooks.detail ? ` - ${claudeHooks.detail}` : ''),
      ok: claudeHooks.ok,
      platform: 'claude'
    });
  }

  if (activePlatforms.cursor) {
    const audit = auditMarkerFile(path.join(workspaceRoot, '.cursorrules'));
    checks.push({
      label: 'Cursor rules (.cursorrules)' + (audit.detail ? ` - ${audit.detail}` : ''),
      ok: audit.ok,
      platform: 'cursor'
    });
  }

  if (activePlatforms.copilot) {
    const audit = auditMarkerFile(path.join(workspaceRoot, '.github', 'copilot-instructions.md'));
    checks.push({
      label: 'Copilot instructions (.github/copilot-instructions.md)' + (audit.detail ? ` - ${audit.detail}` : ''),
      ok: audit.ok,
      platform: 'copilot'
    });
  }

  if (activePlatforms.codex) {
    const audit = auditMarkerFile(path.join(workspaceRoot, 'AGENTS.md'));
    checks.push({
      label: 'Codex instructions (AGENTS.md)' + (audit.detail ? ` - ${audit.detail}` : ''),
      ok: audit.ok,
      platform: 'codex'
    });
  }

  if (activePlatforms.continue) {
    const audit = auditMarkerFile(path.join(workspaceRoot, '.continue', 'rules', 'harness.md'));
    checks.push({
      label: 'Continue.dev rules (.continue/rules/harness.md)' + (audit.detail ? ` - ${audit.detail}` : ''),
      ok: audit.ok,
      platform: 'continue'
    });
  }

  if (activePlatforms.hermes) {
    const audit = auditMarkerFile(path.join(workspaceRoot, '.hermes.md'));
    checks.push({
      label: 'Hermes Agent instructions (.hermes.md)' + (audit.detail ? ` - ${audit.detail}` : ''),
      ok: audit.ok,
      platform: 'hermes'
    });
  }

  return checks;
}

function printAudit(checks) {
  console.log('[Harness Self-Heal Audit]');
  checks.forEach(c => {
    console.log(`  ${c.ok ? 'OK     ' : 'MISSING'}  ${c.label}`);
  });
}

function main() {
  const checkOnly = process.argv.includes('--check');
  const forceSelf = process.argv.includes('--force-self');

  const runtime = resolveLocalRuntime(checkOnly);
  if (!runtime) return;

  const { getWorkspaceRoot, isHarnessRepo, harnessSourceDir } = runtime;
  const workspaceRoot = getWorkspaceRoot();
  const installerPath = path.join(harnessSourceDir, 'scripts', 'harness-install.js');

  console.log(`Workspace: ${workspaceRoot}`);
  const checks = auditWorkspace(workspaceRoot);
  printAudit(checks);

  const missing = checks.filter(c => !c.ok);
  if (missing.length === 0) {
    console.log('\nAll active integration touchpoints present. Nothing to repair.');
    return;
  }

  if (checkOnly) {
    console.log(`\n${missing.length} active touchpoint(s) missing. Run without --check to repair:`);
    console.log(`  node "${path.join(__dirname, 'install-repair.js')}"`);
    return;
  }

  // Identity first, path second: an npx/global install has a different
  // harnessSourceDir than the checkout it is auditing (issue #40).
  const isSelf = isHarnessRepo(workspaceRoot)
    || path.resolve(workspaceRoot) === path.resolve(harnessSourceDir);
  if (isSelf && !forceSelf) {
    console.log('\nWorkspace IS the harness-everything repo itself - skipping repair to avoid');
    console.log('polluting it with generated config files. Pass --force-self to override.');
    return;
  }

  if (!fs.existsSync(installerPath)) {
    console.error(`\nCannot repair: installer not found at ${installerPath}`);
    process.exit(1);
  }

  console.log(`\nRepairing ${missing.length} missing active touchpoint(s) via installer...\n`);
  
  // 構造參數只針對當前環境缺少的平台調用安裝器。--no-skills 讓修復只回補
  // 該平台的整合觸點（advisory 檔案 / hooks 設定），絕不把全域 skills 複製進
  // 專案 - skills 的安裝與否是使用者明確的選擇，不是 install-repair 的職權。
  const activeFlags = missing.map(c => `--${c.platform}`).join(' ');
  execSync(`node "${installerPath}" ${activeFlags} --no-skills --yes`, { cwd: workspaceRoot, stdio: 'inherit', windowsHide: true });

  const after = auditWorkspace(workspaceRoot);
  console.log('');
  printAudit(after);
  const stillMissing = after.filter(c => !c.ok);
  if (stillMissing.length > 0) {
    console.error(`\nSelf-heal incomplete: ${stillMissing.length} touchpoint(s) still missing.`);
    process.exit(1);
  }
  console.log('\nSelf-heal complete. Active platforms are now covered.');
}

main();

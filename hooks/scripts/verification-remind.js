#!/usr/bin/env node
/**
 * Verification reminder for Stop hooks.
 *
 * If uncommitted edits exist and no later successful verification was observed,
 * emit one concise reminder for this Stop event. Stop is never rejected.
 *
 * --claude: Claude Code shows the model nothing from stderr at exit 0 (#758), so the
 * reminder goes out as additionalContext, which continues the turn. It is therefore
 * sent once for each set of edited files, and never while a stop hook already continues.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync, execFileSync } = require('child_process');
const { getWorkspaceRoot, getSessionDir } = require('./lib/harness-state');

const claude = process.argv.includes('--claude');

/** Uncommitted files under `root` that changed after `since`, each with its time. */
function editedAfter(root, since) {
  const edited = [];
  const entries = execFileSync('git', ['status', '--porcelain', '-z'], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024
  }).split('\0');
  for (let i = 0; i < entries.length; i++) {
    if (!entries[i]) continue;
    const status = entries[i].slice(0, 2);
    const file = path.join(root, entries[i].slice(3));
    // A rename or copy is followed by its old name.
    if (/[RC]/.test(status)) i++;
    // The superproject only names a changed submodule, not the files in it.
    if (fs.existsSync(path.join(file, '.git'))) {
      edited.push(...editedAfter(file, since));
      continue;
    }
    let stat = fs.lstatSync(file, { throwIfNoEntry: false });
    // A deleted file leaves its time on the folder.
    if (!stat) stat = fs.lstatSync(path.dirname(file), { throwIfNoEntry: false });
    if (stat && stat.mtimeMs > since) edited.push(`${file}\0${stat.mtimeMs}`);
  }
  return edited;
}

function remindClaude(payload, root, sessionDir, lastVerifyAt) {
  if (!payload || payload.stop_hook_active !== false) return;
  const startedAt = fs.statSync(sessionDir).birthtimeMs;
  const edited = editedAfter(root, Math.max(lastVerifyAt, startedAt));
  if (!edited.length) return;
  const state = crypto.createHash('sha256').update(edited.sort().join('\n')).digest('hex').slice(0, 16);
  // Only one of several stops at the same time can create the file.
  try { fs.writeFileSync(path.join(sessionDir, `verification-reminded-${state}`), '', { flag: 'wx' }); } catch (_) { return; }
  process.stdout.write(`${JSON.stringify({ hookSpecificOutput: {
    hookEventName: 'Stop',
    additionalContext: 'Harness: files were edited, and no successful check was recorded since. Run the check that covers them, or say in one line why none applies or that it already ran elsewhere.'
  } })}\n`);
}

function decide(payload) {
  try {
    const root = getWorkspaceRoot(payload);
    const sessionDir = getSessionDir(root, payload && (payload.session_id || payload.sessionId));
    const handoffFile = path.join(sessionDir, 'handoff-state.json');
    if (!fs.existsSync(handoffFile)) return;

    const handoff = JSON.parse(fs.readFileSync(handoffFile, 'utf8'));
    const lastEditAt = handoff.lastEditAt || 0;
    const lastVerifyAt = handoff.lastVerifyAt || 0;
    if (!lastEditAt || lastVerifyAt >= lastEditAt) return;

    if (claude) { remindClaude(payload, root, sessionDir, lastVerifyAt); return; }

    const dirty = execSync('git status --porcelain', {
      cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
    if (!dirty) return;

    console.error('[Verification Reminder] Uncommitted edits have no observed successful verification after the latest edit.');
    console.error("Run a relevant test/build/lint check before claiming completion, or state why verification is not applicable.");
  } catch (_) {
    // Reminder infrastructure is always fail-open.
  }
}

let inputData = '';
const timeout = setTimeout(() => decide(null), 200);
process.stdin.on('data', chunk => { inputData += chunk; });
process.stdin.on('end', () => {
  clearTimeout(timeout);
  let payload = null;
  try { payload = JSON.parse(inputData.trim()); } catch (_) {}
  decide(payload);
});
process.stdin.on('error', () => { clearTimeout(timeout); decide(null); });

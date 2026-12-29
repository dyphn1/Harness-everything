#!/usr/bin/env node
/**
 * Verification reminder for Stop hooks.
 *
 * If uncommitted edits exist and no later successful verification was observed,
 * emit one concise reminder for this Stop event. Stop is never rejected.
 *
 * --claude: Claude Code shows the model nothing from stderr at exit 0 (#758), so the
 * reminder goes out as additionalContext, which continues the turn. It is therefore
 * sent once for each edited version of a file, and never while a stop hook already continues.
 *
 * --codex: the same, but Codex continues a turn only through decision "block" with a reason. Its hooks
 * often get no exit code, so the reminder is sent only when the transcript shows an unchecked change.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync, execFileSync } = require('child_process');
const { getWorkspaceRoot, getSessionDir } = require('./lib/harness-state');

const claude = process.argv.includes('--claude');
const codex = process.argv.includes('--codex');
const TEXT = 'Harness: files were edited, and no successful check was recorded since. Run the check that covers them, or say in one line why none applies or that it already ran elsewhere.';

const SCAN_MS = 5000;
const REMINDED = 'verification-reminded-';
const SCANNED = 'verification-scanned';

/** Uncommitted files under `root` that changed after `since`, as "path + time". */
function editedAfter(root, since, deadline) {
  const edited = [];
  const entries = execFileSync('git', ['status', '--porcelain', '-z', '--untracked-files=all'], {
    cwd: root, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024,
    timeout: Math.max(1, deadline - Date.now()), killSignal: 'SIGKILL'
  }).split('\0');
  for (let i = 0; i < entries.length; i++) {
    if (!entries[i]) continue;
    const status = entries[i].slice(0, 2);
    const file = path.join(root, entries[i].slice(3));
    // A rename or copy is followed by its old name.
    if (/[RC]/.test(status)) i++;
    try {
      // The superproject only names a changed submodule, not the files in it.
      if (fs.existsSync(path.join(file, '.git'))) {
        edited.push(...editedAfter(file, since, deadline));
        continue;
      }
      const stat = fs.lstatSync(file, { throwIfNoEntry: false });
      // A deleted file only leaves a time on its folder, and later changes there move it.
      // shortcut: deleted, restored and deleted again counts once; use a revision if that matters.
      const changedAt = (stat || fs.lstatSync(path.dirname(file), { throwIfNoEntry: false }))?.mtimeMs;
      if (changedAt > since) edited.push(`${file}\0${stat ? stat.mtimeMs : 'deleted'}`);
    } catch (_) {
      // One unreadable entry, such as a path that is too long, must not hide the others.
    }
  }
  return edited;
}

const readText = file => { try { return fs.readFileSync(file, 'utf8'); } catch (_) { return ''; } };

// null when this turn belongs to the compact profile, whose own stop hook asks for the check.
function codexVerified(payload) {
  const { compactTurn, transcriptVerified } = require('./lib/codex-compact');
  const context = require('./lib/workflow-runtime').loadWorkflow(payload);
  return compactTurn(context, payload) ? null : transcriptVerified(context, payload, { turnId: payload.turn_id, startedAt: 0 });
}

function remindModel(payload, root, sessionDir, { lastEditAt, lastVerifyAt }) {
  if (!payload || payload.stop_hook_active !== false) return;
  if (codex && require('./lib/codex-compact').endsWithReport(payload)) return;
  // At most one scan for each recorded edit, also when it fails: a missed reminder costs less
  // than a slow stop every time in a large repository.
  const scanned = path.join(sessionDir, SCANNED);
  if (readText(scanned) === String(lastEditAt)) return;
  fs.writeFileSync(scanned, String(lastEditAt));
  const startedAt = fs.statSync(sessionDir).birthtimeMs;
  const edited = editedAfter(root, Math.max(lastVerifyAt, startedAt), Date.now() + SCAN_MS)
    .map(entry => crypto.createHash('sha256').update(entry).digest('hex').slice(0, 16));
  const reminded = new Set(fs.readdirSync(sessionDir).filter(name => name.startsWith(REMINDED))
    .flatMap(name => readText(path.join(sessionDir, name)).split('\n')));
  const fresh = edited.filter(id => !reminded.has(id)).sort();
  if (fresh.length) {
    const key = crypto.createHash('sha256').update(fresh.join('\n')).digest('hex').slice(0, 16);
    // Only one of several stops at the same time can create the file.
    try { fs.writeFileSync(path.join(sessionDir, REMINDED + key), fresh.join('\n'), { flag: 'wx' }); } catch (_) { return; }
    if (codex && codexVerified(payload) !== false) return;
    process.stdout.write(`${JSON.stringify(codex ? { decision: 'block', reason: TEXT }
      : { hookSpecificOutput: { hookEventName: 'Stop', additionalContext: TEXT } })}\n`);
  }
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

    if (claude || codex) { remindModel(payload, root, sessionDir, { lastEditAt, lastVerifyAt }); return; }

    const dirty = execSync('git status --porcelain', {
      cwd: root, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore']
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

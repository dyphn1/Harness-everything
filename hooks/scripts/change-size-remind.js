#!/usr/bin/env node
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { getWorkspaceRoot, getSessionDir } = require('./lib/harness-state');

// A scan of a large repository can take seconds, and this hook runs before every tool call.
// After a slow scan, wait 20 times as long as it took, at most a minute, before the next.
const MAX_WAIT_MS = 60000;
function waitAfter(scanMs) {
  return scanMs >= 100 ? Math.min(MAX_WAIT_MS, scanMs * 20) : 0;
}

// The output of a git read, or null when it fails. Both reads run at the same time, because the host waits for them.
const MAX_OUTPUT = 1024 * 1024;
function startGit(cwd, args) {
  const child = spawn('git', args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  const output = new Promise(resolve => {
    const chunks = [];
    let size = 0;
    child.stdout.on('data', chunk => { chunks.push(chunk); if ((size += chunk.length) > MAX_OUTPUT) child.kill(); });
    child.on('error', () => resolve(null));
    child.on('close', code => resolve(code === 0 && size <= MAX_OUTPUT ? Buffer.concat(chunks).toString('utf8').trim() : null));
  });
  return { output, stop: () => child.kill() };
}

async function main(payload) {
  try {
    const root = getWorkspaceRoot(payload);
    const stateFile = path.join(getSessionDir(root, payload && (payload.session_id || payload.sessionId)), 'context-compact-state.json');
    const readState = () => {
      let saved = null;
      try { saved = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch (err) { /* use default */ }
      const number = key => (Number.isSafeInteger(saved?.[key]) && saved[key] >= 0 ? saved[key] : 0);
      return { overCount: number('overCount'), lastWarnedLines: number('lastWarnedLines'), scanAgainAt: number('scanAgainAt') };
    };
    // Farther ahead than the longest wait means that the clock was set back: do not wait.
    const waiting = at => at > Date.now() && at <= Date.now() + MAX_WAIT_MS;
    const state = readState();
    if (waiting(state.scanAgainAt)) process.exit(0);

    // Let's run a quick Git check to estimate context size from modified files
    const startedAt = performance.now();
    const status = startGit(root, ['status', '--porcelain', '--untracked-files=all']);
    const diff = startGit(root, ['diff', '--numstat']);
    const statusRaw = await status.output;
    if (!statusRaw) diff.stop();
    if (statusRaw === null) process.exit(0);
    const save = () => {
      // A call that ran at the same time may have set a longer wait: keep it. Without a lock two
      // writes can still cross; that costs one more scan.
      const other = readState().scanAgainAt;
      state.scanAgainAt = Math.max(Date.now() + Math.ceil(waitAfter(performance.now() - startedAt)), waiting(other) ? other : 0);
      try {
        fs.writeFileSync(stateFile, JSON.stringify(state), 'utf8');
      } catch (err) { /* ignore */ }
    };
    if (!statusRaw) {
      save();
      process.exit(0);
    }

    const lines = statusRaw.split('\n').filter(Boolean);
    const modifiedCount = lines.length;

    let totalDiffLines = 0;
    for (const line of (await diff.output || '').split('\n')) {
      const [added, deleted] = line.split('\t');
      if (added && added !== '-' && deleted && deleted !== '-') totalDiffLines += parseInt(added) + parseInt(deleted);
    }

    // Thresholds for warning
    const HIGH_FILE_LIMIT = 6;
    const HIGH_LINE_LIMIT = 400;

    const overThreshold = modifiedCount >= HIGH_FILE_LIMIT || totalDiffLines >= HIGH_LINE_LIMIT;

    // Throttle: this hook fires on EVERY Bash/Edit/Write call, and a warning
    // about context bloat that repeats on every call becomes context bloat
    // itself (and trains the model to ignore hook output). Warn on the first
    // crossing, then only every 10th call while still over - or when the diff
    // has grown another 50% since the last warning.
    if (!overThreshold) {
      state.overCount = 0;
      state.lastWarnedLines = 0;
      save();
      process.exit(0);
    }

    state.overCount += 1;
    const onBeat = state.overCount === 1 || state.overCount % 10 === 0;
    const grewALot = totalDiffLines >= (state.lastWarnedLines || 0) * 1.5 && totalDiffLines > state.lastWarnedLines;
    const shouldWarn = onBeat || grewALot;
    if (shouldWarn) state.lastWarnedLines = totalDiffLines;
    save();

    if (shouldWarn) {
      // Plain stdout on exit 0 is only surfaced to Claude for UserPromptSubmit/
      // SessionStart - for PreToolUse it's written to a debug log Claude never
      // sees. To actually get an advisory (non-blocking) message in front of
      // Claude here, it has to go through hookSpecificOutput.additionalContext.
      const message = [
        `Harness OS - Context Bloat Warning`,
        `- Modified Files: ${modifiedCount}`,
        `- Accumulated Diff: ${totalDiffLines} lines`,
        ``,
        `Caution: Large number of modified files or big diffs will bloat the Agent context window, leading to:`,
        `  1. "Lost in the Middle" reasoning degradation`,
        `  2. Rapidly inflating token costs`,
        ``,
        `Recommended Action:`,
        `  - Run atomic commits or stage completed files.`,
        `  - Use targeted sub-folders rather than broad searches.`,
        `  - Ask user to run '/compact' or '/clear' if supported.`
      ].join('\n');

      console.log(JSON.stringify({
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          additionalContext: message
        }
      }));
    }
  } catch (err) {
    // Fail open - never block user execution on compaction checker
  }

  process.exit(0);
}

if (require.main === module) {
  let inputData = '';
  const timeout = setTimeout(() => { main(null); }, 200);
  process.stdin.on('data', chunk => { inputData += chunk; });
  process.stdin.on('end', () => {
    clearTimeout(timeout);
    let payload = null;
    try { payload = JSON.parse(inputData.trim()); } catch (err) { /* no payload */ }
    main(payload);
  });
  process.stdin.on('error', () => {
    clearTimeout(timeout);
    main(null);
  });
}

module.exports = { waitAfter };

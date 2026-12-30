'use strict';
// Claude Code and Codex show the model only additionalContext; stderr at exit 0 stays in the log (#758, #760).
// Codex knows that field before and after a tool, not at Stop: https://learn.chatgpt.com/docs/hooks

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// The host reads stdout as one JSON text, so with a host flag everything meant for the log goes to stderr.
const reachesModel = ['--claude', '--codex'].some(flag => process.argv.includes(flag));
if (reachesModel) console.log = console.error;

// Says a text once for each key in a session. Without a key it always speaks.
function remind(event, text, { sessionDir, key } = {}) {
  if (!text) return;
  if (key) {
    const mark = crypto.createHash('sha256').update(key).digest('hex').slice(0, 16);
    // Only one of several hooks at the same time can create the file.
    try { fs.writeFileSync(path.join(sessionDir, `claude-reminded-${mark}`), '', { flag: 'wx' }); } catch { return; }
  }
  process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: text } })}\n`);
}

// What a subagent in the background left for the main session; read once.
const SCOPE_NOTE = 'subagent-scope-note.txt';
function takeScopeNote(sessionDir) {
  const mine = path.join(sessionDir, `${SCOPE_NOTE}.${process.pid}`);
  // Only one of several hooks at the same time can rename it.
  try { fs.renameSync(path.join(sessionDir, SCOPE_NOTE), mine); } catch { return ''; }
  const text = fs.readFileSync(mine, 'utf8').trim();
  fs.rmSync(mine, { force: true });
  return text;
}

module.exports = { reachesModel, remind, SCOPE_NOTE, takeScopeNote };

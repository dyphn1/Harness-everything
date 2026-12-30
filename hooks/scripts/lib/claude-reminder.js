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
  if (key && !claim(sessionDir, key)) return;
  process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: text } })}\n`);
}

// True for the first of several hooks that ask with the same key in a session.
function claim(sessionDir, key) {
  const mark = crypto.createHash('sha256').update(key).digest('hex').slice(0, 16);
  try { fs.writeFileSync(path.join(sessionDir, `claude-reminded-${mark}`), '', { flag: 'wx' }); return true; } catch { return false; }
}

// What subagents in the background leave for the main session. A file that is being read is never written to.
const SCOPE_NOTE = 'subagent-scope-note-';
function leaveScopeNote(sessionDir, text) {
  const file = path.join(sessionDir, `${SCOPE_NOTE}${crypto.createHash('sha256').update(text).digest('hex').slice(0, 16)}.txt`);
  fs.writeFileSync(`${file}.${process.pid}`, text);
  fs.renameSync(`${file}.${process.pid}`, file);
}
function takeScopeNotes(sessionDir) {
  const texts = [];
  for (const name of fs.readdirSync(sessionDir).filter(item => item.startsWith(SCOPE_NOTE) && item.endsWith('.txt'))) {
    const mine = path.join(sessionDir, `${name}.${process.pid}`);
    // Only one of several hooks at the same time can rename it.
    try { fs.renameSync(path.join(sessionDir, name), mine); } catch { continue; }
    texts.push(fs.readFileSync(mine, 'utf8'));
    fs.rmSync(mine, { force: true });
  }
  return texts.join('\n');
}

module.exports = { reachesModel, remind, claim, leaveScopeNote, takeScopeNotes };

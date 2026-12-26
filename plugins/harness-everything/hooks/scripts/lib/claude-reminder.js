'use strict';
// Claude Code shows the model only additionalContext; stderr at exit 0 stays in the log (#758, #760).

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// The host reads stdout as one JSON text, so with --claude everything meant for the log goes to stderr.
const claude = process.argv.includes('--claude');
if (claude) console.log = console.error;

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

module.exports = { claude, remind };

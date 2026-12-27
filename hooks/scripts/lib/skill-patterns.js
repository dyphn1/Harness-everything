'use strict';

const fs = require('fs');
const path = require('path');

/** Ignore patterns for the skills of ours in a folder; `prefix` is that folder as .gitignore names it. */
function harnessSkillPatterns(skillsDir, prefix) {
  const patterns = [];
  try {
    for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
      const skillMd = path.join(skillsDir, entry.name, 'SKILL.md');
      if (!(entry.isDirectory() || entry.isSymbolicLink()) || !fs.existsSync(skillMd)) continue;
      const author = fs.readFileSync(skillMd, 'utf8').split('\n').find(line => line.trim().startsWith('author:'));
      // Git takes a link for a file, and a pattern with a slash at the end matches folders only.
      if (author && author.includes('Miya Daniel')) patterns.push(`${prefix}/${entry.name}${entry.isSymbolicLink() ? '' : '/'}`);
    }
  } catch (_) {
    // No such folder, or it cannot be read: the installation goes on without these patterns.
  }
  return patterns;
}

module.exports = { harnessSkillPatterns };

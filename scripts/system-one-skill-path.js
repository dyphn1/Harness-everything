'use strict';

const path = require('node:path');
const { skillDir } = require('./lib/skills');

function skillPath(id, ...parts) {
  if (!parts.every(part => typeof part === 'string')) {
    throw new TypeError('System One skill path segments must be strings');
  }
  const root = path.resolve(__dirname, '..');
  const result = skillDir(root, id, { layout: 'source' });
  if (result.status !== 'present') {
    const detail = result.errors?.map(error => error.message).join('; ') || result.status;
    throw new Error(`System One skill is unavailable: ${detail}`);
  }
  const resolved = path.resolve(result.dir, ...parts);
  const relative = path.relative(result.dir, resolved);
  if (path.isAbsolute(relative) || relative === '..' || relative.startsWith(`..${path.sep}`)) {
    throw new Error('System One skill path escapes its canonical skill directory');
  }
  return resolved;
}

if (require.main === module) {
  process.stdout.write(`${skillPath('harness-everything', ...process.argv.slice(2))}\n`);
}

module.exports = { skillPath };

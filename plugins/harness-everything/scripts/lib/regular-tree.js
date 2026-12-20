'use strict';
// Distributions must be self-contained: only regular files and directories may
// be copied or shipped. A symlink would be preserved by fs.cpSync as a link
// back into the originating checkout, and special entries (FIFOs, sockets,
// devices) have no portable meaning in a package. Fail closed and name the path.
const fs = require('fs');
const path = require('path');

function entryKind(stat) {
  if (stat.isSymbolicLink()) return 'symlink';
  if (stat.isFIFO()) return 'FIFO';
  if (stat.isSocket()) return 'socket';
  if (stat.isBlockDevice() || stat.isCharacterDevice()) return 'device';
  return 'special entry';
}

// Throws on the first entry under `target` (or `target` itself) that is not a
// regular file or directory. `skip(name)` excludes entries the caller filters
// out anyway (for example packaging noise). `label(full)` formats the path in
// the diagnostic.
function assertRegularTree(target, { skip = () => false, label = full => full } = {}) {
  const stat = fs.lstatSync(target);
  if (stat.isDirectory()) {
    for (const name of fs.readdirSync(target).sort()) {
      if (skip(name)) continue;
      assertRegularTree(path.join(target, name), { skip, label });
    }
    return;
  }
  if (stat.isFile()) return;
  const error = new Error(`Unsupported ${entryKind(stat)} in distribution tree: ${label(target)} `
    + '(only regular files and directories may be packaged)');
  error.code = 'ERR_UNSUPPORTED_DISTRIBUTION_ENTRY';
  throw error;
}

module.exports = { assertRegularTree };

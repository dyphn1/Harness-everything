'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const spawnSync = (...args) => require('child_process').spawnSync(...args); // loading it takes 8 ms, and most events start no program

// On macOS a child of spawnSync sometimes never sees the end of a large `input`: it has every byte and waits for
// more, and both hang (#392: 11 of 111 at 200 kB, none of 42,000 at 40 kB). A file always has an end.
const SAFE_BYTES = 16 * 1024;

function spawnWithInput(command, args, { input, ...options }) {
  if (process.platform !== 'darwin' || Buffer.byteLength(input) <= SAFE_BYTES) return spawnSync(command, args, { windowsHide: true, ...options, input });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-input-')); // only this user can open it
  let fd;
  try {
    const file = path.join(dir, 'input');
    fs.writeFileSync(file, input, { mode: 0o600 });
    fd = fs.openSync(file, 'r');
    fs.rmSync(dir, { recursive: true, force: true }); // the open file stays readable. Only a kill before this line leaves the copy
    return spawnSync(command, args, { windowsHide: true, ...options, stdio: [fd, 'pipe', 'pipe'] });
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { spawnWithInput };

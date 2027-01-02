'use strict';
// Reads what the host sent. `process.stdin` is a stream, and loading Node's streams takes a hook about 8 ms:
// 40% of an empty process, before any work.

const fs = require('node:fs');

// Calls done(error, bytes) once: at the end of the input, or after `timeoutMs` with what came until then.
function readInput(done, timeoutMs = 0) {
  const chunks = [], buffer = Buffer.allocUnsafe(64 * 1024);
  let open = true;
  const finish = error => {
    if (!open) return;
    open = false;
    clearTimeout(timer);
    done(error || null, Buffer.concat(chunks));
  };
  const timer = timeoutMs ? setTimeout(finish, timeoutMs) : null;
  // True while there may be more.
  const take = (error, size) => {
    // A pipe that gives up instead of waiting: only the stream can wait for it.
    if (error?.code === 'EAGAIN') process.stdin.on('data', chunk => chunks.push(chunk)).on('end', () => finish()).on('error', finish);
    else if (error && error.code !== 'EOF') finish(error); // Windows names the end of a pipe EOF
    else if (error || !size) finish();
    else return Boolean(chunks.push(Buffer.from(buffer.subarray(0, size))));
    return false;
  };
  const wait = () => fs.read(0, buffer, 0, buffer.length, null, (error, size) => { if (take(error, size)) wait(); });
  if (timeoutMs) return wait();
  for (let size, error; ;) {
    try { error = null; size = fs.readSync(0, buffer, 0, buffer.length, null); } catch (caught) { error = caught; }
    if (!take(error, size)) return;
  }
}

module.exports = { readInput };

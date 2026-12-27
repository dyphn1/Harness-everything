'use strict';

const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Do not rely on the caller remembering HOME/CODEX_HOME: even a test that
// accidentally invokes a real installer must inherit a disposable user home.
const newHome = () => fs.mkdtempSync(path.join(os.tmpdir(), 'harness-test-home-'));
const removeHome = home => fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
const withHome = (options, home) => ({
  ...options,
  env: {
    ...process.env,
    ...options.env,
    HOME: home,
    USERPROFILE: home,
    CODEX_HOME: path.join(home, '.codex'),
    APPDATA: path.join(home, 'AppData', 'Roaming'),
    LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
  },
});

function spawnTestNode(args, options = {}) {
  const home = newHome();
  try { return spawnSync(process.execPath, args, withHome(options, home)); }
  finally { removeHome(home); }
}

// The same for several tests at once. Resolves to { status, output, timedOut }.
function runTestNode(args, { timeout, ...options } = {}) {
  const home = newHome();
  return new Promise(resolve => {
    const child = spawn(process.execPath, args, withHome({ ...options, stdio: ['ignore', 'pipe', 'pipe'] }, home));
    const output = [];
    let timedOut = false, ended = false, grace;
    const end = status => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      clearTimeout(grace);
      child.stdout.destroy();
      child.stderr.destroy();
      try { removeHome(home); } catch (error) { output.push(Buffer.from(`could not remove ${home}: ${error.message}\n`)); }
      resolve({ status, output: Buffer.concat(output), timedOut });
    };
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeout);
    for (const stream of [child.stdout, child.stderr]) stream.on('data', piece => output.push(piece));
    child.on('error', error => { output.push(Buffer.from(`${error.stack}\n`)); end(null); });
    child.on('close', status => end(status));
    // A process that a test left behind can hold the pipes open; the test itself is over.
    child.on('exit', status => { if (!ended) grace = setTimeout(end, 5000, status); });
  });
}

module.exports = { runTestNode, spawnTestNode };

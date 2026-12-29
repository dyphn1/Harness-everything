'use strict';

const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Do not rely on the caller remembering HOME/CODEX_HOME: even a test that
// accidentally invokes a real installer must inherit a disposable user home.
const newHome = () => fs.mkdtempSync(path.join(os.tmpdir(), 'harness-test-home-'));
const removeHome = home => fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
const PREDICTOR_ENV_PATTERN = /^HARNESS_(?:PREDICTOR|SYSTEM_ONE)_/i;
const withoutPredictor = (env = process.env) => Object.fromEntries(
  Object.entries(env).filter(([name]) => !PREDICTOR_ENV_PATTERN.test(name))
);
function clearPredictorEnv(env = process.env) {
  for (const name of Object.keys(env)) {
    if (PREDICTOR_ENV_PATTERN.test(name)) delete env[name];
  }
  return env;
}

// A variable of ours can lead to a folder outside that home (HARNESS_STATE_HOME, HARNESS_USAGE_DIR), which
// tests that run side by side would then share. A test sets what it needs itself. Only the guard that keeps
// a project check from starting itself again is passed on: without it self-regression never ends.
const withoutOurs = env => Object.fromEntries(Object.entries(env).filter(([name]) => !/^(?:HARNESS_(?!SKIP_PROJECT_CHECKS$)|(?:HERMES_HOME|CLAUDE_CONFIG_DIR)$)/i.test(name)));
const withHome = (options, home) => ({
  ...options,
  env: {
    ...withoutOurs({ ...process.env, ...options.env }),
    HOME: home,
    USERPROFILE: home,
    CODEX_HOME: path.join(home, '.codex'),
    APPDATA: path.join(home, 'AppData', 'Roaming'),
    LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
  },
});

// A test that hangs can have children that go on writing, so the whole tree ends with it. On Windows
// taskkill walks the tree; elsewhere the test leads a process group of its own.
const windows = process.platform === 'win32';
const running = new Set();
function killTree(child) {
  try {
    if (windows) spawnSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore' });
    else process.kill(-child.pid, 'SIGKILL');
  } catch { /* it is gone */ }
}
process.on('exit', () => running.forEach(killTree));
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { if (running.size) process.exit(1); process.kill(process.pid, signal); });

function spawnTestNode(args, options = {}) {
  const home = newHome();
  try { return spawnSync(process.execPath, args, withHome(options, home)); }
  finally { removeHome(home); }
}

// The same for several tests at once. Resolves to { status, output, timedOut }.
function runTestNode(args, { timeout, ...options } = {}) {
  const home = newHome();
  return new Promise(resolve => {
    const child = spawn(process.execPath, args, withHome({ ...options, detached: !windows, stdio: ['ignore', 'pipe', 'pipe'] }, home));
    running.add(child);
    const output = [];
    let timedOut = false, ended = false, grace;
    const end = status => {
      if (ended) return;
      ended = true;
      running.delete(child);
      if (!windows) killTree(child); // what the test left behind; on Windows it ends with its parent
      clearTimeout(timer);
      clearTimeout(grace);
      child.stdout.destroy();
      child.stderr.destroy();
      try { removeHome(home); } catch (error) { output.push(Buffer.from(`could not remove ${home}: ${error.message}\n`)); }
      resolve({ status, output: Buffer.concat(output), timedOut });
    };
    const timer = timeout && setTimeout(() => { timedOut = true; killTree(child); }, timeout);
    for (const stream of [child.stdout, child.stderr]) stream.on('data', piece => output.push(piece));
    child.on('error', error => { output.push(Buffer.from(`${error.stack}\n`)); end(null); });
    child.on('close', status => end(status));
    // A process that a test left behind can hold the pipes open; the test itself is over.
    child.on('exit', status => { if (!ended) grace = setTimeout(() => { killTree(child); end(status); }, 5000); });
  });
}

module.exports = { clearPredictorEnv, runTestNode, spawnTestNode, withoutPredictor };

#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const https = require('node:https');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { Transform } = require('node:stream');
const { once } = require('node:events');
const { pipeline } = require('node:stream/promises');

const ROOT = path.resolve(__dirname, '../..');
const PIN_FILE = path.join(__dirname, 'agentsview-release.v0.51.0.json');
const ROUTES_FILE = path.join(__dirname, 'agentsview-routes.v0.51.0.json');
const SUMMARY_MAX_AGE_MS = 36 * 60 * 60 * 1000;
const READINESS_TIMEOUT_MS = 60000;
const POLL_INTERVAL_MS = 250;
const STOP_GRACE_MS = 3000;

function parseArgs(argv) {
  const args = { open: false, agentsview: false, noRefresh: false, noInstall: false, agentsviewPort: 8080, port: 7431 };
  const values = new Map([
    ['--agentsview-bin', 'agentsviewBin'], ['--agentsview-port', 'agentsviewPort'],
    ['--port', 'port'], ['--timezone', 'timezone'],
  ]);
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === '--open') args.open = true;
    else if (key === '--agentsview') args.agentsview = true;
    else if (key === '--no-refresh') args.noRefresh = true;
    else if (key === '--no-install') args.noInstall = true;
    else if (key === '--help' || key === '-h') args.help = true;
    else if (values.has(key)) {
      const value = argv[++i];
      if (value === undefined || value === '') throw new Error(`${key} needs a value`);
      const name = values.get(key);
      args[name] = name === 'port' || name === 'agentsviewPort' ? Number(value) : value;
      // Naming an AgentsView binary or port is an explicit request for AgentsView.
      if (name === 'agentsviewBin' || name === 'agentsviewPort') args.agentsview = true;
    } else throw new Error(`unknown option ${key}`);
  }
  for (const key of ['port', 'agentsviewPort']) {
    if (!Number.isInteger(args[key]) || args[key] < 0 || args[key] > 65535) throw new Error(`--${key === 'port' ? 'port' : 'agentsview-port'} must be a whole number 0..65535`);
  }
  return args;
}

function platformKey(platform, arch) {
  const mapped = arch === 'x64' ? 'x64' : arch === 'arm64' ? 'arm64' : arch;
  return `${platform}-${mapped}`;
}

function validateVersionPair(pin, routes) {
  if (!pin || !routes || pin.version !== routes.agentsviewVersion) {
    throw new Error(`AgentsView pin v${pin && pin.version} does not match routes v${routes && routes.agentsviewVersion}; refusing to start`);
  }
  return true;
}

function executableName(platform) { return platform === 'win32' ? 'agentsview.exe' : 'agentsview'; }

function childResult(child) {
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    if (child.stdout) child.stdout.on('data', chunk => { stdout += chunk; });
    if (child.stderr) child.stderr.on('data', chunk => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({ code, signal, stdout, stderr }));
  });
}

async function run(spawnFn, command, argv, options = {}) {
  const child = spawnFn(command, argv, { stdio: ['ignore', 'pipe', 'pipe'], ...options });
  return childResult(child);
}

async function binaryVersion(file, spawnFn) {
  try {
    const result = await run(spawnFn, file, ['--version']);
    if (result.code !== 0) return null;
    const match = `${result.stdout}\n${result.stderr}`.match(/(?:^|\s)v?(\d+\.\d+\.\d+)(?:\s|$)/);
    return match ? match[1] : null;
  } catch (_) { return null; }
}

function pathCandidates(envPath, platform) {
  return String(envPath || '').split(path.delimiter).filter(Boolean).map(dir => path.join(dir, executableName(platform)));
}

async function findOnPath(envPath, platform, fsApi) {
  for (const candidate of pathCandidates(envPath, platform)) {
    try { await fsApi.promises.access(candidate, fs.constants.X_OK); return candidate; } catch (_) { /* try next directory */ }
  }
  return null;
}

function httpsGet(url, options = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'user-agent': 'harness-usage-console' } }, resolve);
    req.setTimeout(options.timeoutMs || 15000, () => req.destroy(new Error('download timed out')));
    req.once('error', reject);
  });
}

// A response that is thrown away is drained with an error listener, so a
// reset while draining can't crash the launcher.
function drain(response) {
  if (typeof response.on === 'function') response.on('error', () => {});
  if (response.resume) response.resume();
}
async function requestHttps(url, fetchFn, redirects = 0) {
  if (new URL(url).protocol !== 'https:') throw new Error('refusing non-HTTPS AgentsView download or redirect');
  const response = await fetchFn(url);
  const status = response.statusCode ?? response.status;
  const location = response.headers && (response.headers.location || (response.headers.get && response.headers.get('location')));
  if ([301, 302, 303, 307, 308].includes(status)) {
    if (!location || redirects >= 5) throw new Error('AgentsView download redirect was invalid or exceeded the limit');
    const next = new URL(location, url);
    if (next.protocol !== 'https:') throw new Error('refusing non-HTTPS AgentsView download redirect');
    drain(response);
    return requestHttps(next.href, fetchFn, redirects + 1);
  }
  if (status !== 200) { drain(response); throw new Error(`AgentsView download failed (HTTP ${status})`); }
  return response;
}

// Copy the response into a new file through one error-aware pipeline, so an
// open, write or close failure on the destination (EACCES, EEXIST, ENOSPC) at
// any point, including while waiting for the next chunk, rejects this promise
// instead of surfacing as an unhandled 'error' event. Only a file this call
// created is removed; an existing file (EEXIST) is left as it was.
async function writeDownload(response, outputPath, expectedSize, fsApi, progress = () => {}) {
  const hash = crypto.createHash('sha256');
  let size = 0;
  let nextPercent = 10;
  // Wait until the file is really ours before any bytes flow. Otherwise an
  // early error (the size cap on a small first chunk) can land before the
  // open finishes, and the empty file it then creates is never removed.
  // The response can fail while the open is pending (a connection reset just
  // after the headers), before the pipeline has its own listener. Hold that
  // error from the start; the listener stays on so a late one is absorbed too.
  let sourceError = null;
  if (typeof response.on === 'function') response.on('error', err => { if (!sourceError) sourceError = err; });
  const out = fsApi.createWriteStream(outputPath, { flags: 'wx', mode: 0o600 });
  try {
    await once(out, 'open');
  } catch (err) {
    if (typeof response.destroy === 'function') response.destroy();
    throw err;
  }
  if (sourceError) {
    out.destroy();
    await fsApi.promises.rm(outputPath, { force: true });
    throw sourceError;
  }
  const meter = new Transform({
    transform(chunk, _encoding, done) {
      const data = Buffer.from(chunk);
      size += data.length;
      if (size > expectedSize) return done(new Error(`AgentsView download exceeds the pinned ${expectedSize}-byte size`));
      hash.update(data);
      const percent = Math.floor(size * 100 / expectedSize);
      while (nextPercent <= percent && nextPercent <= 100) {
        progress(`AgentsView download: ${nextPercent}%`);
        nextPercent += 10;
      }
      done(null, data);
    },
  });
  try {
    await pipeline(response, meter, out);
    if (size !== expectedSize) throw new Error(`AgentsView download size mismatch: expected ${expectedSize} bytes, got ${size}; downloaded archive deleted`);
    return hash.digest('hex');
  } catch (err) {
    out.destroy();
    await fsApi.promises.rm(outputPath, { force: true });
    throw err;
  }
}

async function downloadAsset(url, expectedHash, expectedSize, fetchFn, dest, fsApi, progress = () => {}) {
  await fsApi.promises.mkdir(path.dirname(dest), { recursive: true });
  const response = await requestHttps(url, fetchFn);
  // writeDownload removes a partial file it created and leaves any other file alone.
  const digest = await writeDownload(response, dest, expectedSize, fsApi, progress);
  if (digest !== expectedHash) {
    await fsApi.promises.rm(dest, { force: true });
    throw new Error(`AgentsView SHA-256 mismatch: expected ${expectedHash}, got ${digest}; downloaded archive deleted`);
  }
}

function fetchImpl(url) { return httpsGet(url); }

async function findExtractedBinary(root, platform, fsApi) {
  const wanted = executableName(platform);
  const pending = [root];
  while (pending.length) {
    const dir = pending.pop();
    for (const entry of await fsApi.promises.readdir(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) pending.push(file);
      else if (entry.isFile() && entry.name.toLowerCase() === wanted.toLowerCase()) return file;
    }
  }
  return null;
}

async function extractAndInstall(archivePath, installDir, archiveKind, platform, deps) {
  const { fs: fsApi, path: pathApi, spawn: spawnFn } = deps;
  const parent = pathApi.dirname(installDir);
  const stage = pathApi.join(parent, `.agentsview-${process.pid}-${deps.now()}`);
  await fsApi.promises.mkdir(stage, { recursive: true });
  try {
    const argv = archiveKind === 'tar.gz' ? ['-xzf', archivePath, '-C', stage] : ['-xf', archivePath, '-C', stage];
    const result = await run(spawnFn, 'tar', argv);
    if (result.code !== 0) throw new Error(`tar could not extract the pinned AgentsView archive: ${result.stderr.trim() || result.code}`);
    const extracted = await findExtractedBinary(stage, platform, fsApi);
    if (!extracted) throw new Error('pinned AgentsView archive did not contain the expected executable');
    if (platform !== 'win32') await fsApi.promises.chmod(extracted, 0o755);
    const relativeBinary = pathApi.relative(stage, extracted);
    await fsApi.promises.rm(installDir, { recursive: true, force: true });
    await fsApi.promises.rename(stage, installDir);
    return pathApi.join(installDir, relativeBinary);
  } catch (err) {
    await fsApi.promises.rm(stage, { recursive: true, force: true });
    throw err;
  } finally { await fsApi.promises.rm(archivePath, { force: true }); }
}

async function resolveBinaryOrThrow(args, deps, pin) {
  const { fs: fsApi, path: pathApi, home, platform, arch, spawn: spawnFn, log } = deps;
  const key = platformKey(platform, arch);
  const asset = pin.platforms[key];
  const installDir = pathApi.join(deps.installHome, pin.version);
  const installed = pathApi.join(installDir, executableName(platform));
  if (args.agentsviewBin) {
    const version = await binaryVersion(args.agentsviewBin, spawnFn);
    if (version !== pin.version) throw new Error(`--agentsview-bin reports ${version || 'an unknown version'}; required v${pin.version}`);
    return { bin: args.agentsviewBin, source: 'explicit path', asset };
  }
  const pathBin = await findOnPath(deps.env.PATH, platform, fsApi);
  if (pathBin) {
    const version = await binaryVersion(pathBin, spawnFn);
    if (version === pin.version) return { bin: pathBin, source: 'PATH', asset };
    log(`Ignoring PATH AgentsView ${version ? `v${version}` : '(version unknown)'}; required v${pin.version}.`);
  }
  if (asset) {
    const installedBin = await findExtractedBinary(installDir, platform, fsApi).catch(() => null);
    const version = installedBin ? await binaryVersion(installedBin, spawnFn) : null;
    if (version === pin.version) return { bin: installedBin, source: 'Harness install', asset };
    if (installedBin || await fsApi.promises.stat(installDir).then(() => true, () => false)) {
      await fsApi.promises.rm(installDir, { recursive: true, force: true });
      log(`Ignoring Harness install AgentsView ${version ? `v${version}` : '(version unknown)'}; required v${pin.version}. Removed unverified files from ${installDir}.`);
    }
  }
  if (!asset) {
    log(`No pinned AgentsView asset for ${key}; manual steps: install AgentsView v${pin.version} and run its local server. Continuing with the console only.`);
    return { bin: null, source: 'unavailable', asset: null };
  }
  if (args.noInstall) {
    log(`AgentsView v${pin.version} is not installed; --no-install skips download. Manual steps: install AgentsView v${pin.version}, then rerun usage:console.`);
    return { bin: null, source: 'unavailable', asset };
  }
  await fsApi.promises.mkdir(deps.installHome, { recursive: true });
  const archivePath = pathApi.join(deps.installHome, `.download-${process.pid}-${deps.now()}-${asset.asset}`);
  const url = `https://github.com/${pin.upstream}/releases/download/${pin.tag}/${asset.asset}`;
  deps.progress(`Fetching AgentsView ${pin.version} (${asset.asset}, ${(asset.size / 1000000).toFixed(1)} MB)…`);
  await downloadAsset(url, asset.sha256, asset.size, deps.fetch, archivePath, fsApi, deps.progress);
  deps.progress('Verified sha256');
  const bin = await extractAndInstall(archivePath, installed, asset.archive, platform, deps);
  const version = await binaryVersion(bin, spawnFn);
  if (version !== pin.version) {
    await fsApi.promises.rm(installDir, { recursive: true, force: true });
    throw new Error(`installed AgentsView reports ${version || 'an unknown version'}; required v${pin.version}; install removed`);
  }
  deps.progress(`Installed to ${installDir}`);
  return { bin, source: 'downloaded', asset };
}

async function resolveBinary(args, deps, pin) {
  try { return await resolveBinaryOrThrow(args, deps, pin); }
  catch (err) {
    const key = platformKey(deps.platform, deps.arch);
    const reason = err && err.message ? err.message : String(err);
    deps.log(`AgentsView unavailable: ${reason}. Manual steps: install AgentsView v${pin.version} from ${pin.upstream} and start it on 127.0.0.1. Continuing with the console only (Disconnected).`);
    return { bin: null, source: 'unavailable', asset: pin.platforms[key] || null, failure: reason };
  }
}

async function refreshSummary(args, deps) {
  const usageDir = deps.env.HARNESS_USAGE_DIR || deps.path.join(deps.home, '.agents', 'harness-everything', 'usage');
  const summary = deps.path.join(usageDir, 'usage-summary.json');
  let ageMs = null;
  try { ageMs = Math.max(0, deps.now() - (await deps.fs.promises.stat(summary)).mtimeMs); } catch (_) { /* missing summary is stale */ }
  const stale = ageMs === null || ageMs > SUMMARY_MAX_AGE_MS;
  if (!args.noRefresh && stale) {
    deps.log('Refreshing usage summary…');
    for (const script of ['collect.js', 'aggregate.js']) {
      const result = await run(deps.spawn, process.execPath, [deps.path.join(deps.repoRoot, 'telemetry', 'usage', script)], { env: deps.env });
      if (result.code !== 0) deps.log(`${script} failed${result.code === null ? '' : ` (exit ${result.code})`}: ${(result.stderr || result.stdout).trim() || 'unknown error'}`);
    }
    try { ageMs = Math.max(0, deps.now() - (await deps.fs.promises.stat(summary)).mtimeMs); } catch (_) { /* report missing if refresh did not produce a summary */ }
  }
  return { file: summary, age: ageMs === null ? 'missing' : `${Math.floor(ageMs / 3600000)}h`, ageMs, refreshed: !args.noRefresh && stale };
}

function probeVersion(url, fetchProbe) { return fetchProbe(url); }

function httpProbe(url, timeoutMs = 1000) {
  return new Promise(resolve => {
    const target = new URL(url);
    const req = http.get(target, { timeout: timeoutMs, headers: { accept: 'application/json' } }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; if (body.length > 4096) res.destroy(); });
      res.on('end', () => {
        try { resolve({ status: res.statusCode, version: JSON.parse(body).version }); } catch (_) { resolve({ status: res.statusCode, version: null }); }
      });
    });
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.on('error', () => resolve(null));
  });
}

async function waitForVersion(url, expected, deps, deadline, shouldContinue = () => true) {
  while (deps.now() < deadline && shouldContinue()) {
    const result = await probeVersion(url, deps.probe);
    if (result && result.status === 200 && result.version === expected) return true;
    if (!shouldContinue()) break;
    await deps.sleep(Math.min(POLL_INTERVAL_MS, Math.max(0, deadline - deps.now())));
  }
  return false;
}

async function startAgentsView(binary, port, pin, deps) {
  const base = `http://127.0.0.1:${port}`;
  const versionUrl = `${base}/api/v1/version`;
  const existing = await probeVersion(versionUrl, deps.probe);
  if (existing) {
    if (existing.status === 200 && existing.version === pin.version) return { state: 'ready', source: 'reused', child: null, url: base };
    deps.log(`Port ${port} is responding with a different service or AgentsView version; continuing console-only (Disconnected).`);
    return { state: 'unavailable', source: 'unavailable', child: null, url: null };
  }
  if (!binary) return { state: 'unavailable', source: 'unavailable', child: null, url: null };
  const unavailable = reason => {
    deps.log(`AgentsView could not be started: ${reason}; continuing console-only (Disconnected).`);
    return { state: 'unavailable', source: 'unavailable', child: null, url: null };
  };
  let child;
  try {
    child = deps.spawn(binary, ['serve', '--host', '127.0.0.1', '--port', String(port), '--no-browser', '--no-update-check'], { stdio: 'ignore', detached: false });
  } catch (err) {
    return unavailable(err && err.message ? err.message : String(err));
  }
  let exited = false;
  let spawnError = null;
  let waiting = true;
  // Node reports ENOENT/EACCES and similar as an 'error' event with no 'exit'; without a
  // listener it would crash the launcher and take the console down with it.
  child.on('error', err => {
    const first = !spawnError;
    spawnError = err || new Error('unknown spawn error');
    if (first && !waiting) deps.log(`AgentsView error: ${spawnError.message || spawnError}; console remains running.`);
  });
  child.once('exit', (code, signal) => { exited = true; deps.log(`AgentsView exited${code === null ? '' : ` (${code})`}${signal ? ` by ${signal}` : ''}; console remains running.`); });
  const ready = await waitForVersion(versionUrl, pin.version, deps, deps.now() + READINESS_TIMEOUT_MS, () => !spawnError && !exited && child.exitCode === null);
  waiting = false;
  if (spawnError) return unavailable(spawnError.message || String(spawnError));
  if (!ready && !exited && child.exitCode === null) {
    deps.log('AgentsView is still starting (first run indexes your sessions); the console will connect when it answers.');
    return { state: 'starting', source: 'started', child, url: base };
  }
  if (!ready || exited || child.exitCode !== null) {
    deps.log(`AgentsView did not become ready on ${base}; continuing console-only (Disconnected).`);
    return { state: 'unavailable', source: 'started', child, url: null };
  }
  return { state: 'ready', source: 'started', child, url: base };
}

function openBrowser(url, deps) {
  let command;
  let argv;
  if (deps.platform === 'darwin') { command = 'open'; argv = [url]; }
  else if (deps.platform === 'linux') { command = 'xdg-open'; argv = [url]; }
  else if (deps.platform === 'win32') { command = 'cmd'; argv = ['/c', 'start', '', url]; }
  else return Promise.resolve(false);
  return new Promise(resolve => {
    let child;
    try { child = deps.spawn(command, argv, { detached: true, stdio: 'ignore', windowsHide: true }); }
    catch (_) { return resolve(false); }
    child.once('error', () => resolve(false));
    child.once('spawn', () => { child.unref(); resolve(true); });
  });
}

async function stopChild(child, deps) {
  if (!child || child.exitCode !== null || child.killed) return;
  if ('pid' in child && child.pid === undefined) return; // never spawned; no exit will follow
  child.kill('SIGTERM');
  const exited = await Promise.race([
    new Promise(resolve => child.once('exit', () => resolve(true))),
    deps.sleep(STOP_GRACE_MS).then(() => false),
  ]);
  if (!exited && child.exitCode === null) child.kill('SIGKILL');
}

async function launch(args, overrides = {}) {
  const deps = {
    fs, path, os, spawn, fetch: fetchImpl, probe: httpProbe, now: Date.now,
    sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
    home: os.homedir(), platform: process.platform, arch: process.arch, env: process.env,
    repoRoot: ROOT,
    consoleModule: require('./console'), log: message => console.log(message), progress: message => console.error(message),
    ...overrides,
  };
  if (!deps.installHome) deps.installHome = deps.env.HARNESS_AGENTSVIEW_HOME || deps.path.join(deps.home, '.agents', 'harness-everything', 'agentsview');
  // AgentsView is opt-in: without --agentsview the launcher never reads the pin, looks for,
  // downloads or starts AgentsView, and the console runs on the usage summary alone.
  let binary = { bin: null, source: 'off', asset: null };
  let pin = null;
  if (args.agentsview) {
    pin = JSON.parse(await deps.fs.promises.readFile(PIN_FILE, 'utf8'));
    const routes = JSON.parse(await deps.fs.promises.readFile(ROUTES_FILE, 'utf8'));
    validateVersionPair(pin, routes);
    binary = await resolveBinary(args, deps, pin);
  }
  const summary = await refreshSummary(args, deps);
  const agentsview = !args.agentsview
    ? { state: 'off', source: 'off', child: null, url: null }
    : binary.failure
      ? { state: 'unavailable', source: 'unavailable', child: null, url: null }
      : await startAgentsView(binary.bin, args.agentsviewPort, pin, deps);
  const timezone = args.timezone || new Intl.DateTimeFormat().resolvedOptions().timeZone;
  const consoleArgs = ['--summary', summary.file, '--port', String(args.port), '--timezone', timezone];
  if (agentsview.url) consoleArgs.push('--agentsview', agentsview.url, '--agentsview-routes', ROUTES_FILE);
  let server;
  try {
    const config = deps.consoleModule.resolveConfig(deps.consoleModule.parseArgs(consoleArgs));
    server = deps.consoleModule.createConsoleServer(config);
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(args.port, '127.0.0.1', resolve);
    });
  } catch (err) {
    if (server && server.listening) server.close();
    await stopChild(agentsview.child, deps);
    throw err;
  }
  const actualPort = server.address().port;
  const consoleUrl = `http://127.0.0.1:${actualPort}`;
  const usageUrl = `${consoleUrl}/usage?window=7d`;
  const avSource = agentsview.state === 'off' ? 'off' : agentsview.source === 'reused' ? 'reused' : agentsview.state === 'unavailable' ? 'unavailable' : agentsview.state === 'starting' ? 'starting' : binary.source;
  deps.log(`AgentsView: ${avSource}${agentsview.url ? ` — ${agentsview.url}` : ''}${agentsview.state === 'off' ? ' (add --agentsview, or run usage:browser, to start it)' : ''}`);
  deps.log(`Console: ${usageUrl}`);
  deps.log(`Summary: ${summary.file} (age ${summary.age}${summary.refreshed ? ', refreshed' : ''})`);
  if (args.open && !(await openBrowser(usageUrl, deps))) deps.log(`Warning: could not open ${usageUrl}`);
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    await new Promise(resolve => server.close(resolve));
    await stopChild(agentsview.child, deps);
  };
  return { server, agentsview, summary, consoleUrl, stop };
}

async function main() {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (err) { console.error(err.message); process.exitCode = 2; return; }
  if (args.help) { console.log('Usage: node telemetry/usage/launch.js [--open] [--agentsview] [--agentsview-bin PATH] [--agentsview-port PORT] [--port PORT] [--timezone TZ] [--no-refresh] [--no-install]\nWithout --agentsview only the usage console starts; AgentsView is not looked for, downloaded or started.'); return; }
  try {
    const running = await launch(args);
    console.log('Read-only local console; press Ctrl+C to stop it and any AgentsView child started by this command.');
    const stop = async () => { process.off('SIGINT', stop); process.off('SIGTERM', stop); await running.stop(); process.exit(0); };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  } catch (err) { console.error(err.message); process.exitCode = 1; }
}

if (require.main === module) main();

module.exports = {
  parseArgs, platformKey, validateVersionPair, binaryVersion, requestHttps, writeDownload, downloadAsset,
  resolveBinary, refreshSummary, waitForVersion, startAgentsView, openBrowser, stopChild, launch,
  SUMMARY_MAX_AGE_MS, READINESS_TIMEOUT_MS, ROOT,
};

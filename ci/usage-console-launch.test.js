'use strict';
const { spawnSync } = require('node:child_process');

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { PassThrough, Readable } = require('node:stream');
const launch = require('../telemetry/usage/launch');
const pin = require('../telemetry/usage/agentsview-release.v0.51.0.json');
const routes = require('../telemetry/usage/agentsview-routes.v0.51.0.json');

let checks = 0;
function check(name, fn) {
  try { fn(); checks++; console.log(`PASS ${name}`); }
  catch (err) { console.error(`FAIL ${name}: ${err.stack || err}`); process.exitCode = 1; }
}
async function checkAsync(name, fn) {
  try { await fn(); checks++; console.log(`PASS ${name}`); }
  catch (err) { console.error(`FAIL ${name}: ${err.stack || err}`); process.exitCode = 1; }
}

function fakeProcess(code, stdout = '', stderr = '') {
  const child = new EventEmitter();
  child.stdout = new PassThrough(); child.stderr = new PassThrough();
  child.exitCode = null; child.killed = false;
  child.kill = signal => {
    child.killed = true;
    setImmediate(() => { child.exitCode = signal === 'SIGKILL' ? null : 0; child.emit('exit', child.exitCode, signal); child.emit('close', child.exitCode, signal); });
    return true;
  };
  setImmediate(() => { if (stdout) child.stdout.write(stdout); if (stderr) child.stderr.write(stderr); child.stdout.end(); child.stderr.end(); child.exitCode = code; child.emit('close', code, null); });
  return child;
}

function makeTemp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'usage-launch-')); }
function deps(temp, overrides = {}) {
  const logs = [];
  const progressLogs = [];
  return {
    fs, path, home: path.join(temp, 'fake-home'), platform: 'darwin', arch: 'arm64',
    env: { PATH: path.join(temp, 'empty-path'), HARNESS_USAGE_DIR: path.join(temp, 'usage') },
    installHome: path.join(temp, 'home', 'agentsview'), now: () => Date.parse('2026-12-15T00:00:00Z'),
    sleep: async () => {}, repoRoot: path.resolve(__dirname, '..'), log: line => logs.push(line), logs,
    progress: line => progressLogs.push(line), progressLogs,
    probe: async () => null, fetch: async () => ({ status: 200, headers: {}, [Symbol.asyncIterator]: async function* () {} }),
    spawn: () => fakeProcess(0), ...overrides,
  };
}

async function main() {
  check('pin matches the paired route version and refuses mismatches', () => {
    assert.equal(launch.validateVersionPair(pin, routes), true);
    assert.throws(() => launch.validateVersionPair(pin, { ...routes, agentsviewVersion: '0.50.0' }), /does not match routes/);
  });

  check('platform map covers pinned platforms and identifies unsupported platforms', () => {
    for (const key of ['darwin-arm64', 'darwin-x64', 'linux-x64', 'linux-arm64', 'win32-x64', 'win32-arm64']) assert.ok(pin.platforms[key]);
    assert.equal(launch.platformKey('freebsd', 'x64'), 'freebsd-x64');
    assert.equal(pin.platforms[launch.platformKey('freebsd', 'x64')], undefined);
  });

  await checkAsync('checksum match extracts, installs and verifies the pinned version', async () => {
    const temp = makeTemp();
    const bytes = Buffer.from('verified archive');
    const digest = crypto.createHash('sha256').update(bytes).digest('hex');
    const seen = [];
    const d = deps(temp, {
      fetch: async () => ({ status: 200, headers: {}, [Symbol.asyncIterator]: async function* () { yield bytes; } }),
      spawn: (command, argv) => {
        seen.push([command, argv]);
        if (command === 'tar') {
          const stage = argv[argv.indexOf('-C') + 1];
          fs.writeFileSync(path.join(stage, 'agentsview'), 'fake executable');
          return fakeProcess(0);
        }
        if (command !== '/agentsview' && !fs.existsSync(command)) return fakeProcess(1);
        return fakeProcess(0, 'AgentsView v0.51.0\n');
      },
    });
    const selected = await launch.resolveBinary({ noInstall: false }, d, { ...pin, platforms: { 'darwin-arm64': { asset: 'a.tar.gz', size: bytes.length, sha256: digest, archive: 'tar.gz' } } });
    assert.equal(selected.source, 'downloaded');
    assert.equal(await launch.binaryVersion(selected.bin, d.spawn), '0.51.0');
    assert.ok(seen.some(([command]) => command === 'tar'));
    assert.equal(fs.existsSync(selected.bin), true);
    fs.rmSync(temp, { recursive: true, force: true });
  });

  await checkAsync('checksum mismatch deletes the partial archive', async () => {
    const temp = makeTemp();
    const dest = path.join(temp, 'asset');
    const bytes = Buffer.from('wrong');
    const d = deps(temp, { fetch: async () => ({ status: 200, headers: {}, [Symbol.asyncIterator]: async function* () { yield bytes; } }) });
    await assert.rejects(launch.downloadAsset('https://github.com/asset', '0'.repeat(64), bytes.length, d.fetch, dest, fs), /SHA-256 mismatch/);
    assert.equal(fs.existsSync(dest), false);
    fs.rmSync(temp, { recursive: true, force: true });
  });

  await checkAsync('HTTPS redirect to HTTP is refused', async () => {
    await assert.rejects(launch.requestHttps('https://github.com/asset', async () => ({ status: 302, headers: { location: 'http://example.test/file' }, resume() {} })), /non-HTTPS/);
  });

  await checkAsync('download size cap removes a partial file', async () => {
    const temp = makeTemp();
    const dest = path.join(temp, 'asset');
    const response = Readable.from([Buffer.from('1234'), Buffer.from('5678')]);
    await assert.rejects(launch.writeDownload(response, dest, 5, fs), /pinned.*size/);
    assert.equal(fs.existsSync(dest), false);
    fs.rmSync(temp, { recursive: true, force: true });
  });

  await checkAsync('download size cap removes the file even when the open finishes after the cap error', async () => {
    const temp = makeTemp();
    const dest = path.join(temp, 'asset');
    const { Writable } = require('node:stream');
    // A slow disk: the file appears and 'open' fires only after 30 ms, well
    // after a body that is over the cap in its first two chunks has failed.
    const slowFs = { ...fs, createWriteStream: (file) => {
      const w = new Writable({ write(_chunk, _e, done) { done(); } });
      setTimeout(() => { fs.writeFileSync(file, '', { flag: 'wx' }); w.emit('open'); }, 30);
      return w;
    } };
    const response = Readable.from([Buffer.from('1234'), Buffer.from('5678')]);
    await assert.rejects(launch.writeDownload(response, dest, 5, slowFs), /pinned.*size/);
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.equal(fs.existsSync(dest), false);
    fs.rmSync(temp, { recursive: true, force: true });
  });

  await checkAsync('pinned AgentsView assets above 50 MiB install when the exact size and digest match', async () => {
    const temp = makeTemp();
    const assetSize = pin.platforms['darwin-arm64'].size;
    assert.deepEqual(Object.fromEntries(Object.entries(pin.platforms).map(([key, value]) => [key, value.size])), {
      'darwin-arm64': 62474601, 'darwin-x64': 67388645, 'linux-x64': 71075551,
      'linux-arm64': 66271688, 'win32-x64': 69724382, 'win32-arm64': 64469167,
    });
    const chunk = Buffer.alloc(1024 * 1024, 7);
    const hash = crypto.createHash('sha256');
    for (let left = assetSize; left > 0; left -= chunk.length) hash.update(chunk.subarray(0, Math.min(left, chunk.length)));
    const calls = [];
    const d = deps(temp, {
      fetch: async () => ({ status: 200, headers: {}, [Symbol.asyncIterator]: async function* () {
        for (let left = assetSize; left > 0; left -= chunk.length) yield chunk.subarray(0, Math.min(left, chunk.length));
      } }),
      spawn: (command, argv) => {
        calls.push([command, argv]);
        if (command === 'tar') {
          const stage = argv[argv.indexOf('-C') + 1];
          fs.writeFileSync(path.join(stage, 'agentsview'), 'fake executable');
          return fakeProcess(0);
        }
        return fakeProcess(0, 'AgentsView v0.51.0\n');
      },
    });
    const sizedPin = { ...pin, platforms: { ...pin.platforms, 'darwin-arm64': { ...pin.platforms['darwin-arm64'], size: assetSize, sha256: hash.digest('hex') } } };
    const selected = await launch.resolveBinary({}, d, sizedPin);
    assert.equal(selected.source, 'downloaded');
    assert.ok(calls.some(([command]) => command === 'tar'));
    assert.ok(d.progressLogs.some(line => line.startsWith('Fetching AgentsView 0.51.0 (')));
    assert.ok(d.progressLogs.includes('Verified sha256'));
    assert.ok(d.progressLogs.some(line => line.startsWith('Installed to ')));
    assert.ok(d.progressLogs.filter(line => /^AgentsView download: \d+%$/.test(line)).length <= 11, 'progress is throttled by 10% increments');
    fs.rmSync(temp, { recursive: true, force: true });
  });

  await checkAsync('undersized asset stream is refused and its partial archive is deleted', async () => {
    const temp = makeTemp();
    const dest = path.join(temp, 'asset');
    const bytes = Buffer.from('too short');
    const digest = crypto.createHash('sha256').update(bytes).digest('hex');
    const response = { status: 200, headers: {}, [Symbol.asyncIterator]: async function* () { yield bytes; } };
    await assert.rejects(launch.downloadAsset('https://github.com/asset', digest, bytes.length + 1, async () => response, dest, fs), /size mismatch/);
    assert.equal(fs.existsSync(dest), false);
    fs.rmSync(temp, { recursive: true, force: true });
  });

  await checkAsync('wrong-version PATH binary is ignored and no-install prevents download', async () => {
    const temp = makeTemp();
    const pathDir = path.join(temp, 'bin'); fs.mkdirSync(pathDir);
    fs.writeFileSync(path.join(pathDir, 'agentsview'), 'wrong-version');
    fs.chmodSync(path.join(pathDir, 'agentsview'), 0o755);
    const spawnCalls = [];
    const d = deps(temp, { env: { PATH: pathDir }, spawn: (command, argv) => { spawnCalls.push([command, argv]); return fakeProcess(0, command === path.join(pathDir, 'agentsview') ? 'AgentsView v9.9.9\n' : ''); } });
    const result = await launch.resolveBinary({ noInstall: true }, d, pin);
    assert.equal(result.bin, null);
    assert.equal(result.source, 'unavailable');
    assert.ok(d.logs.some(line => line.includes('Ignoring PATH AgentsView v9.9.9')));
    assert.ok(d.logs.some(line => line.includes('--no-install skips download')));
    assert.equal(spawnCalls.length, 1, 'only the existing PATH candidate is version-checked before no-install fallback');
    fs.rmSync(temp, { recursive: true, force: true });
  });

  await checkAsync('installed version-check failure removes the unverified install and falls back', async () => {
    const temp = makeTemp();
    const installDir = path.join(temp, 'home', 'agentsview', pin.version);
    fs.mkdirSync(installDir, { recursive: true });
    fs.writeFileSync(path.join(installDir, 'agentsview'), 'bad binary');
    const d = deps(temp, { spawn: () => fakeProcess(0, 'AgentsView v9.9.9\n') });
    const result = await launch.resolveBinary({ noInstall: true }, d, pin);
    assert.equal(result.source, 'unavailable');
    assert.equal(fs.existsSync(installDir), false);
    assert.ok(d.logs.some(line => line.includes('v9.9.9') && line.includes(`required v${pin.version}`)));
    assert.ok(d.logs.some(line => line.includes('Manual steps')));
    fs.rmSync(temp, { recursive: true, force: true });
  });

  await checkAsync('unsupported platform prints manual steps and continues without AgentsView', async () => {
    const temp = makeTemp();
    const d = deps(temp, { platform: 'freebsd', arch: 'x64' });
    const result = await launch.resolveBinary({ noInstall: false }, d, pin);
    assert.equal(result.bin, null);
    assert.equal(result.source, 'unavailable');
    assert.ok(d.logs.some(line => line.includes('manual steps')));
    fs.rmSync(temp, { recursive: true, force: true });
  });

  await checkAsync('missing and stale summaries run collect then aggregate through process.execPath; fresh and no-refresh summaries do not', async () => {
    const temp = makeTemp();
    const calls = [];
    const d = deps(temp, { spawn: (command, argv) => { calls.push([command, argv]); return fakeProcess(0); } });
    const missing = await launch.refreshSummary({}, d);
    assert.equal(missing.age, 'missing');
    assert.deepEqual(calls.map(c => c[1][0].split(path.sep).pop()), ['collect.js', 'aggregate.js']);
    assert.ok(calls.every(c => c[0] === process.execPath));
    calls.length = 0;
    fs.mkdirSync(d.env.HARNESS_USAGE_DIR, { recursive: true });
    fs.writeFileSync(missing.file, '{}');
    const fresh = await launch.refreshSummary({}, d);
    assert.equal(fresh.refreshed, false);
    assert.equal(calls.length, 0);
    fs.utimesSync(missing.file, new Date(d.now() - 37 * 3600000), new Date(d.now() - 37 * 3600000));
    await launch.refreshSummary({}, d);
    assert.deepEqual(calls.map(c => c[1][0].split(path.sep).pop()), ['collect.js', 'aggregate.js']);
    calls.length = 0;
    await launch.refreshSummary({ noRefresh: true }, d);
    assert.equal(calls.length, 0);
    fs.rmSync(temp, { recursive: true, force: true });
  });

  await checkAsync('collect failure is reported while aggregate still runs', async () => {
    const temp = makeTemp();
    const calls = [];
    const d = deps(temp, { spawn: (command, argv) => { calls.push(argv[0]); return fakeProcess(argv[0].endsWith('collect.js') ? 1 : 0, '', 'collector unavailable'); } });
    await launch.refreshSummary({}, d);
    assert.deepEqual(calls.map(file => file.split(path.sep).pop()), ['collect.js', 'aggregate.js']);
    assert.ok(d.logs.some(line => line.includes('collect.js failed (exit 1)')));
    fs.rmSync(temp, { recursive: true, force: true });
  });

  await checkAsync('fetch failure reports manual steps and starts a console-only server', async () => {
    const temp = makeTemp();
    let consoleStarted = 0;
    let consoleClosed = 0;
    const fakeConsole = {
      parseArgs: args => args,
      resolveConfig: args => args,
      createConsoleServer: () => {
        consoleStarted++;
        const server = new EventEmitter();
        server.listen = (_port, _host, ready) => { server.listening = true; setImmediate(ready); };
        server.address = () => ({ port: 7432 });
        server.close = done => { server.listening = false; consoleClosed++; done(); };
        return server;
      },
    };
    let probes = 0;
    const d = deps(temp, { fetch: async () => { throw new Error('offline fetch failure'); }, probe: async () => { probes++; return { status: 200, version: pin.version }; }, consoleModule: fakeConsole });
    const running = await launch.launch({ agentsview: true, noRefresh: true, noInstall: false, agentsviewPort: 8080, port: 0 }, d);
    assert.equal(consoleStarted, 1);
    assert.equal(probes, 0, 'failed installation stays disconnected instead of reusing a server');
    assert.equal(running.agentsview.state, 'unavailable');
    assert.ok(d.logs.some(line => line.includes('offline fetch failure') && line.includes('Manual steps')));
    assert.ok(d.logs.some(line => line.startsWith('AgentsView: unavailable')));
    assert.equal(d.logs.filter(line => line.startsWith('Console:')).length, 1);
    assert.equal(d.logs.filter(line => line.startsWith('Summary:')).length, 1);
    await running.stop();
    assert.equal(consoleClosed, 1);
    fs.rmSync(temp, { recursive: true, force: true });
  });

  await checkAsync('matching AgentsView server is reused, foreign service yields console-only', async () => {
    const temp = makeTemp();
    let spawned = 0;
    const d = deps(temp, { probe: async () => ({ status: 200, version: '0.51.0' }), spawn: () => { spawned++; return fakeProcess(0); } });
    const reused = await launch.startAgentsView('/agentsview', 8080, pin, d);
    assert.equal(reused.source, 'reused'); assert.equal(reused.child, null); assert.equal(spawned, 0);
    d.probe = async () => ({ status: 200, version: 'other' });
    const foreign = await launch.startAgentsView('/agentsview', 8080, pin, d);
    assert.equal(foreign.state, 'unavailable'); assert.equal(spawned, 0);
    fs.rmSync(temp, { recursive: true, force: true });
  });

  await checkAsync('slow first AgentsView start remains linked while indexing, while an exited child falls back to console-only', async () => {
    async function runCase(exitBeforeDeadline) {
      const temp = makeTemp();
      let clock = 0;
      let consoleArgs;
      let serveChild;
      let exited = false;
      const fakeConsole = {
        parseArgs: args => args,
        resolveConfig: args => args,
        createConsoleServer: config => {
          consoleArgs = config;
          const server = new EventEmitter();
          server.listen = (_port, _host, ready) => { server.listening = true; setImmediate(ready); };
          server.address = () => ({ port: 7432 });
          server.close = done => { server.listening = false; done(); };
          return server;
        },
      };
      const d = deps(temp, {
        now: () => clock,
        sleep: async ms => {
          clock += ms;
          if (exitBeforeDeadline && !exited) {
            exited = true;
            serveChild.exitCode = 1;
            serveChild.emit('exit', 1, null);
          }
        },
        probe: async () => null,
        consoleModule: fakeConsole,
        spawn: (command, argv) => {
          if (command === '/agentsview' && argv[0] === '--version') return fakeProcess(0, 'AgentsView v0.51.0\n');
          if (command === '/agentsview' && argv[0] === 'serve') {
            serveChild = new EventEmitter();
            serveChild.exitCode = null;
            serveChild.killed = false;
            serveChild.kill = signal => {
              serveChild.killed = true;
              serveChild.exitCode = 0;
              setImmediate(() => serveChild.emit('exit', 0, signal));
              return true;
            };
            return serveChild;
          }
          return fakeProcess(0);
        },
      });
      const running = await launch.launch({ agentsview: true, noRefresh: true, noInstall: true, agentsviewBin: '/agentsview', agentsviewPort: 8080, port: 0 }, d);
      const result = { running, consoleArgs, serveChild, logs: d.logs, temp, clock };
      return result;
    }

    const starting = await runCase(false);
    assert.equal(starting.running.agentsview.state, 'starting');
    assert.equal(starting.clock, 60000, 'readiness wait uses the 60-second deadline');
    assert.deepEqual(starting.consoleArgs.slice(starting.consoleArgs.indexOf('--agentsview')), [
      '--agentsview', 'http://127.0.0.1:8080', '--agentsview-routes', path.join(__dirname, '../telemetry/usage/agentsview-routes.v0.51.0.json'),
    ]);
    assert.ok(starting.logs.some(line => line === 'AgentsView is still starting (first run indexes your sessions); the console will connect when it answers.'));
    assert.ok(starting.logs.some(line => line.startsWith('AgentsView: starting')));
    assert.equal(starting.serveChild.killed, false, 'readiness timeout does not kill the live child');
    await starting.running.stop();
    assert.equal(starting.serveChild.killed, true, 'normal shutdown still stops the child');
    fs.rmSync(starting.temp, { recursive: true, force: true });

    const exited = await runCase(true);
    assert.equal(exited.running.agentsview.state, 'unavailable');
    assert.ok(exited.clock < 60000, 'an exited child does not consume the full readiness window');
    assert.equal(exited.consoleArgs.includes('--agentsview'), false, 'an exited child remains console-only');
    assert.equal(exited.logs.some(line => line.startsWith('AgentsView: unavailable')), true);
    await exited.running.stop();
    fs.rmSync(exited.temp, { recursive: true, force: true });
  });

  await checkAsync('new AgentsView child uses loopback-only serve argv and readiness polling', async () => {
    const temp = makeTemp();
    let probes = 0;
    let command;
    let argv;
    const child = new EventEmitter(); child.exitCode = null; child.killed = false;
    const d = deps(temp, {
      probe: async () => (++probes === 1 ? null : { status: 200, version: '0.51.0' }),
      spawn: (cmd, args, options) => { command = cmd; argv = args; assert.equal(options.detached, false); return child; },
    });
    const result = await launch.startAgentsView('/agentsview', 8080, pin, d);
    assert.equal(result.state, 'ready');
    assert.equal(command, '/agentsview');
    assert.deepEqual(argv, ['serve', '--host', '127.0.0.1', '--port', '8080', '--no-browser', '--no-update-check']);
    assert.equal(probes, 2);
    fs.rmSync(temp, { recursive: true, force: true });
  });


  check('AgentsView is opt-in: default is console-only; --agentsview, --agentsview-bin and --agentsview-port opt in', () => {
    assert.equal(launch.parseArgs([]).agentsview, false);
    assert.equal(launch.parseArgs(['--open']).agentsview, false);
    assert.equal(launch.parseArgs(['--no-install']).agentsview, false);
    assert.equal(launch.parseArgs(['--agentsview']).agentsview, true);
    assert.equal(launch.parseArgs(['--agentsview-bin', '/x/agentsview']).agentsview, true);
    assert.equal(launch.parseArgs(['--agentsview-port', '9000']).agentsview, true);
    const pkg = require('../package.json');
    assert.equal(pkg.scripts['usage:console'], 'node telemetry/usage/launch.js');
    assert.equal(pkg.scripts['usage:browser'], 'node telemetry/usage/launch.js --open --agentsview');
  });

  await checkAsync('console-only launch never probes, downloads or starts AgentsView', async () => {
    const temp = makeTemp();
    let consoleArgs;
    const touched = [];
    const fakeConsole = {
      parseArgs: args => args,
      resolveConfig: args => args,
      createConsoleServer: config => {
        consoleArgs = config;
        const server = new EventEmitter();
        server.listen = (_port, _host, ready) => { server.listening = true; setImmediate(ready); };
        server.address = () => ({ port: 7432 });
        server.close = done => { server.listening = false; done(); };
        return server;
      },
    };
    const d = deps(temp, {
      consoleModule: fakeConsole,
      probe: async () => { touched.push('probe'); return { status: 200, version: pin.version }; },
      fetch: async () => { touched.push('fetch'); throw new Error('must not download'); },
      spawn: (command) => { touched.push(`spawn ${command}`); return fakeProcess(0); },
    });
    const running = await launch.launch({ ...launch.parseArgs(['--no-refresh']), port: 0 }, d);
    assert.deepEqual(touched, []);
    assert.equal(running.agentsview.state, 'off');
    assert.equal(consoleArgs.includes('--agentsview'), false);
    assert.equal(fs.existsSync(d.installHome), false, 'no install directory is created');
    assert.ok(d.logs.some(line => line.startsWith('AgentsView: off') && line.includes('--agentsview')));
    await running.stop();
    fs.rmSync(temp, { recursive: true, force: true });
  });

  await checkAsync('a real spawn ENOENT after resolution returns console-only instead of crashing', async () => {
    const temp = makeTemp();
    const missing = path.join(temp, 'gone', 'agentsview');
    const d = deps(temp, { spawn: require('node:child_process').spawn, probe: async () => null, sleep: ms => new Promise(resolve => setTimeout(resolve, Math.min(ms, 20))) });
    const result = await launch.startAgentsView(missing, 8080, pin, d);
    assert.equal(result.state, 'unavailable');
    assert.equal(result.child, null);
    assert.equal(result.url, null);
    assert.ok(d.logs.some(line => line.startsWith('AgentsView could not be started:') && /ENOENT/.test(line) && line.includes('Disconnected')));
    fs.rmSync(temp, { recursive: true, force: true });
  });

  await checkAsync('a synchronous spawn throw (e.g. EACCES) also returns console-only', async () => {
    const temp = makeTemp();
    const d = deps(temp, { spawn: () => { const err = new Error('spawn EACCES'); err.code = 'EACCES'; throw err; } });
    const result = await launch.startAgentsView('/agentsview', 8080, pin, d);
    assert.equal(result.state, 'unavailable');
    assert.equal(result.child, null);
    assert.ok(d.logs.some(line => line.includes('EACCES') && line.includes('Disconnected')));
    fs.rmSync(temp, { recursive: true, force: true });
  });

  await checkAsync('spawn error after a successful version check: launcher serves /usage, /agentsview explains, shutdown is clean', async () => {
    const temp = makeTemp();
    const http = require('node:http');
    const get = (port, p) => new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: p }, res => { let body = ''; res.setEncoding('utf8'); res.on('data', c => { body += c; }); res.on('end', () => resolve({ status: res.statusCode, body })); }).on('error', reject);
    });
    let serveChild;
    const unhandled = [];
    const onUnhandled = err => unhandled.push(err);
    process.on('uncaughtException', onUnhandled);
    const d = deps(temp, {
      consoleModule: require('../telemetry/usage/console'),
      probe: async () => null,
      sleep: ms => new Promise(resolve => setTimeout(resolve, Math.min(ms, 20))),
      spawn: (command, argv) => {
        if (argv[0] === '--version') return fakeProcess(0, 'AgentsView v0.51.0\n');
        serveChild = new EventEmitter();
        serveChild.exitCode = null; serveChild.killed = false; serveChild.pid = undefined;
        serveChild.kill = () => { throw new Error('a child that never spawned must not be signalled'); };
        setImmediate(() => { const err = new Error('spawn /agentsview ENOENT'); err.code = 'ENOENT'; serveChild.emit('error', err); });
        return serveChild;
      },
    });
    let running;
    try {
      running = await launch.launch({ agentsview: true, noRefresh: true, noInstall: true, agentsviewBin: '/agentsview', agentsviewPort: 8080, port: 0, timezone: 'UTC' }, d);
      assert.equal(running.agentsview.state, 'unavailable');
      assert.equal(running.agentsview.child, null);
      const port = running.server.address().port;
      // portability-lint: allow HTTP paths, not file names
      const usage = await get(port, '/usage?window=7d');
      assert.equal(usage.status, 200);
      // portability-lint: allow HTTP paths, not file names
      const av = await get(port, '/agentsview?window=7d');
      assert.equal(av.status, 200);
      assert.match(av.body, /not configured/);
      assert.ok(d.logs.some(line => line.startsWith('AgentsView: unavailable')));
      await running.stop();
      assert.equal(running.server.listening, false);
      assert.deepEqual(unhandled, []);
    } finally {
      process.off('uncaughtException', onUnhandled);
      if (running && running.server.listening) running.server.close();
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  await checkAsync('writeDownload leaves an existing destination alone and rejects EEXIST even before the first chunk', async () => {
    const temp = makeTemp();
    const dest = path.join(temp, 'existing.tar.gz');
    fs.writeFileSync(dest, 'keep me');
    const delayed = { [Symbol.asyncIterator]: async function* () { await new Promise(r => setTimeout(r, 100)); yield Buffer.from('abc'); } };
    await assert.rejects(launch.writeDownload(delayed, dest, 3, fs), err => err.code === 'EEXIST');
    assert.equal(fs.readFileSync(dest, 'utf8'), 'keep me', 'an existing file is not deleted');
    fs.rmSync(temp, { recursive: true, force: true });
  });

  await checkAsync('writeDownload rejects a write failure in the middle of the download and removes its own partial file', async () => {
    const temp = makeTemp();
    const dest = path.join(temp, 'partial.tar.gz');
    const { Writable } = require('node:stream');
    let writes = 0;
    const failingFs = { ...fs, createWriteStream: (file, options) => {
      const real = fs.createWriteStream(file, options);
      const w = new Writable({ write(chunk, _e, done) { if (++writes === 2) return done(Object.assign(new Error('disk full'), { code: 'ENOSPC' })); real.write(chunk, done); }, final(done) { real.end(done); }, destroy(err, done) { real.destroy(); done(err); } });
      real.once('open', () => w.emit('open'));
      return w;
    } };
    const body = { [Symbol.asyncIterator]: async function* () { yield Buffer.from('ab'); await new Promise(r => setTimeout(r, 20)); yield Buffer.from('cd'); } };
    await assert.rejects(launch.writeDownload(body, dest, 4, failingFs), err => err.code === 'ENOSPC');
    await new Promise(r => setTimeout(r, 20));
    assert.equal(fs.existsSync(dest), false, 'the partial file this call created is removed');
    fs.rmSync(temp, { recursive: true, force: true });
  });

  await checkAsync('a destination open error during download keeps the launcher up: /usage works, /agentsview explains, no AgentsView started', async () => {
    const temp = makeTemp();
    const http = require('node:http');
    const get = (port, p) => new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: p }, res => { let body = ''; res.setEncoding('utf8'); res.on('data', c => { body += c; }); res.on('end', () => resolve({ status: res.statusCode, body })); }).on('error', reject);
    });
    const unhandled = [];
    const onUnhandled = err => unhandled.push(err);
    process.on('uncaughtException', onUnhandled);
    process.on('unhandledRejection', onUnhandled);
    const spawned = [];
    // The open fails asynchronously (no such directory), while the response body is still delayed.
    const openFails = { ...fs, createWriteStream: (_file, options) => fs.createWriteStream(path.join(temp, 'no-such-dir', 'x'), options) };
    const d = deps(temp, {
      fs: openFails,
      consoleModule: require('../telemetry/usage/console'),
      fetch: async () => ({ status: 200, headers: {}, [Symbol.asyncIterator]: async function* () { await new Promise(r => setTimeout(r, 100)); yield Buffer.from('late'); } }),
      spawn: (command, argv) => { spawned.push([command, argv && argv[0]]); return fakeProcess(0); },
    });
    let running;
    try {
      running = await launch.launch({ ...launch.parseArgs(['--agentsview', '--no-refresh']), port: 0, timezone: 'UTC' }, d);
      assert.equal(running.agentsview.state, 'unavailable');
      assert.equal(running.agentsview.child, null);
      assert.ok(d.logs.some(line => line.startsWith('AgentsView unavailable:') && /ENOENT/.test(line)));
      assert.equal(spawned.filter(([, verb]) => verb === 'serve').length, 0, 'no AgentsView child is started');
      const port = running.server.address().port;
      // portability-lint: allow HTTP paths, not file names
      assert.equal((await get(port, '/usage?window=7d')).status, 200);
      // portability-lint: allow HTTP paths, not file names
      const av = await get(port, '/agentsview?window=7d');
      assert.equal(av.status, 200);
      assert.match(av.body, /not configured/);
      await running.stop();
      await new Promise(r => setTimeout(r, 150));
      assert.deepEqual(unhandled, []);
    } finally {
      process.off('uncaughtException', onUnhandled);
      process.off('unhandledRejection', onUnhandled);
      if (running && running.server.listening) running.server.close();
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  // The witness runs in its own process with an outside time limit: an
  // unhandled stream error there kills the launcher, which an in-process
  // listener could hide.
  const boundedLaunch = (temp, fetchBody) => {
    const script = path.join(temp, 'witness.js');
    fs.writeFileSync(script, `
      'use strict';
      const fs = require('node:fs');
      const path = require('node:path');
      const http = require('node:http');
      const { PassThrough } = require('node:stream');
      const { EventEmitter } = require('node:events');
      const launch = require(${JSON.stringify(require.resolve('../telemetry/usage/launch'))});
      const temp = ${JSON.stringify(temp)};
      const logs = [];
      // A slow disk: the real open finishes 50 ms late.
      const slowFs = { ...fs, createWriteStream: (file, opts) => fs.createWriteStream(file, { ...opts, fs: { ...fs,
        open: (p, flags, mode, cb) => setTimeout(() => fs.open(p, flags, mode, cb), 50) } }) };
      const fakeChild = () => { const c = new EventEmitter(); c.stdout = new PassThrough(); c.stderr = new PassThrough(); c.kill = () => true;
        setImmediate(() => { c.stdout.end(); c.stderr.end(); c.emit('close', 0, null); }); return c; };
      const spawned = [];
      const fetch = async () => { const response = new PassThrough(); response.statusCode = 200; response.headers = {}; (${fetchBody})(response); return response; };
      const get = (port, p) => new Promise((resolve, reject) => {
        http.get({ host: '127.0.0.1', port, path: p }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); }).on('error', reject);
      });
      const files = dir => fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).filter(f => fs.statSync(path.join(dir, f)).isFile()) : [];
      (async () => {
        const installHome = path.join(temp, 'home', 'agentsview');
        const running = await launch.launch({ ...launch.parseArgs(['--agentsview', '--no-refresh']), port: 0, timezone: 'UTC' }, {
          fs: slowFs, path, home: path.join(temp, 'fake-home'), platform: 'darwin', arch: 'arm64',
          env: { PATH: path.join(temp, 'empty-path'), HARNESS_USAGE_DIR: path.join(temp, 'usage') },
          installHome, now: () => Date.parse('2026-12-15T00:00:00Z'), sleep: async () => {},
          repoRoot: ${JSON.stringify(path.resolve(__dirname, '..'))}, log: line => logs.push(line), progress: () => {},
          probe: async () => null, fetch, consoleModule: require(${JSON.stringify(require.resolve('../telemetry/usage/console'))}),
          spawn: (command, argv) => { spawned.push(argv && argv[0]); return fakeChild(); },
        });
        // portability-lint: allow HTTP paths, not file names
        const usage = await get(running.server.address().port, '/usage?window=7d');
        await running.stop();
        await new Promise(r => setTimeout(r, 120));
        process.stdout.write(JSON.stringify({ state: running.agentsview.state, usage, serve: spawned.filter(v => v === 'serve').length,
          reason: logs.find(l => l.startsWith('AgentsView unavailable:')) || '', left: files(installHome) }));
      })().catch(err => { process.stderr.write(String(err && err.stack || err)); process.exit(3); });
    `);
    return spawnSync(process.execPath, [script], { encoding: 'utf8', timeout: 20000 });
  };

  await checkAsync('a response reset while the destination open is pending keeps the launcher up and leaves no partial file', async () => {
    const temp = makeTemp();
    try {
      const run = boundedLaunch(temp, "r => setTimeout(() => r.destroy(Object.assign(new Error('remote abort'), { code: 'ECONNRESET' })), 5)");
      assert.equal(run.status, 0, `witness exited ${run.status} ${run.signal || ''}: ${run.stderr}`);
      const result = JSON.parse(run.stdout);
      assert.equal(result.state, 'unavailable');
      assert.equal(result.usage, 200);
      assert.equal(result.serve, 0);
      assert.match(result.reason, /ECONNRESET|remote abort/);
      assert.deepEqual(result.left, []);
    } finally { fs.rmSync(temp, { recursive: true, force: true }); }
  });

  await checkAsync('a response reset in the middle of the download, after the open, keeps the launcher up and removes the partial file', async () => {
    const temp = makeTemp();
    try {
      const run = boundedLaunch(temp, "r => setTimeout(() => { r.write(Buffer.from('part')); setTimeout(() => r.destroy(Object.assign(new Error('remote abort'), { code: 'ECONNRESET' })), 30); }, 100)");
      assert.equal(run.status, 0, `witness exited ${run.status} ${run.signal || ''}: ${run.stderr}`);
      const result = JSON.parse(run.stdout);
      assert.equal(result.state, 'unavailable');
      assert.equal(result.usage, 200);
      assert.match(result.reason, /ECONNRESET|remote abort/);
      assert.deepEqual(result.left, []);
    } finally { fs.rmSync(temp, { recursive: true, force: true }); }
  });

  await checkAsync('--open uses the platform command and URL as argv without a shell', async () => {
    for (const [platform, command, argv] of [
      ['darwin', 'open', ['http://127.0.0.1:7431/usage?window=7d']],
      ['linux', 'xdg-open', ['http://127.0.0.1:7431/usage?window=7d']],
      ['win32', 'cmd', ['/c', 'start', '', 'http://127.0.0.1:7431/usage?window=7d']],
    ]) {
      let actual;
      const d = deps('/tmp', { platform, spawn: (cmd, args, options) => { actual = { cmd, args, options }; const child = new EventEmitter(); child.unref = () => {}; setImmediate(() => child.emit('spawn')); return child; } });
      assert.equal(await launch.openBrowser(argv.at(-1), d), true);
      assert.deepEqual(actual, { cmd: command, args: argv, options: { detached: true, stdio: 'ignore', windowsHide: true } });
    }
  });

  await checkAsync('shutdown sends termination only to the child it started', async () => {
    const temp = makeTemp();
    const child = new EventEmitter(); child.exitCode = null; child.killed = false;
    const signals = [];
    child.kill = signal => { signals.push(signal); child.killed = true; setImmediate(() => { child.exitCode = 0; child.emit('exit', 0, signal); }); };
    const d = deps(temp, { sleep: ms => new Promise(resolve => setTimeout(resolve, Math.min(ms, 20))) });
    await launch.stopChild(null, d);
    await launch.stopChild(child, d);
    assert.deepEqual(signals, ['SIGTERM']);
    fs.rmSync(temp, { recursive: true, force: true });
  });

  if (process.exitCode) process.exit(1);
  console.log(`\n${checks} usage console launch checks passed`);
}

main().catch(err => { console.error(err.stack || err); process.exit(1); });

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const repoRoot = path.resolve(__dirname, '..');
const entrySource = path.join(repoRoot, 'opencode-plugin', 'index.mjs');
const resolverSource = path.join(repoRoot, 'scripts', 'lib', 'skill-root.js');
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-662-opencode-'));
const driverFile = path.join(tempRoot, 'probe.mjs');

const driverSource = String.raw`
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const warnings = [];
console.warn = (...parts) => warnings.push(parts.join(' '));
const eventQueue = [];
let promptHook;
let contextHook;
let afterHook;
let wake;
const ctx = {
  location: { directory: process.env.PROBE_WORKSPACE },
  tool: { hook: async (name, callback) => {
    if (name === 'execute.after') afterHook = callback;
    return { dispose: async () => {} };
  } },
  session: {
    get: async ({ sessionID }) => ({ id: sessionID, location: { directory: process.env.PROBE_WORKSPACE } }),
    prompt: async () => ({}),
    hook: async (name, callback) => {
      if (name === 'prompt') promptHook = callback;
      if (name === 'context') contextHook = callback;
      return { dispose: async () => {} };
    },
  },
  event: { subscribe: ({ signal }) => ({
    async *[Symbol.asyncIterator]() {
      while (!signal.aborted) {
        if (eventQueue.length) { yield eventQueue.shift(); continue; }
        await new Promise(resolve => {
          const timer = setTimeout(resolve, 5);
          wake = () => { clearTimeout(timer); resolve(); };
        });
      }
    },
  }) },
};

const moduleUrl = pathToFileURL(process.env.PROBE_ENTRY).href;
const definition = (await import(moduleUrl)).default;
const dispose = await definition.setup(ctx);
await promptHook({ sessionID: 'probe-session', messageID: 'probe-message', prompt: { text: 'artifact probe' } });
const system = [];
await contextHook({ sessionID: 'probe-session', kind: 'primary', system });

if (process.env.PROBE_STOP_GATE === 'yes') {
  await afterHook({ sessionID: 'probe-session', tool: 'edit', id: 'edit-1', input: { filePath: 'fixture.js' } });
  eventQueue.push({
    type: 'session.execution.succeeded',
    durable: { seq: 1 },
    data: { sessionID: 'probe-session' },
  });
  if (wake) wake();
  if (process.env.PROBE_EXPECT_STOP_GATE === 'yes') {
    const deadline = Date.now() + 5000;
    while (!fs.existsSync(process.env.STOP_GATE_MARKER) && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  } else {
    await new Promise(resolve => setTimeout(resolve, 250));
  }
}

await dispose();
process.stdout.write(JSON.stringify({
  routerText: system.map(item => item.text || '').join('\n'),
  warnings,
  stopGateLoaded: fs.existsSync(process.env.STOP_GATE_MARKER),
}) + '\n');
`;

fs.writeFileSync(driverFile, driverSource);

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
}

function writeText(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, value);
}

function writeRuntime(root, { kind, routerText = 'router-ok', omitRouter = false }) {
  const skillScripts = kind === 'source'
    ? path.join(root, 'skills', 'workflow', 'harness-everything', 'scripts')
    : path.join(root, 'skills', 'harness-everything', 'scripts');
  const hooks = path.join(root, 'hooks', 'scripts');
  fs.mkdirSync(path.dirname(path.join(root, 'scripts', 'lib', 'skill-root.js')), { recursive: true });
  fs.copyFileSync(resolverSource, path.join(root, 'scripts', 'lib', 'skill-root.js'));

  if (!omitRouter) {
    writeText(path.join(skillScripts, 'kernel-router.js'), `process.stdout.write(${JSON.stringify(routerText)});\n`);
  }
  writeText(path.join(hooks, 'workflow-stop-gate.js'),
    `require('node:fs').writeFileSync(process.env.STOP_GATE_MARKER, 'loaded'); module.exports = { decide() {} };\n`);
  writeText(path.join(hooks, 'lib', 'observations.js'),
    `module.exports = { enabled: () => false, handle() {} };\n`);
  writeText(path.join(hooks, 'lib', 'ledger-match.js'),
    `module.exports = { matchLedgerLessons() { return null; }, releaseLedgerMatch() { return false; } };\n`);
  writeText(path.join(hooks, 'lib', 'harness-state.js'),
    `module.exports = { resolveWorkspaceIdentity() { return null; }, getSessionDir() { return ''; } };\n`);
  writeText(path.join(hooks, 'lib', 'local-errors.js'),
    `module.exports = { appendOccurrence() {} };\n`);
  writeText(path.join(hooks, 'lib', 'local-error-source.js'),
    `module.exports = { createProvisionalSource() { return null; } };\n`);
}

function writeArtifactMarkers(root, kind, { mixed = false } = {}) {
  if (kind === 'source') {
    writeJson(path.join(root, 'package.json'), { name: 'harness-everything', version: '0.0.0' });
    writeJson(path.join(root, '.claude-plugin', 'plugin.json'), { name: 'harness-everything' });
  } else {
    writeJson(path.join(root, 'plugin.json'), { name: 'harness-everything' });
    if (mixed) writeJson(path.join(root, '.codex-plugin', 'plugin.json'), { name: 'unrelated-package' });
  }
}

function sourceFixture(name, routerText) {
  const root = path.join(tempRoot, name);
  writeArtifactMarkers(root, 'source');
  writeRuntime(root, { kind: 'source', routerText });
  const pluginDirectory = path.join(root, 'opencode-plugin');
  fs.mkdirSync(pluginDirectory, { recursive: true });
  fs.copyFileSync(entrySource, path.join(pluginDirectory, 'index.mjs'));
  return { root, pluginFile: path.join(pluginDirectory, 'index.mjs') };
}

function flatFixture(name, { routerText = 'router-flat', omitRouter = false, mixed = false, parentDecoy = true } = {}) {
  const parent = path.join(tempRoot, name);
  if (parentDecoy) sourceFixture(`${name}-ancestor-decoy`, 'router-decoy');
  const actualParent = parentDecoy ? path.join(tempRoot, `${name}-ancestor-decoy`) : parent;
  const pluginsDirectory = path.join(actualParent, 'plugins');
  const artifactRoot = path.join(actualParent, 'harness-everything');
  writeArtifactMarkers(artifactRoot, 'flat', { mixed });
  writeRuntime(artifactRoot, { kind: 'flat', routerText, omitRouter });
  fs.mkdirSync(pluginsDirectory, { recursive: true });
  const pluginFile = path.join(pluginsDirectory, 'harness-enforcement.js');
  fs.copyFileSync(entrySource, pluginFile);
  return { parent: actualParent, artifactRoot, pluginFile };
}

function runProbe(label, fixture, { stopGate = false, expectStopGate = false, cwd } = {}) {
  const workspace = path.join(tempRoot, `${label}-workspace`);
  const home = path.join(tempRoot, `${label}-home`);
  fs.mkdirSync(workspace, { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  const marker = path.join(tempRoot, `${label}-stop-gate-loaded`);
  const result = spawnSync(process.execPath, [driverFile], {
    cwd: cwd || workspace,
    encoding: 'utf8',
    timeout: 20000,
    env: {
      PATH: process.env.PATH,
      HOME: home,
      USERPROFILE: home,
      HARNESS_STATE_HOME: path.join(home, 'harness-state'),
      PROBE_ENTRY: fixture.pluginFile,
      PROBE_WORKSPACE: workspace,
      PROBE_STOP_GATE: stopGate ? 'yes' : 'no',
      PROBE_EXPECT_STOP_GATE: expectStopGate ? 'yes' : 'no',
      STOP_GATE_MARKER: marker,
    },
  });
  assert.equal(result.status, 0, `${label} probe exit=${result.status}\n${result.stderr}\n${result.stdout}`);
  const output = result.stdout.trim().split('\n').at(-1);
  return JSON.parse(output);
}

try {
  const source = sourceFixture('source-checkout', 'router-source');
  const sourceResult = runProbe('source-checkout', source, { stopGate: true, expectStopGate: true });
  assert.match(sourceResult.routerText, /router-source/, 'source checkout must retain current router behavior');
  assert.equal(sourceResult.stopGateLoaded, true, 'source Stop gate must come from the validated source artifact');

  const flat = flatFixture('flat-bundle', { routerText: 'router-flat' });
  const flatResult = runProbe('flat-bundle', flat);
  assert.match(flatResult.routerText, /router-flat/, 'flat bundle must route through skills/harness-everything');
  assert.doesNotMatch(flatResult.routerText, /router-decoy/, 'flat resolution must not borrow a valid ancestor checkout');

  const missing = flatFixture('missing-router', { omitRouter: true });
  const missingResult = runProbe('missing-router', missing, { stopGate: true, cwd: missing.parent });
  assert.equal(missingResult.routerText, '', 'incomplete local flat bundle must not resolve an ancestor router');
  assert.equal(missingResult.stopGateLoaded, false, 'Stop gate must not load from an unvalidated parent');
  assert.match(missingResult.warnings.join('\n'), /runtime-(?:missing|invalid|incomplete)/,
    'unavailable runtime should expose a reason');

  const mixed = flatFixture('mixed-markers', { mixed: true });
  const mixedResult = runProbe('mixed-markers', mixed, { stopGate: true, cwd: mixed.parent });
  assert.equal(mixedResult.routerText, '', 'mixed marker artifact must be rejected instead of borrowing its ancestor');
  assert.equal(mixedResult.stopGateLoaded, false, 'mixed artifact must not load the ancestor Stop gate');
  assert.match(mixedResult.warnings.join('\n'), /runtime-(?:missing|invalid|incomplete)/,
    'invalid marker set should expose a reason');

  if (process.platform !== 'win32') {
    const linked = flatFixture('linked-runtime');
    const routerFile = path.join(linked.artifactRoot, 'skills', 'harness-everything', 'scripts', 'kernel-router.js');
    const outsideRouter = path.join(tempRoot, 'outside-linked-router.js');
    writeText(outsideRouter, `process.stdout.write('router-outside');\n`);
    fs.unlinkSync(routerFile);
    fs.symlinkSync(outsideRouter, routerFile);
    const linkedResult = runProbe('linked-runtime', linked);
    assert.equal(linkedResult.routerText, '', 'runtime modules linked outside the artifact must be rejected');
    assert.match(linkedResult.warnings.join('\n'), /runtime-invalid-router-boundary/,
      'cross-root router link should expose a boundary reason');
  }

  console.log('662a OpenCode artifact-root mechanism: PASS');
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}

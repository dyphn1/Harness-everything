// Refs #662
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
import { syncBuiltinESMExports } from 'node:module';
import { pathToFileURL } from 'node:url';

const warnings = [];
const diagnostics = [];
console.warn = (...parts) => warnings.push(parts.join(' '));
console.info = (...parts) => diagnostics.push(parts.join(' '));
let artifactDirectoryReads = 0;
let outsideDirectoryReads = 0;
const originalReaddirSync = fs.readdirSync;
fs.readdirSync = function (directory, ...args) {
  const value = String(directory).replace(/\\/g, '/');
  const artifactRoot = fs.realpathSync(process.env.PROBE_ARTIFACT_ROOT).replace(/\\/g, '/');
  let outsideRoot = process.env.PROBE_OUTSIDE_DIR.replace(/\\/g, '/');
  try { if (outsideRoot) outsideRoot = fs.realpathSync(process.env.PROBE_OUTSIDE_DIR).replace(/\\/g, '/'); } catch {}
  let canonicalValue = value;
  try { canonicalValue = fs.realpathSync(directory).replace(/\\/g, '/'); } catch {}
  if (canonicalValue.startsWith(artifactRoot + '/')) artifactDirectoryReads += 1;
  if (outsideRoot && (canonicalValue === outsideRoot || canonicalValue.startsWith(outsideRoot + '/'))) outsideDirectoryReads += 1;
  return originalReaddirSync.call(this, directory, ...args);
};
syncBuiltinESMExports();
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
const artifactDirectoryReadsAtEntryLoad = artifactDirectoryReads;
const dispose = await definition.setup(ctx);
await promptHook({ sessionID: 'probe-session', messageID: 'probe-message', prompt: { text: 'artifact probe' } });
const system = [];
await contextHook({ sessionID: 'probe-session', kind: 'primary', system });
const firstPromptDirectoryReads = artifactDirectoryReads;
await promptHook({ sessionID: 'probe-session', messageID: 'probe-message-2', prompt: { text: 'artifact probe again' } });
await contextHook({ sessionID: 'probe-session', kind: 'primary', system });
const secondPromptDirectoryReads = artifactDirectoryReads;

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
  diagnostics,
  stopGateLoaded: fs.existsSync(process.env.STOP_GATE_MARKER),
  artifactDirectoryReadsAtEntryLoad,
  artifactDirectoryReads,
  firstPromptDirectoryReads,
  secondPromptDirectoryReads,
  outsideDirectoryReads,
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

function copyJavaScriptEntry(source, destination) {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination);
  writeJson(path.join(path.dirname(destination), 'package.json'), { type: 'module' });
}

function writeRuntime(root, { kind, routerText = 'router-ok', routerSource, omitRouter = false }) {
  const skillScripts = kind === 'source'
    ? path.join(root, 'skills', 'workflow', 'harness-everything', 'scripts')
    : path.join(root, 'skills', 'harness-everything', 'scripts');
  const hooks = path.join(root, 'hooks', 'scripts');
  fs.mkdirSync(path.dirname(path.join(root, 'scripts', 'lib', 'skill-root.js')), { recursive: true });
  fs.copyFileSync(resolverSource, path.join(root, 'scripts', 'lib', 'skill-root.js'));

  if (!omitRouter) {
    writeText(path.join(skillScripts, 'prompt-route.js'), routerSource || `process.stdout.write(${JSON.stringify(routerText)});\n`);
  }
  writeText(path.join(hooks, 'workflow-stop-gate.js'),
    `require('node:fs').writeFileSync(process.env.STOP_GATE_MARKER, 'loaded'); module.exports = { decide() {} };\n`);
  writeText(path.join(hooks, 'lib', 'observations.js'),
    `module.exports = { enabled: () => false, handle() {} };\n`);
  writeText(path.join(hooks, 'lib', 'experience-match.js'),
    `module.exports = { matchLedgerLessons() { return null; }, releaseLedgerMatch() { return false; } };\n`);
  writeText(path.join(hooks, 'lib', 'harness-state.js'),
    `module.exports = { resolveWorkspaceIdentity() { return null; }, getSessionDir() { return ''; } };\n`);
  writeText(path.join(hooks, 'lib', 'experience-store.js'),
    `module.exports = { appendOccurrence() {} };\n`);
  writeText(path.join(hooks, 'lib', 'experience-draft-source.js'),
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

function flatFixture(name, { routerText = 'router-flat', routerSource, omitRouter = false, mixed = false, parentDecoy = true } = {}) {
  const parent = path.join(tempRoot, name);
  if (parentDecoy) sourceFixture(`${name}-ancestor-decoy`, 'router-decoy');
  const actualParent = parentDecoy ? path.join(tempRoot, `${name}-ancestor-decoy`) : parent;
  const pluginsDirectory = path.join(actualParent, 'plugins');
  const artifactRoot = path.join(actualParent, 'harness-everything');
  writeArtifactMarkers(artifactRoot, 'flat', { mixed });
  writeRuntime(artifactRoot, { kind: 'flat', routerText, routerSource, omitRouter });
  fs.mkdirSync(pluginsDirectory, { recursive: true });
  const pluginFile = path.join(pluginsDirectory, 'harness-enforcement.js');
  copyJavaScriptEntry(entrySource, pluginFile);
  return { parent: actualParent, artifactRoot, pluginFile };
}

function runProbe(label, fixture, { stopGate = false, expectStopGate = false, cwd, outsideDir, scanTiming = false, preserveSymlinks = false } = {}) {
  const workspace = path.join(tempRoot, `${label}-workspace`);
  const home = path.join(tempRoot, `${label}-home`);
  fs.mkdirSync(workspace, { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  const marker = path.join(tempRoot, `${label}-stop-gate-loaded`);
  const result = spawnSync(process.execPath, [...(preserveSymlinks ? ['--preserve-symlinks'] : []), driverFile], {
    cwd: cwd || workspace,
    encoding: 'utf8',
    timeout: 20000,
    env: {
      PATH: process.env.PATH,
      HOME: home,
      USERPROFILE: home,
      HARNESS_STATE_HOME: path.join(home, 'harness-state'),
      PROBE_ENTRY: fixture.pluginFile,
      PROBE_ARTIFACT_ROOT: fixture.artifactRoot || fixture.root,
      PROBE_OUTSIDE_DIR: outsideDir || '',
      HARNESS_OPENCODE_SCAN_TIMING: scanTiming ? '1' : '0',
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

function symlinkedAncestorFixture(name, { escape = false } = {}) {
  const fixture = flatFixture(name, { parentDecoy: false });
  const linkedParent = path.join(tempRoot, `${name}-ancestor-link`);
  fs.symlinkSync(fixture.parent, linkedParent, process.platform === 'win32' ? 'junction' : 'dir');
  fixture.artifactRoot = path.join(linkedParent, 'harness-everything');
  fixture.pluginFile = path.join(linkedParent, 'plugins', 'harness-enforcement.js');

  if (escape) {
    const library = path.join(fixture.artifactRoot, 'scripts', 'lib');
    const outsideLibrary = path.join(tempRoot, `${name}-outside-library`);
    fs.renameSync(library, outsideLibrary);
    fs.symlinkSync(outsideLibrary, library, process.platform === 'win32' ? 'junction' : 'dir');
  }
  return fixture;
}

try {
  const source = sourceFixture('source-checkout', 'router-source');
  const sourceResult = runProbe('source-checkout', source, { stopGate: true, expectStopGate: true, scanTiming: true });
  assert.match(sourceResult.routerText, /router-source/, 'source checkout must retain current router behavior');
  assert.equal(sourceResult.stopGateLoaded, true, 'source Stop gate must come from the validated source artifact');
  assert.ok(sourceResult.artifactDirectoryReadsAtEntryLoad > 0, 'runtime directories should be scanned at entry load');
  assert.equal(sourceResult.firstPromptDirectoryReads, sourceResult.secondPromptDirectoryReads,
    'runtime directories must not be rescanned for a later prompt');
  assert.match(sourceResult.diagnostics.join('\n'), /artifact-link-scan-ms=[\d.]+ kind=source/,
    'source scan timing should be available for measurement');

  const flat = flatFixture('flat-bundle', { routerText: 'router-flat' });
  const flatResult = runProbe('flat-bundle', flat, { scanTiming: true });
  assert.match(flatResult.routerText, /router-flat/, 'flat bundle must route through skills/harness-everything');
  assert.doesNotMatch(flatResult.routerText, /router-decoy/, 'flat resolution must not borrow a valid ancestor checkout');
  assert.ok(flatResult.artifactDirectoryReadsAtEntryLoad > 0, 'flat runtime directories should be scanned at entry load');
  assert.equal(flatResult.firstPromptDirectoryReads, flatResult.secondPromptDirectoryReads,
    'flat runtime directories must not be rescanned for a later prompt');
  assert.match(flatResult.diagnostics.join('\n'), /artifact-link-scan-ms=[\d.]+ kind=flat/,
    'flat scan timing should be available for measurement');

  const symlinkedAncestor = symlinkedAncestorFixture('symlinked-ancestor');
  const symlinkedAncestorResult = runProbe('symlinked-ancestor', symlinkedAncestor, {
    scanTiming: true,
    preserveSymlinks: true,
  });
  assert.match(symlinkedAncestorResult.routerText, /router-flat/,
    'a valid flat artifact beneath a symlinked ancestor must still load its router');
  assert.ok(symlinkedAncestorResult.artifactDirectoryReadsAtEntryLoad > 0,
    'runtime directories beneath a symlinked ancestor should be scanned at entry load');
  assert.match(symlinkedAncestorResult.diagnostics.join('\n'), /artifact-link-scan-ms=[\d.]+ kind=flat/,
    'the successful symlinked-ancestor load should report its completed link scan');

  const symlinkedEscape = symlinkedAncestorFixture('symlinked-ancestor-escape', { escape: true });
  const symlinkedEscapeResult = runProbe('symlinked-ancestor-escape', symlinkedEscape, {
    outsideDir: path.join(tempRoot, 'symlinked-ancestor-escape-outside-library'),
    preserveSymlinks: true,
  });
  assert.doesNotMatch(symlinkedEscapeResult.routerText, /router-flat|router-decoy/,
    'an escaping runtime link must be rejected beneath a symlinked ancestor');
  assert.equal(symlinkedEscapeResult.outsideDirectoryReads, 0,
    'an escaping runtime link beneath a symlinked ancestor must not be enumerated');
  assert.match(symlinkedEscapeResult.warnings.join('\n'), /runtime-invalid-.*boundary/,
    'an escaping runtime link beneath a symlinked ancestor should expose its boundary reason');

  const missing = flatFixture('missing-router', { omitRouter: true });
  const missingResult = runProbe('missing-router', missing, { stopGate: true, cwd: missing.parent });
  assert.doesNotMatch(missingResult.routerText, /router-(?:flat|decoy|source)/,
    'incomplete local flat bundle must not resolve an ancestor router');
  assert.equal(missingResult.stopGateLoaded, false, 'Stop gate must not load from an unvalidated parent');
  assert.match(missingResult.warnings.join('\n'), /runtime-(?:missing|invalid|incomplete)/,
    'unavailable runtime should expose a reason');

  const mixed = flatFixture('mixed-markers', { mixed: true });
  const mixedResult = runProbe('mixed-markers', mixed, { stopGate: true, cwd: mixed.parent });
  assert.doesNotMatch(mixedResult.routerText, /router-(?:flat|decoy|source)/,
    'mixed marker artifact must be rejected instead of borrowing its ancestor');
  assert.equal(mixedResult.stopGateLoaded, false, 'mixed artifact must not load the ancestor Stop gate');
  assert.match(mixedResult.warnings.join('\n'), /runtime-(?:missing|invalid|incomplete)/,
    'invalid marker set should expose a reason');

  if (process.platform !== 'win32') {
    const linkedRouter = flatFixture('linked-router-direct');
    const linkedRouterFile = path.join(linkedRouter.artifactRoot, 'skills', 'harness-everything', 'scripts', 'prompt-route.js');
    const outsideDirectRouter = path.join(tempRoot, 'outside-linked-router.js');
    writeText(outsideDirectRouter, `process.stdout.write('router-outside');\n`);
    fs.unlinkSync(linkedRouterFile);
    fs.symlinkSync(outsideDirectRouter, linkedRouterFile);
    const linkedRouterResult = runProbe('linked-router-direct', linkedRouter);
    assert.doesNotMatch(linkedRouterResult.routerText, /router-outside|router-decoy/,
      'direct runtime paths linked outside the artifact must be rejected');
    assert.match(linkedRouterResult.warnings.join('\n'), /runtime-invalid-router-boundary/,
      'direct router link should retain its specific boundary reason');

    const linked = flatFixture('linked-router-dependency', {
      routerSource: `require('./prompt-route-core.js'); process.stdout.write('router-inline');\n`,
    });
    const skillScripts = path.join(linked.artifactRoot, 'skills', 'harness-everything', 'scripts');
    const outsideDir = path.join(tempRoot, 'outside-router-dependency');
    const outsideRouter = path.join(outsideDir, 'prompt-route-core.js');
    const outsideMarker = path.join(tempRoot, 'outside-router-executed');
    writeText(outsideRouter, `require('node:fs').writeFileSync(${JSON.stringify(outsideMarker)}, 'executed');\n`);
    fs.symlinkSync(outsideRouter, path.join(skillScripts, 'prompt-route-core.js'));
    const linkedResult = runProbe('linked-router-dependency', linked, { outsideDir });
    assert.doesNotMatch(linkedResult.routerText, /router-inline|router-outside/,
      'external transitive router links must degrade before router execution');
    assert.equal(fs.existsSync(outsideMarker), false, 'outside router marker must not execute');
    assert.equal(linkedResult.outsideDirectoryReads, 0, 'external link targets must not be enumerated');
    assert.match(linkedResult.warnings.join('\n'), /runtime-invalid-.*boundary/,
      'cross-root transitive link should expose a boundary reason');

    const linkedDirectory = flatFixture('linked-runtime-directory');
    const linkedLib = path.join(linkedDirectory.artifactRoot, 'hooks', 'scripts', 'lib');
    const outsideLib = path.join(tempRoot, 'outside-runtime-lib');
    fs.renameSync(linkedLib, outsideLib);
    fs.symlinkSync(outsideLib, linkedLib, 'dir');
    const linkedDirectoryResult = runProbe('linked-runtime-directory', linkedDirectory, { outsideDir: outsideLib });
    assert.doesNotMatch(linkedDirectoryResult.routerText, /router-flat|router-decoy/,
      'external runtime directories must be rejected');
    assert.equal(linkedDirectoryResult.outsideDirectoryReads, 0, 'external runtime directories must not be enumerated');
    assert.match(linkedDirectoryResult.warnings.join('\n'), /runtime-invalid-.*boundary/,
      'linked directory should expose a boundary reason');

    const linkedLibrary = flatFixture('linked-library-dependency');
    const libraryDependency = path.join(linkedLibrary.artifactRoot, 'scripts', 'lib', 'unused-dependency.js');
    const outsideDependencyDir = path.join(tempRoot, 'outside-library-dependency');
    const outsideDependency = path.join(outsideDependencyDir, 'unused-dependency.js');
    writeText(outsideDependency, 'module.exports = true;\n');
    fs.symlinkSync(outsideDependency, libraryDependency);
    const linkedLibraryResult = runProbe('linked-library-dependency', linkedLibrary, { outsideDir: outsideDependencyDir });
    assert.doesNotMatch(linkedLibraryResult.routerText, /router-flat|router-decoy/,
      'external library dependencies must invalidate the artifact');
    assert.equal(linkedLibraryResult.outsideDirectoryReads, 0, 'external library targets must not be enumerated');
    assert.match(linkedLibraryResult.warnings.join('\n'), /runtime-invalid-.*boundary/,
      'linked library dependency should expose a boundary reason');

    const broken = flatFixture('broken-link');
    const brokenPath = path.join(broken.artifactRoot, 'skills', 'harness-everything', 'scripts', 'broken-dependency.js');
    fs.symlinkSync(path.join(tempRoot, 'missing-link-target.js'), brokenPath);
    const brokenResult = runProbe('broken-link', broken);
    assert.doesNotMatch(brokenResult.routerText, /router-flat|router-decoy/,
      'broken links must make the artifact unavailable');
    assert.match(brokenResult.warnings.join('\n'), /runtime-invalid-broken-link/,
      'broken links should expose a specific reason');

    const cycle = flatFixture('link-cycle');
    const cycleDir = path.join(cycle.artifactRoot, 'skills', 'harness-everything', 'scripts');
    fs.symlinkSync(path.join(cycleDir, 'cycle-b'), path.join(cycleDir, 'cycle-a'), 'dir');
    fs.symlinkSync(path.join(cycleDir, 'cycle-a'), path.join(cycleDir, 'cycle-b'), 'dir');
    const cycleResult = runProbe('link-cycle', cycle);
    assert.doesNotMatch(cycleResult.routerText, /router-flat|router-decoy/,
      'link cycles must make the artifact unavailable');
    assert.match(cycleResult.warnings.join('\n'), /runtime-invalid-link-cycle/,
      'link cycles should expose a specific reason');

    const internalLink = flatFixture('in-root-link-control', {
      routerSource: `require('./prompt-route-core.js');\n`,
    });
    const internalScripts = path.join(internalLink.artifactRoot, 'skills', 'harness-everything', 'scripts');
    writeText(path.join(internalScripts, 'kernel-router-core-target.js'), `process.stdout.write('router-in-root-link');\n`);
    fs.symlinkSync('kernel-router-core-target.js', path.join(internalScripts, 'prompt-route-core.js'));
    const internalLinkResult = runProbe('in-root-link-control', internalLink);
    assert.match(internalLinkResult.routerText, /router-in-root-link/, 'in-root links should remain usable');
  }

  const sourceScan = sourceResult.diagnostics.join(' ').match(/artifact-link-scan-ms=([\d.]+) kind=source/);
  const flatScan = flatResult.diagnostics.join(' ').match(/artifact-link-scan-ms=([\d.]+) kind=flat/);
  console.log(`662b OpenCode artifact-link scan: PASS (source ${sourceScan[1]} ms; flat ${flatScan[1]} ms)`);
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}

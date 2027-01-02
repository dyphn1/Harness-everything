// Refs #662
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const ENTRY = path.join(ROOT, 'opencode-plugin', 'index.mjs');
const RESOLVER = path.join(ROOT, 'scripts', 'lib', 'skill-root.js');
const FIX_DOC = 'opencode-plugin/README.md';

function write(file, contents) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
}

function artifact(kind, mode) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode-662-degraded-'));
  const root = kind === 'flat' ? path.join(dir, 'harness-everything') : dir;
  const pluginDir = kind === 'flat' ? path.join(dir, 'plugins') : path.join(root, 'opencode-plugin');
  fs.mkdirSync(pluginDir, { recursive: true });
  fs.copyFileSync(ENTRY, path.join(pluginDir, 'index.mjs'));
  write(path.join(root, 'scripts', 'lib', 'skill-root.js'), fs.readFileSync(RESOLVER, 'utf8'));

  if (mode !== 'missing') {
    if (kind === 'flat') {
      write(path.join(root, 'plugin.json'), JSON.stringify({ name: 'harness-everything' }));
      write(path.join(root, '.codex-plugin', 'plugin.json'), JSON.stringify({ name: 'harness-everything' }));
    } else {
      write(path.join(root, 'package.json'), JSON.stringify({ name: 'harness-everything' }));
      write(path.join(root, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'harness-everything' }));
    }
  }
  if (mode === 'mixed') {
    write(path.join(root, 'plugin.json'), JSON.stringify({ name: 'harness-everything' }));
  }

  const scripts = kind === 'flat'
    ? path.join(root, 'skills', 'harness-everything', 'scripts')
    : path.join(root, 'skills', 'workflow', 'harness-everything', 'scripts');
  if (mode !== 'incomplete') {
    write(path.join(scripts, 'prompt-route.js'), mode === 'unloadable'
      ? 'this is not valid javascript !\n'
      : 'process.stdin.resume(); process.stdin.on("end", () => {});\n');
  }
  for (const file of [
    'hooks/scripts/workflow-stop-gate.js',
    'hooks/scripts/lib/observations.js',
    'hooks/scripts/lib/command-name.js',
    'hooks/scripts/lib/hash.js',
    'hooks/scripts/lib/experience-match.js',
    'hooks/scripts/lib/harness-state.js',
    'hooks/scripts/lib/experience-store.js',
    'hooks/scripts/lib/experience-draft-source.js',
  ]) write(path.join(root, file), 'module.exports = {};\n');
  return { dir, plugin: path.join(pluginDir, 'index.mjs') };
}

async function runPlugin(plugin, sessionID) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode-662-home-'));
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode-662-workspace-'));
  const prior = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, HARNESS_STATE_HOME: process.env.HARNESS_STATE_HOME };
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  delete process.env.HARNESS_STATE_HOME;
  const sessionHooks = new Map();
  const ctx = {
    location: { directory: workspace },
    session: {
      get: async ({ sessionID: id }) => ({ id, location: { directory: workspace } }),
      hook: async (name, callback) => { sessionHooks.set(name, callback); return { dispose: async () => {} }; },
      prompt: async () => ({}),
      context: async () => [],
    },
    tool: { hook: async () => ({ dispose: async () => {} }) },
    event: {
      subscribe: ({ signal }) => ({
        [Symbol.asyncIterator]: () => ({
          next: () => signal.aborted ? Promise.resolve({ done: true })
            : new Promise(resolve => signal.addEventListener('abort', () => resolve({ done: true }), { once: true })),
        }),
      }),
    },
  };
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = value => warnings.push(String(value));
  let dispose;
  try {
    const mod = await import(pathToFileURL(plugin).href);
    dispose = await mod.default.setup(ctx);
    const notices = [];
    for (const messageID of ['first', 'second']) {
      await sessionHooks.get('prompt')({ sessionID, messageID, prompt: { text: 'fix this issue' } });
      const context = { sessionID, kind: 'primary', system: [], messages: [] };
      await sessionHooks.get('context')(context);
      notices.push(...context.system.filter(part => /Harness runtime unavailable/i.test(part.text || '')));
    }
    return { notices, warnings };
  } finally {
    if (dispose) await dispose();
    console.warn = originalWarn;
    for (const [key, value] of Object.entries(prior)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(home, { recursive: true, force: true });
    fs.rmSync(workspace, { recursive: true, force: true });
  }
}

test('unavailable runtime reasons produce one concise, actionable V2 context notice per session', async t => {
  const cases = [
    ['missing', 'source', 'runtime-missing'],
    ['incomplete', 'source', 'runtime-incomplete-router'],
    ['mixed', 'source', 'runtime-invalid'],
    ['unloadable', 'source', 'runtime-failed'],
  ];
  for (const [mode, kind, reason] of cases) await t.test(mode, async () => {
    const f = artifact(kind, mode);
    try {
      const { notices } = await runPlugin(f.plugin, `session-${mode}`);
      assert.equal(notices.length, 1, `one user-visible notice for ${reason}`);
      const text = notices[0].text;
      assert.match(text, new RegExp(reason));
      assert.ok(text.includes(FIX_DOC), `notice names ${FIX_DOC}`);
      assert.ok(text.length <= 220, `notice is concise (${text.length} chars)`);
      assert.doesNotMatch(text, /active|enabled|ready/i, 'degraded state is not described as active or successful');
    } finally {
      fs.rmSync(f.dir, { recursive: true, force: true });
    }
  });
});

test('healthy source and flat runtime controls stay quiet', async t => {
  for (const kind of ['source', 'flat']) await t.test(kind, async () => {
    const f = artifact(kind, 'healthy');
    try {
      const { notices } = await runPlugin(f.plugin, `healthy-${kind}`);
      assert.deepEqual(notices, [], 'healthy runtime does not add a degraded notice');
    } finally {
      fs.rmSync(f.dir, { recursive: true, force: true });
    }
  });
});

// #668: every reason the plugin can report has a row in the README
// troubleshooting table, so a server-log warning leads to a fix.
test('troubleshooting table covers every runtime-unavailable reason', () => {
  const source = fs.readFileSync(ENTRY, 'utf8');
  const readme = fs.readFileSync(path.join(ROOT, FIX_DOC), 'utf8');
  const start = readme.indexOf('### Troubleshooting: Harness runtime unavailable');
  assert.ok(start >= 0, `${FIX_DOC} has the troubleshooting section`);
  const end = readme.indexOf('\n## ', start);
  const section = readme.slice(start, end === -1 ? readme.length : end);
  const literals = [...new Set([...source.matchAll(/"((?:runtime|spawn)-[a-z-]+)"/g)].map(m => m[1]))];
  assert.ok(literals.length >= 10, 'reason literals are found in the entry');
  for (const reason of literals) {
    assert.ok(section.includes(`\`${reason}\``), `troubleshooting lists ${reason}`);
  }
  const families = [...source.matchAll(/`((?:runtime|spawn)-[a-z-]*)\$\{[^}]+\}([a-z-]*)`/g)]
    .map(m => `${m[1]}<part>${m[2]}`);
  assert.ok(families.length > 0, 'templated reason families are found in the entry');
  for (const family of new Set(families)) {
    assert.ok(section.includes(`\`${family}\``), `troubleshooting lists ${family}`);
  }
  assert.ok(section.includes('[Harness] OpenCode router-unavailable ('), 'section quotes the stderr warning');
});

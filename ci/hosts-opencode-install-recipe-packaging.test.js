// Refs #662
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const README = path.join(ROOT, 'opencode-plugin', 'README.md');
const POSIX_RECIPE_SKIP = process.platform === 'win32'
  && 'README recipe replay uses /bin/sh; resolver and scan cases run in hosts-opencode-artifact-root-packaging.test.js';

function recipeBlock(name) {
  const readme = fs.readFileSync(README, 'utf8');
  const marker = `<!-- opencode-install:${name} -->`;
  const start = readme.indexOf(marker);
  if (start === -1) {
    // Exercise the packet's starting recipe in an isolated checkout view. The
    // legacy block has one in-checkout shortcut and one global section.
    const legacyStart = readme.indexOf('```bash', readme.indexOf('Copy `index.mjs`'));
    assert.notEqual(legacyStart, -1, `README must contain a ${name} install command block`);
    const bodyStart = readme.indexOf('\n', legacyStart) + 1;
    const end = readme.indexOf('```', bodyStart);
    assert.notEqual(end, -1, 'legacy install command block must close');
    const legacy = readme.slice(bodyStart, end);
    const split = legacy.indexOf('# or');
    assert.notEqual(split, -1, 'legacy install block must expose its global command');
    return name === 'global' ? legacy.slice(split + '# or'.length) : legacy.slice(0, split);
  }
  const fenceStart = readme.indexOf('```bash', start + marker.length);
  assert.notEqual(fenceStart, -1, `${name} recipe must use a bash command block`);
  const bodyStart = readme.indexOf('\n', fenceStart) + 1;
  const end = readme.indexOf('```', bodyStart);
  assert.notEqual(end, -1, `${name} recipe command block must close`);
  return readme.slice(bodyStart, end);
}

function runRecipe(script, env, cwd) {
  return spawnSync('/bin/sh', ['-eu', '-c', script], {
    cwd,
    env,
    encoding: 'utf8',
    timeout: 30_000,
  });
}

async function assertInstalledPluginResolves(entryFile, projectDir, env) {
  const warnings = [];
  const originalWarn = console.warn;
  const envKeys = ['HOME', 'XDG_CONFIG_HOME', 'TMPDIR', 'HARNESS_SOURCE', 'HARNESS_PROJECT'];
  const originalEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
  console.warn = (...args) => warnings.push(args.join(' '));
  let hooks = new Map();
  let dispose;
  for (const key of envKeys) {
    if (env[key] === undefined) delete process.env[key];
    else process.env[key] = env[key];
  }
  try {
    const plugin = await import(`${pathToFileURL(entryFile).href}?case=${Date.now()}-${Math.random()}`);
    dispose = await plugin.default.setup({
      session: {
        hook: async (name, handler) => hooks.set(name, handler),
        get: async () => ({ location: { directory: projectDir } }),
        prompt: async () => {},
      },
      tool: { hook: async () => {} },
      event: {
        subscribe: async function* ({ signal }) {
          await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
        },
      },
    });
    assert.equal(typeof hooks.get('prompt'), 'function', 'installed plugin must register its V2 prompt hook');
    await hooks.get('prompt')({
      sessionID: '662-install-recipe-session',
      messageID: '662-install-recipe-turn',
      prompt: { text: 'short install resolver probe' },
    });
    const context = { sessionID: '662-install-recipe-session', kind: 'primary', system: [], messages: [] };
    await hooks.get('context')(context);
    assert.ok(
      context.system.some(part => typeof part?.text === 'string' && part.text.length > 0),
      'installed plugin must inject output from the resolved router',
    );
    assert.equal(
      warnings.some(line => line.includes('router-unavailable')),
      false,
      `installed plugin resolver/router must not be unavailable: ${warnings.join('\n')}`,
    );
    await dispose();
  } finally {
    try {
      if (dispose) await dispose();
    } finally {
      console.warn = originalWarn;
      for (const key of envKeys) {
        if (originalEnv[key] === undefined) delete process.env[key];
        else process.env[key] = originalEnv[key];
      }
    }
  }
}

async function replayRecipe(name) {
  const script = recipeBlock(name);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), `662-${name}-`));
  try {
    const home = path.join(temp, 'home');
    const xdg = path.join(temp, 'xdg');
    const sourceView = path.join(temp, 'source-view');
    fs.mkdirSync(home, { recursive: true });
    fs.mkdirSync(xdg, { recursive: true });
    fs.mkdirSync(sourceView, { recursive: true });
    for (const entry of ['opencode-plugin', 'plugins', 'hooks', 'scripts']) {
      fs.symlinkSync(path.join(ROOT, entry), path.join(sourceView, entry), 'dir');
    }

    for (let repeat = 0; repeat < 2; repeat++) {
      const runHome = path.join(temp, `home-${repeat}`);
      const runXdg = path.join(temp, `xdg-${repeat}`);
      const runProject = path.join(temp, `project-${repeat}`);
      fs.mkdirSync(runHome, { recursive: true });
      fs.mkdirSync(runXdg, { recursive: true });
      fs.mkdirSync(runProject, { recursive: true });
      const configHome = name === 'global' && repeat === 1 ? path.join(runHome, '.config') : runXdg;
      const env = {
        ...process.env,
        HOME: runHome,
        XDG_CONFIG_HOME: configHome,
        TMPDIR: temp,
        HARNESS_SOURCE: ROOT,
        HARNESS_PROJECT: runProject,
      };
      const result = runRecipe(script, env, script.includes('~/.config') || script.includes('.opencode/plugins') && !script.includes('HARNESS_PROJECT')
        ? sourceView : ROOT);
      assert.equal(result.error, undefined, `${name} recipe process should start: ${result.error?.message}`);
      assert.equal(
        result.status,
        0,
        `${name} README commands must run verbatim (exit ${result.status}): ${result.stderr || result.stdout}`,
      );
      const legacy = !fs.readFileSync(README, 'utf8').includes(`<!-- opencode-install:${name} -->`);
      const entry = legacy
        ? name === 'global'
          ? path.join(runHome, '.config', 'opencode', 'plugins', 'harness-enforcement.js')
          : path.join(sourceView, '.opencode', 'plugins', 'harness-enforcement.js')
        : name === 'global'
        ? path.join(configHome, 'opencode', 'plugins', 'harness-enforcement.js')
        : path.join(runProject, '.opencode', 'plugins', 'harness-enforcement.js');
      assert.equal(fs.existsSync(entry), true, `${name} recipe must install the .js plugin entry`);
      // Node 22 requires an explicit module scope for the README's .js entry.
      // This is fixture metadata for the loader probe, not an extra README step.
      fs.writeFileSync(path.join(path.dirname(entry), 'package.json'), '{"type":"module"}\n');
      const runtime = legacy
        ? name === 'global'
          ? path.join(runXdg, 'opencode', 'harness-everything')
          : path.join(sourceView, '.opencode', 'harness-everything')
        : name === 'global'
        ? path.join(configHome, 'opencode', 'harness-everything')
        : path.join(runProject, '.opencode', 'harness-everything');
      if (!legacy) {
        for (const marker of ['plugin.json', '.codex-plugin/plugin.json', '.antigravity-plugin/plugin.json']) {
          assert.equal(fs.existsSync(path.join(runtime, marker)), true, `${name} flat bundle must include ${marker}`);
        }
      }
      await assertInstalledPluginResolves(entry, legacy ? sourceView : runProject, env);
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

test('global README install recipe installs a complete flat bundle that resolves twice', { skip: POSIX_RECIPE_SKIP }, async () => {
  await replayRecipe('global');
});

test('external-project README install recipe installs a complete flat bundle that resolves twice', { skip: POSIX_RECIPE_SKIP }, async () => {
  await replayRecipe('project');
});

test('in-checkout project shortcut installs the adjacent flat bundle and resolves twice', { skip: POSIX_RECIPE_SKIP }, async () => {
  const script = recipeBlock('project');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), '662-in-checkout-'));
  try {
    for (let repeat = 0; repeat < 2; repeat++) {
      const checkout = path.join(temp, `checkout-${repeat}`);
      const home = path.join(temp, `home-${repeat}`);
      const configHome = path.join(home, '.config');
      fs.mkdirSync(checkout, { recursive: true });
      fs.mkdirSync(home, { recursive: true });
      for (const entry of ['opencode-plugin', 'plugins', 'hooks', 'scripts']) {
        fs.symlinkSync(path.join(ROOT, entry), path.join(checkout, entry), 'dir');
      }
      const env = {
        ...process.env,
        HOME: home,
        XDG_CONFIG_HOME: configHome,
        TMPDIR: temp,
        HARNESS_SOURCE: checkout,
        HARNESS_PROJECT: checkout,
      };
      const result = runRecipe(script, env, checkout);
      assert.equal(result.error, undefined, `in-checkout recipe process should start: ${result.error?.message}`);
      assert.equal(result.status, 0, `in-checkout README commands must run verbatim: ${result.stderr || result.stdout}`);
      const entry = path.join(checkout, '.opencode', 'plugins', 'harness-enforcement.js');
      const runtime = path.join(checkout, '.opencode', 'harness-everything');
      assert.equal(fs.existsSync(entry), true, 'in-checkout shortcut must install the .js plugin entry');
      // Node 22 requires an explicit module scope for the README's .js entry.
      fs.writeFileSync(path.join(path.dirname(entry), 'package.json'), '{"type":"module"}\n');
      for (const marker of ['plugin.json', '.codex-plugin/plugin.json', '.antigravity-plugin/plugin.json']) {
        assert.equal(fs.existsSync(path.join(runtime, marker)), true, `in-checkout flat bundle must include ${marker}`);
      }
      await assertInstalledPluginResolves(entry, checkout, env);
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

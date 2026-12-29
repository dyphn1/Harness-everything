'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { assertCompleteHostPackage } = require('./host-package');
const { assertRegularTree } = require('./regular-tree');
const { treeHash, entryHash } = require('../codex-hooks-manage');

const root = path.resolve(__dirname, '../..');
const config = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
const dir = path.join(config, 'opencode');
const entry = path.join(dir, 'plugins', 'harness-enforcement.js');
const bundle = path.join(dir, 'harness-everything');
const marker = path.join(dir, '.harness-opencode.json');
const targets = [entry, bundle, marker];

function exists(file) {
  return fs.lstatSync(file, { throwIfNoEntry: false }) !== undefined;
}

function checkPaths() {
  if (!path.isAbsolute(config)) throw new Error('XDG_CONFIG_HOME must be absolute.');
  for (const folder of [config, dir, path.dirname(entry)]) {
    if (exists(folder) && !fs.lstatSync(folder).isDirectory()) throw new Error('Expected a regular directory at ' + folder);
  }
  for (let cwd = process.cwd(); ; cwd = path.dirname(cwd)) {
    const local = path.join(cwd, '.opencode', 'plugins', 'harness-enforcement.js');
    if (exists(local)) throw new Error('Review the project plugin at ' + local + ' before installing a user copy.');
    if (cwd === path.dirname(cwd)) break;
  }
}

function fingerprint(file, tree) {
  assertRegularTree(file);
  return {
    entry: entryHash(fs.readFileSync(file, 'base64')),
    bundle: treeHash(tree)
  };
}

function inspect(expected) {
  checkPaths();
  const present = targets.filter(exists);
  if (!present.length) return { action: 'install', present };
  if (exists(marker)) assertRegularTree(marker);
  if (exists(entry)) assertRegularTree(entry);
  const saved = exists(marker) ? JSON.parse(fs.readFileSync(marker, 'utf8')) : null;
  if (exists(bundle)) assertRegularTree(bundle);
  const actual = exists(entry) && exists(bundle) ? fingerprint(entry, bundle) : null;
  if (actual && actual.entry === expected.entry && actual.bundle === expected.bundle &&
      (!saved || (saved.entry === actual.entry && saved.bundle === actual.bundle))) {
    return { action: 'keep', present };
  }
  if (!saved || !actual || saved.entry !== actual.entry || saved.bundle !== actual.bundle) {
    throw new Error('Untracked, incomplete or modified OpenCode files in ' + dir + '. Review them before replacing anything.');
  }
  if (require('../../v2/lib/probes').semverLess(expected.version, saved.version)) {
    throw new Error('Use the current Harness CLI to update the newer OpenCode plugin.');
  }
  return { action: 'update', present, saved };
}

function recover(stage) {
  if (!exists(stage)) return;
  if (!fs.lstatSync(stage).isDirectory()) throw new Error('Expected an OpenCode update directory at ' + stage);
  const allowed = new Set(targets.flatMap(file => [path.basename(file), 'old-' + path.basename(file), 'failed-' + path.basename(file)]));
  for (const name of fs.readdirSync(stage)) {
    if (!allowed.has(name)) throw new Error('Unexpected file in OpenCode update directory: ' + path.join(stage, name));
  }
  const backups = targets.map(file => [path.join(stage, 'old-' + path.basename(file)), file]);
  if (backups.some(([backup]) => exists(backup))) {
    for (const [backup, file] of backups) {
      if (!exists(backup)) continue;
      const failed = path.join(stage, 'failed-' + path.basename(file));
      if (exists(file)) fs.renameSync(file, failed);
      try {
        fs.renameSync(backup, file);
      } catch (error) {
        if (exists(failed) && !exists(file)) fs.renameSync(failed, file);
        throw error;
      }
    }
  }
  fs.rmSync(stage, { recursive: true, force: true });
}

function install(source, next, before) {
  fs.mkdirSync(path.dirname(entry), { recursive: true });
  const stage = path.join(path.dirname(dir), '.harness-opencode-update');
  fs.mkdirSync(stage);
  const moved = [];
  const created = [];
  let cleanup = true;
  try {
    const staged = targets.map(file => path.join(stage, path.basename(file)));
    fs.copyFileSync(source.entry, staged[0]);
    fs.cpSync(source.bundle, staged[1], { recursive: true });
    fs.writeFileSync(staged[2], JSON.stringify(next) + '\n');
    const latest = inspect(next);
    if (JSON.stringify(latest) !== JSON.stringify(before)) throw new Error('OpenCode files changed during update.');
    for (const file of before.present) {
      const backup = path.join(stage, 'old-' + path.basename(file));
      fs.renameSync(file, backup);
      moved.push([backup, file]);
    }
    // Publish the entry last, after its runtime is available.
    for (const i of [1, 2, 0]) {
      fs.renameSync(staged[i], targets[i]);
      created.push(targets[i]);
    }
    if (inspect(next).action !== 'keep') throw new Error('OpenCode installation verification failed.');
  } catch (error) {
    cleanup = false;
    for (const file of created.reverse()) fs.renameSync(file, path.join(stage, path.basename(file)));
    for (const [backup, file] of moved.reverse()) fs.renameSync(backup, file);
    cleanup = true;
    throw error;
  } finally {
    if (cleanup) {
      try { fs.rmSync(stage, { recursive: true, force: true }); }
      catch (error) { console.warn(`[warning] OpenCode update completed, but staging cleanup failed at ${stage}: ${error.code || error.message}`); }
    }
  }
}

function update(args, result) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-opencode-stage-'));
  try {
    const source = {
      entry: path.join(root, 'opencode-plugin', 'index.mjs'),
      bundle: path.join(root, 'plugins', 'harness-everything')
    };
    if (exists(path.join(root, '.git'))) {
      source.bundle = path.join(scratch, 'bundle');
      execFileSync(process.execPath, [path.join(root, 'scripts', 'host-plugin-stage.js'), source.bundle]);
    }
    const { version } = assertCompleteHostPackage(source.bundle);
    const next = { version, ...fingerprint(source.entry, source.bundle) };
    checkPaths();
    recover(path.join(dir, '.harness-opencode-update'));
    recover(path.join(path.dirname(dir), '.harness-opencode-update'));
    const before = inspect(next);
    Object.assign(result, { host: 'opencode', version, action: before.action, changes: before.action === 'keep' ? [] : targets });
    if (!args.includes('--json')) console.log('OpenCode V2 ' + version + ': ' + before.action + '\n' + result.changes.join('\n'));
    if (args.includes('--dry-run')) return;
    if (before.action !== 'keep') install(source, next, before);
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

module.exports = { update, installed: () => targets.some(exists) };

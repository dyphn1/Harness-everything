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

function inspectFiles(expected, files) {
  const present = [files.entry, files.bundle, files.marker].filter(exists);
  if (!present.length) return { action: 'install', present };
  if (exists(files.marker)) assertRegularTree(files.marker);
  if (exists(files.entry)) assertRegularTree(files.entry);
  const saved = exists(files.marker) ? JSON.parse(fs.readFileSync(files.marker, 'utf8')) : null;
  if (exists(files.bundle)) assertRegularTree(files.bundle);
  const actual = exists(files.entry) && exists(files.bundle) ? fingerprint(files.entry, files.bundle) : null;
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

function inspect(expected) {
  checkPaths();
  return inspectFiles(expected, { entry, bundle, marker });
}

function inspectLive(expected) {
  const present = targets.filter(exists);
  if (!present.length) return { state: { action: 'install', present } };
  try {
    return { state: inspectFiles(expected, { entry, bundle, marker }) };
  } catch (error) {
    if (error.message.startsWith('Untracked, incomplete or modified OpenCode files in ') && present.length < targets.length) {
      return { state: { action: 'incomplete', present } };
    }
    throw error;
  }
}

function assertRecognizedLiveFiles(expected, backupMarker) {
  if (exists(entry)) {
    assertRegularTree(entry);
    const actualEntry = entryHash(fs.readFileSync(entry, 'base64'));
    if (actualEntry !== expected.entry && actualEntry !== backupMarker?.entry) {
      throw new Error('Untracked, incomplete or modified OpenCode files in ' + dir + ': ' + entry + '. Review it before replacing anything.');
    }
  }
  if (exists(bundle)) {
    assertRegularTree(bundle);
    const actualBundle = treeHash(bundle);
    if (actualBundle !== expected.bundle && actualBundle !== backupMarker?.bundle) {
      throw new Error('Untracked, incomplete or modified OpenCode files in ' + dir + ': ' + bundle + '. Review it before replacing anything.');
    }
  }
}

function readMarker(file) {
  assertRegularTree(file);
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch { return {}; }
}

function matches(file, record) {
  assertRegularTree(file);
  return file === entry ? entryHash(fs.readFileSync(file, 'base64')) === record.entry : treeHash(file) === record.bundle;
}

function recoveryPlan(stage, expected, live = inspectLive(expected)) {
  if (!exists(stage)) return null;
  if (!fs.lstatSync(stage).isDirectory()) throw new Error('Expected an OpenCode update directory at ' + stage);
  const allowed = new Set(targets.flatMap(file => [path.basename(file), 'old-' + path.basename(file), 'failed-' + path.basename(file)]));
  for (const name of fs.readdirSync(stage)) {
    if (!allowed.has(name)) throw new Error('Unexpected file in OpenCode update directory: ' + path.join(stage, name));
  }
  const backups = { entry: path.join(stage, 'old-' + path.basename(entry)),
    bundle: path.join(stage, 'old-' + path.basename(bundle)),
    marker: path.join(stage, 'old-' + path.basename(marker)) };
  const count = Object.values(backups).filter(exists).length;
  if (live.state.action === 'keep' || live.state.action === 'update' || (live.state.action === 'install' && count === 0)) {
    return { stage, action: 'cleanup', after: live.state };
  }
  if (['install', 'incomplete'].includes(live.state.action) && count === targets.length) {
    const after = inspectFiles(expected, backups);
    if (after.action !== 'keep' && after.action !== 'update') throw new Error('OpenCode backup recovery verification failed at ' + stage);
    if (live.state.action === 'incomplete') {
      const backupMarker = after.saved || JSON.parse(fs.readFileSync(backups.marker, 'utf8'));
      assertRecognizedLiveFiles(expected, backupMarker);
    }
    return { stage, action: 'recover', after, backups };
  }
  // A first installation that was stopped: its marker, staged or published, records what it was writing.
  if (live.state.action === 'incomplete' && count === 0) {
    const known = [expected, ...[path.join(stage, path.basename(marker)), marker].filter(exists).map(readMarker)];
    const plain = record => Object.keys(record).sort().join() === 'bundle,entry,version' && Object.values(record).every(value => typeof value === 'string');
    const ours = file => file === marker ? plain(readMarker(marker)) : known.some(one => matches(file, one));
    if (live.state.present.every(ours)) return { stage, action: 'undo', present: live.state.present };
  }
  const files = [...live.state.present, ...fs.readdirSync(stage).map(name => path.join(stage, name))];
  throw new Error('Cannot safely recover OpenCode update at ' + stage + ': a complete backup set is required. Review or remove these exact files: ' + files.join(', '));
}

function recover(stage, expected) {
  const plan = recoveryPlan(stage, expected);
  if (!plan) return;
  if (plan.action === 'cleanup') {
    try {
      fs.rmSync(stage, { recursive: true, force: true });
    } catch (error) {
      if (error.code === 'EPERM' || error.code === 'EBUSY') {
        console.warn(`[warning] OpenCode staging cleanup failed at ${stage}: ${error.code || error.message}`);
        return;
      }
      throw error;
    }
    return;
  }
  if (plan.action === 'undo') {
    for (const file of plan.present) fs.rmSync(file, { recursive: true, force: true });
    fs.rmSync(stage, { recursive: true, force: true });
    return;
  }
  const restored = [];
  try {
    for (const file of targets) {
      const backup = plan.backups[file === entry ? 'entry' : file === bundle ? 'bundle' : 'marker'];
      const failed = path.join(stage, 'failed-' + path.basename(file));
      if (exists(failed)) throw new Error('Unexpected failed OpenCode file in update directory: ' + failed);
      const item = { backup, file, failed, hadLive: exists(file), published: false };
      restored.push(item);
      if (item.hadLive) fs.renameSync(file, failed);
      fs.renameSync(backup, file);
      item.published = true;
    }
    const after = inspect(expected);
    if (after.action !== 'keep' && after.action !== 'update') throw new Error('OpenCode backup recovery verification failed at ' + stage);
  } catch (error) {
    const rollbackErrors = [];
    for (const item of restored.reverse()) {
      try {
        if (item.published && exists(item.file)) fs.renameSync(item.file, item.backup);
        if (item.hadLive && exists(item.failed)) fs.renameSync(item.failed, item.file);
      } catch (rollbackError) {
        rollbackErrors.push(rollbackError.message);
      }
    }
    if (rollbackErrors.length) throw new Error(`${error.message} OpenCode recovery rollback failed: ${rollbackErrors.join('; ')}`);
    throw error;
  }
  try { fs.rmSync(stage, { recursive: true, force: true }); }
  catch (error) { console.warn(`[warning] OpenCode recovery succeeded, but staging cleanup failed at ${stage}: ${error.code || error.message}`); }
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
    const stages = [path.join(dir, '.harness-opencode-update'), path.join(path.dirname(dir), '.harness-opencode-update')];
    let live = inspectLive(next);
    const recovery = [];
    for (const stage of stages) {
      const plan = recoveryPlan(stage, next, live);
      if (!plan) continue;
      recovery.push({ path: stage, action: plan.action });
      if (plan.action === 'recover') live = { state: plan.after };
      if (plan.action === 'undo') live = { state: { action: 'install', present: [] } };
    }
    const hasRecover = recovery.some(item => item.action === 'recover');
    const plannedChanges = [...(live.state.action === 'keep' && !hasRecover ? [] : targets), ...recovery.map(item => item.path)];
    delete result.recovery;
    Object.assign(result, { host: 'opencode', version, action: live.state.action, changes: [...new Set(plannedChanges)], ...(recovery.length ? { recovery } : {}) });
    if (!args.includes('--json')) console.log('OpenCode V2 ' + version + ': ' + live.state.action + (live.state.action !== 'update' ? '' : live.state.saved.version === version ? ' (its files differ from this package)' : ' (from ' + live.state.saved.version + ')') + '\n' + result.changes.join('\n'));
    if (args.includes('--dry-run')) return;
    for (const stage of stages) recover(stage, next);
    const before = inspect(next);
    result.action = before.action;
    result.changes = [...new Set([...(before.action === 'keep' && !hasRecover ? [] : targets), ...recovery.map(item => item.path)])];
    if (before.action !== 'keep') install(source, next, before);
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

module.exports = { update, installed: () => targets.some(exists) };

'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const advisory = require('./advisory-text');
const manifest = require('./manifest');
const skills = require('./skills');
const { assertRegularTree } = require('./regular-tree');

const { getWorkspaceRoot, getUserPromptsDir } = require('./workspace');
const { semverLess } = require('../../v2/lib/probes');
const { version } = require('../../package.json');

const root = path.resolve(__dirname, '../..');
const userHome = fs.realpathSync(os.homedir());
const workspaceRoot = getWorkspaceRoot();
const rulePaths = {
  codex: 'AGENTS.md',
  cursor: '.cursorrules',
  copilot: '.github/copilot-instructions.md',
  continue: '.continue/rules/harness.md',
  hermes: '.hermes.md'
};
const hosts = Object.keys(rulePaths).map(name => '--' + name);

function inspect(file) {
  // Windows may spell the same parent with a short or long name.
  // Check each component for links instead of comparing path spellings.
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  for (let part = file; part !== userHome && part !== workspaceRoot; part = path.dirname(part)) {
    if (fs.lstatSync(part, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new Error('Check linked path ' + part);
    }
    if (path.dirname(part) === part) break;
  }
  return stat;
}

function read(file) {
  const stat = inspect(file);
  if (!stat) return null;
  if (!stat.isFile() || stat.nlink !== 1) throw new Error('Check file ' + file);
  return fs.readFileSync(file, 'utf8');
}

function rule(host, isGlobal) {
  const base = isGlobal ? userHome : workspaceRoot;
  let file = path.join(base, rulePaths[host]);
  if (isGlobal && host === 'copilot') {
    const appData = process.env.APPDATA;
    const prompts = getUserPromptsDir(userHome, appData && fs.existsSync(appData) ? fs.realpathSync(appData) : appData);
    file = path.join(prompts, 'harness.instructions.md');
  }
  if (isGlobal && host === 'hermes') file = path.join(base, '.agents/harness-everything/hermes-global.json');
  const text = read(file);
  if (text === null) return null;
  if (isGlobal && host === 'hermes') {
    const marker = JSON.parse(text);
    return marker.package === manifest.PACKAGE_NAME && marker.platform === host ? { file, text } : null;
  }
  if (!advisory.hasHarnessMarker(text)) return null;
  const blocks = advisory.guidanceBlocks(text);
  if (blocks.length !== 1) throw new Error('Review modified guidance in ' + file);
  const [start, end] = blocks[0];
  const current = advisory.advisoryInstructions.trim();
  const next = text.slice(0, start) + current.replace(/\n/g, text.includes('\r\n') ? '\r\n' : '\n') + text.slice(end);
  const standalone = host === 'continue' || (isGlobal && host === 'copilot');
  if (standalone && text.slice(end).trim()) throw new Error('Review modified guidance in ' + file);
  if (host === 'continue' && !/^---\nname: Harness OS Guidance\n(?:alwaysApply: true\n)?description: "Harness OS [^"\n]*"\n(?:alwaysApply: true\n)?---\n$/.test(text.slice(0, start).replace(/\r\n/g, '\n'))) {
    throw new Error('Review modified rule header in ' + file);
  }
  if (isGlobal && host === 'copilot' && next.replace(/\r\n/g, '\n') !== advisory.buildCopilotGlobalContent()) {
    throw new Error('Review modified Copilot instructions in ' + file);
  }
  return { file, text, next };
}

function plan(host, isGlobal, sources, shared) {
  const platform = require('../../hooks/scripts/lib/platforms/' + host);
  const target = platform.getSkillsTarget({ workspaceRoot, userHome, isGlobal, manifest });
  const guidance = rule(host, isGlobal);
  const raw = read(target.manifestPath);
  // The shared store alone cannot distinguish Cursor, Copilot and Codex.
  if (!guidance && (!raw || (isGlobal && ['codex', 'cursor', 'copilot'].includes(host)))) return null;
  const record = raw && JSON.parse(raw);
  if (raw && !record) throw new Error('Check installation record ' + target.manifestPath);
  const changes = [];
  const copies = [];
  const links = [];
  if (guidance?.next && guidance.text !== guidance.next) changes.push(guidance.file);
  if (record) {
    const { fileTreeHash } = require('../install-verify');
    if (!sources.size) {
      for (const entry of skills.validateReleaseInventory(root)) sources.set(entry.id, path.join(root, entry.dir));
    }
    if (record.package !== manifest.PACKAGE_NAME || !Array.isArray(record.skills) ||
        !/^\d+\.\d+\.\d+$/.test(record.version) || semverLess(version, record.version)) {
      throw new Error('Check installation record ' + target.manifestPath);
    }
    const canonical = skills.getCanonicalSkillsDir({ workspaceRoot, userHome, isGlobal });
    const seen = new Set();
    for (const entry of record.skills) {
      const source = sources.get(entry.id);
      if (!source || seen.has(entry.id)) throw new Error('Check skill names in ' + target.manifestPath);
      seen.add(entry.id);
      const dest = path.join(target.path, entry.id);
      if (dest !== entry.dirPath) throw new Error('Check skill paths in ' + target.manifestPath);
      const linked = entry.kind === 'symlink' || entry.kind === 'junction';
      const physical = linked ? path.join(canonical, entry.id) : dest;
      if (linked) {
        inspect(path.dirname(dest));
        if (entry.canonicalPath !== physical || dest === physical) throw new Error('Check shared skill ' + dest);
        const stat = fs.lstatSync(dest, { throwIfNoEntry: false });
        if (!stat) links.push({ dest, physical, kind: entry.kind });
        else {
          if (!stat.isSymbolicLink()) throw new Error('Check redirected link ' + dest);
          const link = path.resolve(path.dirname(dest), fs.readlinkSync(dest));
          if (link !== physical && (!fs.existsSync(physical) ||
              fs.realpathSync.native(link) !== fs.realpathSync.native(physical))) {
            throw new Error('Check redirected link ' + dest);
          }
        }
      }
      const exists = inspect(physical);
      if (exists) {
        assertRegularTree(physical);
        if (!exists.isDirectory() || !skills.isHarnessSkillDir(physical)) throw new Error('Check user skill ' + physical);
        if (fileTreeHash(source) === fileTreeHash(physical)) continue;
      }
      // Several manifests can point to the same canonical skill.
      if (shared.has(physical)) continue;
      shared.add(physical);
      copies.push({ id: entry.id, source, physical, hash: fileTreeHash(physical) });
    }
    changes.push(...copies.map(item => item.physical), ...links.map(item => item.dest));
    if (record.version !== version) changes.push(target.manifestPath);
  }
  return { target, guidance, record, changes, copies, links, scope: isGlobal ? 'global' : 'local' };
}

function repair(plan, result) {
  const { target, copies, links, record, guidance } = plan;
  const { fileTreeHash } = require('../install-verify');
  if (copies.length) {
    // Stage through the installer so an interrupted copy cannot erase a working skill.
    const stage = fs.mkdtempSync(path.join(path.dirname(target.manifestPath), '.update-'));
    try {
      for (const { id, source } of copies) skills.copyDir(source, path.join(stage, id));
      for (const { id, physical, hash } of copies) {
        if (inspect(physical)) assertRegularTree(physical);
        if (fileTreeHash(physical) !== hash) throw new Error('Skill changed during update. Check ' + physical);
        fs.mkdirSync(path.dirname(physical), { recursive: true });
        const backup = hash && path.join(path.dirname(target.manifestPath), id + '-' + randomUUID() + '.backup');
        if (backup) fs.renameSync(physical, backup);
        try {
          fs.renameSync(path.join(stage, id), physical);
        } catch (error) {
          if (backup) fs.renameSync(backup, physical);
          throw error;
        }
        if (backup) result.backups.push(backup);
      }
    } finally {
      fs.rmSync(stage, { recursive: true, force: true });
    }
  }
  for (const { dest, physical, kind } of links) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.symlinkSync(physical, dest, kind === 'junction' ? 'junction' : 'dir');
  }
  if (record && record.version !== version) manifest.writeManifest(target.manifestPath, { ...record, version });
  if (guidance?.next && guidance.text !== guidance.next) {
    if (read(guidance.file) !== guidance.text) throw new Error('Guidance changed during update. Check ' + guidance.file);
    fs.writeFileSync(guidance.file, guidance.next);
  }
}

function run(args, result, discover, shared) {
  if (args.includes('--local') && args.includes('--global')) {
    throw new Error('Choose one scope. See ' + require('../../v2/lib/paths').packageCommand('update --help') + '.');
  }
  const host = result.host;
  result.backups = [];
  const sources = new Map();
  const scopes = [];
  if (workspaceRoot && !args.includes('--global')) scopes.push(false);
  if (!args.includes('--local')) scopes.push(true);
  const plans = scopes.map(isGlobal => plan(host, isGlobal, sources, shared)).filter(Boolean);
  if (!plans.length && discover) return false;
  if (!plans.length) throw new Error('No existing Harness installation found. See ' + require('../../v2/lib/paths').packageCommand('install --help') + '.');
  result.installs = plans.map(item => ({ scope: item.scope, version: item.record?.version || null }));
  result.changes = plans.flatMap(item => item.changes);
  const json = args.includes('--json');
  if (!json) {
    for (const item of result.installs) console.log(host, item.scope, item.version || 'rules only');
    for (const file of result.changes) console.log('Update ' + file);
  }
  result.requiresConsent = plans.some(item => item.copies.some(copy => copy.hash));
  return () => {
    for (const item of plans) {
      if (item.changes.length) repair(item, result);
      if (item.record?.skills.length) {
        const check = require('../install-verify').verifyManifest(item.target.manifestPath, item.target.path);
        if (check.failures.length) throw new Error(check.failures.join('\n'));
      }
    }
    if (!json) for (const backup of result.backups) console.log('Previous skill saved in ' + backup);
  };
}

module.exports = { hosts, run };

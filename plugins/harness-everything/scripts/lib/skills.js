// Skill discovery, copy, and manifest-aware install/uninstall bookkeeping.
const fs = require('fs');
const Module = require('module');
const path = require('path');
const { execFileSync } = require('child_process');
const manifest = require('./manifest');
const { isPackagingNoise } = require('./packaging-noise');

// Only the installer prints paths; the router hook loads this file at every prompt and must not load more.
const displayPath = (...args) => require('./workspace').displayPath(...args);

const FAMILIES = Object.freeze([
  'workflow', 'documentation', 'development', 'design',
  'verification', 'git', 'learning', 'skill-authoring',
]);
const RESERVED_TOPIC_DIRS = Object.freeze(['workflow', 'scripts', 'references', 'templates']);
const IGNORED_ENTRY = name => name.startsWith('.') || name.startsWith('_');
const REQUIRED_CORE_SKILLS = Object.freeze(['harness-everything']);

function inventoryError(code, message, entryPath = null) {
  return { code, message, path: entryPath };
}

function providerValidatorUnavailable(sourceRoot, validatorPath, reason, cause) {
  const relative = path.relative(sourceRoot, validatorPath).split(path.sep).join('/');
  const error = new Error(`Provider validator unavailable in candidate release: ${relative} (${reason})`, { cause });
  error.code = 'ERR_PROVIDER_VALIDATOR_UNAVAILABLE';
  return error;
}

function loadCandidateModule(file, candidateRoot, loaded = new Map()) {
  const filename = fs.realpathSync.native(file);
  const relative = path.relative(candidateRoot, filename);
  if (path.isAbsolute(relative) || relative === '..' || relative.startsWith(`..${path.sep}`)) {
    throw new Error(`Candidate module escapes release root: ${file}`);
  }
  if (loaded.has(filename)) return loaded.get(filename).exports;

  const candidate = new Module(filename, module);
  candidate.filename = filename;
  candidate.paths = Module._nodeModulePaths(path.dirname(filename));
  loaded.set(filename, candidate);
  candidate.require = request => {
    const resolved = Module._resolveFilename(request, candidate);
    if (typeof resolved === 'string' && path.isAbsolute(resolved) && (request.startsWith('.') || path.isAbsolute(request))) {
      let resolvedReal;
      try { resolvedReal = fs.realpathSync.native(resolved); }
      catch (error) { throw error; }
      const nested = path.relative(candidateRoot, resolvedReal);
      if (path.isAbsolute(nested) || nested === '..' || nested.startsWith(`..${path.sep}`)) {
        throw new Error(`Candidate module escapes release root: ${resolved}`);
      }
      return loadCandidateModule(resolvedReal, candidateRoot, loaded);
    }
    return Module.prototype.require.call(candidate, request);
  };
  candidate._compile(fs.readFileSync(filename, 'utf8'), filename);
  return candidate.exports;
}

function realPathWithin(rootReal, candidate) {
  try {
    const candidateReal = fs.realpathSync.native(candidate);
    const relative = path.relative(rootReal, candidateReal);
    return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
  } catch (error) {
    return false;
  }
}

function entryIsSkill(dir) {
  const entry = path.join(dir, 'SKILL.md');
  try {
    return fs.lstatSync(entry).isFile();
  } catch (error) {
    return false;
  }
}

function validateSkill(rootReal, dir, id, errors) {
  if (!realPathWithin(rootReal, dir)) {
    errors.push(inventoryError('path-escape', `Skill directory escapes root: ${dir}`, dir));
    return false;
  }
  const entry = path.join(dir, 'SKILL.md');
  let stat;
  try {
    stat = fs.lstatSync(entry);
  } catch (error) {
    errors.push(inventoryError('missing-entry', `Missing or unreadable SKILL.md for ${id}`, entry));
    return false;
  }
  if (!stat.isFile() || !realPathWithin(rootReal, entry)) {
    errors.push(inventoryError('invalid-entry', `SKILL.md must be a regular file contained by root for ${id}`, entry));
    return false;
  }
  let content;
  try {
    content = fs.readFileSync(entry, 'utf8');
  } catch (error) {
    errors.push(inventoryError('unreadable-entry', `Cannot read SKILL.md for ${id}: ${error.message}`, entry));
    return false;
  }
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match || !/^name:\s*\S.*$/m.test(match[1])) {
    errors.push(inventoryError('malformed-frontmatter', `Malformed frontmatter or missing name for ${id}`, entry));
    return false;
  }
  const nameLine = match[1].match(/^name:\s*(.*?)\s*$/m);
  const name = nameLine && nameLine[1].replace(/^(?:"(.*)"|'(.*)')$/, (_, doubleQuoted, singleQuoted) => doubleQuoted || singleQuoted);
  if (name !== id) {
    errors.push(inventoryError('name-mismatch', `Frontmatter name ${JSON.stringify(name)} does not match directory ${id}`, entry));
    return false;
  }
  return true;
}

function getSkillInventory(root, { layout } = {}) {
  if (!['source', 'flat'].includes(layout)) {
    return { errors: [inventoryError('invalid-layout', 'layout must be explicitly "source" or "flat"')] };
  }
  const absoluteRoot = path.resolve(root);
  let rootReal;
  try {
    rootReal = fs.realpathSync.native(absoluteRoot);
  } catch (error) {
    return { errors: [inventoryError('invalid-root', `Cannot resolve skill root: ${error.message}`, absoluteRoot)] };
  }
  const skillsRoot = path.join(absoluteRoot, 'skills');
  const records = [];
  const errors = [];
  const seen = new Map();
  let families;
  try {
    families = layout === 'source'
      ? fs.readdirSync(skillsRoot, { withFileTypes: true }).filter(entry => (entry.isDirectory() || entry.isSymbolicLink()) && !IGNORED_ENTRY(entry.name))
      : null;
  } catch (error) {
    return { errors: [inventoryError('invalid-root', `Cannot read skills directory: ${error.message}`, skillsRoot)] };
  }

  const candidates = [];
  if (layout === 'flat') {
    let entries;
    try { entries = fs.readdirSync(skillsRoot, { withFileTypes: true }); }
    catch (error) { return { errors: [inventoryError('invalid-root', `Cannot read skills directory: ${error.message}`, skillsRoot)] }; }
    for (const entry of entries) {
      if ((entry.isDirectory() || entry.isSymbolicLink()) && !IGNORED_ENTRY(entry.name)) candidates.push({ id: entry.name, family: null, absoluteDir: path.join(skillsRoot, entry.name) });
    }
  } else {
    for (const familyEntry of families) {
      const familyDir = path.join(skillsRoot, familyEntry.name);
      if (!realPathWithin(rootReal, familyDir)) {
        errors.push(inventoryError('path-escape', `Family directory escapes root: ${familyDir}`, familyDir));
        continue;
      }
      let children;
      try { children = fs.readdirSync(familyDir, { withFileTypes: true }); }
      catch (error) {
        errors.push(inventoryError('unreadable-family', `Cannot read family ${familyEntry.name}: ${error.message}`, familyDir));
        continue;
      }
      const visibleDirs = children.filter(entry => (entry.isDirectory() || entry.isSymbolicLink()) && !IGNORED_ENTRY(entry.name));
      if (!FAMILIES.includes(familyEntry.name)) {
        if (visibleDirs.some(entry => entryIsSkill(path.join(familyDir, entry.name)) || !RESERVED_TOPIC_DIRS.includes(entry.name))) {
          errors.push(inventoryError('unknown-family', `Unknown skill family: ${familyEntry.name}`, familyDir));
        }
        continue;
      }
      for (const child of visibleDirs) {
        if (RESERVED_TOPIC_DIRS.includes(child.name)) continue;
        const absoluteDir = path.join(familyDir, child.name);
        if (!entryIsSkill(absoluteDir)) {
          errors.push(inventoryError('missing-entry', `Topic child ${child.name} in ${familyEntry.name} has no SKILL.md`, absoluteDir));
          continue;
        }
        candidates.push({ id: child.name, family: familyEntry.name, absoluteDir });
      }
    }
  }

  for (const candidate of candidates) {
    const collisionKey = candidate.id.toLocaleLowerCase('en-US');
    if (seen.has(collisionKey)) {
      errors.push(inventoryError('duplicate-id', `Duplicate or case-colliding skill id: ${candidate.id}`, candidate.absoluteDir));
      continue;
    }
    seen.set(collisionKey, candidate.absoluteDir);
    if (validateSkill(rootReal, candidate.absoluteDir, candidate.id, errors)) {
      records.push({ id: candidate.id, family: candidate.family, dir: path.relative(absoluteRoot, candidate.absoluteDir).split(path.sep).join('/') });
    }
  }
  if (errors.length) return { errors };
  return records.sort((a, b) => a.id.localeCompare(b.id));
}

function hasAlias(dir, id) {
  const info = parseFrontmatter(path.join(dir, 'SKILL.md'));
  return Boolean(info && info.alias.split(/\s+/).includes(id));
}

// A renamed skill lists its old names, separated by spaces, in metadata.alias.
function skillDir(root, id, { layout } = {}) {
  if (!['source', 'flat'].includes(layout)) return { status: 'invalid', errors: [inventoryError('invalid-layout', 'layout must be explicitly "source" or "flat"')] };
  const absoluteRoot = path.resolve(root);
  let rootReal;
  try { rootReal = fs.realpathSync.native(absoluteRoot); }
  catch (error) { return { status: 'absent' }; }
  const skillsRoot = path.join(absoluteRoot, 'skills');
  const candidates = [];
  try {
    if (layout === 'flat') {
      const candidate = path.join(skillsRoot, id);
      if (fs.existsSync(candidate) || isLinkPath(candidate)) candidates.push(candidate);
    } else {
      for (const family of FAMILIES) {
        const candidate = path.join(skillsRoot, family, id);
        if (fs.existsSync(candidate) || isLinkPath(candidate)) candidates.push(candidate);
      }
    }
    if (!candidates.length) {
      const parents = layout === 'flat' ? [skillsRoot] : FAMILIES.map(family => path.join(skillsRoot, family));
      for (const parent of parents.filter(dir => fs.existsSync(dir))) {
        for (const name of fs.readdirSync(parent)) {
          if (!IGNORED_ENTRY(name) && hasAlias(path.join(parent, name), id)) candidates.push(path.join(parent, name));
        }
      }
    }
  } catch (error) {
    return { status: 'invalid', errors: [inventoryError('lookup-failed', error.message)] };
  }
  if (!candidates.length) return { status: 'absent' };
  const errors = [];
  if (candidates.length > 1) errors.push(inventoryError('duplicate-id', `Multiple ${layout} registrations for ${id}`));
  if (errors.length) return { status: 'invalid', errors };
  const dir = candidates[0];
  if (!validateSkill(rootReal, dir, path.basename(dir), errors)) return { status: 'invalid', errors };
  return { status: 'present', dir: path.resolve(dir) };
}

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    if (isPackagingNoise(entry.name)) continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(srcPath, destPath);
    else fs.copyFileSync(srcPath, destPath);
  }
}

function isLinkPath(p) {
  try { return fs.lstatSync(p).isSymbolicLink(); } catch (e) { return false; }
}

function pathPresent(p) {
  return isLinkPath(p) || fs.existsSync(p);
}

function removePathSafely(p) {
  if (pathPresent(p)) fs.rmSync(p, { recursive: true, force: true });
}

// `.agents/skills/` is the canonical per-scope store used for deduplication.
// Some hosts consume that path natively (for example Codex project skills),
// while others link from their own native directories (Continue/Hermes).
function getCanonicalSkillsDir({ isGlobal, workspaceRoot, userHome }) {
  return path.join(isGlobal ? userHome : workspaceRoot, '.agents', 'skills');
}

function skillSource(harnessSourceDir) {
  const sourceRoot = path.basename(harnessSourceDir) === 'skills'
    ? path.dirname(harnessSourceDir)
    : harnessSourceDir;
  const layout = fs.existsSync(path.join(sourceRoot, '.claude-plugin', 'plugin.json')) ? 'source' : 'flat';
  const inventory = getSkillInventory(sourceRoot, { layout });
  if (!Array.isArray(inventory)) {
    throw new Error(`Invalid ${layout} skill tree: ${inventory.errors.map(error => error.message).join('; ')}`);
  }
  return { sourceRoot, layout, inventory };
}

function getSkillSourceDir(harnessSourceDir, skillName, source = skillSource(harnessSourceDir)) {
  const result = skillDir(source.sourceRoot, skillName, { layout: source.layout });
  if (result.status !== 'present') {
    const detail = result.errors ? result.errors.map(error => error.message).join('; ') : 'skill is not registered';
    throw new Error(`Cannot resolve skill ${skillName}: ${detail}`);
  }
  return result.dir;
}

function getAvailableSkills(harnessSourceDir) {
  const source = skillSource(harnessSourceDir);
  if (source.layout !== 'source' || !fs.existsSync(path.join(source.sourceRoot, '.git'))) {
    return source.inventory.map(entry => entry.id);
  }
  const tracked = new Set(execFileSync('git', ['ls-files', '-z', '--', 'skills'], {
    cwd: source.sourceRoot, encoding: 'utf8'
  }).split('\0').filter(Boolean).map(file => file.replace(/\\/g, '/')));
  return source.inventory.filter(entry => tracked.has(`${entry.dir}/SKILL.md`)).map(entry => entry.id);
}

function positiveEvalTasks(dir) {
  if (!fs.existsSync(dir)) return [];
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...positiveEvalTasks(full));
    else if (/^positive.*\.ya?ml$/i.test(entry.name)) files.push(full);
  }
  return files;
}

function scalarValue(raw) {
  const value = raw.trim();
  if (value.startsWith('"')) {
    try { return JSON.parse(value); } catch (error) { return null; }
  }
  if (value.startsWith("'")) {
    if (!value.endsWith("'")) return null;
    return value.slice(1, -1).replace(/''/g, "'");
  }
  return value;
}

function simpleYamlFields(raw) {
  const fields = {};
  let section = '';
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const top = line.match(/^([A-Za-z][\w-]*):\s*(.*?)\s*$/);
    if (top) {
      section = top[1];
      fields[section] = scalarValue(top[2]);
      continue;
    }
    const nested = line.match(/^  ([A-Za-z][\w-]*):\s*(.*?)\s*$/);
    if (nested && ['inputs', 'expected'].includes(section)) {
      fields[`${section}.${nested[1]}`] = scalarValue(nested[2]);
    }
  }
  return fields;
}

// Release admission is the shared preflight for generated packages and installs.
// Keep the inventory as the single membership authority; tracked status only
// decides whether a source-tree candidate is approved for release.
function validateReleaseInventory(harnessSourceDir, { requireEvals = fs.existsSync(path.join(path.basename(harnessSourceDir) === 'skills' ? path.dirname(harnessSourceDir) : harnessSourceDir, 'evals')) } = {}) {
  const source = skillSource(harnessSourceDir);
  const admitted = new Set(getAvailableSkills(harnessSourceDir));
  const rejected = source.inventory.filter(entry => !admitted.has(entry.id));
  if (rejected.length) {
    throw new Error(`Untracked skill candidate(s): ${rejected.map(entry => entry.id).join(', ')}`);
  }
  const ids = new Set(source.inventory.map(entry => entry.id));
  const missingRequired = REQUIRED_CORE_SKILLS.filter(id => !ids.has(id));
  if (missingRequired.length) {
    throw new Error(`Cannot remove required Core skill(s): ${missingRequired.join(', ')}`);
  }
  const core = source.inventory.find(entry => entry.id === 'harness-everything');
  const coreRoot = path.join(source.sourceRoot, core.dir);
  const stageSpecPath = path.join(source.sourceRoot, core.dir, 'scripts', 'stage-validate.js');
  let stageSpec;
  try {
    stageSpec = loadCandidateModule(stageSpecPath, fs.realpathSync.native(coreRoot));
  } catch (cause) {
    const reason = cause.code === 'MODULE_NOT_FOUND' ? 'module not found' : `module load failed (${cause.name || 'error'})`;
    throw providerValidatorUnavailable(source.sourceRoot, stageSpecPath, reason, cause);
  }
  if (!stageSpec || typeof stageSpec.releaseProviderManifest !== 'function') {
    throw providerValidatorUnavailable(source.sourceRoot, stageSpecPath, 'releaseProviderManifest export unavailable');
  }
  const providerCheck = stageSpec.releaseProviderManifest({
    skillRoots: source.inventory.map(entry => ({ id: entry.id, root: path.join(source.sourceRoot, entry.dir) })),
  });
  if (!providerCheck.ok) throw new Error(`Invalid release provider manifest: ${providerCheck.errors.join('; ')}`);
  if (requireEvals) {
    const evalsRoot = path.join(source.sourceRoot, 'evals');
    for (const entry of source.inventory) {
      const evalRoot = path.join(evalsRoot, entry.id);
      const evalFile = path.join(evalRoot, 'eval.yaml');
      if (!fs.existsSync(evalFile)) throw new Error(`Missing routing eval for registered skill ${entry.id}: ${path.relative(source.sourceRoot, evalFile)}`);
      const skillText = fs.readFileSync(path.join(source.sourceRoot, entry.dir, 'SKILL.md'), 'utf8');
      const skillMatch = skillText.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
      const skillDescription = skillMatch && simpleYamlFields(skillMatch[1]).description;
      const evalMetadata = simpleYamlFields(fs.readFileSync(evalFile, 'utf8'));
      if (evalMetadata.skill !== entry.id) throw new Error(`Routing eval skill does not match registered skill ${entry.id}`);
      const tasks = positiveEvalTasks(path.join(evalRoot, 'tasks'));
      if (!tasks.length) throw new Error(`Missing positive routing task for registered skill ${entry.id}`);
      for (const taskFile of tasks) {
        const task = simpleYamlFields(fs.readFileSync(taskFile, 'utf8'));
        if (typeof skillDescription !== 'string' || task.description !== skillDescription || typeof task['inputs.prompt'] !== 'string' || !task['inputs.prompt'].trim() || task['expected.should_trigger'] !== 'true') {
          throw new Error(`Invalid positive routing eval for ${entry.id}: ${path.relative(source.sourceRoot, taskFile)}`);
        }
      }
    }
  }
  return source.inventory;
}

function parseFrontmatter(skillMdPath) {
  if (!fs.existsSync(skillMdPath)) return null;
  try {
    const content = fs.readFileSync(skillMdPath, 'utf8');
    const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!match) return null;
    const yaml = match[1];
    const get = (key) => {
      const m = yaml.match(new RegExp(`^${key}:\\s*(.*)$`, 'm'));
      return m ? m[1].trim().replace(/^['"]|['"]$/g, '') : '';
    };
    const getMeta = (key) => {
      const m = yaml.match(new RegExp(`^[ \\t]+${key}:\\s*(.*)$`, 'm'));
      return m ? m[1].trim().replace(/^['"]|['"]$/g, '') : '';
    };
    return {
      name: get('name'),
      description: get('description'),
      author: getMeta('author') || get('author'),
      version: getMeta('version') || get('version'),
      alias: getMeta('alias'),
    };
  } catch (e) {
    return null;
  }
}

function getSkillInfo(harnessSourceDir, skillDirName) {
  const fm = parseFrontmatter(path.join(getSkillSourceDir(harnessSourceDir, skillDirName), 'SKILL.md'));
  if (!fm) return null;
  return { id: skillDirName, name: fm.name || skillDirName, description: fm.description || '' };
}

function isHarnessSkillDir(dirPath) {
  const fm = parseFrontmatter(path.join(dirPath, 'SKILL.md'));
  return !!fm && fm.author === manifest.HARNESS_AUTHOR;
}

function ensureCanonicalSkill({ canonicalDir, skillName, harnessSourceDir }) {
  const dest = path.join(canonicalDir, skillName);
  removePathSafely(dest);
  copyDir(getSkillSourceDir(harnessSourceDir, skillName), dest);
  return dest;
}

function linkOrCopySkill({ dest, canonicalSkillDir, harnessSourceDir, skillName, linkMode }) {
  removePathSafely(dest);
  fs.mkdirSync(path.dirname(dest), { recursive: true });

  if (linkMode === 'copy') {
    copyDir(getSkillSourceDir(harnessSourceDir, skillName), dest);
    return { kind: 'copy' };
  }

  const symlinkType = process.platform === 'win32' ? 'junction' : 'dir';
  try {
    fs.symlinkSync(canonicalSkillDir, dest, symlinkType);
    return { kind: symlinkType === 'junction' ? 'junction' : 'symlink', canonicalPath: canonicalSkillDir };
  } catch (e) {
    if (linkMode === 'symlink') throw new Error(`Failed to create symlink at ${dest}: ${e.message}`);
    copyDir(getSkillSourceDir(harnessSourceDir, skillName), dest);
    return { kind: 'copy' };
  }
}

function installSkillsToTargets({ chosenSkills, targetDirs, harnessSourceDir, packageVersion, canonicalDir, linkMode = 'auto', workspaceRoot, userHome }) {
  // Validate the complete source tree before the first target or canonical-store write.
  const inventory = validateReleaseInventory(harnessSourceDir);
  const source = skillSource(harnessSourceDir);
  const sourceDirs = new Map(source.inventory.map(entry => [entry.id, path.join(source.sourceRoot, entry.dir)]));
  const admitted = new Set(getAvailableSkills(harnessSourceDir));
  for (const skillName of chosenSkills) {
    if (!sourceDirs.has(skillName) || !admitted.has(skillName)) throw new Error(`Cannot install unregistered or untracked skill: ${skillName}`);
  }
  const registered = new Set(inventory.map(entry => entry.id));
  for (const target of targetDirs) {
    const prior = manifest.readManifest(target.manifestPath);
    for (const entry of prior.skills || []) {
      if (registered.has(entry.id) || path.resolve(entry.dirPath || '') !== path.resolve(target.path, entry.id || '')) continue;
      removeSkill({ ...entry, scope: 'refresh', parentPath: target.path, manifestPath: target.manifestPath }, { workspaceRoot, userHome });
    }
  }
  const useCanonical = !!canonicalDir && linkMode !== 'copy';
  // A folder with the name of our skill that we did not write is the user's own skill.
  const places = [...(useCanonical ? [canonicalDir] : []), ...targetDirs.map(target => target.path)];
  const tracked = new Map(targetDirs.flatMap(target => (manifest.readManifest(target.manifestPath).skills || []).map(entry => [entry.dirPath, entry.canonicalPath])));
  chosenSkills = chosenSkills.filter(skillName => {
    const own = places.map(place => path.join(place, skillName)).find(dir => pathPresent(dir) && (isLinkPath(dir)
      ? ![tracked.get(dir), canonicalDir && path.join(canonicalDir, skillName)].some(ours => ours && path.resolve(ours) === path.resolve(path.dirname(dir), fs.readlinkSync(dir)))
      : !isHarnessSkillDir(dir)));
    if (own) console.warn(`  ⚠️ Kept your own skill, and did not install ours with the same name: ${displayPath(own, workspaceRoot)}`);
    return !own;
  });
  const canonicalSkillDirs = {};
  const fallbackCopies = new Set();
  if (useCanonical) {
    const previousLinks = new Set(tracked.values());
    for (const skillName of chosenSkills) {
      const dir = path.join(canonicalDir, skillName);
      if (linkMode === 'auto' && (!pathPresent(dir) || previousLinks.has(dir))) fallbackCopies.add(dir);
      canonicalSkillDirs[skillName] = ensureCanonicalSkill({ canonicalDir, skillName, harnessSourceDir });
    }
  }

  for (const target of targetDirs) {
    fs.mkdirSync(target.path, { recursive: true });
    const refSrc = path.join(harnessSourceDir, 'references');
    if (fs.existsSync(refSrc)) {
      const refDest = path.join(path.dirname(target.manifestPath), 'references');
      manifest.removeReferences(path.dirname(target.manifestPath), { replace: true });
      copyDir(refSrc, refDest);
    }

    const targetIsCanonical = useCanonical && path.resolve(target.path) === path.resolve(canonicalDir);
    let linked = 0;
    for (const skillName of chosenSkills) {
      const dest = path.join(target.path, skillName);
      let result;
      if (!useCanonical) {
        removePathSafely(dest);
      copyDir(sourceDirs.get(skillName), dest);
        result = { kind: 'copy' };
      } else if (targetIsCanonical) {
        result = { kind: 'copy' };
      } else {
        result = linkOrCopySkill({ dest, canonicalSkillDir: canonicalSkillDirs[skillName], harnessSourceDir, skillName, linkMode });
      }
      manifest.recordSkillInstall(target.manifestPath, packageVersion, skillName, dest, result);
      if (targetIsCanonical || result.canonicalPath) fallbackCopies.delete(canonicalSkillDirs[skillName]);
      if (result.kind !== 'copy') linked++;
    }
    const where = linked ? ` (${linked === chosenSkills.length ? 'links' : `${linked} links`} to ${displayPath(canonicalDir, workspaceRoot)}/)` : '';
    console.log(`  ✅ ${chosenSkills.length} ${chosenSkills.length === 1 ? 'skill' : 'skills'}: ${target.label}${where}`);
  }
  // Another host may still link to a copy that this install no longer needs.
  if (fallbackCopies.size && workspaceRoot && userHome) {
    for (const entry of getInstalledSkills(workspaceRoot, userHome, { includeLegacy: false })) {
      fallbackCopies.delete(entry.canonicalPath || entry.dirPath);
    }
    for (const dir of fallbackCopies) removePathSafely(dir);
  }
}

// The current id for a name a user typed; an old name resolves through its alias.
function currentSkillId(harnessSourceDir, name) {
  const source = skillSource(harnessSourceDir);
  const result = skillDir(source.sourceRoot, name, { layout: source.layout });
  return result.status === 'present' ? path.basename(result.dir) : null;
}

function installAgentsToTarget({ target, harnessSourceDir, packageVersion, renameMap }) {
  const sourceDir = path.join(getSkillSourceDir(harnessSourceDir, 'team-run'), 'agents');
  if (!fs.existsSync(sourceDir) || !target || !target.path || !target.manifestPath) return;

  fs.mkdirSync(target.path, { recursive: true });
  let added = 0;
  const trackedAgents = new Map((manifest.readManifest(target.manifestPath).agents || []).map(agent => [agent.filePath, agent]));
  const trackedPaths = new Set(trackedAgents.keys());
  for (const entry of fs.readdirSync(sourceDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
    const sourcePath = path.join(sourceDir, entry.name);
    const destPath = path.join(target.path, entry.name);
    const source = fs.readFileSync(sourcePath, 'utf8');
    if (fs.existsSync(destPath)) {
      const existing = fs.readFileSync(destPath, 'utf8');
      if (source !== existing) {
        const { isShippedAgent, guidanceHash } = require('./shipped');
        const recorded = trackedAgents.get(destPath);
        if (!recorded || (recorded.sha256 !== guidanceHash(existing) && !isShippedAgent(existing))) {
          console.warn(`  ⚠️ Preserved existing agent without overwrite: ${displayPath(destPath)}`);
          continue;
        }
        fs.writeFileSync(destPath, source, 'utf8');
      }
      if (!trackedPaths.has(destPath)) {
        console.warn(`  ⚠️ Preserved pre-existing identical agent without claiming ownership: ${displayPath(destPath)}`);
        continue;
      }
    } else {
      fs.copyFileSync(sourcePath, destPath);
      added++;
    }
    const agentInfo = parseFrontmatter(sourcePath);
    const agentName = (agentInfo && agentInfo.name) || entry.name.replace(/\.md$/i, '');
    manifest.recordAgentInstall(target.manifestPath, packageVersion, agentName, destPath,
      require('./shipped').guidanceHash(source));
  }

  if (added) console.log(`  ✅ ${added} agents: ${target.label}`);

  // Only agents this installer recorded are touched. The old file may hold user edits, so it is
  // set aside under a name no host loads instead of being deleted.
  const { agents: renamedAgents } = renameMap || require('./rename-map').loadRenameMap();
  for (const filePath of trackedPaths) {
    const next = renamedAgents[path.basename(filePath, '.md')];
    if (!next || path.dirname(filePath) !== path.resolve(target.path) || !fs.existsSync(path.join(sourceDir, `${next}.md`))) continue;
    if (fs.existsSync(filePath)) {
      console.log(`  ✅ Replaced agent ${path.basename(filePath)} with ${next}.md (old copy: ${displayPath(require('./workspace').setAside(filePath))})`);
    }
    manifest.removeAgentFromManifest(target.manifestPath, filePath);
  }
}

function manifestTrackedSkills(manifestPath, scopeLabel) {
  const data = manifest.readManifest(manifestPath);
  const results = [];
  for (const entry of data.skills || []) {
    const linked = isLinkPath(entry.dirPath);
    if (!linked && (!fs.existsSync(entry.dirPath) || !isHarnessSkillDir(entry.dirPath))) continue;
    results.push({
      id: entry.id,
      scope: scopeLabel,
      dirPath: entry.dirPath,
      parentPath: path.dirname(entry.dirPath),
      manifestPath,
      canonicalPath: entry.canonicalPath || null,
    });
  }
  return results;
}

// A name that ships now or shipped before it was renamed.
let shippedNames;
function isShippedSkillName(name) {
  shippedNames ??= new Set([...getAvailableSkills(path.resolve(__dirname, '..', '..')), ...Object.keys(require('./rename-map').loadRenameMap().skills || {})]);
  return shippedNames.has(name);
}

function getInstalledSkills(workspaceRoot, userHome, opts = {}) {
  const includeLegacy = opts.includeLegacy !== false;
  const results = [];
  const globalAgentsDir = path.join(userHome, '.agents');

  const manifestHomes = [
    { home: path.join(workspaceRoot, '.claude'), scope: 'local (Claude)' },
    { home: path.join(workspaceRoot, '.cursor'), scope: 'local (Cursor)' },
    { home: path.join(workspaceRoot, '.github'), scope: 'local (Copilot)' },
    { home: path.join(workspaceRoot, '.codex'), scope: 'local (Codex)' },
    { home: path.join(workspaceRoot, '.continue'), scope: 'local (Continue)' },
    { home: path.join(workspaceRoot, '.hermes'), scope: 'local (Hermes)' },
    { home: path.join(userHome, '.claude'), scope: 'global' },
    { home: globalAgentsDir, scope: 'global' },
    { home: path.join(userHome, '.continue'), scope: 'global' },
    { home: path.join(userHome, '.hermes'), scope: 'global' },
  ];
  for (const { home, scope } of manifestHomes) {
    results.push(...manifestTrackedSkills(manifest.getManifestPath(home), scope));
  }

  if (!includeLegacy) return results;

  const legacyDirs = [
    { path: path.join(workspaceRoot, '.harness', 'skills'), scope: 'local (legacy .harness)', manifestPath: manifest.getManifestPath(path.join(workspaceRoot, '.claude')) },
    { path: path.join(workspaceRoot, '.claude', 'harness-everything', 'skills'), scope: 'local (Claude legacy erroneous path)', manifestPath: manifest.getManifestPath(path.join(workspaceRoot, '.claude')) },
    { path: path.join(workspaceRoot, '.cursor', 'skills'), scope: 'local (Cursor)', manifestPath: manifest.getManifestPath(path.join(workspaceRoot, '.cursor')) },
    { path: path.join(workspaceRoot, '.github', 'skills'), scope: 'local (Copilot)', manifestPath: manifest.getManifestPath(path.join(workspaceRoot, '.github')) },
    { path: path.join(workspaceRoot, '.codex', 'skills'), scope: 'local (Codex legacy .codex path)', manifestPath: manifest.getManifestPath(path.join(workspaceRoot, '.codex')) },
    { path: path.join(workspaceRoot, '.agents', 'skills'), scope: 'local (shared Agent Skills)', manifestPath: manifest.getManifestPath(path.join(workspaceRoot, '.codex')) },
    { path: path.join(workspaceRoot, '.continue', 'skills'), scope: 'local (Continue)', manifestPath: manifest.getManifestPath(path.join(workspaceRoot, '.continue')) },
    { path: path.join(globalAgentsDir, 'skills'), scope: 'global', manifestPath: manifest.getManifestPath(globalAgentsDir) },
    { path: path.join(userHome, '.continue', 'skills'), scope: 'global', manifestPath: manifest.getManifestPath(path.join(userHome, '.continue')) },
    { path: path.join(userHome, '.hermes', 'skills'), scope: 'global', manifestPath: manifest.getManifestPath(path.join(userHome, '.hermes')) },
  ];

  const known = new Set(results.flatMap(r => r.canonicalPath ? [r.dirPath, r.canonicalPath] : [r.dirPath]));
  // Without a manifest entry the author alone proves nothing: the same author writes other skills too.
  for (const item of legacyDirs) {
    if (!fs.existsSync(item.path) || fs.lstatSync(path.dirname(item.path)).isSymbolicLink()) continue;
    try {
      const entries = fs.readdirSync(item.path, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory() || !isShippedSkillName(entry.name)) continue;
        const dirPath = path.join(item.path, entry.name);
        if (known.has(dirPath)) continue;
        if (isHarnessSkillDir(dirPath)) {
          results.push({ id: entry.name, scope: item.scope, dirPath, parentPath: item.path, manifestPath: item.manifestPath });
          known.add(dirPath);
        }
      }
    } catch (e) {
      // Ignore unreadable fallback directories.
    }
  }
  return results;
}

function getInstalledAgents(workspaceRoot, userHome) {
  const homes = [
    { home: path.join(workspaceRoot, '.claude'), scope: 'local (Claude)' },
    { home: path.join(userHome, '.claude'), scope: 'global (Claude)' },
  ];
  const results = [];
  for (const { home, scope } of homes) {
    const manifestPath = manifest.getManifestPath(home);
    const data = manifest.readManifest(manifestPath);
    for (const entry of data.agents || []) {
      if (entry.filePath && fs.existsSync(entry.filePath)) results.push({ ...entry, scope, manifestPath });
    }
  }
  return results;
}

function removeSkill(entry, ctx = {}) {
  const wasLink = isLinkPath(entry.dirPath);
  // A link that leads somewhere else by now belongs to the user.
  if (wasLink && entry.canonicalPath && path.resolve(path.dirname(entry.dirPath), fs.readlinkSync(entry.dirPath)) !== path.resolve(entry.canonicalPath)) {
    if (entry.manifestPath) manifest.removeSkillFromManifest(entry.manifestPath, entry.dirPath);
    return;
  }
  removePathSafely(entry.dirPath);
  if (entry.manifestPath) manifest.removeSkillFromManifest(entry.manifestPath, entry.dirPath);

  if (!ctx.workspaceRoot || !ctx.userHome) return;

  if (wasLink && entry.canonicalPath) {
    const stillInUse = getInstalledSkills(ctx.workspaceRoot, ctx.userHome, { includeLegacy: false }).some(
      s => s.dirPath === entry.canonicalPath || s.canonicalPath === entry.canonicalPath
    );
    // The folder behind our link can hold a skill of the user by now.
    if (!stillInUse && isHarnessSkillDir(entry.canonicalPath)) removePathSafely(entry.canonicalPath);
  } else if (!wasLink) {
    const dependents = getInstalledSkills(ctx.workspaceRoot, ctx.userHome, { includeLegacy: false }).filter(
      s => s.canonicalPath === entry.dirPath
    );
    for (const dep of dependents) {
      removePathSafely(dep.dirPath);
      if (dep.manifestPath) manifest.removeSkillFromManifest(dep.manifestPath, dep.dirPath);
    }
  }
}

function removeAgent(entry) {
  if (entry.filePath && fs.existsSync(entry.filePath)) {
    const source = path.join(getSkillSourceDir(path.resolve(__dirname, '..', '..'), 'team-run'), 'agents', path.basename(entry.filePath));
    if (fs.existsSync(source) && fs.readFileSync(source, 'utf8') === fs.readFileSync(entry.filePath, 'utf8')) fs.unlinkSync(entry.filePath);
    else {
      console.log(`  Kept a changed or older agent under another name: ${displayPath(require('./workspace').setAside(entry.filePath))}`);
    }
  }
  if (entry.manifestPath) manifest.removeAgentFromManifest(entry.manifestPath, entry.filePath);
}

module.exports = {
  copyDir,
  FAMILIES,
  REQUIRED_CORE_SKILLS,
  RESERVED_TOPIC_DIRS,
  getSkillInventory,
  skillDir,
  getAvailableSkills,
  validateReleaseInventory,
  getSkillInfo,
  isHarnessSkillDir,
  isShippedSkillName,
  isLinkPath,
  pathPresent,
  getCanonicalSkillsDir,
  installSkillsToTargets,
  installAgentsToTarget,
  currentSkillId,
  getInstalledSkills,
  getInstalledAgents,
  removeSkill,
  removeAgent,
};

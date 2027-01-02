// Tracks exactly what this package installed, so uninstall can remove
// precisely those paths instead of sweeping shared directories that may also
// hold content from other tools, the user's own manual additions, or
// experience-review's locally-generated skills.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PACKAGE_NAME = 'harness-everything';
const HARNESS_AUTHOR = 'Miya Daniel';
const HARNESS_DIR_NAME = 'harness-everything';
// Every file that any version copied into references/. The folder itself may also hold files of the user.
const REFERENCE_FILES = ['definition-of-done.md', 'performance-checklist.md', 'platform-advisory-template.md', 'security-checklist.md'];
// SHA-256 of every version of the files that install copied into references/, with LF line ends.
// They are here because this file is also packaged on its own, without its neighbours.
const REFERENCES = new Set([
  'd1c75d2ae65d2c7a9cd01f93fa8de63e00e75f2fe5d08be224d576157054dcee',
  '628539583b7f515f84d0b8e4f4210ccdc0449afd31901149a078209f0769e654',
  '3d2b5cb13108ff4c4d8ac9f6fd1708c8b8fe9e7a811fbb96477912fb4fef04da',
  '5e3a1d89c228a8218a1017442577809a650e6e87e3a31faa1fccc1bba1e19848',
  '6e59ac0b94624b57a0365105cf92058b92ee3a588ab8afc5054723ef8e4d18ca',
  'a8bbff3b1ac9122985e98fbe9a8fa09cd8ad53b190bac7f8f0f63687900f7d7a',
  '175beb903d132b5ba054d6e6b13b9bcc80bdfff984eeac487d43f3aa0469f19c',
]);
const isShippedReference = text => REFERENCES.has(crypto.createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex'));

function getHarnessDir(homeDir) {
  return path.join(homeDir, HARNESS_DIR_NAME);
}

function getManifestPath(homeDir) {
  return path.join(getHarnessDir(homeDir), 'manifest.json');
}

function readManifest(manifestPath) {
  if (!fs.existsSync(manifestPath)) return { package: PACKAGE_NAME, skills: [], agents: [] };
  try {
    const data = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (!Array.isArray(data.skills)) data.skills = [];
    if (!Array.isArray(data.agents)) data.agents = [];
    return data;
  } catch (e) {
    return { package: PACKAGE_NAME, skills: [], agents: [] };
  }
}

function writeManifest(manifestPath, data) {
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.writeFileSync(manifestPath, JSON.stringify(data, null, 2), 'utf8');
}

function isManifestEmpty(data) {
  return (data.skills || []).length === 0 &&
    (data.generated || []).length === 0 &&
    (data.agents || []).length === 0;
}

// Removes the reference files we shipped and nothing else. The content decides, not the path: the folder can
// lead somewhere else, and a file with one of our names can be changed or a link. With `replace` something of
// the user that is in the way gets another name; otherwise it stays.
function removeReferences(harnessDir, { replace = false } = {}) {
  const dir = path.join(harnessDir, 'references');
  const clear = (file, ours) => {
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!stat) return;
    if (stat.isFile() && ours && isShippedReference(fs.readFileSync(file, 'utf8'))) fs.unlinkSync(file);
    else if (replace) console.log(`  Kept your own file under another name: ${require('./workspace').setAside(file)}`);
  };
  if (!fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) { clear(dir, false); return; }
  for (const file of REFERENCE_FILES) clear(path.join(dir, file), true);
  if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
}

// `references/` is copied by the installer into the same Harness-owned
// bookkeeping directory as manifest.json. Once the manifest contains no
// owned artifacts, the manifest and the reference files we shipped can go.
function removeManifestArtifactsIfEmpty(manifestPath, data) {
  if (!isManifestEmpty(data)) return false;
  if (fs.existsSync(manifestPath)) fs.unlinkSync(manifestPath);
  const harnessDir = path.dirname(manifestPath);
  removeReferences(harnessDir);
  try {
    if (fs.existsSync(harnessDir) && fs.readdirSync(harnessDir).length === 0) fs.rmdirSync(harnessDir);
  } catch (e) {
    // Another owned runtime artifact may still live here; leave it intact.
  }
  return true;
}

function recordSkillInstall(manifestPath, packageVersion, skillId, dirPath, linkInfo = {}) {
  const data = readManifest(manifestPath);
  data.package = PACKAGE_NAME;
  data.version = packageVersion;
  data.updatedAt = new Date().toISOString();
  const idx = data.skills.findIndex(s => s.dirPath === dirPath);
  const entry = { id: skillId, dirPath, installedAt: new Date().toISOString() };
  if (linkInfo.kind && linkInfo.kind !== 'copy') {
    entry.kind = linkInfo.kind;
    entry.canonicalPath = linkInfo.canonicalPath;
  }
  if (idx !== -1) data.skills[idx] = entry;
  else data.skills.push(entry);
  writeManifest(manifestPath, data);
}

function recordAgentInstall(manifestPath, packageVersion, agentId, filePath, sha256) {
  const data = readManifest(manifestPath);
  data.package = PACKAGE_NAME;
  data.version = packageVersion;
  data.updatedAt = new Date().toISOString();
  const idx = data.agents.findIndex(agent => agent.filePath === filePath);
  const entry = { id: agentId, filePath, installedAt: new Date().toISOString(), ...(sha256 ? { sha256 } : {}) };
  if (idx !== -1) data.agents[idx] = entry;
  else data.agents.push(entry);
  writeManifest(manifestPath, data);
}

function recordGeneratedSkill(manifestPath, skillId, dirPath, description, triggers = []) {
  const data = readManifest(manifestPath);
  if (!Array.isArray(data.generated)) data.generated = [];
  data.updatedAt = new Date().toISOString();
  const idx = data.generated.findIndex(s => s.dirPath === dirPath || s.id === skillId);
  const entry = {
    id: skillId,
    dirPath,
    description,
    triggers: Array.isArray(triggers) ? triggers : [],
    generatedAt: new Date().toISOString()
  };
  if (idx !== -1) data.generated[idx] = { ...data.generated[idx], ...entry };
  else data.generated.push(entry);
  writeManifest(manifestPath, data);
}

function removeGeneratedSkill(manifestPath, dirPath) {
  if (!fs.existsSync(manifestPath)) return;
  const data = readManifest(manifestPath);
  if (!Array.isArray(data.generated)) return;
  data.generated = data.generated.filter(s => s.dirPath !== dirPath);
  if (!removeManifestArtifactsIfEmpty(manifestPath, data)) writeManifest(manifestPath, data);
}

function removeSkillFromManifest(manifestPath, dirPath) {
  if (!fs.existsSync(manifestPath)) return;
  const data = readManifest(manifestPath);
  data.skills = data.skills.filter(s => s.dirPath !== dirPath);
  if (!removeManifestArtifactsIfEmpty(manifestPath, data)) writeManifest(manifestPath, data);
}

function removeAgentFromManifest(manifestPath, filePath) {
  if (!fs.existsSync(manifestPath)) return;
  const data = readManifest(manifestPath);
  data.agents = data.agents.filter(agent => agent.filePath !== filePath);
  if (!removeManifestArtifactsIfEmpty(manifestPath, data)) writeManifest(manifestPath, data);
}

module.exports = {
  PACKAGE_NAME,
  HARNESS_AUTHOR,
  HARNESS_DIR_NAME,
  REFERENCE_FILES,
  removeReferences,
  isShippedReference,
  getHarnessDir,
  getManifestPath,
  readManifest,
  writeManifest,
  recordSkillInstall,
  recordAgentInstall,
  recordGeneratedSkill,
  removeGeneratedSkill,
  removeSkillFromManifest,
  removeAgentFromManifest,
};

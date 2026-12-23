#!/usr/bin/env node
/**
 * Compare the checked-out skill catalog and SKILL.md path references with a
 * named release tag. This keeps a release-to-release file-tree claim backed by
 * Git objects instead of by the current working tree alone.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { extractCandidates, checkSkillReferences } = require('./reference-check');
const { getSkillInventory } = require('../scripts/lib/skills');

const root = path.resolve(__dirname, '..');
const tagIndex = process.argv.indexOf('--tag');

// A hard-coded baseline silently rots: it stayed on v0.3.3-beta while the
// package moved to 0.3.6, so every run compared the tree against a release
// three weeks old and still reported PASSED (issue #39). Derive it instead.
function latestTag() {
  try {
    return git(['describe', '--tags', '--abbrev=0']);
  } catch (err) {
    try {
      return git(['for-each-ref', '--sort=-creatordate', '--format=%(refname:short)', '--count=1', 'refs/tags']);
    } catch (inner) {
      return '';
    }
  }
}

const tag = tagIndex !== -1
  ? process.argv[tagIndex + 1]
  : (process.env.HARNESS_RELEASE_TAG || latestTag());

if (!tag) {
  console.error('No release tag to compare against. Pass --tag <tag>, set HARNESS_RELEASE_TAG, or fetch tags (actions/checkout needs fetch-depth: 0).');
  process.exit(2);
}
const ignoredPrefixes = new Set(['.claude', '.github', '.cursor', '.codex', '.continue', 'tasks', 'memories', 'specs', 'docs', 'evals']);
const rootPrefixes = new Set(['hooks', 'harness-everything', 'spec-write', 'ticket-split', 'bin', 'ci', 'skill-write', 'experience-review']);
const releaseRenames = new Map([
  ['build-multi-agent-system', 'agent-workspace-scaffold'],
  ['create-agent-launcher', 'agent-workspace-scaffold']
]);

function logicalSkillName(skill) {
  return releaseRenames.get(skill) || skill;
}

function compareSkillCatalogs(tagSkills, currentSkills) {
  const releaseLogical = new Set(tagSkills.map(logicalSkillName));
  const currentLogical = new Set(currentSkills.map(logicalSkillName));
  const missing = [...releaseLogical].filter(skill => !currentLogical.has(skill)).sort();
  const additions = [...new Set(currentSkills.filter(skill => !releaseLogical.has(logicalSkillName(skill))))].sort();
  return { missing, additions, exitCode: missing.length ? 1 : 0 };
}

function formatAdditions(additions) {
  return additions.length ? `Additions since release tag: ${additions.join(', ')}` : '';
}

function git(args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
}

function tagFiles(scope) {
  return new Set(git(['ls-tree', '-r', '--name-only', tag, '--', scope]).split(/\r?\n/).filter(Boolean));
}

function tagSkills() {
  return git(['ls-tree', '-d', '--name-only', tag]).split(/\r?\n/)
    .filter(name => name && !name.startsWith('.') && tagFiles(name).has(`${name}/SKILL.md`));
}

function currentFiles(skillDir) {
  const result = new Set();
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) result.add(path.relative(skillDir, full).replace(/\\/g, '/'));
    }
  }
  walk(skillDir);
  return result;
}

function resolveTagReference(skillDir, reference, allFiles) {
  let ref = reference.replace(/\\/g, '/');
  if (ref.includes('<') && !ref.startsWith('<this-skill-dir>/') && !ref.startsWith('<skills-repo-root>/')) return null;
  ref = ref.replace(/^<this-skill-dir>\//, '').replace(/^<skills-repo-root>\//, '');
  if (!ref.includes('/')) return allFiles.has(ref) ? ref : (allFiles.has(`${skillDir}/${ref}`) ? `${skillDir}/${ref}` : null);
  if (ref.startsWith('./') || ref.startsWith('../')) return path.posix.normalize(`${skillDir}/${ref}`);
  const first = ref.split('/')[0];
  if (ignoredPrefixes.has(first)) return null;
  if (rootPrefixes.has(first) || allFiles.has(`${first}/SKILL.md`)) return ref;
  return `${skillDir}/${ref}`;
}

function main() {
  let tagRoot;
  try {
    tagRoot = tagSkills();
  } catch (err) {
    console.error(`Release tag ${tag} is unavailable: ${err.message.trim()}`);
    process.exit(2);
  }
  const inventory = getSkillInventory(root, { layout: 'source' });
  if (!Array.isArray(inventory)) {
    console.error(`Invalid source skill tree: ${inventory.errors.map(error => error.message).join('; ')}`);
    process.exit(1);
  }
  const currentDirs = new Map(inventory.map(skill => [skill.id, path.join(root, skill.dir)]));
  const current = new Set(currentDirs.keys());
  const comparison = compareSkillCatalogs(tagRoot, [...current]);
  console.log(`Release ${tag}: ${tagRoot.length} skill(s); current tree: ${current.size} skill(s).`);
  const additionsLine = formatAdditions(comparison.additions);
  if (additionsLine) console.log(additionsLine);
  if (comparison.exitCode !== 0) {
    console.error(`Missing from current tree: ${comparison.missing.join(', ')}`);
    process.exit(comparison.exitCode);
  }

  let references = 0;
  let failures = 0;
  const allFiles = new Set(git(['ls-tree', '-r', '--name-only', tag]).split(/\r?\n/).filter(Boolean));
  const tagDocuments = [...allFiles]
    .filter(file => file.endsWith('/SKILL.md'))
    .filter(file => tagRoot.includes(file.split('/')[0]));
  for (const document of tagDocuments) {
    const skill = path.posix.dirname(document);
    const skillText = git(['show', `${tag}:${document}`]);
    for (const reference of extractCandidates(skillText)) {
      const resolved = resolveTagReference(skill, reference, allFiles);
      if (!resolved) continue;
      references++;
      if (!allFiles.has(resolved)) {
        console.warn(`BASELINE NOTE ${skill}/SKILL.md -> ${reference} (missing ${resolved} in ${tag})`);
        failures++;
      }
    }
  }
  for (const skill of tagRoot) {
    const files = tagFiles(skill);
    const currentSkill = current.has(skill) ? skill : releaseRenames.get(skill);
    const sourceFiles = currentSkill && current.has(currentSkill) ? currentFiles(currentDirs.get(currentSkill)) : new Set();
    const renameNote = currentSkill && currentSkill !== skill ? ` (renamed to ${currentSkill})` : '';
    console.log(`  ${skill}: ${files.size} file(s) in ${tag}; ${sourceFiles.size} file(s) in current source${renameNote}`);
  }
  console.log(`Checked ${references} release-tag skill reference(s).`);
  if (failures) {
    console.warn(`RELEASE BASELINE NOTE: ${failures} historical reference(s) in ${tag} do not resolve; current-tree references are gated separately.`);
  }
  const currentReferences = checkSkillReferences(root);
  console.log(`Checked ${currentReferences.references} current skill path reference(s).`);
  for (const failure of currentReferences.failures) {
    console.error(`CURRENT FAIL ${failure.skill}/SKILL.md -> ${failure.reference} (missing ${failure.target})`);
  }
  if (currentReferences.failures.length) {
    console.error(`CURRENT RELEASE CHECK FAILED: ${currentReferences.failures.length} dangling reference(s).`);
    process.exit(1);
  }
  const additionLabel = comparison.additions.length === 1 ? 'addition' : 'additions';
  console.log(`RELEASE SKILL BASELINE PASSED for ${tag}: all ${tagRoot.length} release-tag skills remain present; current source has ${current.size} skill(s), including ${comparison.additions.length} ${additionLabel} not yet in the tag.`);
}

if (require.main === module) main();

module.exports = { compareSkillCatalogs, formatAdditions };

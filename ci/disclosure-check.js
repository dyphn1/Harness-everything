#!/usr/bin/env node
/**
 * Progressive-disclosure checks for the skill catalog.
 *
 * The top-level SKILL.md is the routed contract. Workflow docs explain the
 * behavior in plain language, and references/guides hold detail that is
 * loaded only when needed. Keeping these checks separate makes the policy
 * usable from consistency-check.js and from focused mechanism tests.
 */

const fs = require('fs');
const path = require('path');
const { getSkillInventory } = require('../scripts/lib/skills');

const DEFAULT_ROOT = path.resolve(__dirname, '..');
const DEFAULT_MIN_MERMAID = 1;

function discoverSkills(root) {
  const inventory = getSkillInventory(root, { layout: 'source' });
  if (!Array.isArray(inventory)) throw new Error(`Invalid canonical skill inventory: ${inventory.errors.map(error => error.message).join('; ')}`);
  return inventory;
}

function discoverWorkflowDocs(root) {
  const dir = path.join(root, 'docs', 'skills', 'catalog');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.md'))
    .map(entry => entry.name.slice(0, -3))
    .sort();
}

function bodyWithoutFrontmatter(raw) {
  return raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trim();
}

function mermaidBlocks(text) {
  const blocks = [];
  const re = /```mermaid\s*\r?\n([\s\S]*?)\r?\n```/gi;
  let match;
  while ((match = re.exec(text)) !== null) blocks.push(match[1].trim());
  return blocks;
}

function isMeaningfulMermaid(block) {
  if (!block) return false;
  const lines = block.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines.length < 2) return false;
  const edgeTokens = ['-.->', '-..->', '==>', '-->', '->>', '---', '-.-', '~~~', '-..-'];
  for (const line of lines.slice(1)) {
    let nesting = 0;
    let quote = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"' && line[i - 1] !== '\\') {
        quote = !quote;
        continue;
      }
      if (quote) continue;
      if ('([{'.includes(char)) {
        nesting++;
        continue;
      }
      if (')]}'.includes(char)) {
        nesting = Math.max(0, nesting - 1);
        continue;
      }
      if (nesting !== 0) continue;
      if (edgeTokens.some(token => line.startsWith(token, i))) return true;
    }
  }
  return false;
}

function deepDivePointers(body) {
  const pointers = [];
  const re = /^Deep dive:\s*(.+)$/gim;
  let match;
  while ((match = re.exec(body)) !== null) {
    const line = match[1]
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$2')
      .replace(/`/g, '');
    pointers.push(...line.split(/\s+\+\s+/).map(value => value.trim()).filter(Boolean));
  }
  return pointers;
}

function cleanPointer(pointer) {
  return pointer.replace(/[),.;:]+$/, '').trim();
}

function isInside(root, target) {
  const relative = path.relative(path.resolve(root), path.resolve(target));
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function globRegExp(segment) {
  const escaped = segment.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${escaped.replace(/\*/g, '.*').replace(/\?/g, '.')}$`);
}

function globMatches(root, base, segments) {
  if (!isInside(root, base)) return false;
  if (!segments.length) return fs.existsSync(base);
  if (!fs.existsSync(base) || !fs.statSync(base).isDirectory()) return false;

  const [segment, ...rest] = segments;
  if (!segment) return globMatches(root, base, rest);
  if (!segment.includes('*') && !segment.includes('?')) {
    const next = path.resolve(base, segment);
    return isInside(root, next) && globMatches(root, next, rest);
  }

  const pattern = globRegExp(segment);
  return fs.readdirSync(base).some(entry => pattern.test(entry) && globMatches(root, path.join(base, entry), rest));
}

function pointerTarget(root, skill, pointer, skills) {
  const clean = cleanPointer(pointer);
  const records = skills.some(candidate => typeof candidate === 'string')
    ? getSkillInventory(root, { layout: 'source' })
    : skills;
  const match = clean.match(/^<([^>/]+)>\/(.*)$/);
  if (match && match[1] === 'skills-repo-root') return path.resolve(root, match[2]);
  if (match && match[1] === 'this-skill-dir') {
    const skillRecord = Array.isArray(records) && records.find(candidate => candidate.id === (typeof skill === 'string' ? skill : skill.id));
    return path.resolve(root, skillRecord ? skillRecord.dir : typeof skill === 'string' ? skill : skill.dir, match[2]);
  }
  const first = clean.split('/')[0];
  const record = Array.isArray(records) && records.find(candidate => candidate.id === first);
  if (record) return path.resolve(root, record.dir, clean.slice(first.length).replace(/^\//, ''));
  const skillRecord = Array.isArray(records) && records.find(candidate => candidate.id === (typeof skill === 'string' ? skill : skill.id));
  if (skillRecord) return path.resolve(root, skillRecord.dir, clean);
  return path.resolve(root, typeof skill === 'string' ? skill : skill.dir, clean);
}

function pointerResolves(root, skill, pointer, skills) {
  const clean = cleanPointer(pointer);
  const wildcard = clean.search(/[?*]/);
  if (wildcard === -1) {
    const target = pointerTarget(root, skill, clean, skills);
    return isInside(root, target) && fs.existsSync(target);
  }

  const slash = clean.lastIndexOf('/', wildcard);
  const basePointer = slash === -1 ? '.' : clean.slice(0, slash + 1);
  const pattern = clean.slice(slash + 1);
  const base = pointerTarget(root, skill, basePointer, skills);
  return globMatches(root, base, pattern.split('/'));
}

function checkDisclosure(root = DEFAULT_ROOT, options = {}) {
  const minMermaid = options.minMermaid === undefined ? DEFAULT_MIN_MERMAID : options.minMermaid;
  const skills = discoverSkills(root);
  const workflows = discoverWorkflowDocs(root);
  const failures = [];
  const add = (check, detail) => failures.push({ check, detail });

  const skillSet = new Set(skills.map(skill => skill.id));
  for (const record of skills) {
    const skill = record.id;
    const skillPath = path.join(root, record.dir, 'SKILL.md');
    const raw = fs.readFileSync(skillPath, 'utf8');
    const body = bodyWithoutFrontmatter(raw);
    const refsDir = path.join(root, record.dir, 'references');
    if (!fs.existsSync(refsDir) || !fs.statSync(refsDir).isDirectory()) {
      add(`${skill}: references directory`, 'missing references/ for lazy-loaded detail');
    }

    const pointers = deepDivePointers(body);
    if (pointers.length === 0) {
      add(`${skill}: Deep dive pointer`, 'SKILL.md must name one lazy-loaded entry point');
    } else {
      for (const pointer of pointers) {
        if (!pointerResolves(root, record, pointer, skills)) {
          add(`${skill}: Deep dive pointer resolves`, `${pointer} does not resolve from ${skill}/SKILL.md`);
        }
      }
    }

    if (/```mermaid\b/i.test(body)) {
      add(`${skill}: no Mermaid in SKILL.md`, 'put diagram source in docs/skills/catalog/<skill>.md');
    }
  }

  for (const skill of skills) {
    const workflowPath = path.join(root, 'docs', 'skills', 'catalog', `${skill.id}.md`);
    if (!fs.existsSync(workflowPath)) {
      add(`${skill.id}: workflow document`, `missing docs/skills/catalog/${skill.id}.md`);
      continue;
    }
    const workflow = fs.readFileSync(workflowPath, 'utf8');
    const blocks = mermaidBlocks(workflow);
    if (blocks.length < minMermaid) {
      add(`${skill.id}: Mermaid coverage`, `${blocks.length} fence(s); requires at least ${minMermaid}`);
    }
    if (blocks.some(block => !isMeaningfulMermaid(block))) {
      add(`${skill.id}: meaningful Mermaid coverage`, 'each Mermaid fence needs nodes and at least one transition');
    }
  }

  for (const workflow of workflows) {
    if (!skillSet.has(workflow)) {
      add(`${workflow}: workflow pairing`, `orphan docs/skills/catalog/${workflow}.md`);
    }
  }

  return { failures, skills: skills.map(skill => skill.id), workflows, minMermaid };
}

function main() {
  const rootArg = process.argv.indexOf('--root');
  const root = rootArg === -1 ? DEFAULT_ROOT : path.resolve(process.argv[rootArg + 1]);
  const result = checkDisclosure(root);
  for (const failure of result.failures) console.error(`FAIL ${failure.check}: ${failure.detail}`);
  console.log(`Checked disclosure for ${result.skills.length} skill(s) and ${result.workflows.length} workflow doc(s).`);
  if (result.failures.length) {
    console.error(`DISCLOSURE CHECK FAILED: ${result.failures.length} problem(s).`);
    process.exit(1);
  }
  console.log('ALL DISCLOSURE CHECKS PASSED.');
}

if (require.main === module) main();

module.exports = {
  bodyWithoutFrontmatter,
  checkDisclosure,
  deepDivePointers,
  discoverSkills,
  discoverWorkflowDocs,
  isMeaningfulMermaid,
  mermaidBlocks,
  pointerResolves,
};

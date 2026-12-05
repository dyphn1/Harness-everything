'use strict';

const path = require('node:path');
const { getSkillInventory } = require('../../scripts/lib/skills');

const SOURCE_ROOT = path.resolve(__dirname, '../..');

function optionsFrom(parts) {
  if (parts.length && parts[parts.length - 1] && typeof parts[parts.length - 1] === 'object' && !Array.isArray(parts[parts.length - 1])) {
    return { parts: parts.slice(0, -1), options: parts[parts.length - 1] };
  }
  return { parts, options: {} };
}

function skillDirOf(id, { root = SOURCE_ROOT } = {}) {
  if (typeof id !== 'string' || !id) throw new TypeError('skill id must be a non-empty string');
  const inventory = getSkillInventory(root, { layout: 'source' });
  if (!Array.isArray(inventory)) {
    throw new Error(`Cannot read canonical source skill inventory: ${inventory.errors.map(error => error.message).join('; ')}`);
  }
  const skill = inventory.find(entry => entry.id === id);
  if (!skill) throw new Error(`Unknown canonical source skill id: ${id}`);
  return path.resolve(root, skill.dir);
}

function skillPath(id, ...relativeParts) {
  const { parts, options } = optionsFrom(relativeParts);
  if (!parts.every(part => typeof part === 'string')) throw new TypeError('skillPath path segments must be strings');
  return path.resolve(skillDirOf(id, options), ...parts);
}

module.exports = { skillPath, skillDirOf };

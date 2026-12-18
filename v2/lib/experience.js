'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { harnessHome, repoRoot } = require('./paths');

function validate(obj) {
  const errors = [];
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return ['entry must be an object'];
  if (typeof obj.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(obj.id)) errors.push('id must be kebab-case');
  if (!['machine', 'repo'].includes(obj.scope)) errors.push('scope must be machine or repo');
  if (!['active', 'draft', 'stale'].includes(obj.status)) errors.push('status must be active, draft, or stale');
  if (!obj.address || typeof obj.address !== 'object' || Array.isArray(obj.address)) errors.push('address is required');
  else {
    const a = obj.address;
    if (!Array.isArray(a.phase) || !a.phase.length || a.phase.some(x => !['session-start', 'pre-action', 'stop'].includes(x))) errors.push('address.phase must contain valid phases');
    if (a.action !== undefined && (!Array.isArray(a.action) || a.action.some(x => !['Bash', 'PowerShell', 'Edit', 'Write'].includes(x)))) errors.push('address.action must contain valid actions');
    for (const key of ['command', 'command_not', 'path', 'content', 'content_not', 'repo']) {
      if (a[key] !== undefined && typeof a[key] !== 'string') errors.push(`address.${key} must be a regex string`);
      else if (typeof a[key] === 'string') { try { new RegExp(a[key], 'i'); } catch { errors.push(`address.${key} has invalid regex`); } }
    }
    for (const key of ['worktree', 'os', 'host']) if (a[key] !== undefined && (!Array.isArray(a[key]) || a[key].some(x => typeof x !== 'string'))) errors.push(`address.${key} must be a string array`);
    if (a.phase?.includes('pre-action') && !['command', 'path', 'content'].some(k => typeof a[k] === 'string')) errors.push('pre-action address needs command, path, or content');
  }
  if (typeof obj.text !== 'string' || obj.text.length > 300) errors.push('text must be a string of at most 300 characters');
  if (typeof obj.witness !== 'string' || obj.witness.length > 200) errors.push('witness must be a string of at most 200 characters');
  if (typeof obj.source !== 'string' || !obj.source) errors.push('source is required');
  return errors;
}

function readStore(dir, scope) {
  if (!fs.existsSync(dir)) return [];
  let names;
  try { names = fs.readdirSync(dir).filter(name => name.endsWith('.json')).sort(); } catch { return []; }
  const results = [];
  for (const name of names) {
    try {
      const entry = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
      const errors = validate(entry);
      if (errors.length || entry.id !== name.slice(0, -5) || entry.scope !== scope || entry.status !== 'active') throw new Error(errors.join('; ') || 'filename, scope, or status mismatch');
      results.push(entry);
    } catch (error) {
      process.stderr.write(`Harness: skipped ${path.join(dir, name)} (${error.message})\n`);
    }
  }
  return results;
}
function load({ cwd = process.cwd(), env = process.env } = {}) {
  const root = repoRoot(cwd);
  const machine = readStore(path.join(harnessHome(env), 'experiences'), 'machine');
  const repo = root ? readStore(path.join(root, '.harness', 'experiences'), 'repo') : [];
  const byId = new Map(machine.map(entry => [entry.id, entry]));
  for (const entry of repo) byId.set(entry.id, entry);
  return [...byId.values()];
}
function matches(exps, event) {
  return exps.map(entry => {
    const a = entry.address;
    for (const [key, actual] of Object.entries(a)) {
      if (key === 'phase' || key === 'action' || key === 'worktree' || key === 'os' || key === 'host') {
        const value = key === 'phase' ? event.phase : key === 'action' ? event.action : event.fp?.[key];
        if (!actual.includes(key === 'action' && value === 'MultiEdit' ? 'Edit' : value)) return null;
      } else {
        const negative = key.endsWith('_not');
        const field = key.replace(/_not$/, '');
        const value = field === 'repo' ? event.fp?.repo_name : event[field];
        if (typeof value !== 'string') return null;
        let re;
        try { re = new RegExp(actual, 'i'); } catch { return null; }
        if (negative ? re.test(value) : !re.test(value)) return null;
      }
    }
    return entry;
  }).filter(Boolean);
}
function match(exps, event, { limit = 3 } = {}) {
  return matches(exps, event).sort((a, b) => Object.keys(b.address).length - Object.keys(a.address).length || a.id.localeCompare(b.id)).slice(0, limit);
}
function render(exps) { return exps.map(e => `- ${e.text} (witness: ${e.witness})`).join('\n'); }

module.exports = { load, validate, match, render };

#!/usr/bin/env node
/** Runs Waza against every canonical source skill and its eval, paired by ID. */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { getSkillInventory } = require('../scripts/lib/skills');

const DEFAULT_ROOT = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const options = { root: DEFAULT_ROOT, requireWaza: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--require-waza') options.requireWaza = true;
    else if (argv[i] === '--root' && argv[i + 1]) options.root = path.resolve(argv[++i]);
    else throw new Error(`Unknown or incomplete argument: ${argv[i]}`);
  }
  return options;
}

function checkWaza() {
  const result = spawnSync(process.env.WAZA_BIN || 'waza', ['--version'], {
    encoding: 'utf8', shell: process.platform === 'win32', stdio: 'ignore',
  });
  return !result.error && result.status === 0;
}

function evalPairs(root, skills) {
  const evalsDir = path.join(root, 'evals');
  if (!fs.statSync(evalsDir, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`Routing eval directory is missing: ${path.relative(root, evalsDir)}`);
  }
  if (!skills.length) throw new Error('Canonical source skill inventory is empty');

  const evalIds = fs.readdirSync(evalsDir, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && fs.existsSync(path.join(evalsDir, entry.name, 'eval.yaml')))
    .map(entry => entry.name);
  const skillIds = new Set(skills.map(skill => skill.id));
  const missing = skills.filter(skill => !evalIds.includes(skill.id)).map(skill => skill.id);
  const unknown = evalIds.filter(id => !skillIds.has(id));
  if (missing.length || unknown.length) {
    const details = [];
    if (missing.length) details.push(`missing evals for canonical skills: ${missing.sort().join(', ')}`);
    if (unknown.length) details.push(`evals without canonical skills: ${unknown.sort().join(', ')}`);
    throw new Error(details.join('; '));
  }
  return skills.map(skill => ({
    id: skill.id,
    skillDir: path.join(root, skill.dir),
    evalFile: path.join(evalsDir, skill.id, 'eval.yaml'),
  }));
}

function runRoutingCheck() {
  let options;
  try { options = parseArgs(process.argv.slice(2)); }
  catch (error) { console.error(`FAIL routing eval arguments: ${error.message}`); process.exitCode = 2; return; }

  console.log('=== Routing Eval Check ===\n');
  const skills = getSkillInventory(options.root, { layout: 'source' });
  if (!Array.isArray(skills)) {
    console.error(`FAIL canonical source skill inventory: ${skills.errors.map(error => error.message).join('; ')}`);
    process.exitCode = 1;
    return;
  }

  let pairs;
  try { pairs = evalPairs(options.root, skills); }
  catch (error) { console.error(`FAIL routing eval coverage: ${error.message}`); process.exitCode = 1; return; }

  if (!checkWaza()) {
    if (options.requireWaza) {
      console.error('FAIL: waza is required but is not installed or could not be run.');
      process.exitCode = 1;
      return;
    }
    console.log('SKIP: waza not installed; routing eval check was not run.');
    console.log('   CI installs it from the official installer in .github/workflows/ci.yml.');
    return;
  }

  let failed = 0;
  for (const pair of pairs) {
    console.log(`Checking ${pair.id}: ${path.relative(options.root, pair.skillDir)} ↔ ${path.relative(options.root, pair.evalFile)}`);
    const result = spawnSync(process.env.WAZA_BIN || 'waza', [
      'spec', 'verify', pair.skillDir, pair.evalFile, '--fail', '--threshold', '1',
    ], { cwd: options.root, encoding: 'utf8', shell: process.platform === 'win32' });
    if (!result.error && result.status === 0) console.log('  PASS');
    else {
      console.error('  FAIL');
      console.error(result.error ? result.error.message : (result.stderr || result.stdout || `waza exited ${result.status}`));
      failed++;
    }
  }

  console.log(`\n=== Summary ===\nVerified: ${pairs.length}\nFailed: ${failed}`);
  if (failed) process.exitCode = 1;
  else console.log('\nALL ROUTING EVALS PASSED');
}

runRoutingCheck();

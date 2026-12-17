'use strict';

// Structure contracts: the roadmap, the tree and the existing runtime stay in step.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { PHASES, MODULE_DIRS, MOVES, FLOORS } = require('../phases');
const { runMuseum } = require('../museum');

const OS_ROOT = path.join(__dirname, '..');
const REPO = path.join(OS_ROOT, '..');

test('every module directory exists, has a README section in ROADMAP.md, and belongs to a phase', () => {
  const roadmap = fs.readFileSync(path.join(OS_ROOT, 'ROADMAP.md'), 'utf8');
  const covered = new Set(PHASES.flatMap(phase => phase.modules));
  for (const dir of MODULE_DIRS) {
    assert.ok(fs.statSync(path.join(OS_ROOT, dir)).isDirectory(), `${dir}/ exists`);
    assert.ok(covered.has(dir), `${dir} is in a phase`);
    assert.match(roadmap, new RegExp(`\`${dir}/\``), `ROADMAP.md names ${dir}/`);
  }
  for (const phase of PHASES) {
    for (const mod of phase.modules) assert.ok(MODULE_DIRS.includes(mod), `phase ${phase.id} module ${mod} is a known module`);
    assert.match(roadmap, new RegExp(`## Phase ${phase.id}\\b`), `ROADMAP.md has a Phase ${phase.id} section`);
    assert.ok(phase.entry.length && phase.exit.length && phase.metrics.length, `phase ${phase.id} has entry, exit and metrics`);
  }
  assert.equal(Object.keys(MOVES).length, 9);
  assert.equal(FLOORS.length, 4);
});

test('the existing runtime does not load Harness OS (default behaviour unchanged)', () => {
  for (const rel of ['hooks/hooks.json', 'package.json']) {
    assert.doesNotMatch(fs.readFileSync(path.join(REPO, rel), 'utf8'), /harness-os/, `${rel} does not reference harness-os`);
  }
  const grep = spawnSync('git', ['grep', '-l', "require(.*harness-os", '--', 'hooks', 'skills', 'scripts', 'bin', 'plugins'], { cwd: REPO, encoding: 'utf8' });
  assert.equal(grep.stdout.trim(), '', 'no runtime file requires harness-os');
});

test('no private-data path exists inside harness-os (floor 3)', () => {
  const { isPrivateData } = require('../gates/policy');
  const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]);
  const offenders = walk(OS_ROOT).map(file => path.relative(REPO, file).replace(/\\/g, '/')).filter(isPrivateData);
  assert.deepEqual(offenders, []);
});

test('every pitfall museum case replays to its recorded outcome', () => {
  const results = runMuseum();
  assert.ok(results.length >= 6);
  for (const result of results) assert.ok(result.ok, `${result.id}: ${result.failures.join('; ')}`);
});

test('CLI: phases and museum run', () => {
  const cli = path.join(OS_ROOT, 'bin', 'hos.js');
  const phases = spawnSync(process.execPath, [cli, 'phases'], { encoding: 'utf8' });
  assert.equal(phases.status, 0);
  assert.match(phases.stdout, /phase 0 \[built\]/);
  assert.equal(spawnSync(process.execPath, [cli, 'museum'], { encoding: 'utf8' }).status, 0);
});

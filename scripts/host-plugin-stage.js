#!/usr/bin/env node
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { isPackagingNoise } = require('./lib/packaging-noise');
const { assertRegularTree } = require('./lib/regular-tree');
const { assertCompleteHostPackage } = require('./lib/host-package');

const ROOT = path.resolve(__dirname, '..');
const PLUGIN = 'plugins/harness-everything';
const INPUTS = [
  'skills', 'evals', 'hooks/scripts', 'v2/lib', 'v2/hooks', 'scripts/lib', 'scripts/handoff-write.js',
  'scripts/harness-install.js', 'contract-integrity', '.claude-plugin/plugin.json',
  'package.json', 'AGENTS.md',
  ...['plugin.json', '.codex-plugin/plugin.json', '.antigravity-plugin/plugin.json',
    'hooks.json', 'hooks/hooks.json'].map(file => `${PLUGIN}/${file}`),
];

function stage(output) {
  if (!output) throw new Error('Usage: node scripts/host-plugin-stage.js <new output directory>');
  const destination = path.resolve(output);
  const parent = fs.realpathSync.native(path.dirname(destination));
  const relative = path.relative(fs.realpathSync.native(ROOT), path.join(parent, path.basename(destination)));
  if (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`)) {
    throw new Error('Output must be outside the source checkout');
  }
  // Refuse before the scratch sync; mkdirSync below stays the atomic guard.
  if (!fs.statSync(parent).isDirectory()) throw new Error(`Output parent is not a directory: ${path.dirname(destination)}`);
  let existing = null;
  try { existing = fs.lstatSync(destination); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (existing) throw new Error(`Output already exists: ${destination}`);

  const fromRoot = full => path.relative(ROOT, full).replace(/\\/g, '/');
  for (const input of INPUTS) {
    assertRegularTree(path.join(ROOT, input), { skip: isPackagingNoise, label: fromRoot });
  }

  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-host-plugin-'));
  try {
    for (const input of INPUTS) {
      const target = path.join(scratch, input);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.cpSync(path.join(ROOT, input), target, {
        recursive: true, filter: file => !isPackagingNoise(path.basename(file)),
      });
    }
    execFileSync(process.execPath, [path.join(ROOT, 'scripts/host-plugin-generate.js'), '--root', scratch], { stdio: 'inherit' });
    assertRegularTree(path.join(scratch, PLUGIN), { label: full => path.relative(scratch, full).replace(/\\/g, '/') });
    assertCompleteHostPackage(path.join(scratch, PLUGIN));
    fs.mkdirSync(destination);
    try {
      fs.cpSync(path.join(scratch, PLUGIN), destination, { recursive: true });
      assertRegularTree(destination);
    } catch (error) {
      fs.rmSync(destination, { recursive: true, force: true });
      throw error;
    }
    console.log(`Staged host plugin at ${destination}`);
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

try {
  if (process.argv.length !== 3) throw new Error('Usage: node scripts/host-plugin-stage.js <new output directory>');
  stage(process.argv[2]);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

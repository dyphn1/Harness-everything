#!/usr/bin/env node
'use strict';

// Harness OS (v2 skeleton) contract tests. The skeleton is not loaded by the runtime; this entry
// point only makes sure its contracts (schemas, controller, replay, git floor, museum, stubs) hold.
// See harness-os/ROADMAP.md.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const dir = path.join(__dirname, '..', 'harness-os', 'test');
const files = fs.readdirSync(dir).filter(file => file.endsWith('.test.js')).sort().map(file => path.join(dir, file));
if (!files.length) {
  console.error('harness-os: no contract tests found');
  process.exit(1);
}
const result = spawnSync(process.execPath, ['--test', '--test-reporter=spec', ...files], { stdio: 'inherit' });
process.exit(result.status === null ? 1 : result.status);

#!/usr/bin/env node
// Runs the v2 Slice 1 suite (v2/test/*.test.js) inside `npm test`; files are listed explicitly so no shell glob is needed on Windows.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const dir = path.join(__dirname, '..', 'v2', 'test');
const files = fs.readdirSync(dir).filter(f => f.endsWith('.test.js')).sort().map(f => path.join(dir, f));
if (files.length === 0) { console.error('repo-v2-suite-behavior: no v2 tests found'); process.exit(1); }
const r = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
process.exit(r.status === null ? 1 : r.status);

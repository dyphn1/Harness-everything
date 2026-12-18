'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { handle } = require('../lib/core');

test('core stop returns the witness gap directly', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-core-'));
  const repo = path.join(home, 'repo'); fs.mkdirSync(repo);
  const git = (args) => spawnSync('git', args, { cwd: repo, stdio: 'ignore' });
  git(['init']); git(['config', 'user.email', 'test@example.com']); git(['config', 'user.name', 'Test']);
  fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ scripts: { test: 'node --test' } }));
  fs.writeFileSync(path.join(repo, 'a.js'), 'before'); git(['add', '.']); git(['commit', '-m', 'init']);
  const env = process.env.HARNESS_HOME; process.env.HARNESS_HOME = path.join(home, 'harness');
  try {
    handle({ host: 'claude-code', hook: 'session-start', session: 'direct', cwd: repo });
    fs.writeFileSync(path.join(repo, 'a.js'), 'after');
    const result = handle({ host: 'claude-code', hook: 'stop', session: 'direct', cwd: repo });
    assert.match(result.stopReason, /no passing test run/);
  } finally { if (env === undefined) delete process.env.HARNESS_HOME; else process.env.HARNESS_HOME = env; fs.rmSync(home, { recursive: true, force: true }); }
});

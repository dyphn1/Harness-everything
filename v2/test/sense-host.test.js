'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { sense } = require('../lib/sense');

test('Antigravity settings alone do not identify an active host', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-sense-host-'));
  try {
    const host = env => sense({ cwd, env }).host;
    assert.equal(host({ AGY_CLI_DISABLE_AUTO_UPDATE: 'true' }), 'unknown');
    assert.equal(host({ ANTIGRAVITY_PROJECT_ID: 'configured-project' }), 'unknown');
    assert.equal(host({ ANTIGRAVITY_TRAJECTORY_ID: 'active-trajectory' }), 'agy');
    assert.equal(host({ ANTIGRAVITY_CONVERSATION_ID: 'active-conversation' }), 'agy');
    assert.equal(host({ ANTIGRAVITY_TRAJECTORY_ID: '' }), 'unknown');
    assert.equal(sense({ cwd, env: {}, host: 'agy' }).host, 'agy');
    assert.equal(host({ CLAUDECODE: '1', ANTIGRAVITY_TRAJECTORY_ID: 'stale' }), 'claude-code');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});

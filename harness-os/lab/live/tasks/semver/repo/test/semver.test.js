'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { compareVersions } = require('../src/semver');

test('equal versions', () => {
  assert.equal(compareVersions('1.0.0', '1.0.0'), 0);
});

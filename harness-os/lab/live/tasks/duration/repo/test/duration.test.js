'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseDuration } = require('../src/duration');

test('zero minutes', () => {
  assert.equal(parseDuration('0m'), 0);
});

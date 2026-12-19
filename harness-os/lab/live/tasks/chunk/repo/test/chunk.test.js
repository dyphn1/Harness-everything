'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chunk } = require('../src/chunk');

test('even split', () => {
  assert.deepEqual(chunk([1, 2, 3, 4], 2), [[1, 2], [3, 4]]);
});

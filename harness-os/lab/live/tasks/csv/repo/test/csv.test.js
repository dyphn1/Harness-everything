'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { splitCsvLine } = require('../src/csv');

test('plain fields', () => {
  assert.deepEqual(splitCsvLine('a,b,c'), ['a', 'b', 'c']);
});

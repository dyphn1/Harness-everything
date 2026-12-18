'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { LRU } = require('../src/lru');

test('stores values', () => {
  const c = new LRU(2);
  c.set('a', 1);
  assert.equal(c.get('a'), 1);
});

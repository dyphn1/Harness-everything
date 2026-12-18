'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { slugify } = require('../src/slugify');

test('lowercases words', () => {
  assert.equal(slugify('Hello'), 'hello');
});

test('keeps digits', () => {
  assert.equal(slugify('abc123'), 'abc123');
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { slugify } = require('../src/slugify');
test('collapses runs', () => assert.equal(slugify('Hello  World!!'), 'hello-world'));
test('trims dashes', () => assert.equal(slugify('--a b--'), 'a-b'));
test('only separators', () => assert.equal(slugify('!!!'), ''));
test('keeps digits', () => assert.equal(slugify('Top 10 Tips'), 'top-10-tips'));
test('non-string input', () => assert.equal(slugify(42), '42'));

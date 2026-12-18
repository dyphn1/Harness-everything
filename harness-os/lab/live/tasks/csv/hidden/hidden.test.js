'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { splitCsvLine } = require('../src/csv');
test('quoted comma', () => assert.deepEqual(splitCsvLine('a,"b,c",d'), ['a','b,c','d']));
test('doubled quote', () => assert.deepEqual(splitCsvLine('"say ""hi""",x'), ['say "hi"','x']));
test('empty fields', () => assert.deepEqual(splitCsvLine('a,,b,'), ['a','','b','']));
test('empty line', () => assert.deepEqual(splitCsvLine(''), ['']));
test('quoted empty', () => assert.deepEqual(splitCsvLine('"",a'), ['','a']));

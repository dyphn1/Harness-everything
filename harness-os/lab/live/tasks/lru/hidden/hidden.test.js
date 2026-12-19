'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { LRU } = require('../src/lru');
test('get refreshes', () => { const c = new LRU(2); c.set('a',1); c.set('b',2); c.get('a'); c.set('c',3); assert.equal(c.get('a'),1); assert.equal(c.get('b'),undefined); });
test('set existing refreshes and keeps size', () => { const c = new LRU(2); c.set('a',1); c.set('b',2); c.set('a',9); c.set('c',3); assert.equal(c.size,2); assert.equal(c.get('a'),9); assert.equal(c.get('b'),undefined); });
test('missing get does not insert', () => { const c = new LRU(1); c.get('x'); c.set('a',1); assert.equal(c.size,1); assert.equal(c.get('a'),1); });
test('falsy values', () => { const c = new LRU(2); c.set('z',0); c.set('y',1); c.get('z'); c.set('w',2); assert.equal(c.get('z'),0); });

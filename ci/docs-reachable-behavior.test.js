#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const CHECK = path.join(__dirname, '..', 'scripts', 'docs-reachable-check.js');

function run(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-reachable-'));
  try {
    for (const [file, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), text);
    }
    return spawnSync(process.execPath, [CHECK, '--root', root], { encoding: 'utf8' });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

const unreached = result => result.stderr.split('\n').filter(line => line.startsWith('UNREACHABLE ')).map(line => line.slice(12)).sort();

// A new document that no page links to is named and exits 1.
let result = run({ 'docs/README.md': '', 'docs/a/README.md': '', 'docs/a/new.md': '' });
assert.equal(result.status, 1, result.stderr);
assert.deepEqual(unreached(result), ['docs/a/new.md']);

// Direct and chained links reach it; anchors and external links are fine.
result = run({
  'docs/a/README.md': '[one](one.md#part) [web](https://example.com/x.md)',
  'docs/a/one.md': '[two](<sub/two.md> "title")',
  'docs/a/sub/two.md': '',
});
assert.equal(result.status, 0, result.stderr);

// A folder link covers the files directly in it, not nested ones.
result = run({ 'docs/a/README.md': '[sub](sub/)', 'docs/a/sub/one.md': '', 'docs/a/sub/deep/two.md': '' });
assert.deepEqual(unreached(result), ['docs/a/sub/deep/two.md']);

// A link back to its own or a parent folder does not cover the files there.
result = run({ 'docs/a/README.md': '[top](./#top) [sub](sub/one.md)', 'docs/a/sub/one.md': '[back](../)', 'docs/a/new.md': '' });
assert.deepEqual(unreached(result), ['docs/a/new.md']);

// docs/ itself holds only README.md, also when a page links the file.
result = run({ 'docs/README.md': '[new](new.md)', 'docs/new.md': '' });
assert.deepEqual(unreached(result), ['docs/new.md']);

// A topic without a README starts at docs/README.md; a topic with one does not.
result = run({
  'docs/README.md': '[b](b/one.md) [a](a/one.md)',
  'docs/a/README.md': '',
  'docs/a/one.md': '',
  'docs/b/one.md': '',
});
assert.deepEqual(unreached(result), ['docs/a/one.md']);

// A link inside a comment, a code block or a code span is text, not a link; case must match.
result = run({
  'docs/a/README.md': '```\n[x](x.md)\n```\n`[y](y.md)` [z](Z.md) <!-- [c](c.md) -->',
  'docs/a/c.md': '',
  'docs/a/x.md': '',
  'docs/a/y.md': '',
  'docs/a/z.md': '',
});
assert.deepEqual(unreached(result), ['docs/a/c.md', 'docs/a/x.md', 'docs/a/y.md', 'docs/a/z.md']);

// Code spans used as link text keep their links, also twice on one line.
result = run({ 'docs/a/README.md': '[`one`](one.md) and [`two`](two.md)', 'docs/a/one.md': '', 'docs/a/two.md': '' });
assert.equal(result.status, 0, result.stderr);

console.log('docs-reachable behaviour: PASS');

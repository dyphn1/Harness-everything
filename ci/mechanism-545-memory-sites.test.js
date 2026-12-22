'use strict';
// #545: memory-site extraction rejects forbidden context inside mixed wrapper + Markdown-link tokens.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { skillPath } = require('./lib/skill-paths');

const SCRIPTS = skillPath('error-ledger-bootstrap', 'scripts');
const { extractMemorySites } = require(path.join(SCRIPTS, 'lib', 'memory-sites.js'));
const T = new Set(['AGENTS.md', 'Makefile', 'src/parser.js', 'docs/guide.md', '.husky/commit-msg', '[slug].js', '(group)/layout.js', 'docs/diagram.png', 'docs/foo(1).md']);
const rows = [
  // the six reported shapes (#545)
  ['(https://example.com/wiki/Foo[1](AGENTS.md))', []], // portability-lint: allow memory text input, never a path
  ['(/opt/build[1](AGENTS.md))', []],
  ['(C:/build[1](Makefile))', []], // portability-lint: allow memory text input, never a path
  ['(../other[1](AGENTS.md))', []],
  ['(file:///opt/build[1](AGENTS.md))', []], // portability-lint: allow memory text input, never a path
  ['|https://example.com/foo](AGENTS.md)', []], // portability-lint: allow memory text input, never a path
  // same classes, other shapes
  ['([ref](https://example.com/a)[2](AGENTS.md))', []], // portability-lint: allow memory text input, never a path
  ['</var/tmp[note](Makefile)>', []],
  ['"D:/src/app[1](src/parser.js)"', []], // portability-lint: allow memory text input, never a path
  ['`../../secret[x](AGENTS.md)`', []],
  ['[AGENTS.md](https://evil.example/AGENTS.md)', []],
  ['URL https://example.com/AGENTS.md and ../AGENTS.md', []],
  ['Untracked [x](missing.js) and ./AGENTS.md', []],
  // neon review F1: forbidden or non-link context before a `](` suffix
  ['|https://example.com/foo bar](AGENTS.md)', []],
  ['(/opt/build foo](AGENTS.md))', []],
  ['*/opt/build[1](AGENTS.md)', []],
  ['path=/opt/build[1](AGENTS.md)', []],
  ['~/build[1](AGENTS.md)', []],
  ['(C:build[1](Makefile))', []],
  ['xC:/build[1](Makefile)', []], // portability-lint: allow memory text input, never a path
  ['foo](AGENTS.md)', []],
  ['[ok](not-tracked)[2](AGENTS.md)', []],
  // neon review F2: the link label is opaque
  ['[A / B](AGENTS.md)', ['AGENTS.md']],
  ['[CI/CD / release](AGENTS.md)', ['AGENTS.md']],
  ['[file: AGENTS.md](AGENTS.md)', ['AGENTS.md']],
  ['[see ./foo bar](AGENTS.md)', ['AGENTS.md']],
  ['([/opt/build foo](AGENTS.md))', ['AGENTS.md']], // whole link, opaque label (Option A wins over review F1's row)
  // positive controls (unchanged behaviour)
  ['Check [agents](AGENTS.md) and (`src/parser.js`).', ['AGENTS.md', 'src/parser.js']],
  ['See [label with [brackets]](docs/guide.md) and Makefile,', ['Makefile', 'docs/guide.md']],
  ['See ([guide](docs/guide.md)) and "[rules](AGENTS.md)".', ['AGENTS.md', 'docs/guide.md']],
  ['([hook](.husky/commit-msg)).', ['.husky/commit-msg']],
  // neon re-review R1/R2: tracked names with wrapper characters, image links, <target>, target with parentheses
  ['[slug].js', ['[slug].js']],
  ['(`[slug].js`)', ['[slug].js']],
  ['(group)/layout.js', ['(group)/layout.js']],
  ['![diagram](docs/diagram.png)', ['docs/diagram.png']],
  ['(![architecture diagram](docs/diagram.png))', ['docs/diagram.png']],
  ['[doc](docs/foo(1).md)', ['docs/foo(1).md']],
  ['[doc](<docs/guide.md>)', ['docs/guide.md']],
];
for (const [input, want] of rows) {
  assert.deepEqual([...extractMemorySites(input, T)].sort(), want, JSON.stringify(input));
}
const src = fs.readFileSync(path.join(SCRIPTS, 'scan.js'), 'utf8');
assert.match(src, /require\(['"]\.\/lib\/memory-sites(?:\.js)?['"]\)/, 'scan.js uses the shared helper');
assert.doesNotMatch(src, /function resolveMemorySiteToken\b/, 'one decision site for memory-site tokens');
console.log(`PASS #545 memory sites (${rows.length} rows)`);

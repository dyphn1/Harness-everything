'use strict';
// Six test files were in ci/ for weeks and nothing ran them, because the runner chose files by name.
// The runner now takes every file; the exceptions must really be started by the file they name.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const ELSEWHERE = JSON.parse(read('ci/lib/tests-run-elsewhere.json'));
const code = text => text.replace(/^\s*(?:\/\/|#).*$/gm, '');
const ci = code(read('.github/workflows/ci.yml'));

// Hosted CI starts self-regression.js through `npm test`, and npm scripts by their name.
function started(file, by) {
  if (by !== 'package.json') return code(read(by)).includes(file);
  return Object.entries(JSON.parse(read(by)).scripts).some(([name, command]) =>
    command.split(/\s+/).includes(`ci/${file}`) && new RegExp(`run: npm run ${name}\\s*$`, 'm').test(ci));
}

test('each test that the runner leaves out is started by the file it names', () => {
  for (const [file, by] of Object.entries(ELSEWHERE)) {
    assert.ok(fs.existsSync(path.join(ROOT, 'ci', file)), `${file} does not exist`);
    assert.ok(by === 'package.json' || by === '.github/workflows/ci.yml' || by.endsWith('self-regression.js') || Object.hasOwn(ELSEWHERE, path.basename(by)),
      `${by} is not run by CI itself`);
    assert.ok(started(file, by), `${file} is not started by ${by}`);
  }
  assert.match(ci, /run: npm test$/m);
  assert.equal(started('action-gate-commands.test.js', 'package.json'), false, 'control: a file that nothing starts is noticed');
});

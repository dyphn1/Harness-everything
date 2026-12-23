'use strict';

// Rename batch 1: the shipped rename map is the only machine-readable list of old and new names.
// It must agree with docs/skills/naming-table.md, and every new name must follow the naming rules.

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const entry = 'skills/workflow/harness-everything/rename-map.json';
const map = JSON.parse(fs.readFileSync(path.join(root, entry), 'utf8'));
const doc = fs.readFileSync(path.join(root, 'docs/skills/naming-table.md'), 'utf8').replace(/\r\n/g, '\n');

function table(heading, column = 1) {
  const start = doc.indexOf(`\n${heading}\n`);
  assert.notStrictEqual(start, -1, `naming table has the section ${heading}`);
  const body = doc.slice(start + heading.length + 2).split(/\n#{2,3} /)[0];
  return body.split('\n').filter(line => line.split('|')[column]?.trim().startsWith('`')).map(line => {
    const [now, next] = line.split('|').slice(column, column + 2).map(cell => cell.trim());
    return [now.replace(/`/g, ''), next.replace(/`/g, '')];
  });
}

const SECTIONS = {
  workflows: '### Workflow values',
  skills: '## 3. Skills',
  nestedSkills: '### Capability levels and nested references',
  agents: '### Agents',
  hooks: '## 4. Hooks',
  coreScripts: '## 5. Core scripts',
  repoScripts: '## 6. Repository scripts'
};

for (const [kind, heading] of Object.entries(SECTIONS)) {
  test(`${kind} match the naming table`, () => {
    const rows = table(heading);
    assert.ok(rows.length >= 4, `${heading} has rows`);
    const renamed = rows.filter(([, next]) => !/^\*\((keep|remove)\)\*$/.test(next));
    assert.deepStrictEqual(map[kind], Object.fromEntries(renamed));
  });
}

test('stored values and variables match the naming table', () => {
  const rows = new Map(table('## 7. Names inside the code', 2).map(([now, next]) => [now, next]));
  const joined = values => [Object.keys(values).join(', '), Object.values(values).join(', ')];
  for (const kind of ['profiles', 'prohibitions', 'reasonCodes', 'memory']) {
    const [now, next] = joined(map[kind]);
    assert.strictEqual(rows.get(now), next, `${kind}: ${now}`);
  }
  for (const [now, next] of Object.entries(map.variablePrefixes)) assert.strictEqual(rows.get(`${now}*`), `${next}*`);
  assert.ok(rows.has(Object.keys(map.variables).join(', ')), 'the FABLE_* variables are listed');
});

test('new names follow the naming rules', () => {
  for (const kind of [...Object.keys(SECTIONS), 'profiles', 'prohibitions', 'reasonCodes', 'memory']) {
    const values = Object.values(map[kind]);
    assert.strictEqual(new Set(values).size, values.length, `${kind}: new names are unique`);
    for (const [now, next] of Object.entries(map[kind])) {
      assert.match(next, /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.(?:js|py))?$/, `${kind}: ${next} is kebab-case`);
      assert.doesNotMatch(next, /fable|opus|sonnet|haiku|laya|system-one/, `${kind}: ${next} names no model`);
      assert.ok(!Object.hasOwn(map[kind], next), `${kind}: ${now} -> ${next} does not chain into another rename`);
    }
  }
});

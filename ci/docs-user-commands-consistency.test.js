'use strict';
// A command in the documents exists, with the options it names, and every public command is explained in one of them.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');
// Decisions and history name commands of their time; the catalog shows examples of other projects.
const files = spawnSync('git', ['ls-files', 'README.md', 'docs'], { cwd: root, encoding: 'utf8' }).stdout.split('\n')
  .filter(file => file.endsWith('.md') && !/^docs\/(?:adr|skills\/catalog)\/|history\.md$|certification/.test(file));
const COMMAND = /(?:^|[\s(;&])(?:npx(?:\.cmd)?(?: -y)? harness-everything(?:@\S+)?|harness(?:\.cmd)?) ([a-z][\w-]*)([^;&|]*)/g;

function commandsIn(text) {
  let fenced = false;
  return text.split('\n').flatMap((line, i) => {
    if (/^\s*```/.test(line)) { fenced = !fenced; return []; }
    const code = fenced ? [line.trim().replace(/^\$ /, '').replace(/\s#.*$/, '')].filter(part => /^(?:npx|harness)/.test(part)) : [...line.matchAll(/`([^`]+)`/g)].map(m => m[1]);
    return code.flatMap(part => [...part.matchAll(COMMAND)].map(([, name, rest]) => ({ line: i + 1, name, options: rest.split(' -- ')[0].match(/(?<=[\s[])--?[a-z][\w-]*/g) || [] })));
  });
}

const found = files.flatMap(file => commandsIn(fs.readFileSync(path.join(root, file), 'utf8')).map(item => ({ ...item, file })));
const help = (...args) => spawnSync(process.execPath, [path.join(root, 'bin', 'cli.js'), ...args, '--help'], { encoding: 'utf8', windowsHide: true }).stdout;
const names = [...help().matchAll(/^ {2}([a-z][\w-]*) {2,}/gm)].map(m => m[1]);
const helps = new Map();
const has = (text, option) => text.split(/[^\w-]+/).includes(option);

test('the reader finds a wrong command and a wrong option', () => {
  assert.deepEqual(commandsIn('Run `harness instal --al` now.\n```bash\n$ npx harness-everything@latest update --dry-run # look\n```'),
    [{ line: 1, name: 'instal', options: ['--al'] }, { line: 3, name: 'update', options: ['--dry-run'] }]);
  assert.ok(found.length > 50, `only ${found.length} commands found`);
});

test('a part of an option is not the option', () => {
  assert.ok(has('  --local   here', '--local'));
  assert.ok(!has('  --local   here', '--loc'));
});

test('every command and option in the documents exists', () => {
  const wrong = found.flatMap(({ file, line, name, options }) => {
    if (!names.includes(name)) return [`${file}:${line} harness ${name}`];
    if (!helps.has(name)) helps.set(name, help(name));
    return options.filter(option => !['--help', '-h'].includes(option) && !has(helps.get(name), option)).map(option => `${file}:${line} harness ${name} ${option}`);
  });
  assert.deepEqual(wrong, []);
});

test('every public command is explained in a document', () => {
  const said = new Set(found.map(({ name }) => name));
  assert.deepEqual(names.filter(name => !said.has(name) && !['version', 'self-regression'].includes(name)), []);
});

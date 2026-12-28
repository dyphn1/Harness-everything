#!/usr/bin/env node
'use strict';

// A Windows spelling of a command counts the same as the plain one, in every part that reads commands (#782).

const assert = require('node:assert');
const { test } = require('node:test');

const { plainName } = require('../hooks/scripts/lib/command-name');
const { classifyShell, isVerificationShell } = require('../hooks/scripts/lib/workflow-isolation');
const { classifyCommand } = require('../hooks/scripts/lib/observations');
const { commandMatches } = require('../scripts/lib/verification-contract');
const { isTestCommand } = require('../v2/lib/witness');

const READERS = { classifyShell, isVerificationShell, classifyCommand, isTestCommand: command => isTestCommand(command) };
const PLAIN = ['git status', 'git push --force', 'git commit -m x', 'gh pr view 1', 'npm test', 'npm run build', 'npm install', 'pnpm test', 'yarn test',
  'npx vitest', 'node --test', 'node a.test.js', 'node a.js', 'go test ./...', 'cargo test', 'pytest', 'pytest -q'];

test('each reader gives the Windows spelling the result of the plain one', () => {
  for (const command of PLAIN) {
    for (const extension of ['.exe', '.cmd', '.CMD']) {
      const spelled = command.replace(/^\S+/, name => name + extension);
      for (const [name, read] of Object.entries(READERS)) assert.deepStrictEqual(read(spelled), read(command), `${name}: ${spelled}`);
    }
  }
});

test('the plain spelling is read as before', () => {
  assert.strictEqual(classifyShell('git.exe status'), 'read-only');
  assert.strictEqual(classifyShell('git.exe push'), 'mutation-or-unknown');
  assert.strictEqual(classifyShell('git.exe status && git.exe log'), 'read-only');
  for (const command of ['npm.cmd test', 'npm.exe test', 'pnpm.cmd test', 'go.exe test ./...', 'node.exe --test', 'cd x && npm.cmd test']) assert.strictEqual(isTestCommand(command), true, command);
  for (const command of ['npm.cmd install', 'node.exe a.js', 'echo "npm.cmd test"']) assert.strictEqual(isTestCommand(command), false, command);
  assert.strictEqual(commandMatches('node.exe a.js', 'node a.js'), true);
  assert.strictEqual(classifyCommand('node --test'), 'test');
});

test('a program in a folder of the repository is not trusted by its name', () => {
  for (const command of ['./git.exe status', '.\\git.exe status', 'tools/git.cmd status']) assert.notStrictEqual(classifyShell(command), 'read-only', command);
});

test('only an extension of a program is dropped', () => {
  assert.strictEqual(plainName('Git.EXE'), 'git');
  for (const word of ['git', 'Remove-Item', 'build.sh', 'a.js', '.exe', 'x.executable', './git.exe']) assert.strictEqual(plainName(word), word);
});

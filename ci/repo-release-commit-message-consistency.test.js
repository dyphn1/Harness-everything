'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const config = JSON.parse(fs.readFileSync(path.join(ROOT, '.releaserc.json'), 'utf8'));
const gitPlugin = config.plugins.find(plugin => Array.isArray(plugin) && plugin[0] === '@semantic-release/git');

assert.ok(gitPlugin, 'release commit plugin missing');
const template = gitPlugin[1].message;
assert.match(template, /\$\{nextRelease\.version\}/, 'release commit must include the calculated version');
assert.match(template, /\[skip ci\]/, 'release commit must not recursively trigger CI');
assert.ok(!template.includes('${nextRelease.notes}'), 'release notes must not be copied into the release commit message');

const currentMessage = template.replace('${nextRelease.version}', '0.4.0');
const currentLines = currentMessage.split(/\r?\n/);
assert.strictEqual(currentLines.length, 1, 'release commit must remain a single-line control message');
assert.ok(currentLines.every(line => line.length <= 100), 'release commit must remain within commitlint line limits');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-release-commitlint-'));
const currentFile = path.join(temp, 'current-message.txt');
const longReleaseFile = path.join(temp, 'long-release-message.txt');
const invalidFile = path.join(temp, 'invalid-message.txt');
const strictConfigFile = path.join(temp, 'commitlint.config.json');
// Disable default ignores only when testing release-message formatting rules.
fs.writeFileSync(strictConfigFile, JSON.stringify({
  extends: [path.join(ROOT, 'commitlint.config.js')],
  defaultIgnores: false
}));
fs.writeFileSync(currentFile, `${currentMessage}\n`);

// Unlike the historical notes in #115, this fixture has no URL that could exempt the line.
const longReleaseNote = `* **behavioral-evals:** ${'x'.repeat(110)}`;
fs.writeFileSync(longReleaseFile, `${currentMessage}\n\n${longReleaseNote}\n`);
fs.writeFileSync(invalidFile, 'fix: UPPERCASE SUBJECT\n');

const commitlintPackageFile = require.resolve('@commitlint/cli/package.json');
const commitlintPackage = JSON.parse(fs.readFileSync(commitlintPackageFile, 'utf8'));
const commitlintBin = typeof commitlintPackage.bin === 'string'
  ? commitlintPackage.bin
  : commitlintPackage.bin && commitlintPackage.bin.commitlint;
assert.ok(commitlintBin, '@commitlint/cli must expose a commitlint executable');
const commitlintCli = path.resolve(path.dirname(commitlintPackageFile), commitlintBin);

function commitlint(file, options = []) {
  return spawnSync(process.execPath, [commitlintCli, '--edit', file, ...options], {
    cwd: ROOT,
    encoding: 'utf8'
  });
}

try {
  const strictOptions = ['--config', strictConfigFile];
  const productionResult = commitlint(currentFile);
  assert.strictEqual(productionResult.status, 0,
    `release commit must pass the repository config:\n${productionResult.stdout}\n${productionResult.stderr}`);

  const strictResult = commitlint(currentFile, strictOptions);
  assert.strictEqual(strictResult.status, 0,
    `release commit must pass with default ignores disabled:\n${strictResult.stdout}\n${strictResult.stderr}`);

  const longReleaseResult = commitlint(longReleaseFile, strictOptions);
  assert.strictEqual(longReleaseResult.status, 1);
  assert.match(`${longReleaseResult.stdout}\n${longReleaseResult.stderr}`, /body-max-line-length|footer-max-line-length/);

  const invalidResult = commitlint(invalidFile);
  assert.strictEqual(invalidResult.status, 1);
  assert.match(`${invalidResult.stdout}\n${invalidResult.stderr}`, /subject-case/);

  console.log('Release commit contract verified with repository and strict test configs.');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

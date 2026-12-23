'use strict';

// #706 Phase 4: the generated host package is not tracked. Only the host
// manifests and hook registrations (and the spec-write copies doc-governance pins
// as trust surface) stay in Git; .gitignore keeps the rest out, .npmignore
// keeps it in the npm tarball, and a release never commits it back.

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PACKAGE = 'plugins/harness-everything';
const TRACKED = [
  '.antigravity-plugin/plugin.json',
  '.codex-plugin/plugin.json',
  'hooks.json',
  'hooks/hooks.json',
  'plugin.json',
  // Pinned by scripts/docs-policy-check.js; removing them needs an external reviewer.
  'skills/spec-write/scripts/doc-check.js',
  'skills/spec-write/scripts/doc-lifecycle.js',
  'skills/spec-write/scripts/project-docs-resolver.js',
].map(file => `${PACKAGE}/${file}`).sort();
const GENERATED_SAMPLES = [
  'skills/tdd/SKILL.md',
  'skills/spec-write/SKILL.md',
  'skills/spec-write/scripts/stage-validate.js',
  'hooks/session-start.js',
  'hooks/scripts/verification-remind.js',
  'scripts/lib/skills.js',
  'contract-integrity/scripts/audit.js',
  'rules/AGENTS.md',
].map(file => `${PACKAGE}/${file}`);
const BLOCK = '# #706: the Codex/Antigravity host package is generated';

function git(args) {
  return spawnSync('git', ['-C', ROOT, ...args], { encoding: 'utf8' });
}

const inside = git(['rev-parse', '--is-inside-work-tree']);
if (inside.status !== 0 || inside.stdout.trim() !== 'true') {
  console.log('SKIP host distribution tracked boundary: not a Git checkout');
} else {
  const listed = git(['ls-files', '--', PACKAGE]);
  assert.strictEqual(listed.status, 0, listed.stderr);
  assert.deepStrictEqual(listed.stdout.split(/\r?\n/).filter(Boolean).sort(), TRACKED,
    'only host manifests, hook registrations and the doc-governance spec-write copies may be tracked under plugins/harness-everything; ' +
    'generated files come from npm run plugin:sync');

  for (const file of GENERATED_SAMPLES) {
    const result = git(['check-ignore', '--quiet', '--no-index', '--', file]);
    assert.strictEqual(result.status, 0, `${file} must be ignored (generated)`);
  }
  for (const file of TRACKED) {
    const result = git(['check-ignore', '--quiet', '--no-index', '--', file]);
    assert.strictEqual(result.status, 1, `${file} must not be ignored (tracked)`);
  }

  // No working-tree check here: the release prepare step bumps the tracked
  // manifest versions before it commits them. Generated content (the spec-write
  // copies included) is compared with a fresh staging by
  // ci/host-distribution-parity.test.js.
}

// npm reads .npmignore instead of .gitignore: identical except for the block
// that keeps the generated package out of Git.
const gitignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8').replace(/\r\n/g, '\n');
const npmignore = fs.readFileSync(path.join(ROOT, '.npmignore'), 'utf8').replace(/\r\n/g, '\n');
assert.ok(gitignore.includes(BLOCK), '.gitignore must keep the generated host package block');
const rules = text => text.split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('#'));
assert.deepStrictEqual(rules(npmignore), rules(gitignore.slice(0, gitignore.indexOf(BLOCK))),
  '.npmignore must equal .gitignore minus the generated host package block');
assert.ok(!rules(npmignore).some(rule => rule.includes(PACKAGE)), '.npmignore must not exclude the generated package from the tarball');

// A release commits versioned manifests and canonical SKILL.md files only.
const release = JSON.parse(fs.readFileSync(path.join(ROOT, '.releaserc.json'), 'utf8'));
const gitPlugin = release.plugins.find(plugin => Array.isArray(plugin) && plugin[0] === '@semantic-release/git');
for (const asset of gitPlugin[1].assets) {
  const globs = Array.isArray(asset) ? asset : [asset];
  const positives = globs.filter(glob => !glob.startsWith('!'));
  const excludesPackage = globs.includes(`!${PACKAGE}/**`);
  for (const glob of positives) {
    if (glob.startsWith(`${PACKAGE}/`)) {
      assert.ok(TRACKED.includes(glob), `release asset ${glob} would commit a generated package path`);
    } else if (glob.includes('*') && !glob.startsWith('.') && !/^[^*]+\//.test(glob.split('*')[0])) {
      assert.ok(excludesPackage || /^\*\/[^*]+$/.test(glob), `release asset glob ${glob} could match ${PACKAGE}; add !${PACKAGE}/**`);
    }
  }
}

console.log(`Host distribution tracked boundary verified: ${TRACKED.length} tracked package files, generated paths ignored, npm and release keep their contracts.`);

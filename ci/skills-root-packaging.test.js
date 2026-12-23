// Refs #590
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const { skillPath, skillDirOf } = require('./lib/skill-paths');

const ROOT = path.resolve(__dirname, '..');
const TEMP = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-skill-root-')));
const resolverPath = path.join(ROOT, 'scripts/lib/skill-root.js');

function write(file, content = '') {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function makeSourceRepo(base, { plugin = true } = {}) {
  const root = path.join(base, 'repo');
  write(path.join(root, 'package.json'), JSON.stringify({ name: 'harness-everything' }));
  if (plugin) write(path.join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'harness-everything' }));
  const caller = path.join(root, 'skills/development/example/scripts/x.js');
  write(caller, '');
  write(path.join(root, 'skills/development/example/SKILL.md'), '---\nname: example\n---\n');
  return { root, caller, skillDir: path.dirname(path.dirname(caller)) };
}

function resolve(caller) {
  const script = `const { resolveSkillRoot } = require(${JSON.stringify(resolverPath)}); console.log(JSON.stringify(resolveSkillRoot(${JSON.stringify(caller)})));`;
  const result = spawnSync(process.execPath, ['-e', script], { cwd: TEMP, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('source skill path resolves to the marked checkout root and topic identity', () => {
  const fixture = makeSourceRepo(path.join(TEMP, 'source'));
  assert.deepEqual(resolve(fixture.caller), {
    kind: 'source', root: fixture.root, family: 'development', id: 'example',
  });
});

test('flat skill path resolves inside a recognized generated package', () => {
  const root = path.join(TEMP, 'flat', 'package');
  write(path.join(root, 'plugin.json'), JSON.stringify({ name: 'harness-everything' }));
  const caller = path.join(root, 'skills/example/scripts/x.js');
  write(caller, '');
  write(path.join(root, 'skills/example/SKILL.md'), '---\nname: example\n---\n');
  assert.deepEqual(resolve(caller), { kind: 'flat', root, id: 'example' });
});

test('nested marked flat package wins over its canonical skill ancestor', () => {
  const source = makeSourceRepo(path.join(TEMP, 'nested-source'));
  const root = path.join(source.skillDir, 'vendor', 'package');
  write(path.join(root, 'plugin.json'), JSON.stringify({ name: 'harness-everything' }));
  const caller = path.join(root, 'skills/nested/scripts/x.js');
  write(caller, '');
  write(path.join(root, 'skills/nested/SKILL.md'), '---\nname: nested\n---\n');

  // Positive control: the same marked flat layout resolves when it has no ancestor artifact.
  const control = path.join(TEMP, 'nested-flat-control');
  write(path.join(control, 'plugin.json'), JSON.stringify({ name: 'harness-everything' }));
  const controlCaller = path.join(control, 'skills/nested/scripts/x.js');
  write(controlCaller, '');
  write(path.join(control, 'skills/nested/SKILL.md'), '---\nname: nested\n---\n');
  assert.deepEqual(resolve(controlCaller), { kind: 'flat', root: control, id: 'nested' });
  assert.deepEqual(resolve(caller), { kind: 'flat', root, id: 'nested' });
});

test('damaged nearer flat packages fail in place instead of borrowing an ancestor', () => {
  const source = makeSourceRepo(path.join(TEMP, 'nested-damaged-source'));
  const root = path.join(source.skillDir, 'vendor', 'package');
  write(path.join(root, 'plugin.json'), JSON.stringify({ name: 'other-package' }));
  const caller = path.join(root, 'skills/nested/scripts/x.js');
  write(caller, '');
  write(path.join(root, 'skills/nested/SKILL.md'), '---\nname: nested\n---\n');
  assert.deepEqual(resolve(caller), {
    kind: 'invalid', root, family: null, id: 'nested',
    reason: 'Recognized flat package has invalid Harness plugin metadata',
  });

  const missing = path.join(root, 'missing-dependency');
  const missingCaller = path.join(missing, 'skills/missing/scripts/x.js');
  write(path.join(missing, 'plugin.json'), JSON.stringify({ name: 'harness-everything' }));
  write(missingCaller, '');
  assert.deepEqual(resolve(missingCaller), {
    kind: 'invalid', root: missing, family: null, id: 'missing',
    reason: 'Recognized flat package is missing its skill entry',
  });
});

test('flat package under repository plugins resolves as flat', () => {
  const source = makeSourceRepo(path.join(TEMP, 'plugins-source'));
  const root = path.join(source.root, 'plugins/harness-everything');
  write(path.join(root, 'plugin.json'), JSON.stringify({ name: 'harness-everything' }));
  const caller = path.join(root, 'skills/example/scripts/x.js');
  write(caller, '');
  write(path.join(root, 'skills/example/SKILL.md'), '---\nname: example\n---\n');
  assert.deepEqual(resolve(caller), { kind: 'flat', root, id: 'example' });
});

test('copied skill stays standalone despite an unrelated checkout cwd', () => {
  const copied = path.join(TEMP, 'copy', 'experience-review');
  const caller = path.join(copied, 'scripts/self-regression.js');
  write(caller, '');
  write(path.join(copied, 'SKILL.md'), '---\nname: experience-review\n---\n');
  const unrelated = makeSourceRepo(path.join(TEMP, 'unrelated'));
  const script = `const { resolveSkillRoot } = require(${JSON.stringify(resolverPath)}); console.log(JSON.stringify(resolveSkillRoot(${JSON.stringify(caller)})));`;
  const result = spawnSync(process.execPath, ['-e', script], { cwd: unrelated.root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), { kind: 'standalone', skillDir: copied, id: 'experience-review' });
});

test('damaged marked topic checkout is invalid, never standalone', () => {
  const fixture = makeSourceRepo(path.join(TEMP, 'damaged'), { plugin: false });
  assert.deepEqual(resolve(fixture.caller), {
    kind: 'invalid', root: fixture.root, family: 'development', id: 'example',
    reason: 'Recognized source checkout is missing valid Harness package/plugin markers',
  });
});

test('symlinked caller is resolved through its real file path', () => {
  const fixture = makeSourceRepo(path.join(TEMP, 'symlink'));
  const link = path.join(TEMP, 'symlinked-repo');
  fs.symlinkSync(fixture.root, link, process.platform === 'win32' ? 'junction' : 'dir');
  const linkCaller = path.join(link, 'skills/development/example/scripts/x.js');
  assert.deepEqual(resolve(linkCaller), {
    kind: 'source', root: fixture.root, family: 'development', id: 'example',
  });
});

test('skillPath resolves canonical source inventory entries and rejects missing ids', () => {
  const { skillPath } = require('./lib/skill-paths');
  assert.equal(skillPath('tdd', 'SKILL.md'), path.join(ROOT, 'skills/development/tdd/SKILL.md'));
  const disposable = path.join(TEMP, 'disposable-source');
  write(path.join(disposable, 'skills/development/tdd/SKILL.md'), '---\nname: tdd\n---\n');
  assert.equal(skillPath('tdd', 'SKILL.md', { root: disposable }), path.join(disposable, 'skills/development/tdd/SKILL.md'));
  assert.throws(() => skillPath('missing-590-skill', 'SKILL.md'), /missing-590-skill/);
});

test('mechanism runner starts its suites and propagates a failing suite through npm test', () => {
  const repo = path.join(TEMP, 'failing-suite');
  write(path.join(repo, 'package.json'), JSON.stringify({
    name: 'harness-everything', scripts: { test: 'node skills/learning/experience-review/scripts/self-regression.js --repo-required' },
  }));
  write(path.join(repo, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'harness-everything' }));
  write(path.join(repo, 'skills/learning/experience-review/SKILL.md'), '---\nname: experience-review\n---\n');
  const regression = path.join(repo, 'skills/learning/experience-review/scripts/self-regression.js');
  fs.mkdirSync(path.dirname(regression), { recursive: true });
  fs.copyFileSync(skillPath('experience-review', 'scripts/self-regression.js'), regression);
  fs.mkdirSync(path.join(repo, 'skills/learning/experience-review/scripts/lib'), { recursive: true });
  fs.copyFileSync(resolverPath, path.join(repo, 'skills/learning/experience-review/scripts/lib/skill-root.js'));
  write(path.join(repo, 'scripts/lib/skills.js'), 'module.exports = { getSkillInventory: () => [] };\n');
  fs.mkdirSync(path.join(repo, 'ci/lib'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'ci/mechanism-test.js'), path.join(repo, 'ci/mechanism-test.js'));
  fs.copyFileSync(path.join(ROOT, 'ci/lib/isolated-test-process.js'), path.join(repo, 'ci/lib/isolated-test-process.js'));
  write(path.join(repo, 'ci/mechanism-590-injected-failure.test.js'), "process.exit(7);\n");
  const failing = spawnSync('npm', ['test'], {
    cwd: repo, encoding: 'utf8', timeout: 30000, shell: process.platform === 'win32',
  });
  const failingOutput = `${failing.stdout || ''}\n${failing.stderr || ''}`;
  assert.equal(failing.status, 1, failingOutput);
  assert.match(failingOutput, /Harness Mechanism Test Suite/);
  assert.match(failingOutput, /Discovered 1 mechanism test suite/);
  assert.match(failingOutput, /Running test suite: mechanism-590-injected-failure\.test\.js/);
  assert.match(failingOutput, /Test suite failed: mechanism-590-injected-failure\.test\.js/);
  assert.match(failingOutput, /FAIL: self-regression found one or more problems/);
});

test('repo-required invocation fails closed when checkout metadata or test harness is broken', () => {
  const damaged = path.join(TEMP, 'broken-checkout');
  fs.cpSync(skillDirOf('experience-review'), path.join(damaged, 'skills/learning/experience-review'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'scripts/lib/skill-root.js'), path.join(damaged, 'scripts/lib/skill-root.js'));
  fs.cpSync(path.join(ROOT, 'package.json'), path.join(damaged, 'package.json'));
  fs.cpSync(path.join(ROOT, '.claude-plugin'), path.join(damaged, '.claude-plugin'), { recursive: true });
  const command = spawnSync(process.execPath, [path.join(damaged, 'skills/learning/experience-review/scripts/self-regression.js'), '--repo-required'], {
    cwd: damaged, encoding: 'utf8',
  });
  assert.notEqual(command.status, 0, command.stdout);
  assert.match(`${command.stdout}\n${command.stderr}`, /package\.json|test harness|invalid/i);
});

test('direct copied-skill invocation is harmless, while repo-required mode rejects it', () => {
  const copied = path.join(TEMP, 'standalone-self-evolve');
  fs.cpSync(skillDirOf('experience-review'), copied, { recursive: true });
  fs.mkdirSync(path.join(copied, 'scripts/lib'), { recursive: true });
  fs.copyFileSync(resolverPath, path.join(copied, 'scripts/lib/skill-root.js'));
  const script = path.join(copied, 'scripts/self-regression.js');
  const harmless = spawnSync(process.execPath, [script], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(harmless.status, 0, harmless.stderr);
  assert.match(harmless.stdout, /repo CI was not run/i);
  const required = spawnSync(process.execPath, [script, '--repo-required'], { cwd: ROOT, encoding: 'utf8' });
  assert.notEqual(required.status, 0, required.stdout);
  assert.match(`${required.stdout}\n${required.stderr}`, /repo-required|checkout/i);
});

test('experience-review helper is byte-identical to the canonical helper', () => {
  const canonical = fs.readFileSync(resolverPath);
  const materialized = fs.readFileSync(skillPath('experience-review', 'scripts/lib/skill-root.js'));
  assert.deepEqual(materialized, canonical);
});

test.after(() => fs.rmSync(TEMP, { recursive: true, force: true }));

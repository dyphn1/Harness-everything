'use strict';

// Rename batch 1: a renamed skill is still found by the old name listed in its metadata.

const assert = require('assert');
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');

const repo = path.resolve(__dirname, '..');
const { skillDir } = require('../scripts/lib/skills');
const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'skill-alias-')));
test.after(() => fs.rmSync(temp, { recursive: true, force: true }));

function writeSkill(root, relative, alias) {
  const dir = path.join(root, 'skills', ...relative.split('/'));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'),
    `---\nname: ${path.basename(dir)}\ndescription: fixture\nmetadata:\n  author: test\n${alias ? `  alias: ${alias}\n` : ''}---\n\nalias: body-only\n`);
  return dir;
}

for (const [layout, family] of [['source', 'learning/'], ['flat', '']]) {
  test(`${layout}: alias lookup, precedence and conflicts`, () => {
    const root = path.join(temp, layout);
    const renamed = writeSkill(root, `${family}approach-reassess`, '"zoom-out older-name"');
    const find = id => skillDir(root, id, { layout });
    assert.deepStrictEqual(find('approach-reassess'), { status: 'present', dir: renamed });
    assert.deepStrictEqual(find('zoom-out'), { status: 'present', dir: renamed });
    assert.deepStrictEqual(find('older-name'), { status: 'present', dir: renamed });
    for (const id of ['zoom', 'body-only', 'missing']) assert.deepStrictEqual(find(id), { status: 'absent' });

    const direct = writeSkill(root, `${family}zoom-out`);
    assert.deepStrictEqual(find('zoom-out'), { status: 'present', dir: direct }, 'a real name wins over an alias');
    fs.rmSync(direct, { recursive: true });

    writeSkill(root, `${family}other`, 'zoom-out');
    assert.strictEqual(find('zoom-out').status, 'invalid', 'two skills must not claim one old name');
  });
}

// A packaged artifact after a rename: a saved binding that names the old skill still resolves.
for (const [variable, layout, from, family] of [
  ['CLAUDE_PLUGIN_ROOT', 'source', repo, 'verification'],
  ['PLUGIN_ROOT', 'flat', path.join(repo, 'plugins/harness-everything'), '']
]) {
  test(`${variable}: saved bindings with the old name resolve`, () => {
    const root = path.join(temp, variable);
    fs.cpSync(path.join(from, 'skills'), path.join(root, 'skills'), { recursive: true });
    const base = path.join(root, 'skills', family);
    fs.renameSync(path.join(base, 'verification-loop'), path.join(base, 'change-verify'));
    const file = path.join(base, 'change-verify', 'SKILL.md');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8')
      .replace(/^name: .*$/m, 'name: change-verify')
      .replace(/^metadata:(\r?\n)/m, 'metadata:$1  alias: verification-loop$1'));
    const env = { ...process.env, [variable]: root };
    delete env[variable === 'PLUGIN_ROOT' ? 'CLAUDE_PLUGIN_ROOT' : 'PLUGIN_ROOT'];
    const bindings = [
      { id: 'verification-loop', path: 'verification-loop/SKILL.md' },
      { id: 'change-verify', source: 'bundled' },
      { id: 'no-such-skill', source: 'bundled' }
    ];
    const resolver = path.join(repo, 'hooks/scripts/lib/binding-resolver.js');
    const script = 'const [resolver, bindings] = process.argv.slice(1); const { resolveBinding } = require(resolver);'
      + 'console.log(JSON.stringify(JSON.parse(bindings).map(binding => resolveBinding(binding, null))));';
    const run = spawnSync(process.execPath, ['-e', script, resolver, JSON.stringify(bindings)], { env, encoding: 'utf8' });
    assert.strictEqual(run.status, 0, run.stderr);
    const [old, current, missing] = JSON.parse(run.stdout);
    assert.strictEqual(old.availability, 'available', `${layout}: old name`);
    assert.strictEqual(old.file, fs.realpathSync.native(file));
    assert.deepStrictEqual(current, old);
    assert.strictEqual(missing.availability, 'missing');
  });
}

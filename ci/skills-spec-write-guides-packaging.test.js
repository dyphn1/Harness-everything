// Refs #590
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-sr-spec-'));
const GUIDES = ['writing-craft', 'maintenance'];
const SHARED = 'references/documentation/_shared';
const LOCAL_POINTER = id => `<this-skill-dir>/${SHARED}/${id}.md`;
const OLD_POINTER = /<skills-repo-root>\/harness-everything\/references\/documentation\/_shared\//;

function assertGuidePointers(skillRoot, layout) {
  const processFile = path.join(skillRoot, 'references/process.md');
  const source = fs.readFileSync(processFile, 'utf8');

  for (const id of GUIDES) {
    assert.ok(source.includes(LOCAL_POINTER(id)), `${layout}: process.md must point to the local ${id} guide`);
    assert.ok(fs.existsSync(path.join(skillRoot, SHARED, `${id}.md`)), `${layout}: local ${id} guide is missing`);
  }
  assert.doesNotMatch(source, OLD_POINTER, `${layout}: process.md must not point into Core`);

  const links = [...source.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)]
    .map(match => match[1].split('#')[0])
    .filter(target => target && !/^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(target));
  assert.ok(links.length > 0, `${layout}: process.md has local guide links to check`);
  for (const target of links) {
    const resolved = path.resolve(path.dirname(processFile), target);
    const relative = path.relative(skillRoot, resolved);
    assert.ok(relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`)),
      `${layout}: process.md link escapes the skill: ${target}`);
    assert.ok(fs.existsSync(resolved), `${layout}: process.md link target is missing: ${target}`);
  }
}

test('spec-write process resolves both shared guides in source, flat, and copied-alone layouts', () => {
  const source = path.join(ROOT, 'skills/documentation/spec-write');
  const flat = path.join(ROOT, 'plugins/harness-everything/skills/spec-write');

  assertGuidePointers(source, 'canonical');
  assertGuidePointers(flat, 'flat');

  const copied = path.join(TEMP, 'spec-write');
  fs.cpSync(source, copied, { recursive: true });
  assertGuidePointers(copied, 'copied-alone');

  const read = spawnSync(process.execPath, ['-e', `
    const fs = require('node:fs');
    const path = require('node:path');
    const root = process.argv[1];
    const processFile = path.join(root, 'references/process.md');
    const source = fs.readFileSync(processFile, 'utf8');
    for (const name of ${JSON.stringify(GUIDES)}) {
      fs.readFileSync(path.join(root, ${JSON.stringify(SHARED)}, name + '.md'), 'utf8');
    }
    for (const match of source.matchAll(/\\[[^\\]]+\\]\\(([^)]+)\\)/g)) {
      const target = match[1].split('#')[0];
      if (target && !/^(?:[a-z][a-z0-9+.-]*:|\\/|#)/i.test(target)) {
        fs.readFileSync(path.resolve(path.dirname(processFile), target), 'utf8');
      }
    }
  `, copied], { cwd: TEMP, encoding: 'utf8' });
  assert.equal(read.status, 0, `copied-alone guides failed from unrelated cwd: ${read.stderr}`);
});

test.after(() => fs.rmSync(TEMP, { recursive: true, force: true }));

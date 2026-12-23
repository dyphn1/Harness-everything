// Refs #590
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-sr-repo-'));
const GUIDE = 'references/process-guide.md';
const SHARED_GUIDES = [
  'documentation/_shared/maintenance.md',
  'documentation/_shared/writing-craft.md',
];

function copyRepo(destination) {
  fs.cpSync(ROOT, destination, {
    recursive: true,
    filter(source) {
      const relative = path.relative(ROOT, source);
      return !relative.split(path.sep).some(part => ['.git', '.worktrees', '.w', 'node_modules'].includes(part));
    },
  });
}

function assertLocalGuideLinks(skillRoot) {
  const guidePath = path.join(skillRoot, GUIDE);
  const guide = fs.readFileSync(guidePath, 'utf8');
  const links = [...guide.matchAll(/\[[^\]]+\]\(([^)#]+\.md)(?:#[^)]*)?\)/g)].map(match => match[1]);
  assert.deepEqual(links.sort(), SHARED_GUIDES.slice().sort(), `${guidePath} must point to both local shared guides only`);

  for (const link of links) {
    const target = path.resolve(path.dirname(guidePath), link);
    const relative = path.relative(skillRoot, target);
    assert.ok(relative && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative),
      `${link} escapes ${skillRoot}`);
    assert.ok(fs.existsSync(target), `${link} does not resolve from ${guidePath}`);
  }
}

try {
  assertLocalGuideLinks(path.join(ROOT, 'skills/documentation/repo-docs-write'));

  const fixtureRoot = path.join(TEMP, 'repo');
  copyRepo(fixtureRoot);
  const sync = spawnSync(process.execPath, [path.join(ROOT, 'scripts/host-plugin-generate.js'), '--root', fixtureRoot], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.equal(sync.status, 0, `${sync.stdout}\n${sync.stderr}`);

  const canonical = path.join(fixtureRoot, 'skills/documentation/repo-docs-write');
  const flat = path.join(fixtureRoot, 'plugins/harness-everything/skills/repo-docs-write');
  assert.deepEqual(fs.readFileSync(path.join(canonical, GUIDE)), fs.readFileSync(path.join(flat, GUIDE)),
    'flat repo-docs-write guide must match canonical source');
  assertLocalGuideLinks(canonical);
  assertLocalGuideLinks(flat);

  const copiedAlone = path.join(TEMP, 'repo-docs-copied-alone');
  fs.cpSync(canonical, copiedAlone, { recursive: true });
  assertLocalGuideLinks(copiedAlone);
  console.log('PASS: repo-docs-write shared-guide links resolve in canonical, flat, and copied-alone layouts');
} finally {
  fs.rmSync(TEMP, { recursive: true, force: true });
}

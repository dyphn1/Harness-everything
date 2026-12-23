// Refs #590
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SKILL_ID = 'plan-docs-challenge';
const PACKAGE_SKILL = path.join(ROOT, 'plugins/harness-everything/skills', SKILL_ID);
const PLAYBOOK = 'references/session-playbook.md';

function inside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}

function guideTargets(skillRoot, packageRoot) {
  const source = fs.readFileSync(path.join(skillRoot, PLAYBOOK), 'utf8');
  const targets = [];
  for (const match of source.matchAll(/<skills-repo-root>\/([^\s`"'<>]+)/g)) {
    const [first, ...rest] = match[1].split('/');
    const targetRoot = first === SKILL_ID ? skillRoot : path.join(packageRoot, 'skills', first);
    targets.push(path.resolve(targetRoot, rest.join('/')));
  }
  for (const match of source.matchAll(/\]\((<?)([^\s)>]+)>?\)/g)) {
    const target = match[2].split('#')[0];
    if (/^(?:https?:|mailto:|#|\/)/i.test(target)) continue;
    targets.push(path.resolve(path.dirname(path.join(skillRoot, PLAYBOOK)), target));
  }
  return targets;
}

const targets = guideTargets(PACKAGE_SKILL, path.join(ROOT, 'plugins/harness-everything'));
assert.ok(targets.length > 0, 'session playbook has guide links');
for (const target of targets) {
  assert.ok(inside(PACKAGE_SKILL, target), `guide link escapes the flat plan-docs-challenge skill: ${target}`);
  assert.ok(fs.existsSync(target), `guide link is missing in flat plan-docs-challenge skill: ${target}`);
}

const copiedRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-sr-grill-'));
try {
  const copiedSkill = path.join(copiedRoot, SKILL_ID);
  fs.cpSync(PACKAGE_SKILL, copiedSkill, { recursive: true });
  const copiedTargets = guideTargets(copiedSkill, copiedRoot);
  assert.ok(copiedTargets.length > 0, 'copied session playbook has guide links');
  for (const target of copiedTargets) {
    assert.ok(inside(copiedSkill, target), `copied guide link escapes the skill: ${target}`);
    assert.ok(fs.existsSync(target), `copied guide link is missing: ${target}`);
  }
} finally {
  fs.rmSync(copiedRoot, { recursive: true, force: true });
}

console.log('PASS: plan-docs-challenge guide links resolve inside the flat and copied skill');

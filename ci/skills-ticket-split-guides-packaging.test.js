// Refs #590
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = path.join(ROOT, 'skills/documentation/ticket-split');
const FLAT = path.join(ROOT, 'plugins/harness-everything/skills/ticket-split');
const GUIDE = 'references/publishing-and-templates.md';
const LOCAL_GUIDES = [
  'references/documentation/_shared/writing-craft.md',
  'references/documentation/_shared/maintenance.md',
];
const PEER = '<skills-repo-root>/spec-write/scripts/check-project-docs.js';
const TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-sr-tickets-'));

function inside(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}

function inspect(skillRoot, label, copiedAlone = false) {
  const guideFile = path.join(skillRoot, GUIDE);
  const text = fs.readFileSync(guideFile, 'utf8');
  for (const relative of LOCAL_GUIDES) {
    const locator = `<this-skill-dir>/${relative}`;
    assert.ok(text.includes(locator), `${label}: missing local guide pointer ${locator}`);
    const target = path.resolve(skillRoot, locator.replace('<this-skill-dir>/', ''));
    assert.ok(inside(skillRoot, target), `${label}: guide pointer escapes the skill: ${locator}`);
    assert.ok(fs.existsSync(target), `${label}: guide pointer does not resolve: ${locator}`);
  }

  assert.ok(text.includes(PEER), `${label}: missing explicit spec-write peer check ${PEER}`);
  assert.match(text, /if `?spec-write`? is not installed, report the check as unavailable/i,
    `${label}: missing optional-when-absent behavior`);
  assert.match(text, /if the `?spec-write`? skill is installed/i, `${label}: missing installed-peer behavior`);
  if (copiedAlone) {
    assert.ok(!fs.existsSync(path.resolve(skillRoot, '../spec-write/scripts/check-project-docs.js')),
      `${label}: copied-alone fixture unexpectedly includes the spec-write peer`);
  } else {
    assert.ok(fs.existsSync(path.join(ROOT, 'skills/documentation/spec-write/scripts/check-project-docs.js')),
      `${label}: installed spec-write peer target is missing`);
  }
  assert.doesNotMatch(text, /<skills-repo-root>\/harness-everything\/references\/documentation\/_shared\//,
    `${label}: shared guide still points into Core`);
}

try {
  for (const [label, source] of [['canonical', SOURCE], ['flat', FLAT]]) {
    inspect(source, label);
    const copy = path.join(TEMP, label, 'ticket-split');
    fs.cpSync(source, copy, { recursive: true });
    inspect(copy, `${label} copied alone`, true);
  }
  console.log('PASS: ticket-split shared guides resolve locally in canonical, flat, and copied-alone skills');
} finally {
  fs.rmSync(TEMP, { recursive: true, force: true });
}

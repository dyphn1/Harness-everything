#!/usr/bin/env node
// Refs #590
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { classifyReference, checkSkillReferences } = require('./reference-check');
const { classifyReportedLink, harnessReachableReferenceFiles, runCanonicalWazaChecks, normalizeReport } = require('../scripts/skill-waza-check');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-references-'));
const write = (file, content = '') => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
};
const skill = (root, relative, id, body = '') => write(path.join(root, 'skills', relative, 'SKILL.md'),
  `---\nname: ${id}\ndescription: Fixture skill for reference resolution coverage.\n---\n${body}`);

try {
  const source = path.join(temp, 'source');
  const flat = path.join(temp, 'flat');
  skill(source, 'workflow/fixture-skill', 'fixture-skill', 'Deep dive: `<skills-repo-root>/fixture-skill/references/guide.md`\n');
  write(path.join(source, 'skills/workflow/fixture-skill/references/guide.md'));
  skill(flat, 'fixture-skill', 'fixture-skill', 'Deep dive: `<skills-repo-root>/fixture-skill/references/guide.md`\n');
  write(path.join(flat, 'skills/fixture-skill/references/guide.md'));
  write(path.join(source, 'hooks/fixture.js'));

  for (const [root, layout, id] of [[source, 'source', 'workflow/fixture-skill'], [flat, 'flat', 'fixture-skill']]) {
    const result = classifyReference(root, id, '<skills-repo-root>/fixture-skill/references/guide.md', { layout });
    assert.strictEqual(result.status, 'check');
    assert.strictEqual(result.target, path.join(root, 'skills', id, 'references/guide.md'));
  }
  assert.strictEqual(checkSkillReferences(flat, undefined, { layout: 'flat' }).failures.length, 0,
    'the flat package inventory checks the same logical reference');

  assert.strictEqual(classifyReference(source, 'workflow/fixture-skill', '<skills-repo-root>/hooks/fixture.js').target,
    path.join(source, 'hooks/fixture.js'), 'package-root infrastructure keeps its namespace');

  write(path.join(source, 'fixture-skill/references/guide.md'));
  const missing = classifyReference(source, 'workflow/fixture-skill', '<skills-repo-root>/fixture-skill/references/missing.md');
  assert.strictEqual(missing.status, 'check');
  assert.strictEqual(fs.existsSync(missing.target), false, 'old root lookalike cannot satisfy an admitted skill id');
  write(path.join(source, 'skills/workflow/fixture-skill/SKILL.md'),
    '---\nname: fixture-skill\ndescription: Fixture skill for reference resolution coverage.\n---\nBroken: `<skills-repo-root>/fixture-skill/references/missing.md`\n');
  assert.strictEqual(checkSkillReferences(source).failures.length, 1, 'checker reports missing skill tail');

  const reported = classifyReportedLink(source, 'fixture-skill', {
    source: 'SKILL.md',
    target: '<skills-repo-root>/fixture-skill/references/missing.md',
    reason: 'target does not exist',
  });
  assert.strictEqual(reported.category, 'local', 'Waza keeps a real broken contract reference as a local failure');
  assert.strictEqual(reported.issue.target, '<skills-repo-root>/fixture-skill/references/missing.md');
  assert.ok(harnessReachableReferenceFiles(source, 'fixture-skill') instanceof Set);
  let wazaSkillPath;
  const wazaReport = runCanonicalWazaChecks(source, 'waza', (_command, args) => {
    wazaSkillPath = args[1];
    return { status: 0, stdout: JSON.stringify({ skills: [{
      name: 'fixture-skill', path: path.join(args[1], 'SKILL.md'), ready: true,
      compliance: { level: 'High' }, tokenBudget: { exceeded: false }, specCompliance: [],
      links: { passed: false, brokenLinks: [{ source: 'SKILL.md', target: '<skills-repo-root>/fixture-skill/references/missing.md', reason: 'target does not exist' }] },
    }] }), stderr: '' };
  });
  assert.strictEqual(wazaSkillPath, path.join(source, 'skills/workflow/fixture-skill'), 'Waza runs against the inventory canonical directory');
  const normalizedWaza = normalizeReport(source, wazaReport);
  assert.strictEqual(normalizedWaza.skills[0].harnessCompatibility.localLinksPassed, false,
    'a real Waza broken-link report remains a failing local diagnostic');

  skill(source, 'design/fixture-skill', 'fixture-skill');
  assert.strictEqual(classifyReference(source, 'workflow/fixture-skill', '<skills-repo-root>/fixture-skill/references/guide.md').status,
    'invalid', 'ambiguous inventory ids fail closed');

  const unique = path.join(temp, 'unique');
  skill(unique, 'workflow/fixture-skill', 'fixture-skill');
  assert.strictEqual(classifyReference(unique, 'workflow/fixture-skill', '<skills-repo-root>/fixture-skill/../../README.md').status,
    'invalid', 'skill references cannot escape their admitted skill directory');

  console.log('PASS: logical skill references, namespaces, invalid paths, and Waza diagnostics');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

// Refs #590
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { FAMILIES, RESERVED_TOPIC_DIRS, getSkillInventory, skillDir } = require('../scripts/lib/skills');

const EXPECTED_FAMILIES = ['workflow', 'documentation', 'development', 'design', 'verification', 'git', 'learning', 'skill-authoring'];
const RESERVED = ['workflow', 'scripts', 'references', 'templates'];
const repoRoot = path.resolve(__dirname, '..');

test('exports the approved family and reserved topic names', () => {
  assert.deepEqual(FAMILIES, ['workflow', 'documentation', 'development', 'design', 'verification', 'git', 'learning', 'skill-authoring']);
  assert.deepEqual(RESERVED_TOPIC_DIRS, ['workflow', 'scripts', 'references', 'templates']);
});

function withRoot(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-'));
  try { run(root); } finally { fs.rmSync(root, { recursive: true, force: true }); }
}

function addSkill(root, relativeDir, id, frontmatterName = id) {
  const dir = path.join(root, relativeDir);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${frontmatterName}\ndescription: fixture\n---\n\n# ${id}\n`);
  return dir;
}

function inventory(root, layout) {
  const result = getSkillInventory(root, { layout });
  assert.ok(Array.isArray(result), JSON.stringify(result));
  return result;
}

test('source layout lists all families, skips reserved topic dirs and nested skills', () => {
  withRoot(root => {
    const expected = [];
    for (const [family, id] of EXPECTED_FAMILIES.map((family, i) => [family, `skill-${i}`])) {
      addSkill(root, `skills/${family}/${id}`, id);
      expected.push({ id, family, dir: `skills/${family}/${id}` });
      fs.mkdirSync(path.join(root, 'skills', family, id, 'nested-skill'), { recursive: true });
      fs.writeFileSync(path.join(root, 'skills', family, id, 'nested-skill', 'SKILL.md'), '---\nname: nested-skill\n---\n');
    }
    for (const topic of RESERVED) addSkill(root, `skills/workflow/${topic}`, `reserved-${topic}`);
    expected.sort((a, b) => a.id.localeCompare(b.id));
    assert.deepEqual(inventory(root, 'source'), expected);
  });
});

test('flat layout lists family as null', () => {
  withRoot(root => {
    addSkill(root, 'skills/alpha', 'alpha');
    addSkill(root, 'skills/zeta', 'zeta');
    assert.deepEqual(inventory(root, 'flat'), [
      { id: 'alpha', family: null, dir: 'skills/alpha' },
      { id: 'zeta', family: null, dir: 'skills/zeta' },
    ]);
  });
});

test('source layout does not fall back to stale flat copies', () => {
  withRoot(root => {
    addSkill(root, 'skills/workflow/alpha', 'alpha');
    addSkill(root, 'skills/alpha', 'alpha');
    assert.deepEqual(inventory(root, 'source'), [{ id: 'alpha', family: 'workflow', dir: 'skills/workflow/alpha' }]);
  });
});

test('unknown family, wrong depth and unreserved topic without an entry are errors', () => {
  for (const setup of [
    root => addSkill(root, 'skills/unknown/alpha', 'alpha'),
    root => addSkill(root, 'skills/workflow/parent/child', 'child'),
    root => fs.mkdirSync(path.join(root, 'skills', 'workflow', 'topic-without-entry'), { recursive: true }),
  ]) withRoot(root => {
    setup(root);
    const result = getSkillInventory(root, { layout: 'source' });
    assert.ok(!Array.isArray(result));
    assert.ok(result.errors.length > 0);
  });
});

test('malformed frontmatter, mismatched name and non-file entry are errors', () => {
  withRoot(root => {
    addSkill(root, 'skills/workflow/mismatch', 'mismatch', 'other');
    fs.mkdirSync(path.join(root, 'skills', 'development', 'directory-entry', 'SKILL.md'), { recursive: true });
    const dir = path.join(root, 'skills', 'design', 'malformed');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'SKILL.md'), 'name: malformed\n');
    const result = getSkillInventory(root, { layout: 'source' });
    assert.ok(!Array.isArray(result));
    assert.ok(result.errors.length >= 3);
  });
});

test('duplicate ids and case collisions are rejected across families', () => {
  for (const ids of [['same', 'same'], ['Foo', 'foo']]) withRoot(root => {
    addSkill(root, `skills/workflow/${ids[0]}`, ids[0]);
    addSkill(root, `skills/git/${ids[1]}`, ids[1]);
    const result = getSkillInventory(root, { layout: 'source' });
    assert.ok(!Array.isArray(result));
    assert.ok(result.errors.some(error => /duplicate|collision/i.test(error.message)));
  });
});

test('escaping skill directory symlink is rejected', t => {
  withRoot(root => withRoot(outside => {
    fs.mkdirSync(path.join(root, 'skills', 'workflow'), { recursive: true });
    try {
      fs.symlinkSync(outside, path.join(root, 'skills', 'workflow', 'escaped'), 'dir');
    } catch (error) {
      if (process.platform === 'win32' && ['EPERM', 'EACCES'].includes(error.code)) {
        t.skip('Windows symlink privilege is unavailable');
        return;
      }
      throw error;
    }
    const result = getSkillInventory(root, { layout: 'source' });
    assert.ok(!Array.isArray(result));
    assert.ok(result.errors.length > 0);
  }));
});

test('skillDir distinguishes absent from present but invalid entry', () => {
  withRoot(root => {
    assert.deepEqual(skillDir(root, 'missing', { layout: 'flat' }), { status: 'absent' });
    fs.mkdirSync(path.join(root, 'skills', 'present'), { recursive: true });
    assert.equal(skillDir(root, 'present', { layout: 'flat' }).status, 'invalid');
  });
});

test('real source inventory matches the approved skill family map', () => {
  const expected = {
    workflow: ['environment-sense', 'team-stage-check', 'team-run', 'harness-everything', 'plan-implement', 'cognition-apply', 'agent-workspace-scaffold', 'todo-track'],
    documentation: ['plan-docs-challenge', 'repo-docs-write', 'spec-write', 'ticket-split'],
    development: ['failure-diagnose', 'idea-explore', 'tdd'],
    design: ['plan-challenge', 'architecture-improve', 'skill-style-apply'],
    verification: ['browser-qa', 'code-review', 'agent-evaluate', 'review-resolve', 'security-review', 'change-verify', 'claim-verify'],
    git: ['branch-finish', 'git-commit', 'commit-rewrite', 'worktree-isolate'],
    learning: ['experience-bootstrap', 'experience-review', 'approach-reassess'],
    'skill-authoring': ['skill-find', 'skill-write'],
  };
  const expectedInventory = Object.entries(expected).flatMap(([family, ids]) => ids.map(id => ({ id, family, dir: `skills/${family}/${id}` })))
    .sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(inventory(repoRoot, 'source'), expectedInventory);
});

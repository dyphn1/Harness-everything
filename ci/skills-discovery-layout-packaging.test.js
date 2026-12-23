// Refs #590
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { getSkillInventory } = require('../scripts/lib/skills');
const { discoverSkills: discoverReferenceSkills } = require('./reference-check');

const repoRoot = path.resolve(__dirname, '..');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-discovery-'));
const description = 'Fixture description for canonical skill discovery.';

function addSkill(relative, id, skillDescription = description) {
  const dir = path.join(root, 'skills', relative);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${id}\ndescription: ${skillDescription}\n---\n\n## USE FOR:\n- Fixture.\n\n## DO NOT USE FOR:\n- Production.\n`);
  return dir;
}

function addEval(id, evalDescription = description) {
  const taskDir = path.join(root, 'evals', id, 'tasks');
  fs.mkdirSync(taskDir, { recursive: true });
  fs.writeFileSync(path.join(taskDir, 'positive.yaml'), `description: ${evalDescription}\ntags: [profile-light]\ninputs:\n  prompt: fixture-${id}\n`);
}

function runRouting() {
  return spawnSync(process.execPath, [path.join(repoRoot, 'ci', 'skill-routing-check.js'), '--root', root], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

try {
  const parent = addSkill('workflow/team-run', 'team-run');
  for (const nested of ['command-safety', 'profile-light', 'profile-deep', 'profile-standard']) {
    const dir = path.join(parent, nested);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${nested}\n---\n`);
  }
  addSkill('workflow/optional-control', 'optional-control');
  addSkill('workflow/harness-everything', 'harness-everything');
  addSkill('workflow/references/phantom', 'phantom');
  const router = path.join(root, 'skills', 'workflow', 'harness-everything', 'scripts');
  fs.mkdirSync(router, { recursive: true });
  fs.writeFileSync(path.join(router, 'tier-classify.js'), [
    "const prompt = process.argv.slice(2).join(' ');",
    "const id = prompt.includes('optional-control') ? 'optional-control' : 'team-run';",
    "console.log('=> RECOMMENDED TIER: Tier 2');",
    "console.log('=> WORKFLOW STRATEGY: solo-iterate');",
    "console.log('Candidate step binding ids: ' + id);",
    "console.log('team-run/SKILL.md');",
  ].join('\n'));
  addEval('team-run');
  addEval('optional-control');
  addEval('harness-everything');

  const inventory = getSkillInventory(root, { layout: 'source' });
  assert.ok(Array.isArray(inventory), JSON.stringify(inventory));
  assert.deepEqual(inventory.map(skill => skill.id), ['harness-everything', 'optional-control', 'team-run']);
  assert.deepEqual(discoverReferenceSkills(root), ['harness-everything', 'optional-control', 'team-run']);
  const collision = spawnSync(process.execPath, [path.join(repoRoot, 'ci', 'description-collision.js'), '--root', root], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  assert.equal(collision.status, 1, 'the duplicate fixture descriptions are a positive collision control');
  assert.match(collision.stdout, /Comparing 3 skill descriptions/);
  assert.doesNotMatch(collision.stdout, /phantom/);
  const route = runRouting();
  assert.equal(route.status, 0, `${route.stdout}\n${route.stderr}`);
  assert.match(route.stdout, /3 direct skills; 4 nested skill\(s\) classified/);
  assert.match(route.stdout, /optional-control\/positive\.yaml/);
  assert.doesNotMatch(route.stdout, /phantom(?:-nested)?\/SKILL\.md/);

  fs.rmSync(path.join(root, 'evals', 'optional-control'), { recursive: true, force: true });
  const missing = runRouting();
  assert.equal(missing.status, 1, `${missing.stdout}\n${missing.stderr}`);
  assert.match(missing.stderr, /optional-control: no positive task files/);

  addEval('optional-control', 'Mismatched description for optional skill.');
  const mismatch = runRouting();
  assert.equal(mismatch.status, 1, `${mismatch.stdout}\n${mismatch.stderr}`);
  assert.match(mismatch.stderr, /description does not exactly match SKILL.md frontmatter/);

  console.log('PASS 590 discovery uses variable source inventory, preserves nested classification, excludes reserved entries, and rejects missing/mismatched ID evals');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}

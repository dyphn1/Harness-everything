'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { getSkillInventory } = require('../scripts/lib/skills');
const { skillDirOf } = require('./lib/skill-paths');

const ROOT = path.resolve(__dirname, '..');
const IDS = [
  'code-review', 'environment-detection', 'error-ledger-bootstrap', 'eval-harness',
  'fable-discipline', 'fable-mode', 'find-skills', 'git-commit', 'grill-me',
  'grill-with-docs', 'harness-everything', 'improve-codebase-architecture',
  'install-cognitive-os', 'multi-agent-workspace', 'repo-docs', 'rewrite-commits',
  'security-review', 'self-evolve', 'skill-creator', 'skill-style', 'tdd', 'to-spec',
  'to-tickets', 'todo-driven-workflow', 'using-git-worktrees', 'verification-loop',
  'verify-before-claim', 'zoom-out',
];
const REFERENCE_FINDINGS = [
  { skill: 'environment-detection', file: 'references/shell-syntax-rules.md', target: 'scripts/lib/utils.js', reason: 'The guide names a helper that is absent from the published skill directory.' },
  { skill: 'error-ledger-bootstrap', file: 'references/workflow.md', target: 'scripts/errors-sync.js', reason: 'The guide names a helper that is absent from the published skill directory.' },
  { skill: 'find-skills', file: 'references/discovery-flow.md', target: 'scripts/installer.js', reason: 'The guide names an installer script absent from the published skill directory.' },
  { skill: 'grill-with-docs', file: 'CONTEXT-FORMAT.md', target: './src/ordering/CONTEXT.md', reason: 'This is a sample consumer workspace path in the document format, not a shipped skill resource.' },
  { skill: 'grill-with-docs', file: 'CONTEXT-FORMAT.md', target: './src/billing/CONTEXT.md', reason: 'This is a sample consumer workspace path in the document format, not a shipped skill resource.' },
  { skill: 'grill-with-docs', file: 'CONTEXT-FORMAT.md', target: './src/fulfillment/CONTEXT.md', reason: 'This is a sample consumer workspace path in the document format, not a shipped skill resource.' },
  { skill: 'harness-everything', file: 'references/skill-registry.md', target: 'scripts/use-skill.js', reason: 'This reference names the find-skills sibling script without a skills-repo-root marker.' },
  { skill: 'harness-everything', file: 'scripts/lib/observations.js', target: './harness-state', kind: 'missing code', reason: 'The optional helper module is absent from the published skill tree.' },
  { skill: 'multi-agent-workspace', file: 'examples/typescript-cli.md', target: 'scripts/build.sh', reason: 'The example describes a consumer project build script that is not a resource shipped by this skill.' },
  { skill: 'multi-agent-workspace', file: 'templates/README.md', target: './compile.sh', reason: 'The template README describes a generated project script that is not a resource shipped by this skill.' },
  { skill: 'multi-agent-workspace', file: 'templates/tool-maker.md', target: 'scripts/ai_tools/', reason: 'The template describes a generated project directory that is not a resource shipped by this skill.' },
  { skill: 'multi-agent-workspace', file: 'workflows/01-init.md', target: '../../../../README.md', kind: 'escaping', reason: 'The workflow reference escapes the published skill directory to a repository README.' },
  { skill: 'repo-docs', file: 'templates/agents-template.md', target: '../', kind: 'escaping', reason: 'The template contains a parent-directory path outside its published skill directory.' },
  { skill: 'repo-docs', file: 'templates/knowledge-readme-template.md', target: './path/to/file.md', reason: 'The template contains placeholder paths intended to be replaced in a consumer repository.' },
  { skill: 'repo-docs', file: 'templates/knowledge-readme-template.md', target: './path/', reason: 'The template contains placeholder paths intended to be replaced in a consumer repository.' },
  { skill: 'repo-docs', file: 'templates/knowledge-readme-template.md', target: './tasks/', reason: 'The template contains placeholder paths intended to be replaced in a consumer repository.' },
  { skill: 'repo-docs', file: 'templates/multi-skills-readme-template.md', target: './skills/category/{skill-name}/SKILL.md', reason: 'The template contains placeholder paths intended to be replaced in a consumer repository.' },
  { skill: 'repo-docs', file: 'templates/multi-skills-readme-template.md', target: './skills/category/{skill-name-2}/SKILL.md', reason: 'The template contains placeholder paths intended to be replaced in a consumer repository.' },
  { skill: 'repo-docs', file: 'templates/product-readme-template.md', target: 'CONTRIBUTING.md', reason: 'The template cites a file expected in a generated consumer repository.' },
  { skill: 'repo-docs', file: 'templates/product-readme-template.md', target: 'AGENTS.md', reason: 'The template cites a file expected in a generated consumer repository.' },
  { skill: 'repo-docs', file: 'templates/skills-agents-template.md', target: 'scripts/list-skills.sh', reason: 'The template cites generated consumer-repository scripts not shipped by this skill.' },
  { skill: 'repo-docs', file: 'templates/skills-agents-template.md', target: 'scripts/link-skills.sh', reason: 'The template cites generated consumer-repository scripts not shipped by this skill.' },
  { skill: 'self-evolve', file: 'references/memory-resolution.md', target: 'scripts/lib/workspace.js', reason: 'The guide names a helper that is absent from the published skill directory.' },
  { skill: 'skill-creator', file: 'references/quality-checklist.md', target: 'scripts/installer.js', reason: 'The guide names a helper absent from this skill and does not qualify it as a repository dependency.' },
  { skill: 'skill-creator', file: 'references/quality-principles.md', target: 'guides/mocking.md', reason: 'The guide names a reference file absent from the published skill directory.' },
  { skill: 'skill-creator', file: 'references/quality-principles.md', target: 'scripts/installer.js', reason: 'The guide names a helper absent from this skill and does not qualify it as a repository dependency.' },
  { skill: 'skill-style', file: 'references/style-guide.md', target: '../x.md', kind: 'escaping', reason: 'The guide uses x.md as a placeholder path in an example.' },
  { skill: 'skill-style', file: 'references/style-guide.md', target: 'references/x.md', reason: 'The guide uses references/x.md as a placeholder path in an example.' },
];
const SCRIPT_FINDINGS = [
  { skill: 'multi-agent-workspace', file: 'scripts/consume-workflow-plan.js', reason: 'Fable workflow plan consumer is unavailable in this skill installation' },
  { skill: 'to-spec', file: 'scripts/check-project-docs.js', reason: 'The "path" argument must be of type string. Received null' },
];
const SCRIPT_UNAVAILABLE = [
  { skill: 'self-evolve', file: 'scripts/lesson-candidate.js', marker: 'WORKSPACE_HELPER_UNAVAILABLE' },
  { skill: 'self-evolve', file: 'scripts/register-dynamic-skill.js', marker: 'WORKSPACE_HELPER_UNAVAILABLE' },
  { skill: 'security-review', file: 'scripts/audit-secrets.js', marker: 'Cannot scan a workspace outside a git repository.' },
  { skill: 'using-git-worktrees', file: 'scripts/submodule-reachability.js', marker: 'git rev-parse --show-toplevel failed' },
];
const SCRIPT_UNCHECKED = [
  { skill: 'find-skills', file: 'scripts/use-skill.js', reason: 'The documented CLI accesses the network, which this packet forbids.' },
];
const EXTERNAL_REFERENCES = [
  { skill: 'skill-creator', file: 'references/dynamic-generation-contract.md', target: 'scripts/lib/skills.js' },
];
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-skill-isolation-'));
const rows = [];
let missingControlChecks = 0;

function readTree(root) {
  const files = [];
  function visit(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(file);
      else if (entry.isFile()) files.push(file);
    }
  }
  visit(root);
  return files;
}

function parseReferenceTargets(file, skillRoot) {
  const text = fs.readFileSync(file, 'utf8');
  const targets = [];
  const add = (target, kind) => {
    const clean = target.replace(/[),.;]+$/, '').split('#')[0];
    if (clean) targets.push({ target: clean, kind });
  };
  for (const match of text.matchAll(/<skills-repo-root>\/([^\s`"'<>]+)/g)) add(match[1], 'repo-root');
  for (const match of text.matchAll(/<this-skill-dir>\/([^\s`"'<>]+)/g)) add(match[1], 'skill-root');
  for (const match of text.matchAll(/\]\(<?([^\s)>]+)>?(?:\s+[^)]*)?\)/g)) {
    if (/^(?:(?:\.\.?\/)+.+|[^/]+\/.+|.*\.[a-z0-9]{1,8}(?:[#?].*)?)$/i.test(match[1])) add(match[1], 'markdown');
  }
  for (const match of text.matchAll(/`((?:\.\.\/|\.\/|references\/|scripts\/|guides\/|templates\/)[^`]+)`/g)) add(match[1], 'inline');
  const unique = new Map();
  for (const item of targets) {
    if (!unique.has(item.target) || item.kind === 'markdown') unique.set(item.target, item);
  }
  return [...unique.values()].map(item => ({ ...item, source: path.relative(skillRoot, file).split(path.sep).join('/') }));
}

function inside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}

function insidePath(root, candidate, pathApi = path) {
  const relative = pathApi.relative(root, candidate);
  return relative === '' || (!pathApi.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${pathApi.sep}`));
}

function referenceExists(root, target) {
  if (fs.existsSync(target)) return true;
  const relative = path.relative(root, target).split(path.sep).join('/');
  if (!/[*?]/.test(relative)) return false;
  const pattern = relative.split('/').map(segment => segment
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]')).join('/');
  const matcher = new RegExp(`^${pattern}$`);
  return readTree(root).some(file => matcher.test(path.relative(root, file).split(path.sep).join('/')));
}

function nearestSkillRoot(file, copiedRoot) {
  let cursor = path.dirname(file);
  while (inside(copiedRoot, cursor)) {
    if (fs.existsSync(path.join(cursor, 'SKILL.md'))) return cursor;
    if (cursor === copiedRoot) break;
    cursor = path.dirname(cursor);
  }
  return copiedRoot;
}

function inspectReferences(skillRoot, id) {
  const root = path.resolve(skillRoot);
  const external = [];
  const errors = [];
  for (const file of readTree(root)) {
    if (/\.(?:js|mjs|cjs)$/i.test(file)) {
      const source = fs.readFileSync(file, 'utf8');
      for (const match of source.matchAll(/(?:require\s*\(|from\s+|import\s*\()\s*['"]([^'"]+)['"]/g)) {
        const specifier = match[1];
        if (!specifier.startsWith('.')) continue;
        const target = path.resolve(path.dirname(file), specifier);
        const sourceName = path.relative(root, file).split(path.sep).join('/');
        if (!inside(root, target)) errors.push(`${sourceName}: escaping code reference ${specifier}`);
        else {
          try { require.resolve(target); }
          catch { errors.push(`${sourceName}: missing code reference ${specifier}`); }
        }
      }
    }
    if (!/\.md$/i.test(file)) continue;
    for (const ref of parseReferenceTargets(file, root)) {
      if (/^(?:https?:|mailto:|#|\/)/i.test(ref.target)) continue;
      if (EXTERNAL_REFERENCES.some(item => item.skill === id && item.file === ref.source && item.target === ref.target)) {
        external.push(ref.target);
        continue;
      }
      let target;
      if (ref.kind === 'repo-root') {
        const [dep, ...rest] = ref.target.split('/');
        external.push(`${dep}/${rest.join('/')}`);
        continue;
      }
      const localSkillRoot = nearestSkillRoot(file, root);
      if (ref.kind === 'skill-root') {
        target = path.resolve(localSkillRoot, ref.target);
      } else {
        const rootRelative = ref.kind === 'inline' && /^(?:\.{1,2}\/|references|scripts|guides|templates\/)/.test(ref.target);
        target = path.resolve(rootRelative ? localSkillRoot : path.dirname(file), ref.target);
      }
      if (!inside(root, target)) {
        const relative = path.relative(root, target).split(path.sep).join('/');
        const [parent, sibling, ...rest] = relative.split('/');
        if (ref.kind === 'skill-root' && parent === '..' && IDS.includes(sibling) && rest.length) {
          external.push(`${sibling}/${rest.join('/')}`);
        } else errors.push(`${ref.source}: escaping reference ${ref.target}`);
      } else if (!referenceExists(root, target)) {
        errors.push(`${ref.source}: missing reference ${ref.target}`);
      }
    }
  }
  return { errors, external: [...new Set(external)].sort() };
}

function frontmatterName(skillRoot) {
  const text = fs.readFileSync(path.join(skillRoot, 'SKILL.md'), 'utf8');
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  assert.ok(match, `${path.basename(skillRoot)}: SKILL.md has valid frontmatter delimiters`);
  const name = match[1].match(/^name:\s*(.*?)\s*$/m);
  assert.ok(name, `${path.basename(skillRoot)}: frontmatter has name`);
  return name[1].replace(/^(?:"(.*)"|'(.*)')$/, (_, d, s) => d || s);
}

function scriptsToRun(skillRoot) {
  const specs = [];
  const scriptRoot = path.join(skillRoot, 'scripts');
  if (!fs.existsSync(scriptRoot)) return specs;
  for (const file of readTree(scriptRoot)) {
    if (!/\.(?:js|mjs|cjs|py|sh)$/.test(file) || /\/lib\//.test(file)) continue;
    const source = fs.readFileSync(file, 'utf8');
    if (/(?:process\.argv[^\n;]*|token|args(?:\[0\])?|arg)\s*(?:===|includes\()\s*['"](?:--help|-h)['"]/.test(source)) {
      specs.push({ file, args: ['--help'], label: 'help' });
    }
  }
  const docs = readTree(skillRoot).filter(file => /\.md$/i.test(file)).map(file => fs.readFileSync(file, 'utf8')).join('\n');
  const documentedRuns = [
    { file: 'scripts/preflight.js', args: [], citation: 'scripts/preflight.js' },
    { file: 'scripts/audit-secrets.js', args: [], citation: 'scripts/audit-secrets.js' },
    { file: 'scripts/submodule-reachability.js', args: ['--json'], citation: 'scripts/submodule-reachability.js --json' },
    { file: 'scripts/lesson-candidate.js', args: ['list', '--workspace', temp, '--session-id', 'skill-isolation'], citation: 'scripts/lesson-candidate.js" list' },
    { file: 'scripts/index_memory.js', args: ['--retrieve', '--workspace', temp, '--task', 'skill isolation'], citation: 'scripts/index_memory.js --retrieve' },
  ];
  for (const spec of documentedRuns) {
    const file = path.join(skillRoot, spec.file);
    if (fs.existsSync(file) && docs.includes(spec.citation)) specs.push({ ...spec, file, label: 'documented-safe-cli' });
  }
  for (const item of SCRIPT_UNCHECKED.filter(item => item.skill === path.basename(skillRoot))) {
    specs.push({ file: path.join(skillRoot, item.file), args: null, label: `UNCHECKED: ${item.reason}` });
  }
  if (path.basename(skillRoot) === 'harness-everything') {
    const file = path.join(skillRoot, 'scripts', 'kernel-router.js');
    if (docs.includes('kernel-router.js')) specs.push({ file, args: ['skill isolation probe'], label: 'documented-read-only-cli' });
  }
  return specs;
}

function runScript(skillRoot, file, args, cwd) {
  if (args === null) return `UNCHECKED: ${SCRIPT_UNCHECKED.find(item => item.skill === path.basename(skillRoot) && item.file === path.relative(skillRoot, file).split(path.sep).join('/')).reason}`;
  const isPython = file.endsWith('.py');
  const command = isPython ? 'python3' : process.execPath;
  const result = spawnSync(command, [file, ...args], { cwd, encoding: 'utf8', input: '', timeout: 30000 });
  assert.equal(result.error, undefined, `${file}: ${result.error?.message || ''}`);
  const output = `${result.stdout || ''}\n${result.stderr || ''}`;
  const relative = path.relative(skillRoot, file).split(path.sep).join('/');
  const finding = SCRIPT_FINDINGS.find(item => item.skill === path.basename(skillRoot) && item.file === relative);
  if (finding && output.includes(finding.reason)) return `FINDING: ${finding.reason}`;
  const unavailable = SCRIPT_UNAVAILABLE.find(item => item.skill === path.basename(skillRoot) && item.file === relative);
  if (unavailable && output.includes(unavailable.marker)) {
    assert.doesNotMatch(output, /MODULE_NOT_FOUND|Cannot find module|Traceback \(most recent call last\)|\n\s+at /, `${file}: unavailable result must not include a stack trace`);
    return `UNAVAILABLE: ${unavailable.marker}`;
  }
  assert.doesNotMatch(output, /MODULE_NOT_FOUND|Cannot find module|Traceback \(most recent call last\)/, `${file}: standalone script emitted dependency stack trace`);
  assert.equal(result.status, 0, `${file} ${args.join(' ')} exited ${result.status}\n${output}`);
  return 'PASS';
}

function checkControls(skillRoot, id) {
  const refs = inspectReferences(skillRoot, id);
  const unexpected = refs.errors.filter(error => !isAllowlistedReference(id, error));
  assert.equal(unexpected.length, 0, `${id}: positive reference control\n${unexpected.join('\n')}`);
  const file = path.join(skillRoot, 'SKILL.md');
  const original = fs.readFileSync(file, 'utf8');
  const candidate = readTree(skillRoot).filter(item => /\.md$/i.test(item)).flatMap(item => parseReferenceTargets(item, skillRoot).map(ref => ({ ...ref, file: item })))
    .find(ref => ref.kind === 'skill-root' && !ref.target.includes('../') && fs.existsSync(path.resolve(nearestSkillRoot(ref.file, skillRoot), ref.target)));
  if (candidate) {
    missingControlChecks++;
    const target = path.resolve(nearestSkillRoot(candidate.file, skillRoot), candidate.target);
    const backup = fs.readFileSync(target);
    try {
      fs.rmSync(target, { recursive: true, force: true });
      assert.ok(inspectReferences(skillRoot, id).errors.some(error => error.includes('missing reference')),
        `${id}: removed local reference must be detected`);
    } finally {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, backup);
    }
  }
  try {
    fs.writeFileSync(file, `${original}\nEscaping control: [outside](../../x)\n`);
    assert.ok(inspectReferences(skillRoot, id).errors.some(error => error.includes('escaping reference')),
      `${id}: injected escaping reference must be detected`);
  } finally {
    fs.writeFileSync(file, original);
  }
}

function isAllowlistedReference(id, error) {
  return REFERENCE_FINDINGS.some(finding => finding.skill === id
    && error === `${finding.file}: ${finding.kind || 'missing'} reference ${finding.target}`);
}

try {
  const inventory = getSkillInventory(ROOT, { layout: 'source' });
  assert.ok(Array.isArray(inventory), `canonical inventory invalid: ${JSON.stringify(inventory)}`);
  assert.deepEqual(inventory.map(item => item.id).sort(), [...IDS].sort(), 'independent literal inventory must match every canonical skill');
  assert.equal(insidePath('C:\\skills\\one', 'D:\\outside', path.win32), false, 'Windows cross-drive references are outside');
  assert.equal(insidePath('C:\\skills\\one', 'C:\\skills\\one\\..cache', path.win32), true, 'Windows child names beginning with two dots remain inside');

  for (const { id } of inventory) {
    const source = skillDirOf(id);
    const copied = path.join(temp, id);
    fs.cpSync(source, copied, { recursive: true });
    assert.equal(frontmatterName(copied), id, `${id}: frontmatter name matches directory`);
    const refs = inspectReferences(copied, id);
    const unlisted = refs.errors.filter(error => !isAllowlistedReference(id, error));
    assert.equal(unlisted.length, 0, `${id}: unexpected standalone reference failures\n${unlisted.join('\n')}`);
    checkControls(copied, id);
    const statuses = scriptsToRun(copied).map(spec => `${path.relative(copied, spec.file)}: ${runScript(copied, spec.file, spec.args, temp)}`);
    rows.push({ id, entry: 'PASS', refs: refs.errors.length ? `FINDING: ${refs.errors.join('; ')}` : 'PASS', scripts: statuses.length ? statuses.join('; ') : '—', external: refs.external.join(', ') || '—' });
  }
  assert.ok(missingControlChecks > 0, 'removed-local-reference control ran at least once');

  console.log('| Skill | Entry | References | Scripts | External dependencies |');
  console.log('| --- | --- | --- | --- | --- |');
  for (const row of rows) console.log(`| ${row.id} | ${row.entry} | ${row.refs} | ${row.scripts} | ${row.external} |`);
  console.log('PASS all 28 inventory and entry checks; unallowlisted local references resolve and missing/escaping controls are detected.');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

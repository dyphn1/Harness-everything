'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PLUGIN = path.join(ROOT, 'plugins', 'harness-everything');
const EXPECTED_SKILLS = [
  'browser-qa', 'code-review', 'failure-diagnose', 'environment-sense', 'experience-bootstrap', 'agent-evaluate',
  'team-stage-check', 'team-run', 'skill-find', 'branch-finish', 'git-commit', 'plan-challenge',
  'plan-docs-challenge', 'harness-everything', 'idea-explore', 'plan-implement', 'architecture-improve',
  'cognition-apply', 'agent-workspace-scaffold', 'review-resolve', 'repo-docs-write', 'commit-rewrite',
  'security-review', 'experience-review', 'skill-write', 'skill-style-apply', 'tdd',
  'spec-write', 'ticket-split', 'todo-track', 'worktree-isolate',
  'change-verify', 'claim-verify', 'approach-reassess',
].sort();
// #706: the package is generated, not tracked. Say so plainly instead of
// failing later with a file-list diff.
{
  const { assertCompleteHostPackage } = require('../scripts/lib/host-package');
  try {
    assertCompleteHostPackage(PLUGIN);
  } catch (error) {
    if (error.code !== 'ERR_INCOMPLETE_HOST_PACKAGE') throw error;
    console.error('plugins/harness-everything is generated and not tracked: run `npm run plugin:sync` first (and `npm ci` on a fresh clone).');
    console.error(error.message);
    process.exit(1);
  }
}
const SOURCE_MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude-plugin', 'plugin.json'), 'utf8'));
const PLUGIN_MANIFEST = JSON.parse(fs.readFileSync(path.join(PLUGIN, '.codex-plugin', 'plugin.json'), 'utf8'));
const PORTABLE_MANIFEST = JSON.parse(fs.readFileSync(path.join(PLUGIN, 'plugin.json'), 'utf8'));

function sha256(file) {
  const bytes = fs.readFileSync(file);
  const normalized = bytes.includes(0)
    ? bytes
    : Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

function filesUnder(root, base = root, out = []) {
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const full = path.join(root, entry.name);
    const relative = path.relative(base, full).replace(/\\/g, '/');
    if (entry.isDirectory()) filesUnder(full, base, out);
    else if (entry.isFile()) out.push(relative);
    // Parity must not silently omit links or special entries: they would ship
    // in a package while regular-file lists and hashes still match.
    else throw new Error(`unsupported non-regular entry in package parity tree: ${relative}`);
  }
  return out.sort();
}

function assertTreesEqual(source, packaged, name) {
  assert.ok(fs.existsSync(packaged), `${name}: packaged skill directory missing`);
  const sourceFiles = filesUnder(source);
  const packagedFiles = filesUnder(packaged);
  assert.deepStrictEqual(packagedFiles, sourceFiles, `${name}: packaged file list drifted from canonical source`);
  for (const relative of sourceFiles) {
    assert.strictEqual(
      sha256(path.join(packaged, relative)),
      sha256(path.join(source, relative)),
      `${name}/${relative}: packaged content drifted from canonical source`
    );
  }
}

const stageFixture = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-host-plugin-stage-'));
try {
  const staged = path.join(stageFixture, 'plugin');
  const stageArgs = [path.join(ROOT, 'scripts', 'host-plugin-stage.js'), staged];
  const result = spawnSync(process.execPath, stageArgs, { encoding: 'utf8' });
  assert.strictEqual(result.status, 0, result.stderr);
  assertTreesEqual(PLUGIN, staged, 'standalone generated host plugin');

  const session = spawnSync(process.execPath, [path.join(staged, 'hooks', 'session-start.js')], {
    cwd: stageFixture,
    input: JSON.stringify({ hook_event_name: 'SessionStart', session_id: 'staged-plugin', cwd: stageFixture, source: 'startup' }),
    encoding: 'utf8',
    env: { ...process.env, HARNESS_STATE_HOME: path.join(stageFixture, 'state') },
  });
  assert.strictEqual(session.status, 0, session.stderr);
  assert.match(JSON.parse(session.stdout).hookSpecificOutput.additionalContext, /Cognitive OS policy is active/);

  const occupied = spawnSync(process.execPath, stageArgs, { encoding: 'utf8' });
  assert.notStrictEqual(occupied.status, 0, 'staging must refuse an existing destination');
  assertTreesEqual(PLUGIN, staged, 'existing staged host plugin');
} finally {
  fs.rmSync(stageFixture, { recursive: true, force: true });
}

// #707 review P2: staging and plugin sync fail closed on symlinks instead of
// shipping a link back into the originating checkout, and the parity walker
// reports unsupported entries rather than skipping them.
const linkFixture = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-host-plugin-link-'));
try {
  const probeTarget = path.join(linkFixture, 'probe-target');
  fs.writeFileSync(probeTarget, 'probe\n');
  let symlinksSupported = true;
  try {
    fs.symlinkSync('probe-target', path.join(linkFixture, 'probe-link'), 'file');
  } catch (error) {
    if (!['EPERM', 'EACCES', 'ENOSYS', 'EINVAL'].includes(error.code)) throw error;
    symlinksSupported = false;
  }
  if (!symlinksSupported) {
    console.log('SKIP symlink staging fixture: this platform/user cannot create symlinks');
  } else {
    const parityTree = path.join(linkFixture, 'parity');
    fs.mkdirSync(path.join(parityTree, 'nested'), { recursive: true });
    fs.writeFileSync(path.join(parityTree, 'nested', 'ordinary.js'), 'module.exports = 1;\n');
    fs.symlinkSync('ordinary.js', path.join(parityTree, 'nested', 'alias.js'), 'file');
    assert.throws(() => filesUnder(parityTree), /unsupported non-regular entry in package parity tree: nested\/alias\.js/,
      'parity walker must report symlinks instead of omitting them');

    // Isolated copy of the staging inputs plus the two staging scripts.
    const source = path.join(linkFixture, 'source');
    const STAGE_INPUTS = [
      'skills', 'evals', 'hooks/scripts', 'v2/bin', 'v2/lib', 'v2/hooks', 'scripts/lib', 'scripts/handoff-write.js', 'scripts/harness-install.js',
      'scripts/host-plugin-stage.js', 'scripts/host-plugin-generate.js', 'contract-integrity',
      '.claude-plugin/plugin.json', 'package.json', 'AGENTS.md', 'plugins/harness-everything',
    ];
    for (const input of STAGE_INPUTS) {
      fs.mkdirSync(path.dirname(path.join(source, input)), { recursive: true });
      fs.cpSync(path.join(ROOT, input), path.join(source, input), {
        recursive: true, filter: file => !/^__pycache__$|\.py[co]$/.test(path.basename(file)),
      });
    }
    const ordinary = fs.readdirSync(path.join(source, 'hooks', 'scripts')).find(name => name.endsWith('.js'));
    fs.symlinkSync(ordinary, path.join(source, 'hooks', 'scripts', 'alias.js'), 'file');

    const output = path.join(linkFixture, 'out');
    const staged = spawnSync(process.execPath, [path.join(source, 'scripts', 'host-plugin-stage.js'), output], { encoding: 'utf8' });
    assert.notStrictEqual(staged.status, 0, 'staging must fail when a copied input contains a symlink');
    assert.match(staged.stderr, /Unsupported symlink in distribution tree: hooks\/scripts\/alias\.js/,
      `staging diagnostic must name the symlink path; got: ${staged.stderr}`);
    assert.ok(!fs.existsSync(output), 'failed staging must not leave a partial package');

    const synced = spawnSync(process.execPath, [path.join(source, 'scripts', 'host-plugin-generate.js'), '--root', source], { encoding: 'utf8' });
    assert.notStrictEqual(synced.status, 0, 'plugin sync must fail when a synced source contains a symlink');
    assert.match(synced.stderr, /Unsupported symlink in distribution tree: hooks\/scripts\/alias\.js/,
      `plugin sync diagnostic must name the symlink path; got: ${synced.stderr}`);
    assert.ok(!fs.existsSync(path.join(source, 'plugins', 'harness-everything', 'hooks', 'scripts', 'alias.js')),
      'plugin sync must not copy the symlink into the package tree');
  }
} finally {
  fs.rmSync(linkFixture, { recursive: true, force: true });
}

const sessionFixture = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'harness-openai-session-start-'));
try {
  const session = spawnSync(process.execPath, [path.join(ROOT, 'hooks', 'scripts', 'codex-session-start.js')], {
    cwd: sessionFixture,
    input: JSON.stringify({
      hook_event_name: 'SessionStart',
      session_id: 'openai-package-session-start',
      cwd: sessionFixture,
      source: 'startup'
    }),
    encoding: 'utf8',
    env: { ...process.env, HARNESS_STATE_HOME: path.join(sessionFixture, 'state-home') }
  });
  assert.strictEqual(session.status, 0, session.stderr);
  const sessionOutput = JSON.parse(session.stdout);
  const sessionContext = sessionOutput.hookSpecificOutput.additionalContext;
  assert.strictEqual(sessionOutput.hookSpecificOutput.hookEventName, 'SessionStart');
  assert.match(sessionContext, /Cognitive OS policy is active/);
  assert.match(sessionContext, /Route before execution/);
  assert.match(sessionContext, /Verify before claim/);
  assert.match(sessionContext, /first meaningful signal/i);
  assert.match(sessionContext, /productive iteration may continue/i);
  assert.doesNotMatch(sessionContext, /after 3 same-signature failures|third matching failure|Rule[- ]of[- ]3|forced reflection|compulsory report|reset|unlock/i);
} finally {
  fs.rmSync(sessionFixture, { recursive: true, force: true });
}

assert.strictEqual(PLUGIN_MANIFEST.name, 'harness-everything');
assert.strictEqual(PLUGIN_MANIFEST.version, SOURCE_MANIFEST.version, 'OpenAI plugin version must match canonical plugin version');
assert.strictEqual(PLUGIN_MANIFEST.skills, './skills/');
assert.strictEqual(PLUGIN_MANIFEST.hooks, './hooks/hooks.json');
assert.strictEqual(PORTABLE_MANIFEST.$schema, 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json');
assert.strictEqual(PORTABLE_MANIFEST.name, PLUGIN_MANIFEST.name);
assert.strictEqual(PORTABLE_MANIFEST.version, PLUGIN_MANIFEST.version);
assert.strictEqual(PORTABLE_MANIFEST.description, PLUGIN_MANIFEST.description);
assert.deepStrictEqual(PORTABLE_MANIFEST.author, PLUGIN_MANIFEST.author);
assert.strictEqual(PORTABLE_MANIFEST.homepage, PLUGIN_MANIFEST.homepage);
assert.strictEqual(PORTABLE_MANIFEST.repository, PLUGIN_MANIFEST.repository);
assert.strictEqual(PORTABLE_MANIFEST.license, PLUGIN_MANIFEST.license);
assert.deepStrictEqual(PORTABLE_MANIFEST.keywords, PLUGIN_MANIFEST.keywords);
assert.ok(!Object.prototype.hasOwnProperty.call(PORTABLE_MANIFEST, 'skills'), 'portable plugin manifest must use the root skills/ convention');
const portableOpenAI = PORTABLE_MANIFEST.extensions?.['com.openai'];
assert.ok(portableOpenAI, 'portable plugin manifest must expose the OpenAI extension');
assert.strictEqual(portableOpenAI.hooks, PLUGIN_MANIFEST.hooks);
assert.deepStrictEqual(portableOpenAI.interface, PLUGIN_MANIFEST.interface, 'portable and compatibility interface metadata drifted');
assert.ok(!Object.prototype.hasOwnProperty.call(PLUGIN_MANIFEST, 'agents'), 'OpenAI manifest must not claim an undocumented agents field');
assert.ok(!Object.prototype.hasOwnProperty.call(PLUGIN_MANIFEST, 'mcpServers'), 'skill-only package must not add MCP without a demonstrated requirement');
assert.ok(!Object.prototype.hasOwnProperty.call(PLUGIN_MANIFEST, 'apps'), 'skill-only package must not claim a connected app');

const requiredInterfaceFields = [
  'displayName',
  'shortDescription',
  'longDescription',
  'developerName',
  'category',
  'capabilities',
  'websiteURL',
  'privacyPolicyURL',
  'termsOfServiceURL',
  'defaultPrompt'
];
for (const field of requiredInterfaceFields) {
  assert.ok(Object.prototype.hasOwnProperty.call(PLUGIN_MANIFEST.interface || {}, field), `OpenAI interface missing ${field}`);
}
assert.strictEqual(PLUGIN_MANIFEST.interface.displayName, 'Harness Everything');
assert.strictEqual(PLUGIN_MANIFEST.interface.category, 'Developer Tools');
assert.deepStrictEqual(PLUGIN_MANIFEST.interface.capabilities, ['Interactive', 'Read', 'Write']);
assert.ok(Array.isArray(PLUGIN_MANIFEST.interface.defaultPrompt), 'defaultPrompt must be an array');
assert.ok(PLUGIN_MANIFEST.interface.defaultPrompt.length > 0 && PLUGIN_MANIFEST.interface.defaultPrompt.length <= 3, 'defaultPrompt must contain 1-3 entries');
for (const prompt of PLUGIN_MANIFEST.interface.defaultPrompt) {
  assert.ok(prompt.length <= 128, `defaultPrompt exceeds 128 characters: ${prompt}`);
}

const publicationDocs = [
  ['privacyPolicyURL', 'PRIVACY.md'],
  ['termsOfServiceURL', 'TERMS.md']
];
for (const [field, filename] of publicationDocs) {
  const value = PLUGIN_MANIFEST.interface[field];
  assert.match(value, /^https:\/\/github\.com\/dyphn1\/Harness-everything\/blob\/main\//, `${field} must use a public HTTPS repository URL`);
  assert.ok(fs.existsSync(path.join(ROOT, filename)), `${field} target document is missing: ${filename}`);
}

const skillNames = (SOURCE_MANIFEST.skills || []).map(entry => path.basename(entry)).sort();
const packagedSkillNames = fs.readdirSync(path.join(PLUGIN, 'skills'), { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(entry => entry.name)
  .sort();
assert.deepStrictEqual(skillNames, EXPECTED_SKILLS, 'Claude source manifest must list the independently expected canonical IDs');
assert.deepStrictEqual(packagedSkillNames, skillNames, 'OpenAI package must contain exactly the canonical skill set');
for (const entry of SOURCE_MANIFEST.skills) {
  const source = path.resolve(ROOT, entry);
  const name = path.basename(source);
  assertTreesEqual(source, path.join(PLUGIN, 'skills', name), name);
}

const packagedContractAudit = path.join(PLUGIN, 'contract-integrity', 'scripts', 'audit.js');
assert.ok(fs.existsSync(packagedContractAudit), 'OpenAI package must include shared contract-integrity runtime outside skills/');
const packagedAuditSource = fs.readFileSync(packagedContractAudit, 'utf8');
assert.match(packagedAuditSource, /skills\/tdd\/scripts\/quality-gate/, 'packaged contract audit must resolve #58 evaluator from packaged tdd skill');
assert.doesNotMatch(packagedAuditSource, /\.\.\/\.\.\/skills\/development\/tdd\/scripts\/quality-gate/, 'packaged contract audit must not retain canonical repo-only TDD import');
const packagedAudit = require(packagedContractAudit);
assert.strictEqual(typeof packagedAudit.runCli, 'function', 'packaged contract audit runtime must load and export runCli');

const packagedProbeAdapter = path.join(PLUGIN, 'contract-integrity', 'scripts', 'node-probe-adapter.js');
const packagedAdapterDocs = path.join(PLUGIN, 'contract-integrity', 'ADAPTERS.md');
assert.ok(fs.existsSync(packagedProbeAdapter) && fs.existsSync(packagedAdapterDocs),
  'OpenAI package must include shared contract-probe adapter runtime and support boundary docs');
const packagedAdapter = require(packagedProbeAdapter);
assert.strictEqual(packagedAdapter.ADAPTER, 'node-npm-v1',
  'packaged contract-probe adapter must load without becoming a routed skill');
assert.match(fs.readFileSync(packagedAdapterDocs, 'utf8'), /does \*\*not\*\* claim generic mutation-testing support/,
  'packaged adapter docs must preserve the narrow support boundary');

const verificationContractWrapper = path.join(PLUGIN, 'skills', 'change-verify', 'scripts', 'contract-integrity-audit.js');
assert.ok(fs.existsSync(verificationContractWrapper), 'change-verify must package its contract audit wrapper');
const verificationWrapper = require(verificationContractWrapper);
assert.strictEqual(
  verificationWrapper.resolveAuditRuntime(),
  packagedContractAudit,
  'packaged change-verify wrapper must resolve the plugin-root contract audit runtime'
);

const marketplace = JSON.parse(fs.readFileSync(path.join(ROOT, '.agents', 'plugins', 'marketplace.json'), 'utf8'));
assert.strictEqual(marketplace.name, 'harness-everything', 'marketplace should use the publication name, not a local-only label');
assert.strictEqual(marketplace.interface?.displayName, 'Harness Everything');
const marketEntry = marketplace.plugins.find(plugin => plugin.name === 'harness-everything');
assert.ok(marketEntry, 'repo marketplace must expose harness-everything');
// #706 Phase 3: Codex installs the generated package from the distribution
// branch that scripts/host-plugin-publish.js keeps at the latest release.
assert.deepStrictEqual(marketEntry.source, {
  source: 'git-subdir',
  url: `${PLUGIN_MANIFEST.repository}.git`,
  path: './plugins/harness-everything',
  ref: require('../scripts/host-plugin-publish').DEFAULTS.branch,
}, 'marketplace must install the generated package from the host-plugin distribution branch');
assert.strictEqual(marketEntry.policy?.installation, 'AVAILABLE');
assert.strictEqual(marketEntry.policy?.authentication, 'ON_INSTALL');
assert.strictEqual(marketEntry.category, 'Developer Tools');
assert.ok(fs.existsSync(path.join(ROOT, marketEntry.source.path, '.codex-plugin', 'plugin.json')), 'marketplace source must resolve to an installable plugin');

const hooks = JSON.parse(fs.readFileSync(path.join(PLUGIN, 'hooks', 'hooks.json'), 'utf8'));
assert.ok(hooks.hooks.SessionStart?.length, 'SessionStart hook missing');
assert.ok(hooks.hooks.UserPromptSubmit?.length, 'UserPromptSubmit hook missing');
assert.ok(hooks.hooks.PreToolUse?.length, 'PreToolUse hook missing');
assert.ok(hooks.hooks.PostToolUse?.length, 'PostToolUse hook missing');
assert.ok(hooks.hooks.SubagentStart?.length, 'SubagentStart hook missing');
assert.ok(hooks.hooks.SubagentStop?.length, 'SubagentStop hook missing');
assert.ok(hooks.hooks.Stop?.length, 'Stop hook missing');
const hookText = JSON.stringify(hooks);
assert.match(hookText, /PLUGIN_ROOT/, 'plugin hooks must resolve from PLUGIN_ROOT');
assert.match(hookText, /commandWindows/, 'plugin hooks need a Windows command override');
assert.match(hookText, /workflow-remind\.js/, 'plugin hooks must package workflow contract observation');
assert.match(hookText, /workflow-stop-gate\.js/, 'plugin hooks must package workflow completion reminders');
assert.doesNotMatch(hookText, /rule-of-3(?:-tracker)?\.js|reset-circuit-breaker\.js/,
  'OpenAI package must not register retired breaker entry points');

const kernel = path.join(PLUGIN, 'skills', 'harness-everything', 'scripts', 'prompt-route.js');
function route(prompt) {
  return spawnSync(process.execPath, [kernel], {
    input: JSON.stringify({ prompt }),
    encoding: 'utf8',
    cwd: ROOT,
    env: { ...process.env }
  });
}

const prompt = 'Fix a bug in an API endpoint and add a unit test.';
const first = route(prompt);
const second = route(prompt);
assert.strictEqual(first.status, 0, first.stderr);
assert.strictEqual(second.status, 0, second.stderr);
assert.strictEqual(first.stdout, second.stdout, 'identical routing input must produce identical output');
assert.match(first.stdout, /RECOMMENDED TIER:\s*Tier 2/i);
assert.match(first.stdout, /REQUIRED HARNESS INVARIANTS/);
assert.match(first.stdout, /ACTIVE-STEP KNOWLEDGE BINDINGS \(MUST\)/);
assert.match(first.stdout, /required binding MUST be loaded and its core contract followed/);
assert.doesNotMatch(first.stdout, /evaluate-suggestions-before-skip/);
assert.doesNotMatch(first.stdout, /tdd\/SKILL\.md/);
assert.doesNotMatch(first.stdout, /BASE EXECUTION LOOP/);
assert.match(first.stdout, /ORCHESTRATION POLICY: Selected-topology required obligations and applicable skill core contracts are semantic MUSTs/);
assert.match(first.stdout, /WORKFLOW SEMANTIC CONTRACT \(NON-BLOCKING OBSERVATION\)/);
assert.match(first.stdout, /Selected workflow: solo-iterate/);
assert.match(first.stdout, /Before claiming completion, MUST resolve required workflow evidence and objective verification/);
assert.doesNotMatch(first.stdout, /budget-exhausted|reset-budget/);

const trivial = route('Update one README typo');
assert.strictEqual(trivial.status, 0, trivial.stderr);
assert.match(trivial.stdout, /RECOMMENDED TIER:\s*Tier 1/i);
assert.match(trivial.stdout, /KNOWLEDGE SIGNALS \(STEP INPUT ONLY\): docs/);
assert.doesNotMatch(trivial.stdout, /docs\/[^\s]+\.(?:md|txt)/, 'docs keyword signal must not select a document path');
assert.match(trivial.stdout, /PLANNING STEP|solo-direct/);
assert.doesNotMatch(trivial.stdout, /evaluate-suggestions-before-skip/);

const unmatched = route('frobnicate the quux');
assert.strictEqual(unmatched.status, 0, unmatched.stderr);
assert.match(unmatched.stdout, /RECOMMENDED TIER:\s*Unclassified/i);
assert.match(unmatched.stdout, /"tier":"unclassified"/i);
assert.doesNotMatch(unmatched.stdout, /RECOMMENDED TIER:\s*Tier 1/i);

console.log(`OpenAI plugin package verified: ${skillNames.length} skills, publication metadata, hooks, marketplace, deterministic semantic-contract routing.`);

// #706 Phase 2: fresh-install and upgrade parity through each consumer. Run
// here so `npm run test:plugin:openai` (CI, release prepare, verify-all)
// covers it without editing package.json, which doc-governance treats as a
// trust surface that needs an external reviewer.
require('./host-distribution-parity.test.js');
// #706 Phases 3 and 4: distribution branch publication and the tracked boundary.
require('./host-plugin-dist.test.js');
require('./host-distribution-tracked-boundary.test.js');

'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const matrix = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'hosts', 'platform-compatibility.json'), 'utf8'));
const platforms = require('../hooks/scripts/lib/platforms');
const manifest = require('../scripts/lib/manifest');
const { build } = require('../scripts/openai-submission-build');

const DIMENSIONS = [
  'standaloneSkills',
  'pluginSupport',
  'bundledSkills',
  'hooksLifecycle',
  'projectScope',
  'globalScope',
  'installUninstallSymmetry',
  'assetsReferences',
  'updateSync',
  'liveHostVerification'
];
const STATUSES = new Set(['Supported', 'Mechanism verified', 'Live verified', 'Partial', 'Unsupported', 'Unknown']);
const OFFICIAL_HOSTS = {
  codex: new Set(['learn.chatgpt.com']),
  'chatgpt-openai-plugin': new Set(['help.openai.com', 'developers.openai.com']),
  'claude-code': new Set(['code.claude.com']),
  opencode: new Set(['opencode.ai']),
  'github-copilot': new Set(['docs.github.com']),
  cursor: new Set(['cursor.com', 'prod.cursor.com']),
  continue: new Set(['docs.continue.dev']),
  hermes: new Set(['hermes-agent.nousresearch.com']),
  agy: new Set(['antigravity.google'])
};

function filesUnder(root, base = root, out = []) {
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) filesUnder(full, base, out);
    else if (entry.isFile()) out.push(path.relative(base, full).replace(/\\/g, '/'));
  }
  return out.sort();
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

assert.strictEqual(matrix.format, 'harness-platform-compatibility-v1');
assert.deepStrictEqual(Object.keys(matrix.status_vocabulary).sort(), [...STATUSES].sort());
assert.deepStrictEqual(matrix.dimensions, DIMENSIONS);
assert.strictEqual(matrix.platforms.length, 9, 'compatibility matrix must cover every supported platform');
assert.deepStrictEqual(
  matrix.platforms.map(platform => platform.id).sort(),
  Object.keys(OFFICIAL_HOSTS).sort()
);

for (const platform of matrix.platforms) {
  assert.ok(Array.isArray(platform.official_sources) && platform.official_sources.length > 0, `${platform.id}: official source list missing`);
  for (const source of platform.official_sources) {
    const url = new URL(source);
    assert.strictEqual(url.protocol, 'https:', `${platform.id}: source must use HTTPS`);
    assert.ok(OFFICIAL_HOSTS[platform.id].has(url.hostname), `${platform.id}: source is not an approved official documentation host: ${source}`);
  }
  assert.deepStrictEqual(Object.keys(platform.capabilities).sort(), [...DIMENSIONS].sort(), `${platform.id}: dimension coverage drifted`);
  for (const dimension of DIMENSIONS) {
    const capability = platform.capabilities[dimension];
    assert.ok(capability && STATUSES.has(capability.status), `${platform.id}/${dimension}: invalid status`);
  }
  if (platform.id === 'opencode') {
    const capability = platform.capabilities.liveHostVerification;
    assert.strictEqual(capability.status, 'Partial');
    assert.strictEqual(capability.evidence, 'benchmarks/results/live-host/opencode-2026-11-24-v2-lifecycle/README.md');
    const artifactRoot = path.dirname(path.join(ROOT, capability.evidence));
    for (const file of [
      'README.md',
      'events-2026-11-24.jsonl',
      'edit-state-final.json',
      'reminder-excerpt.txt',
      'plugin-load-lines.txt',
      'live-event-trace-probe.js',
      'host-version.txt',
    ]) {
      assert.ok(fs.statSync(path.join(artifactRoot, file)).size > 0, `Missing OpenCode V2 evidence: ${file}`);
    }
    const OPENCODE_HISTORICAL_EVIDENCE = 'benchmarks/results/live-host/opencode-2026-09-16/README.md';
    const historicalArtifactRoot = path.dirname(path.join(ROOT, OPENCODE_HISTORICAL_EVIDENCE));
    for (const file of ['README.md', 'probe-control.md', 'run-commands.md']) {
      assert.ok(fs.statSync(path.join(historicalArtifactRoot, file)).size > 0, `Missing historical OpenCode evidence: ${file}`);
    }
    const session = path.join(historicalArtifactRoot, 'state', 'sessions', 'ses_f5520f1d9ffeB8KLTIUKgA5ng8');
    // This is an archived post-reset snapshot, not a current behavior witness.
    const breaker = JSON.parse(fs.readFileSync(path.join(session, 'circuit-breaker.json'), 'utf8'));
    const compliance = JSON.parse(fs.readFileSync(path.join(session, 'compliance.json'), 'utf8'));
    assert.strictEqual(breaker.hardLock, false, 'Retained snapshot is post-reset, not hard-lock proof');
    assert.ok(compliance.totalEdits > 0);
    assert.ok(fs.statSync(path.join(session, 'edit-state.json')).size > 0);
    assert.ok(fs.statSync(path.join(session, 'zoom-out-report.md')).size > 0);
  } else if (platform.id === 'codex') {
    const capability = platform.capabilities.liveHostVerification;
    assert.strictEqual(capability.status, 'Partial');
    assert.strictEqual(capability.evidence, 'benchmarks/results/live-host/codex-2026-10-13/README.md');
    const artifactRoot = path.dirname(path.join(ROOT, capability.evidence));
    for (const file of ['README.md', 'observation-records.json']) {
      assert.ok(fs.statSync(path.join(artifactRoot, file)).size > 0, `Missing Codex evidence: ${file}`);
    }
    const evidence = JSON.parse(fs.readFileSync(path.join(artifactRoot, 'observation-records.json'), 'utf8'));
    assert.strictEqual(evidence.format, 'harness-codex-live-observation-evidence-v1');
    assert.strictEqual(evidence.turns.length, 2, 'Codex artifact must preserve both consecutive turns');
    assert.ok(evidence.turns.every(turn => turn.host === 'codex' && turn.selfReportReason === null));
  } else if (platform.id === 'agy') {
    const capability = platform.capabilities.liveHostVerification;
    assert.strictEqual(capability.status, 'Partial');
    assert.strictEqual(capability.evidence, 'benchmarks/results/live-host/agy-2026-11-23/README.md');
    const artifactRoot = path.dirname(path.join(ROOT, capability.evidence));
    assert.ok(fs.statSync(path.join(artifactRoot, 'README.md')).size > 0, 'Missing AGY live-host evidence');
    assert.ok(fs.statSync(path.join(ROOT, 'benchmarks', 'results', 'live-host', 'agy-2026-11-22', 'README.md')).size > 0, 'Missing AGY mechanism evidence');
  } else {
    assert.strictEqual(platform.capabilities.liveHostVerification.status, 'Unknown', `${platform.id}: no preserved live evidence`);
  }
}

const installerTargetSpecs = {
  codex: { platform: 'codex', project: '.agents/skills', global: '~/.agents/skills' },
  'claude-code': { platform: 'claude', project: '.claude/skills', global: '~/.claude/skills' },
  cursor: { platform: 'cursor', project: '.cursor/skills', global: '~/.agents/skills' },
  'github-copilot': { platform: 'copilot', project: '.github/skills', global: '~/.agents/skills' },
  continue: { platform: 'continue', project: '.continue/skills', global: '~/.continue/skills' },
  hermes: { platform: 'hermes', project: '.agents/skills', global: '~/.hermes/skills' }
};
assert.deepStrictEqual(Object.keys(matrix.installer_targets).sort(), Object.keys(OFFICIAL_HOSTS).sort());
assert.strictEqual(matrix.installer_targets.agy.project, '.agents/plugins/harness-everything');
assert.strictEqual(matrix.installer_targets.agy.global, '~/.gemini/config/plugins/harness-everything');
assert.ok(STATUSES.has(matrix.installer_targets.agy.host_discovery_status), 'agy: installer target status is invalid');
for (const [id, spec] of Object.entries(installerTargetSpecs)) {
  const targetSpec = matrix.installer_targets[id];
  assert.strictEqual(targetSpec.project, spec.project, `${id}: project installer target drifted`);
  assert.strictEqual(targetSpec.global, spec.global, `${id}: global installer target drifted`);
  assert.ok(STATUSES.has(targetSpec.host_discovery_status), `${id}: installer target status is invalid`);
}

const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-2w-workspace-'));
const userHome = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-2w-home-'));
try {
  for (const [id, spec] of Object.entries(installerTargetSpecs)) {
    const adapter = platforms.find(platform => platform.name === spec.platform);
    assert.ok(adapter, `${id}: installer adapter missing`);
    const local = adapter.getSkillsTarget({ workspaceRoot, userHome, isGlobal: false, manifest });
    const global = adapter.getSkillsTarget({ workspaceRoot, userHome, isGlobal: true, manifest });
    const expectedLocal = path.join(workspaceRoot, ...spec.project.split('/'));
    const expectedGlobal = path.join(userHome, ...spec.global.replace('~/', '').split('/'));
    assert.strictEqual(path.resolve(local.path), path.resolve(expectedLocal), `${id}: local adapter target drifted`);
    assert.strictEqual(path.resolve(global.path), path.resolve(expectedGlobal), `${id}: global adapter target drifted`);
  }
} finally {
  fs.rmSync(workspaceRoot, { recursive: true, force: true });
  fs.rmSync(userHome, { recursive: true, force: true });
}

const portableManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins', 'harness-everything', 'plugin.json'), 'utf8'));
const compatibilityManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins', 'harness-everything', '.codex-plugin', 'plugin.json'), 'utf8'));
assert.strictEqual(portableManifest.$schema, 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json');
assert.strictEqual(portableManifest.extensions?.['com.openai']?.hooks, './hooks/hooks.json');
assert.deepStrictEqual(portableManifest.extensions?.['com.openai']?.interface, compatibilityManifest.interface);
assert.ok(fs.existsSync(path.join(ROOT, 'plugins', 'harness-everything', 'skills', 'harness-everything', 'SKILL.md')));

const marketplace = JSON.parse(fs.readFileSync(path.join(ROOT, '.agents', 'plugins', 'marketplace.json'), 'utf8'));
const marketplaceEntry = marketplace.plugins.find(plugin => plugin.name === 'harness-everything');
assert.strictEqual(marketplaceEntry?.source?.source, 'git-subdir');
assert.strictEqual(marketplaceEntry?.source?.ref, 'host-plugin');
assert.strictEqual(marketplaceEntry?.source?.path, './plugins/harness-everything');
assert.ok(fs.existsSync(path.join(ROOT, marketplaceEntry.source.path, '.codex-plugin', 'plugin.json')));
const claudeMarketplace = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude-plugin', 'marketplace.json'), 'utf8'));
assert.ok(claudeMarketplace.plugins.some(plugin => plugin.source === './'), 'Claude marketplace must remain a repository-root import path');

const tempOutput = path.join(os.tmpdir(), `harness-2w-submission-${process.pid}.zip`);
try {
  const result = build(tempOutput);
  const publicManifest = JSON.parse(fs.readFileSync(result.manifestPath, 'utf8'));
  const packagedFiles = filesUnder(path.join(ROOT, 'plugins', 'harness-everything', 'skills')).map(file => `skills/${file}`);
  assert.deepStrictEqual(publicManifest.files.map(file => file.path), ['plugin.json', ...packagedFiles]);
  assert.ok(publicManifest.files.every(file => !/(^|\/)(hooks|\.codex-plugin)(\/|$)/.test(file.path)));
  assert.strictEqual(publicManifest.bundle_sha256, sha256(tempOutput));
} finally {
  fs.rmSync(tempOutput, { force: true });
  fs.rmSync(tempOutput.replace(/\.zip$/i, '') + '.manifest.json', { force: true });
}

// Windows PowerShell 5.1 treats BOM-less UTF-8 as a legacy code page when
// Get-Content has no explicit encoding, and resolves bare npm-family commands
// to .ps1 shims before .cmd. The routing skill is the agent-facing boundary
// that must prevent both failures before Harness itself starts.
const canonicalHarnessSkill = fs.readFileSync(path.join(ROOT, 'skills', 'workflow', 'harness-everything', 'SKILL.md'), 'utf8');
const packagedHarnessSkill = fs.readFileSync(path.join(ROOT, 'plugins', 'harness-everything', 'skills', 'harness-everything', 'SKILL.md'), 'utf8');
assert.match(canonicalHarnessSkill, /Windows PowerShell/);
assert.match(canonicalHarnessSkill, /npx\.cmd/);
assert.match(canonicalHarnessSkill, /Get-Content -Encoding UTF8 -Raw/);
assert.strictEqual(packagedHarnessSkill, canonicalHarnessSkill, 'packaged Harness skill must preserve the Windows shell contract byte-for-text');
assert.match(canonicalHarnessSkill, /—/u, 'UTF-8 em dash must remain intact');
assert.match(canonicalHarnessSkill, /🚦 Harness Status/u, 'UTF-8 Harness Status marker must remain intact');

const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
assert.match(readme, /npx\.cmd harness-everything install/);
assert.match(readme, /npx harness-everything uninstall --local --skills -y/);
assert.match(readme, /npx harness-everything uninstall --global --skills/);
assert.doesNotMatch(readme, /npx(?:\.cmd)? github:/, 'users install the released package, not the main branch');
assert.match(readme, /Get-Content -Encoding UTF8 -Raw/);
assert.doesNotMatch(readme, /powershell -File scripts\/plugin-sync\.ps1/);

const troubleshootingDocs = fs.readFileSync(path.join(ROOT, 'docs', 'hosts', 'troubleshooting.md'), 'utf8');
for (const command of [
  'install',
  'install --global',
  'uninstall',
  'install --cursor',
  'install --codex',
  'plugin-sync --json'
]) {
  assert.ok(
    troubleshootingDocs.includes(`npx.cmd harness-everything ${command}`),
    `troubleshooting must include Windows PowerShell form for: ${command}`
  );
}

const capabilityDocs = fs.readFileSync(path.join(ROOT, 'docs', 'hosts', 'platform-capabilities.md'), 'utf8');
assert.match(capabilityDocs, /npx\.cmd harness-everything plugin-sync/);
assert.match(capabilityDocs, /node scripts\/plugin-sync\.js/);
assert.doesNotMatch(capabilityDocs, /powershell -File scripts\/plugin-sync\.ps1/);
assert.match(capabilityDocs, /platform-compatibility\.json/);
assert.match(capabilityDocs, /Continue\.dev[\s\S]*`Unknown` for standalone `SKILL\.md` discovery/);
assert.match(capabilityDocs, /live-host evidence|Partial` live-host loading/i);
assert.match(capabilityDocs, /No fresh artifacts exist yet|no fresh host-session artifacts/i);

// The hooks look for old state folders from a list, because loading every installer for the names costs each of them time.
const { LEGACY_STATE_DIRS } = require('../hooks/scripts/lib/harness-state');
assert.deepStrictEqual(LEGACY_STATE_DIRS.map(dir => path.join(ROOT, dir)),
  [path.join(ROOT, '.harness', 'multi-agent'), ...platforms.filter(platform => platform.getStateDir).map(platform => platform.getStateDir(ROOT))]);

console.log('Platform compatibility verified: official-source matrix, installer targets, package manifests, and public bundle boundaries.');

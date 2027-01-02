#!/usr/bin/env node
/**
 * Harness Consistency Check
 * Validates that the docs surface, skill catalog, and distribution manifests
 * tell the same story. A stale manifest or a dead README link is a router
 * that lies — this script keeps them honest.
 *
 * Checks:
 *  1. Every skill dir's SKILL.md frontmatter name matches its directory.
 *  2. Every SKILL.md has a description and both trigger sections.
 *  3. .claude-plugin/plugin.json + marketplace.json list exactly the on-disk skills.
 *  4. Version strings agree across package.json / plugin.json / marketplace.json.
 *  5. Every skill has a routing eval (evals/<skill>/eval.yaml).
 *  6. Local links in README.md and docs markdown files resolve to real files.
 */
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const { checkDisclosure } = require('./disclosure-check');
const { generatedCopyMatches } = require('../scripts/lib/generated-copy-parity');
const { getSkillInventory } = require('../scripts/lib/skills');
const MATERIALIZED_SKILL_ROOT_IDS = [
  'harness-everything', 'team-run', 'agent-workspace-scaffold', 'experience-review',
  'experience-bootstrap', 'skill-find', 'agent-evaluate', 'security-review',
  'change-verify', 'spec-write',
];
const SHARED_GUIDE_IDS = ['maintenance', 'writing-craft'];
const SHARED_GUIDE_CONSUMERS = ['plan-docs-challenge', 'repo-docs-write', 'spec-write', 'ticket-split'];

const ROOT = path.resolve(__dirname, '..');
let failures = 0;
function check(name, condition, detail) {
  if (condition) {
    console.log(`✅ ${name}`);
  } else {
    console.error(`❌ ${name}`);
    if (detail) console.error(`   ${detail}`);
    failures++;
  }
}

function sharedGuideParityFailures(root) {
  const canonicalRoot = path.join(root, 'skills/documentation/references');
  return SHARED_GUIDE_CONSUMERS.flatMap(id => SHARED_GUIDE_IDS.flatMap(guide => {
    const source = path.join(canonicalRoot, `${guide}.md`);
    const sourceCopy = path.join(root, 'skills/documentation', id, 'references/documentation/_shared', `${guide}.md`);
    const pluginCopy = path.join(root, 'plugins/harness-everything/skills', id, 'references/documentation/_shared', `${guide}.md`);
    return [
      ...(!generatedCopyMatches(source, sourceCopy) ? [`${id}/${guide}: source materialization is missing or stale`] : []),
      ...(!generatedCopyMatches(source, pluginCopy) ? [`${id}/${guide}: plugin materialization is missing or stale`] : []),
    ];
  }));
}

// --- Collect skills from disk -------------------------------------------
function discoverSkills() {
  const inventory = getSkillInventory(ROOT, { layout: 'source' });
  if (!Array.isArray(inventory)) {
    check('canonical skill inventory is valid', false, inventory.errors.map(error => error.message).join('; '));
    return [];
  }
  return inventory.map(record => {
    const skillMd = path.join(ROOT, record.dir, 'SKILL.md');
    const raw = fs.readFileSync(skillMd, 'utf8');
    const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    const fm = fmMatch ? fmMatch[1] : '';
    const name = (fm.match(/^name:\s*(.+)$/m) || [])[1];
    const desc = (fm.match(/^description:\s*(.+)$/m) || [])[1];
    return {
      id: record.id,
      family: record.family,
      dir: record.dir,
      name: name ? name.trim().replace(/["']/g, '') : null,
      description: desc ? desc.trim() : null,
      body: raw,
      path: skillMd,
    };
  }).sort((a, b) => a.id.localeCompare(b.id));
}
const skills = discoverSkills();
check(`Found ${skills.length} canonical skills on disk`, skills.length >= 20, `Got ${skills.length}`);
const coreSkill = skills.find(skill => skill.id === 'harness-everything');
if (!coreSkill) throw new Error('Missing canonical skill harness-everything');
const coreDir = path.join(ROOT, coreSkill.dir);
const providerManifestCheck = require(path.join(coreDir, 'scripts', 'stage-validate.js')).releaseProviderManifest({
  skillRoots: skills.map(skill => ({ id: skill.id, root: path.join(ROOT, skill.dir) })),
});
check(
  'harness-everything: provider manifest and provider file set are valid',
  providerManifestCheck.ok,
  providerManifestCheck.errors.join('; '),
);
const canonicalVerificationContract = path.join(ROOT, 'scripts', 'lib', 'verification-contract.js');
const bundledVerificationContract = path.join(coreDir, 'scripts', 'lib', 'verification-contract.js');
check(
  'harness-everything: bundled verification contract matches canonical source',
  generatedCopyMatches(canonicalVerificationContract, bundledVerificationContract),
  'copy scripts/lib/verification-contract.js to skills/workflow/harness-everything/scripts/lib/, then run npm run plugin:sync',
);
check(
  'harness-everything: bundled handoff-write reader matches canonical source',
  generatedCopyMatches(path.join(ROOT, 'scripts', 'handoff-write.js'), path.join(coreDir, 'scripts', 'handoff-write.js')),
  'run npm run plugin:sync to regenerate skills/workflow/harness-everything/scripts/handoff-write.js',
);
check(
  'harness-everything: bundled observation label validator matches canonical source',
  generatedCopyMatches(path.join(ROOT, 'hooks', 'scripts', 'lib', 'observations.js'), path.join(coreDir, 'scripts', 'lib', 'observations.js')),
  'run npm run plugin:sync to regenerate skills/workflow/harness-everything/scripts/lib/observations.js',
);
check(
  'harness-everything: bundled command name reader matches canonical source',
  generatedCopyMatches(path.join(ROOT, 'hooks', 'scripts', 'lib', 'command-name.js'), path.join(coreDir, 'scripts', 'lib', 'command-name.js')),
  'run npm run plugin:sync to regenerate skills/workflow/harness-everything/scripts/lib/command-name.js',
);
check(
  'harness-everything: bundled hash matches canonical source',
  generatedCopyMatches(path.join(ROOT, 'hooks', 'scripts', 'lib', 'hash.js'), path.join(coreDir, 'scripts', 'lib', 'hash.js')),
  'run npm run plugin:sync to regenerate skills/workflow/harness-everything/scripts/lib/hash.js',
);
const canonicalSkillRoot = path.join(ROOT, 'scripts/lib/skill-root.js');
const materializedSkillRootCopies = MATERIALIZED_SKILL_ROOT_IDS.flatMap(id => {
  const skill = skills.find(entry => entry.id === id);
  if (!skill) return [`missing canonical skill ${id}`];
  return [
    path.join(ROOT, skill.dir, 'scripts/lib/skill-root.js'),
    path.join(ROOT, 'plugins/harness-everything/skills', id, 'scripts/lib/skill-root.js'),
  ];
});
check(
  'materialized skill-root helpers match canonical source in source and plugin skills',
  materializedSkillRootCopies.length === MATERIALIZED_SKILL_ROOT_IDS.length * 2 &&
    materializedSkillRootCopies.every(file => generatedCopyMatches(canonicalSkillRoot, file)),
  'run npm run plugin:sync to materialize scripts/lib/skill-root.js for the listed skills',
);
const sharedGuideFailures = sharedGuideParityFailures(ROOT);
check(
  'shared editorial guides match canonical source in source and plugin skills',
  sharedGuideFailures.length === 0,
  sharedGuideFailures.join('; '),
);

// --- 1+2. Frontmatter & trigger sections --------------------------------
for (const s of skills) {
  check(
    `${s.id}: frontmatter name matches directory`,
    s.name === s.id,
    `frontmatter "${s.name}" != id "${s.id}"`
  );
  check(
    `${s.dir}: has description in frontmatter`,
    !!s.description && s.description.length > 10,
    s.description ? 'description too short' : 'missing description'
  );
  check(`${s.dir}: has "## USE FOR:" section`, /^## USE FOR:/m.test(s.body), 'missing section');
  check(
    `${s.dir}: has "## DO NOT USE FOR:" section`,
    /^## DO NOT USE FOR:/m.test(s.body),
    'missing section'
  );
}

// --- 1b. YAML frontmatter syntax validation (parser parity) ---------------
// Catches unquoted colons, unclosed quotes, and broken multi-line strings
// that regex extraction misses but waza's real YAML parser catches in CI.
function validateFrontmatterSyntax(raw, skillDir) {
  const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!fmMatch) return check(`${skillDir}: has valid YAML frontmatter delimiters`, false, 'missing --- delimiters');
  const fm = fmMatch[1];
  
  // Parser parity: use js-yaml to validate the frontmatter
  try {
    yaml.load(fm);
  } catch (e) {
    return check(`${skillDir}: frontmatter YAML syntax valid`, false, e.message);
  }
  
  // Additional regex-based checks for common issues
  const lines = fm.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith('#')) continue;
    // Check for unquoted colons in values: "key: value with : inside"
    const kvMatch = line.match(/^(\s*)(\w[\w-]*):\s*(.*)/);
    if (kvMatch && kvMatch[3]) {
      const val = kvMatch[3];
      // Value contains colon not inside quotes → likely unquoted YAML
      if (val.includes(':') && !/^["']/.test(val) && !/["']$/.test(val)) {
        const inQuotes = /^["'].*:.*["']$/.test(val);
        if (!inQuotes) {
          check(
            `${skillDir}: frontmatter line ${i + 1} has unquoted colon in value`,
            false,
            `"${line.trim()}" — wrap value in quotes to avoid YAML parse errors`
          );
          return;
        }
      }
    }
    // Check for unclosed single quotes
    const singleQuoteCount = (line.match(/(?<!\\)'/g) || []).length;
    if (singleQuoteCount % 2 !== 0) {
      check(`${skillDir}: frontmatter line ${i + 1} has unclosed single quote`, false, `"${line.trim()}"`);
      return;
    }
    // Check for unclosed double quotes
    const doubleQuoteCount = (line.match(/(?<!\\)"/g) || []).length;
    if (doubleQuoteCount % 2 !== 0) {
      check(`${skillDir}: frontmatter line ${i + 1} has unclosed double quote`, false, `"${line.trim()}"`);
      return;
    }
  }
  check(`${skillDir}: frontmatter YAML syntax valid`, true);
}
for (const s of skills) {
  validateFrontmatterSyntax(s.body, s.dir);
}

// --- 2b. Progressive-disclosure surface -------------------------------
// Keep routed contracts, plain-language workflow docs, and lazy-loaded detail
// paired. The standalone module is also exercised by focused mechanism tests.
const disclosure = checkDisclosure(ROOT);
for (const failure of disclosure.failures) {
  check(`disclosure: ${failure.check}`, false, failure.detail);
}
console.log(`Checked disclosure for ${disclosure.skills.length} skill(s) and ${disclosure.workflows.length} workflow doc(s).`);

// --- 2c. Advisory-contract drift guard ------------------------------------
const skillById = new Map(skills.map(skill => [skill.id, skill]));
const skillFile = (id, relative) => path.join(ROOT, skillById.get(id).dir, relative);
const retiredClaims = [
  [skillFile('approach-reassess', 'references/circuit-breaker.md'), /breaker hard-locks/i],
  [skillFile('approach-reassess', 'references/circuit-breaker.md'), /clears a hard lock/i],
  [skillFile('approach-reassess', 'SKILL.md'), /reset only after the second cycle/i],
  [skillFile('approach-reassess', 'SKILL.md'), /Clear a repeated breaker cycle with/i],
  [path.join(ROOT, 'opencode-plugin/README.md'), /hard-locks the breaker/i],
  [skillFile('team-run', 'agents/coordinator.md'), /machine-blocked as/i],
  [skillFile('team-run', 'agents/coordinator.md'), /replan-budget-exhausted/i],
  [skillFile('harness-everything', 'references/router-workflow-plan.md'), /explicit iteration budget/i],
  [skillFile('harness-everything', 'references/router-workflow-plan.md'), /policy bound chosen for control/i],
  [path.join(ROOT, 'behavioral-evals/PAIRED-BENCHMARK.md'), /retained hard-lock preflight/i],
  [path.join(ROOT, 'behavioral-evals/README.md'), /## OpenCode hard-lock live evidence/i],
  [path.join(ROOT, 'behavioral-evals/README.md'), /pre-reset .*hardLock/i],
];
for (const [file, pattern] of retiredClaims) {
  const rel = path.relative(ROOT, file).split(path.sep).join('/');
  const text = fs.readFileSync(file, 'utf8');
  check(`${rel}: retired enforcement claim absent (${pattern})`, !pattern.test(text), 'stale pre-#190 contract wording');
}

// The per-file entries above only freeze the files a past fix touched, so the
// same retired wording survived elsewhere (#204: docs/skills/catalog/approach-reassess.md,
// docker-verify.sh). Scan the whole agent-facing surface instead: docs, routed
// skills, shared references, the OpenCode README, root shell/container entry
// points, and the packaged plugin copies that ship to other hosts.
const RETIRED_CLAIM_DIRS = [
  'docs',
  ...skills.map(skill => skill.dir),
  'plugins/harness-everything',
];
const RETIRED_CLAIM_EXTENSIONS = new Set(['.md', '.sh', '.js', '.mjs']);

// Files that legitimately keep the retired wording: retained pre-#190
// live-host evidence, release and topic history, capability docs whose hard-lock lines
// are explicitly labelled historical/reported-only, code that strips the
// retired state field, and the CI guards that assert its absence.
const RETIRED_CLAIM_ALLOWLIST = [
  /^benchmarks\/results\/live-host\/opencode-2026-09-16\//,
  /^CHANGELOG\.md$/,
  /^docs\/[^/]+\/history\.md$/,
  /^docs\/hosts\/platform-capabilities\.md$/,
  /^opencode-plugin\/index\.mjs$/,
  /^ci\//,
  /^behavioral-evals\/[^/]+\.js$/,
];

// A line that denies the retired behavior or dates it ("no permanent hard
// lock", "historical hard-lock evidence", "predates #190") is the correct
// wording, not drift. Only the broad hard-lock family needs this escape; the
// assertive patterns below are wrong in any context, so they never get it.
const HISTORICAL_CONTEXT =
  /pre-#190|\b(?:no|not|never|without|remove[sd]?|retired|historical|predates|former(?:ly)?|legacy|post-reset|no longer)\b|rather than|instead of/i;

const RETIRED_CLAIM_SCAN = [
  { label: 'hard-lock escalation', pattern: /hard[\s-]?lock/i, historicalAllowed: true },
  { label: 'reset gated on a second cycle', pattern: /only after the (?:second|repeated) cycle/i },
  { label: 'cycle-escalation reset branch', pattern: /\|\s*(?:second|repeated|repeat) cycle\s*\|\s*reset/i },
  { label: 'machine-blocked disposition', pattern: /machine[\s-]blocked/i },
  { label: 'replan budget', pattern: /replan[\s-]budget/i },
  { label: 'runtime worker leases', pattern: /worker lease/i },
  { label: 'retired loop-budget invariant', pattern: /\bloop-budget\b/i },
  { label: 'explicit iteration budget', pattern: /explicit iteration budget/i },
];

function collectRetiredClaimTargets() {
  const targets = new Set();
  const walk = (dir) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!entry.name.startsWith('.') && entry.name !== 'node_modules') walk(p);
      } else if (RETIRED_CLAIM_EXTENSIONS.has(path.extname(entry.name))) {
        targets.add(p);
      }
    }
  };
  for (const dir of RETIRED_CLAIM_DIRS) walk(path.join(ROOT, dir));
  for (const entry of fs.readdirSync(ROOT, { withFileTypes: true })) {
    if (entry.isFile() && (entry.name.endsWith('.sh') || entry.name === 'Dockerfile')) {
      targets.add(path.join(ROOT, entry.name));
    }
  }
  const behavioralDir = path.join(ROOT, 'behavioral-evals');
  if (fs.existsSync(behavioralDir)) {
    for (const entry of fs.readdirSync(behavioralDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.md')) targets.add(path.join(behavioralDir, entry.name));
    }
  }
  const opencodeReadme = path.join(ROOT, 'opencode-plugin', 'README.md');
  if (fs.existsSync(opencodeReadme)) targets.add(opencodeReadme);
  return [...targets].sort();
}

const retiredClaimTargets = collectRetiredClaimTargets();
const retiredClaimHits = new Map(RETIRED_CLAIM_SCAN.map((rule) => [rule.label, []]));
for (const file of retiredClaimTargets) {
  const rel = path.relative(ROOT, file).split(path.sep).join('/');
  if (RETIRED_CLAIM_ALLOWLIST.some((allowed) => allowed.test(rel))) continue;
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, index) => {
    for (const rule of RETIRED_CLAIM_SCAN) {
      if (!rule.pattern.test(line)) continue;
      if (rule.historicalAllowed && HISTORICAL_CONTEXT.test(line)) continue;
      retiredClaimHits.get(rule.label).push(`${rel}:${index + 1}`);
    }
  });
}
for (const rule of RETIRED_CLAIM_SCAN) {
  const hits = retiredClaimHits.get(rule.label);
  check(
    `retired-claim scan: ${rule.label} absent across the agent-facing surface`,
    hits.length === 0,
    `stale pre-#190 contract wording at ${hits.join(', ')}`
  );
}
console.log(`Scanned ${retiredClaimTargets.length} file(s) for retired advisory-contract claims.`);

// --- 3+4. Distribution manifests -----------------------------------------
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const pluginJsonPath = path.join(ROOT, '.claude-plugin', 'plugin.json');
const marketplaceJsonPath = path.join(ROOT, '.claude-plugin', 'marketplace.json');
check('.claude-plugin/plugin.json exists', fs.existsSync(pluginJsonPath));
check('.claude-plugin/marketplace.json exists', fs.existsSync(marketplaceJsonPath));

if (fs.existsSync(pluginJsonPath)) {
  const plugin = JSON.parse(fs.readFileSync(pluginJsonPath, 'utf8'));
  const listed = new Set((plugin.skills || []).map((p) => p.replace(/^\.\//, '').replace(/\/$/, '')));
  const onDisk = new Set(skills.map((s) => s.dir));
  const missing = [...onDisk].filter((d) => !listed.has(d));
  const extra = [...listed].filter((d) => !onDisk.has(d));
  check(
    'plugin.json lists every on-disk skill',
    missing.length === 0,
    `missing: ${missing.join(', ')}`
  );
  check(
    'plugin.json lists no phantom skills',
    extra.length === 0,
    `extra: ${extra.join(', ')}`
  );
  check('plugin.json hooks file exists', !plugin.hooks || fs.existsSync(path.join(ROOT, plugin.hooks)), plugin.hooks);
  if (plugin.agents) {
    const agentEntries = Array.isArray(plugin.agents) ? plugin.agents : [plugin.agents];
    for (const rel of agentEntries) {
      check(`plugin.json agents entry is a .md file: ${rel}`, rel.endsWith('.md'), rel);
      check(`plugin.json agents path exists: ${rel}`, fs.existsSync(path.join(ROOT, rel)), rel);
    }
  }
  for (const rel of plugin.skills || []) {
    const p = path.join(ROOT, rel);
    check(`plugin.json skill path resolves: ${rel}`, fs.existsSync(path.join(p, 'SKILL.md')));
  }
  check(
    'version agrees: package.json vs plugin.json',
    pkg.version === plugin.version,
    `"${pkg.version}" vs "${plugin.version}"`
  );
  if (fs.existsSync(marketplaceJsonPath)) {
    const market = JSON.parse(fs.readFileSync(marketplaceJsonPath, 'utf8'));
    const entry = (market.plugins || []).find((p) => p.name === plugin.name);
    check('marketplace.json references this plugin', !!entry);
    if (entry && entry.version) {
      check(
        'version agrees: package.json vs marketplace.json',
        pkg.version === entry.version,
        `"${pkg.version}" vs "${entry.version}"`
      );
    }
  }
}

// --- 5. Routing eval coverage --------------------------------------------
const evalsDir = path.join(ROOT, 'evals');
for (const s of skills) {
  check(
    `${s.id}: has routing eval (evals/${s.id}/eval.yaml)`,
    fs.existsSync(path.join(evalsDir, s.id, 'eval.yaml')),
    'no trigger/routing eval for this skill'
  );
}

// --- 5b. Skill version ceiling --------------------------------------------
// Skill frontmatter versions move in lockstep with releases; no skill may
// exceed the package version's numeric base (prerelease suffixes ignored).
function verBase(v) {
  const m = String(v).match(/^(\d+)\.(\d+)\.(\d+)/);
  return m ? m.slice(1).map(Number) : null;
}
function cmpVer(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}
const pkgBase = verBase(pkg.version);
check(
  `package.json version parses (${pkg.version})`,
  !!pkgBase
);
for (const s of skills) {
  const raw = fs.readFileSync(s.path, 'utf8');
  const fm = (raw.match(/^---\r?\n([\s\S]*?)\r?\n---/) || [])[1] || '';
  const vRaw = ((fm.match(/^  version:\s*(.+)$/m) || [])[1] || '').trim();
  const v = verBase(vRaw);
  check(
    `${s.dir}: skill version ${vRaw || '(missing)'} <= package base ${pkgBase ? pkgBase.join('.') : '?'}`,
    !!v && !!pkgBase && cmpVer(v, pkgBase) <= 0,
    v ? 'skill version exceeds package version' : 'missing or unparseable metadata.version'
  );
}

// --- 5c. Nested sub-skill versions -----------------------------------------
// Sub-skills nested inside a parent skill dir (<skill>/<sub>/SKILL.md) are
// invoked by the parent, not routed independently; they inherit the parent
// skill's version so the lockstep policy stays enforceable.
const nestedSubSkills = [];
for (const s of skills) {
  (function walk(dir) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (!e.isDirectory() || e.name.startsWith('.') || e.name === 'node_modules') continue;
      const sub = path.join(dir, e.name);
      if (fs.existsSync(path.join(sub, 'SKILL.md'))) nestedSubSkills.push(sub);
      else walk(sub);
    }
})(path.join(ROOT, s.dir));
}
for (const sub of nestedSubSkills) {
  const rel = path.relative(ROOT, path.join(sub, 'SKILL.md'));
  const parentDir = path.dirname(sub);
  const parentRaw = fs.readFileSync(path.join(parentDir, 'SKILL.md'), 'utf8');
  const parentFm = (parentRaw.match(/^---\r?\n([\s\S]*?)\r?\n---/) || [])[1] || '';
  const parentV = ((parentFm.match(/^  version:\s*(.+)$/m) || [])[1] || '').trim();
  const raw = fs.readFileSync(path.join(sub, 'SKILL.md'), 'utf8');
  const fm = (raw.match(/^---\r?\n([\s\S]*?)\r?\n---/) || [])[1] || '';
  const v = ((fm.match(/^  version:\s*(.+)$/m) || [])[1] || '').trim();
  check(
    `${rel}: nested sub-skill inherits parent version (${parentV})`,
    !!v && v === parentV,
    `"${v}" != parent "${parentV}"`
  );
}

// --- 5d. Word-count budget (token proxy) ------------------------------------
// Skill frontmatter descriptions are routing surfaces; long descriptions
// bloat token budgets. A simple word-count proxy flags files likely to
// exceed the waza 500-token limit (~1.55 tokens/word → 330 words ≈ 507 tokens).
const WORD_BUDGET = 330;
for (const s of skills) {
  const raw = fs.readFileSync(s.path, 'utf8');
  const body = raw.replace(/^---\r?\n[\s\S]*?\r?\n---/, '').trim();
  const wc = body.split(/\s+/).filter(Boolean).length;
  check(
    `${s.dir}: SKILL.md word count ${wc} <= ${WORD_BUDGET}`,
    wc <= WORD_BUDGET,
    `body is ${wc} words (~${Math.round(wc * 1.55)} tokens); trim to under ${WORD_BUDGET} words`
  );
}

// --- 6. Dead-link audit over README.md and docs/** -----------------------
function extractLocalLinks(file) {
  const text = fs.readFileSync(file, 'utf8');
  const links = [];
  const re = /\[[^\]]*\]\(([^)\s]+)\)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    let href = m[1].split('#')[0];
    if (!href || /^(https?:|mailto:|npx)/.test(href)) continue;
    links.push(href);
  }
  return links;
}
const docFiles = [path.join(ROOT, 'README.md')];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith('.md')) docFiles.push(p);
  }
})(path.join(ROOT, 'docs'));

let linkCount = 0;
for (const file of docFiles) {
  for (const href of extractLocalLinks(file)) {
    linkCount++;
    const target = path.resolve(path.dirname(file), decodeURIComponent(href));
    check(
      `link resolves: ${path.relative(ROOT, file)} -> ${href}`,
      fs.existsSync(target),
      `target not found on disk`
    );
  }
}
console.log(`\nChecked ${linkCount} local doc links.`);

// --- 7. Token-budget gate (word-count proxy, hard limit 500) ----------------
// Exact tokenization is waza's job; this is the local early-warning gate.
// Includes warning threshold at 80% (400 words) for early detection.
const TOKEN_HARD_LIMIT = 500;
const TOKEN_WARNING_THRESHOLD = 400; // 80% of hard limit
for (const s of skills) {
  const raw = fs.readFileSync(s.path, 'utf8');
  const withoutFm = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
  const wordCount = withoutFm.split(/\s+/).filter(Boolean).length;
  
  // Early warning at WORD_BUDGET threshold (non-blocking)
  if (wordCount > WORD_BUDGET && wordCount <= TOKEN_WARNING_THRESHOLD) {
    console.log(`⚠️ ${s.dir}: word count ${wordCount} exceeds WORD_BUDGET (${WORD_BUDGET})`);
  }
  
  // Warning at 80% threshold (non-blocking)
  if (wordCount > TOKEN_WARNING_THRESHOLD && wordCount <= TOKEN_HARD_LIMIT) {
    console.log(`⚠️ ${s.dir}: SKILL.md word count ${wordCount} approaching limit (${TOKEN_HARD_LIMIT - wordCount} words remaining)`);
  }
  check(
    `${s.dir}: SKILL.md word count ${wordCount} <= ${TOKEN_HARD_LIMIT}`,
    wordCount <= TOKEN_HARD_LIMIT,
    wordCount > TOKEN_HARD_LIMIT
      ? `exceeds hard limit by ${wordCount - TOKEN_HARD_LIMIT} words`
      : `${TOKEN_HARD_LIMIT - wordCount} words of headroom`
  );
}

// 6. Changelog headings vs git tags.
// release.yml triggers on tag push, so a version with a changelog entry and no
// tag was never gated and never published - 0.3.4-beta and 0.3.5-beta both sat
// in that state (issue #39). A version deliberately left unreleased must say so
// in its heading rather than being silently absent from git.
const { execFileSync } = require('child_process');
let knownTags = null;
try {
  knownTags = new Set(
    execFileSync('git', ['tag', '--list'], { cwd: ROOT, encoding: 'utf8' })
      .split(/\r?\n/)
      .filter(Boolean)
  );
} catch (err) {
  knownTags = null;
}

if (knownTags === null || knownTags.size === 0) {
  console.log('WARN changelog/tag check skipped: no git tags available (shallow clone? use fetch-depth: 0)');
} else {
  const changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
  const headings = [...changelog.matchAll(/^## \[([^\]]+)\](.*)$/gm)];
  check('CHANGELOG.md exposes version headings', headings.length > 0, 'no "## [version]" headings found');
  for (const [, version, rest] of headings) {
    if (/^unreleased$/i.test(version.trim())) continue;
    if (/unreleased/i.test(rest)) {
      console.log(`OK CHANGELOG ${version}: declared unreleased, no tag required`);
      continue;
    }
    check(
      `CHANGELOG ${version}: released heading has tag v${version}`,
      knownTags.has(`v${version}`),
      `no tag v${version}; tag the release or mark the heading unreleased`
    );
  }
}

if (failures > 0) {
  console.error(`\n❌ CONSISTENCY CHECK FAILED: ${failures} problem(s).`);
  process.exit(1);
}
console.log('\n🎉 ALL CONSISTENCY CHECKS PASSED.');

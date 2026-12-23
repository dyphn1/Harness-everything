'use strict';
// #541: the process-view site classifier treats version strings and prose as non-paths.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const { normalizeProcessSite, normalizedProcessSites } = require(path.join(ROOT, 'scripts', 'lib', 'process-site-classifier.js'));
const rows = [
  ['OpenCode 2.1.4', 'darwin', null],
  ['Node 24.22.1', 'darwin', null],
  ['v2.0.13', 'darwin', null],
  ['PR 448 fails in foo.js', 'darwin', null],
  ['one-shot worker (opencode run) in ci/foo.js', 'darwin', null],
  ['worker timed out running scripts/verify.js', 'darwin', null],
  ['failure in hook (pre-action) at hooks/stop.js', 'darwin', null],
  ['https://example.invalid/a.js', 'darwin', null],
  ['../outside.js', 'darwin', null],
  // positive controls (unchanged behaviour)
  ['docs/my guide.md', 'darwin', 'docs/my guide.md'],
  ['scripts/experience-scan-check.js (line 73)', 'darwin', 'scripts/experience-scan-check.js'],
  ['parser/parser.js (PR #448 branch; not on main)', 'darwin', 'parser/parser.js'],
  ['docs/release notes/v2 guide.md (draft)', 'darwin', 'docs/release notes/v2 guide.md'],
  ['ci/my test.cjs (Windows only)', 'darwin', 'ci/my test.cjs'],
  ['.gitignore', 'darwin', '.gitignore'],
  // neon review F3: space-bearing paths stay comparable (advisor constraint)
  ['my guide.md', 'darwin', 'my guide.md'],
  ['./my guide.md', 'darwin', 'my guide.md'],
  ['Release Notes.md (draft)', 'darwin', 'Release Notes.md'],
  ['docs/my long guide.md', 'darwin', 'docs/my long guide.md'],
  ['docs/how to contribute.md (draft)', 'darwin', 'docs/how to contribute.md'],
  ['docs/release notes 2026/v2 guide.md', 'darwin', 'docs/release notes 2026/v2 guide.md'],
  ['Docs/My Guide.MD', 'win32', 'docs/my guide.md'],
];
for (const [input, platform, want] of rows) assert.equal(normalizeProcessSite(input, platform), want, JSON.stringify(input));
assert.deepEqual([...normalizedProcessSites(['OpenCode 2.1.4', 'docs/my guide.md'], 'darwin')], ['docs/my guide.md']);

const src = fs.readFileSync(path.join(ROOT, 'scripts', 'experience-scan-check.js'), 'utf8');
assert.match(src, /require\(['"]\.\/lib\/process-site-classifier(?:\.js)?['"]\)/, 'oracle uses the shared classifier');
assert.doesNotMatch(src, /function normalizeProcessSite\b/, 'one decision site for process sites');

// end to end: prose/version records leave the path-comparable denominator
const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-541-')));
try {
  const ledger = path.join(tmp, 'errors'); fs.mkdirSync(ledger);
  const recs = [['E-0201', 'OpenCode 2.1.4'], ['E-0202', 'PR 448 fails in foo.js'], ['E-0203', 'one-shot worker (opencode run) in ci/foo.js'], ['E-0204', 'docs/my guide.md'], ['E-0205', 'scripts/experience-scan-check.js (line 73)']];
  for (const [id, site] of recs) fs.writeFileSync(path.join(ledger, `${id}-x.md`), `---\nid: ${id}\nsignature: "sig-${id}"\nsites:\n  - ${JSON.stringify(site)}\n---\n\nbody\n`);
  const report = path.join(tmp, 'scan-report.json');
  fs.writeFileSync(report, JSON.stringify({ schemaVersion: 1, candidates: [
    { kind: 'error-candidate', id: 'C1', title: 't', sites: ['docs/my guide.md'], sources: [{ type: 'memory', title: 'm' }] },
    { kind: 'error-candidate', id: 'C2', title: 't', sites: ['./scripts/experience-scan-check.js'], sources: [{ type: 'memory', title: 'm' }] },
  ] }));
  const env = { ...process.env, HOME: tmp, USERPROFILE: tmp }; delete env.HARNESS_SYSTEM_ONE_MODE;
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'experience-scan-check.js'), '--report', report, '--ledger', ledger, '--process-view', '--json'], { cwd: ROOT, encoding: 'utf8', env });
  assert.equal(r.status, 0, r.stderr);
  const pv = JSON.parse(r.stdout).processView;
  assert.deepEqual(pv.pathNonComparable, ['E-0201', 'E-0202', 'E-0203']);
  assert.equal(pv.counts.pathComparableRecords, 2);
  assert.equal(pv.counts.pathLinkedRecords, 2);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`PASS #541 process sites (${rows.length} rows + process view)`);

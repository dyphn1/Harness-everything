// Refs #631
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const skillPath = path.join(ROOT, 'skills/verification/browser-qa/SKILL.md');
const skill = fs.readFileSync(skillPath, 'utf8');
const router = path.join(ROOT, 'skills/workflow/harness-everything/scripts/tier-classify.js');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-browser-qa-'));
const inheritedEnv = Object.fromEntries(Object.entries(process.env)
  .filter(([key]) => !key.toUpperCase().startsWith('HARNESS_')));

function runRouter(capability) {
  const contractPath = path.join(scratch, `${capability}.json`);
  const result = spawnSync(process.execPath, [router, 'QA this page in a browser and check the console'], {
    cwd: ROOT,
    encoding: 'utf8',
    env: {
      ...inheritedEnv,
      HARNESS_SYSTEM_ONE_MODE: 'off',
      HARNESS_BROWSER_TOOLING: capability,
      HARNESS_ROUTER_CONTRACT_PATH: contractPath,
    },
  });
  assert.equal(result.status, 0, `${capability} router run exits successfully: ${result.stderr}`);
  assert.ok(fs.existsSync(contractPath), `${capability} router run writes a structured workflow contract`);
  const contract = JSON.parse(fs.readFileSync(contractPath, 'utf8'));
  const candidates = (result.stdout.match(/Candidate step binding ids: ([^\r\n]+)/) || [])[1] || '';
  return { contract, candidates: candidates.split(',').map(value => value.trim()).filter(Boolean), output: result.stdout };
}

try {
  assert.match(skill, /record actions, observed outcomes, and relevant console errors/i,
    'available browser tools produce action, UI, and console observations');
  assert.match(skill, /report that capability gap and mark browser evidence `UNCHECKED`/i,
    'unavailable browser tools produce a visible capability gap and unchecked evidence');

  const available = runRouter('available');
  const unavailable = runRouter('unavailable');
  for (const result of [available, unavailable]) {
    assert.ok(result.candidates.includes('browser-qa'), 'browser-qa remains an optional candidate');
    assert.doesNotMatch(result.output, /skills\/verification\/browser-qa\/SKILL\.md/,
      'the router does not force-load the optional skill');
  }
  assert.deepEqual(available.contract.workflowPlan, unavailable.contract.workflowPlan,
    'browser capability does not alter workflow obligations or action-gate behavior');
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}

console.log('PASS: browser-qa capability pair keeps evidence explicit and binding optional');

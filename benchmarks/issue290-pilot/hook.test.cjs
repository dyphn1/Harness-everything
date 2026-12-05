'use strict';
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {spawnSync} = require('child_process');
const root = path.resolve(__dirname, '../..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'issue290-hook-test-'));
const docs = ['skills/workflow/fable-mode/SKILL.md', 'skills/workflow/fable-mode/references/profile-lookup.md'];
const payload = {hook_event_name: 'UserPromptSubmit', session_id: 'issue290-mechanism', cwd: dir,
  prompt: "Explain what 'fable on sonnect' means; return only a small JSON selection record."};
for (const arm of ['A', 'B']) {
  fs.writeFileSync(path.join(dir, '.pilot.json'), JSON.stringify({source: root, arm, documents: docs,
    trace: path.join(dir, arm+'.jsonl'), routerTrace: path.join(dir, arm+'.router')}));
  const r = spawnSync(process.execPath, [path.join(__dirname, 'host-hook.cjs')], {
    cwd: dir, input: JSON.stringify(payload), encoding: 'utf8',
    env: {...process.env, HARNESS_STATE_HOME: path.join(dir, '.state-'+arm)},
  });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout).hookSpecificOutput;
  assert.equal(out.hookEventName, 'UserPromptSubmit');
  assert.match(out.additionalContext, /direct-single/);
  assert.match(fs.readFileSync(path.join(dir, arm+'.router'), 'utf8'), /profile-lookup/);
  if (arm === 'A') assert.match(out.additionalContext, /read every listed reference now/);
  else assert.doesNotMatch(out.additionalContext, /read every listed reference now/);
}

// An old-layout lookalike and the usable test checkout must not override the
// explicitly selected source when that source has no canonical Core router.
const missingSource = path.join(dir, 'missing-source');
const lookalike = path.join(missingSource, 'harness-everything', 'scripts', 'kernel-router.js');
fs.mkdirSync(path.dirname(lookalike), {recursive: true});
fs.writeFileSync(lookalike, "console.log('UNRELATED LOOKALIKE ROUTER');\n");
fs.writeFileSync(path.join(dir, '.pilot.json'), JSON.stringify({source: missingSource, arm: 'B', documents: docs,
  trace: path.join(dir, 'missing.jsonl'), routerTrace: path.join(dir, 'missing.router')}));
const missing = spawnSync(process.execPath, [path.join(__dirname, 'host-hook.cjs')], {
  cwd: dir, input: JSON.stringify(payload), encoding: 'utf8',
  env: {...process.env, HARNESS_STATE_HOME: path.join(dir, '.state-missing')},
});
assert.equal(missing.status, 1, missing.stderr);
assert.equal(missing.stdout, '');
assert.match(missing.stderr, /cannot resolve canonical router from source/);
const missingTrace = fs.readFileSync(path.join(dir, 'missing.router'), 'utf8');
assert.match(missingTrace, /canonical skill is absent/);
assert.doesNotMatch(missingTrace, /UNRELATED LOOKALIKE ROUTER/);

const failingSource = path.join(dir, 'failing-source');
const coreDir = path.join(failingSource, 'skills', 'workflow', 'harness-everything');
fs.mkdirSync(path.join(coreDir, 'scripts'), {recursive: true});
fs.writeFileSync(path.join(coreDir, 'SKILL.md'), '---\nname: harness-everything\ndescription: fixture\n---\n');
fs.writeFileSync(path.join(coreDir, 'scripts', 'kernel-router.js'), "console.log('PARTIAL ROUTE'); process.exit(7);\n");
fs.writeFileSync(path.join(dir, '.pilot.json'), JSON.stringify({source: failingSource, arm: 'B', documents: docs,
  trace: path.join(dir, 'failed.jsonl'), routerTrace: path.join(dir, 'failed.router')}));
const failedRouter = spawnSync(process.execPath, [path.join(__dirname, 'host-hook.cjs')], {
  cwd: dir, input: JSON.stringify(payload), encoding: 'utf8',
  env: {...process.env, HARNESS_STATE_HOME: path.join(dir, '.state-failed')},
});
assert.equal(failedRouter.status, 1, failedRouter.stderr);
assert.equal(failedRouter.stdout, '');
assert.match(failedRouter.stderr, /router exited 7/);
assert.match(fs.readFileSync(path.join(dir, 'failed.router'), 'utf8'), /PARTIAL ROUTE[\s\S]*router exited 7/);
console.log('PASS canonical host-hook attribution and isolated A/B timing');

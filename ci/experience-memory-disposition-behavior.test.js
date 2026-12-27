#!/usr/bin/env node
// Refs #633
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { skillPath } = require('./lib/skill-paths');
const ROOT = path.resolve(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-memory-disposition-'));
const workspace = path.join(temp, 'workspace');
const stateHome = path.join(temp, 'state-home');
fs.mkdirSync(workspace, { recursive: true });
const kernel = skillPath('harness-everything', 'scripts/prompt-route.js');
const writer = skillPath('experience-review', 'scripts/persist-memory.js');
const { retrieveMemoryRecords } = require(skillPath('agent-workspace-scaffold', 'scripts/index_memory.js'));
const { getWorkspaceKey } = require(path.join(ROOT, 'scripts/lib/workspace.js'));
const workspaceState = path.join(stateHome, 'workspaces', getWorkspaceKey(workspace));
const env = { ...process.env, HARNESS_STATE_HOME: stateHome };
const initialTree = spawnSync('git', ['status', '--short'], { cwd: ROOT, encoding: 'utf8' });
let failures = 0;
function check(ok, label, detail = '') {
  if (ok) console.log(`  PASS ${label}`);
  else { console.error(`  FAIL ${label}${detail ? ` (${detail})` : ''}`); failures++; }
}
function run(args, cwd = workspace) {
  return spawnSync(process.execPath, args, { cwd, encoding: 'utf8', env });
}
function route(session, prompt = `Persist this lesson as memory after resolving the checkout regression, for ${session}.`) {
  const result = spawnSync(process.execPath, [kernel], {
    cwd: workspace, input: JSON.stringify({ session_id: session, cwd: workspace, prompt }),
    encoding: 'utf8', env,
  });
  return { result, capability: prompt }; // the words of the user are the authorization
}
function lastRequest(file) {
  const { id } = JSON.parse(fs.readFileSync(path.join(path.dirname(file), 'memory-requests.jsonl'), 'utf8').trim().split('\n').at(-1));
  try { return JSON.parse(fs.readFileSync(path.join(path.dirname(file), 'memory-requests-used', `${id}.json`), 'utf8')); } catch { return {}; }
}
function workflowFile(session) { return path.join(workspaceState, 'state/sessions', session, 'workflow-run.json'); }
function persist(text, session, source = session, scopeTask = 'checkout regression') {
  const { capability, result } = route(session);
  if (!capability || result.status !== 0) throw new Error(`router capability failed: ${result.stderr}`);
  const saved = run([writer, text, '--source', source, '--authorization', capability,
    '--scope-task', scopeTask, '--scope-role', 'coordinator']);
  if (saved.status !== 0 || !saved.stdout.includes('[Success]')) throw new Error(`persist failed: exit=${saved.status}; stdout=${saved.stdout}; stderr=${saved.stderr}`);
  const indexFile = path.join(workspace, 'memories/repo/memory-index.json');
  const index = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
  return { record: index.records.find(item => item.writer.sessionId === session), indexFile };
}
function disposition(record, session, target, authorization, extra = [], source = record.source) {
  return run([writer, '--disposition', target, '--authorization', authorization || '',
    '--id', record.id, '--expect-hash', record.contentSha256, '--expect-status', record.status,
    '--reason-code', 'lesson-counterexample', '--reason', 'A reproducible counterexample invalidated this lesson.',
    '--evidence-ref', 'evidence/disposition-633.json', ...(source === null ? [] : ['--source', source]), ...extra]);
}
function race(specs) {
  const driver = `const { spawn } = require('child_process'); const specs = JSON.parse(process.argv[1]); Promise.all(specs.map(spec => new Promise(resolve => { const child = spawn(process.execPath, spec.args, { cwd: process.cwd(), env: process.env, stdio: ['ignore','pipe','pipe'] }); let stdout=''; let stderr=''; child.stdout.on('data', b => stdout += b); child.stderr.on('data', b => stderr += b); child.on('close', status => resolve({ status, stdout, stderr })); }))).then(rows => process.stdout.write(JSON.stringify(rows)));`;
  const result = spawnSync(process.execPath, ['-e', driver, JSON.stringify(specs)], { cwd: workspace, encoding: 'utf8', env });
  if (result.status !== 0) throw new Error(result.stderr || 'race driver failed');
  return JSON.parse(result.stdout);
}

console.log('=== #633 governed durable memory disposition ===');
try {
  const contract = fs.readFileSync(path.join(ROOT, 'skills/learning/experience-review/references/memory-resolution.md'), 'utf8');
  check(contract.includes('## Durable disposition') &&
    ['Behavioral', 'Lesson', 'Mechanism', 'Unresolved', 'positive', 'neutral', 'negative', 'inconclusive', 'not-applicable',
      'active', 'stale', 'superseded', 'observation never supplies'].every(term => contract.includes(term)),
  'contract distinguishes observations, outcomes, attributions and durable status');
  const git = spawnSync('git', ['init'], { cwd: workspace, encoding: 'utf8' });
  check(git.status === 0, 'fixture workspace initializes as isolated git root', git.stderr);

  const first = persist('Always verify checkout.test.js before merging changes', 'disposition-primary', 'lesson-primary');
  const second = persist('Always check checkout-worker.test.js before handoff', 'disposition-control', 'lesson-control');
  const sentinel = persist('Always verify explicit-source-sentinel.test.js before changing a record',
    'disposition-source-sentinel', 'lesson-primary');
  check(first.record?.status === 'active' && second.record?.status === 'active', 'router-issued capabilities create two active records');

  const { capability } = route('disposition-authorized');
  let bytesBeforeRefusal = fs.readFileSync(first.indexFile, 'utf8');
  const unknown = disposition(first.record, 'disposition-authorized', 'stale', capability, ['--id', 'mem-00000000000000000000']);
  check(unknown.status === 4 && unknown.stderr.includes('record-not-found') &&
    fs.readFileSync(first.indexFile, 'utf8') === bytesBeforeRefusal &&
    !lastRequest(workflowFile('disposition-authorized')).usedAt,
    'unknown record fails closed, leaves bytes unchanged and keeps capability unused');
  const mismatchedHash = disposition(first.record, 'disposition-authorized', 'stale', capability, ['--expect-hash', '0'.repeat(64)]);
  check(mismatchedHash.status === 4 && mismatchedHash.stderr.includes('precondition-failed') &&
    fs.readFileSync(first.indexFile, 'utf8') === bytesBeforeRefusal,
    'wrong full hash fails closed without consuming authorization');
  const mismatchedStatus = disposition(first.record, 'disposition-authorized', 'stale', capability, ['--expect-status', 'superseded']);
  check(mismatchedStatus.status === 4 && mismatchedStatus.stderr.includes('precondition-failed') &&
    fs.readFileSync(first.indexFile, 'utf8') === bytesBeforeRefusal,
    'wrong expected status fails closed without changing index');
  const mismatchedSource = disposition(first.record, 'disposition-authorized', 'stale', capability, ['--source', 'other-incarnation']);
  check(mismatchedSource.status === 4 && mismatchedSource.stderr.includes('precondition-failed') &&
    fs.readFileSync(first.indexFile, 'utf8') === bytesBeforeRefusal,
    'asserted source provenance must match exactly');
  // A rule can be taken back, so it is written at once; the rules on the same subject are shown after it.
  const ask = (text, session) => run([writer, text, '--authorization', route(session).capability]);
  const plain = ask('Always run release.test.js on the staging server before each deployment of the billing service', 'related-one');
  check(plain.stdout.includes('[Success]') && !plain.stdout.includes('same subject'), 'an unrelated rule is written without a list', plain.stderr + plain.stdout);
  const against = ask('Never touch the staging server; verify billing release.test.js in the local container and nowhere else, because shared machines are slow', 'related-two');
  check(against.stdout.includes('[Success]') && /same subject:\n- mem-\w+: Always run release/.test(against.stdout), 'a rule on the same subject is written and shows the other', against.stderr + against.stdout);
  ask('Always use pnpm for dependency installation on this project', 'related-five');
  const never = ask('Never use pnpm because the lockfile is incompatible with the build server', 'related-six');
  check(never.stdout.includes('Always use pnpm for dependency'), 'one shared word is enough', never.stderr + never.stdout);
  const han = ask('總是使用 pnpm 安裝相依套件，再執行 build 測試檢查結果', 'related-three');
  const hanAgainst = ask('不要用 pnpm 安裝相依套件，團隊的鎖定檔案是另一種格式，會造成錯誤', 'related-four');
  {
    const file = path.join(workspace, 'memories/repo/memory-index.json');
    const before = fs.readFileSync(file, 'utf8');
    const index = JSON.parse(before);
    index.records.find(item => item.ruleText.startsWith('Always use pnpm')).validUntil = '2020-01-01T00:00:00.000Z';
    fs.writeFileSync(file, JSON.stringify(index));
    const late = ask('Never call pnpm from a release script, because the runner has another version', 'related-seven');
    check(late.stdout.includes('Never use pnpm because') && !late.stdout.includes('Always use pnpm'), 'an expired rule is not shown', late.stderr + late.stdout);
  }
  check(han.stdout.includes('[Success]') && hanAgainst.stdout.includes('same subject:') && hanAgainst.stdout.includes('總是使用 pnpm'), 'the same in Chinese', han.stderr + hanAgainst.stderr + hanAgainst.stdout);
  const { capability: sentinelCapability } = route('disposition-explicit-sentinel');
  const sentinelBytesBefore = fs.readFileSync(sentinel.indexFile, 'utf8');
  const explicitDefaultSource = disposition(sentinel.record, 'disposition-explicit-sentinel', 'stale', sentinelCapability,
    ['--source', 'manual-unspecified']);
  check(explicitDefaultSource.status === 4 && explicitDefaultSource.stderr.includes('precondition-failed') &&
    !explicitDefaultSource.stdout.includes('[Success]') && fs.readFileSync(sentinel.indexFile, 'utf8') === sentinelBytesBefore &&
    !lastRequest(workflowFile('disposition-explicit-sentinel')).usedAt,
    'explicit manual-unspecified source is an asserted provenance value, not an omitted source');
  bytesBeforeRefusal = fs.readFileSync(first.indexFile, 'utf8');
  fs.writeFileSync(`${first.indexFile}.lock`, 'held by test\n');
  const locked = disposition(first.record, 'disposition-authorized', 'stale', capability);
  fs.unlinkSync(`${first.indexFile}.lock`);
  check(locked.status === 4 && locked.stderr.includes('index-locked') &&
    fs.readFileSync(first.indexFile, 'utf8') === bytesBeforeRefusal,
    'held lock returns index-locked and performs no index write');
  const applied = disposition(first.record, 'disposition-authorized', 'stale', capability);
  check(applied.status === 0 && applied.stdout.includes('[Success] Memory disposition applied'),
    'authorized active→stale disposition reports success only after publication', applied.stderr || applied.stdout);
  check(lastRequest(workflowFile('disposition-authorized')).result === 'disposition-stale',
    'authorization records the applied outcome only after the index commit');
  const index = JSON.parse(fs.readFileSync(first.indexFile, 'utf8'));
  const retired = index.records.find(record => record.id === first.record.id);
  check(retired.status === 'stale' && index.schemaVersion === 1, 'disposition retains schema version and changes only target status');
  check(retired.statusHistory?.length === 1 && retired.statusHistory[0].reasonCode === 'lesson-counterexample' &&
    retired.statusHistory[0].evidenceRef === 'evidence/disposition-633.json' &&
    retired.statusHistory[0].writer.sessionId === 'disposition-authorized' &&
    retired.statusHistory[0].fromStatus === 'active' && retired.statusHistory[0].toStatus === 'stale' &&
    Number.isFinite(Date.parse(retired.statusHistory[0].appliedAt)) &&
    !Object.keys(retired.statusHistory[0]).some(key => /count|threshold|attempt|occurrence/i.test(key)),
    'statusHistory records exact transition, reason, evidence and authorized writer without counters');
  check(retired.ruleText === first.record.ruleText && retired.contentSha256 === first.record.contentSha256 &&
    retired.source === first.record.source && JSON.stringify(retired.scope) === JSON.stringify(first.record.scope) &&
    retired.validUntil === first.record.validUntil, 'disposition retains historical lesson, provenance, scope and expiry');
  const retrieved = retrieveMemoryRecords({ workspace, task: 'checkout regression', role: 'coordinator' });
  check(retrieved.excluded.some(item => item.reasonCodes.includes('status-stale')),
    'real retrieval excludes retired target through existing status filter');
  check(retrieved.included.some(item => item.id === second.record.id), 'unrelated active in-scope record remains retrievable');

  const bytesAtForged = fs.readFileSync(first.indexFile, 'utf8');
  const forged = disposition(second.record, 'forged', 'superseded', 'forged-capability');
  check(forged.status === 3 && fs.readFileSync(first.indexFile, 'utf8') === bytesAtForged && !forged.stdout.includes('[Success]'),
    'forged capability refuses without changing index or reporting success');
  const noneRefusal = disposition(second.record, 'disposition-memory-none', 'stale', 'The user never said this.');
  check(noneRefusal.status === 3 && fs.readFileSync(first.indexFile, 'utf8') === bytesAtForged,
    'words that the user did not say give no capability and cannot change durable status');
  const { capability: invalidTargetCap } = route('disposition-active-refused');
  const activeRequest = disposition(retired, 'disposition-active-refused', 'active', invalidTargetCap);
  check(activeRequest.status !== 0 && !activeRequest.stdout.includes('[Success]'), 'reactivation request is refused');
  const reused = disposition(retired, 'disposition-authorized', 'stale', capability);
  check(reused.status === 3 && !reused.stdout.includes('[Success]'), 'disposition capability is single-use after the successful commit');

  const { capability: supersedeCapability } = route('disposition-supersede');
  const superseded = disposition(second.record, 'disposition-supersede', 'superseded', supersedeCapability);
  const afterSuperseded = retrieveMemoryRecords({ workspace, task: 'checkout regression', role: 'coordinator' });
  check(superseded.status === 0 && afterSuperseded.excluded.some(item => item.reasonCodes.includes('status-superseded')),
    'authorized active→superseded is excluded by the existing retrieval filter');

  const { record: omittedSourceRecord } = persist('Always verify omitted-source.test.js before changing the checkout',
    'disposition-omitted-source', 'lesson-omitted-source');
  const { capability: omittedSourceCapability } = route('disposition-omitted-source-apply');
  const omittedSourceApplied = disposition(omittedSourceRecord, 'disposition-omitted-source-apply', 'stale',
    omittedSourceCapability, [], null);
  check(omittedSourceApplied.status === 0 && omittedSourceApplied.stdout.includes('[Success] Memory disposition applied'),
    'omitted source remains optional');

  const { record: unspecifiedSourceRecord } = persist('Always verify explicit-unspecified-source.test.js before cleanup',
    'disposition-explicit-unspecified-source', 'manual-unspecified');
  const { capability: unspecifiedSourceCapability } = route('disposition-explicit-unspecified-source-apply');
  const explicitUnspecifiedSourceApplied = disposition(unspecifiedSourceRecord, 'disposition-explicit-unspecified-source-apply',
    'stale', unspecifiedSourceCapability);
  check(explicitUnspecifiedSourceApplied.status === 0 && explicitUnspecifiedSourceApplied.stdout.includes('[Success] Memory disposition applied'),
    'explicit manual-unspecified source matches a record with that exact source');

  const duplicateText = 'Always verify duplicate-incarnation.test.js after auditing persistence provenance and record identity';
  const { record: oldIncarnation } = persist(duplicateText, 'disposition-old-incarnation', 'duplicate-incarnation');
  const { capability: retireOld } = route('disposition-retire-old-incarnation');
  const retireOldResult = disposition(oldIncarnation, 'disposition-retire-old-incarnation', 'superseded', retireOld);
  const rulesFile = path.join(workspace, 'memories/repo/RULES.md');
  const rulesBeforeRemove = fs.readFileSync(rulesFile, 'utf8');
  const marker = rulesBeforeRemove.indexOf(`Memory-ID: ${oldIncarnation.id}\n`);
  const blockStart = marker < 0 ? -1 : rulesBeforeRemove.lastIndexOf('\n## [', marker) + 1;
  const nextBlock = marker < 0 ? -1 : rulesBeforeRemove.indexOf('\n## [', marker);
  if (marker < 0 || blockStart < 0) throw new Error('could not isolate fixture history block');
  fs.writeFileSync(rulesFile, rulesBeforeRemove.slice(0, blockStart) + (nextBlock < 0 ? '' : rulesBeforeRemove.slice(nextBlock + 1)));
  const { record: newIncarnation } = persist(duplicateText, 'disposition-new-incarnation', 'duplicate-incarnation');
  const duplicateBytes = fs.readFileSync(first.indexFile, 'utf8');
  const { capability: ambiguousCapability } = route('disposition-ambiguous-id');
  const ambiguous = disposition(newIncarnation, 'disposition-ambiguous-id', 'stale', ambiguousCapability);
  check(retireOldResult.status === 0 && oldIncarnation.id === newIncarnation.id && ambiguous.status === 4 &&
    ambiguous.stderr.includes('record-ambiguous') && fs.readFileSync(first.indexFile, 'utf8') === duplicateBytes &&
    !lastRequest(workflowFile('disposition-ambiguous-id')).usedAt,
    'real re-persist path can create duplicate IDs after supersession; disposition refuses both without consuming authority');

  const proposal = route('disposition-propose', 'Audit the entire repository as a durable multi-session effort with reusable specialists across security and architecture.');
  const proposeRefusal = disposition(retired, 'disposition-propose', 'stale', proposal.capability);
  check(proposal.capability && proposeRefusal.status === 3 && !proposeRefusal.stdout.includes('[Success]'),
    'memory.write=propose cannot change durable status');
  const fable = route('disposition-fable', 'Persist this lesson as memory after resolving the checkout regression.');
  const fableWorkflow = JSON.parse(fs.readFileSync(workflowFile('disposition-fable'), 'utf8'));
  fableWorkflow.strategy = 'team-staged';
  fableWorkflow.runId = 'active-fable-run';
  fs.writeFileSync(workflowFile('disposition-fable'), JSON.stringify(fableWorkflow, null, 2));
  const fableRefusal = disposition(retired, 'disposition-fable', 'stale', fable.capability);
  check(fableRefusal.status === 3 && !fableRefusal.stdout.includes('[Success]'), 'active Fable downgrade refuses durable disposition');

  const { record: failureRecord, indexFile: failureIndexFile } = persist('Always verify rollback-fixture.test.js before merge', 'disposition-failure-record', 'failure-record');
  const { capability: crashCapability } = route('disposition-crash-window');
  const crashWorkflow = workflowFile('disposition-crash-window');
  const crashPreload = path.join(temp, 'crash-after-consumption.js');
  fs.writeFileSync(crashPreload, `const fs = require('fs'); const write = fs.writeFileSync; fs.writeFileSync = function(to, data, options) { const result = write.call(this, to, data, options); if (String(to).includes('memory-requests-used') && String(data).includes('"publishing"')) process.exit(99); return result; };`);
  const crashBefore = fs.readFileSync(failureIndexFile, 'utf8');
  const crash = spawnSync(process.execPath, ['--require', crashPreload, writer, '--disposition', 'stale', '--authorization', crashCapability,
    '--id', failureRecord.id, '--expect-hash', failureRecord.contentSha256, '--expect-status', 'active', '--reason-code', 'crash-control',
    '--reason', 'Crash injection after authorization consumption.', '--evidence-ref', 'evidence/crash-window.json', '--source', failureRecord.source],
  { cwd: workspace, encoding: 'utf8', env });
  const crashAuth = lastRequest(crashWorkflow);
  fs.rmSync(`${failureIndexFile}.lock`, { force: true });
  check(crash.status === 99 && fs.readFileSync(failureIndexFile, 'utf8') === crashBefore &&
    crashAuth.usedAt && crashAuth.result === 'publishing' && !crash.stdout.includes('[Success]'),
    'crash after consumption but before index rename leaves an explicit pending result, not an applied disposition');

  const { capability: failureCapability } = route('disposition-publish-failure');
  const failureWorkflow = workflowFile('disposition-publish-failure');
  const failurePreload = path.join(temp, 'fail-index-rename.js');
  fs.writeFileSync(failurePreload, `const fs = require('fs'); const rename = fs.renameSync; fs.renameSync = function(from, to) { if (String(to).endsWith('memory-index.json')) { const e = new Error('injected index rename failure'); e.code = 'EIO'; throw e; } return rename.call(this, from, to); };`);
  const failureBefore = fs.readFileSync(failureIndexFile, 'utf8');
  const publishFailure = spawnSync(process.execPath, ['--require', failurePreload, writer, '--disposition', 'stale', '--authorization', failureCapability,
    '--id', failureRecord.id, '--expect-hash', failureRecord.contentSha256, '--expect-status', 'active', '--reason-code', 'test-failure',
    '--reason', 'Injected publication failure.', '--evidence-ref', 'evidence/failure.json', '--source', failureRecord.source],
  { cwd: workspace, encoding: 'utf8', env });
  const failedAuth = lastRequest(failureWorkflow);
  check(publishFailure.status !== 0 && publishFailure.stderr.includes('write-failed') && !publishFailure.stdout.includes('[Success]') &&
    fs.readFileSync(failureIndexFile, 'utf8') === failureBefore && failedAuth.usedAt && failedAuth.result === 'failed',
    'post-consumption publication failure fails closed with fresh authorization required and no applied report');

  const appendFailureRule = 'Check append-rollback.test.js after validating recovery from an interrupted index commit';
  const { capability: appendFailureCapability } = route('disposition-append-failure');
  const appendFailureWorkflow = workflowFile('disposition-append-failure');
  const rulesBeforeAppendFailure = fs.readFileSync(path.join(workspace, 'memories/repo/RULES.md'), 'utf8');
  const appendBeforeFailureIndex = fs.readFileSync(failureIndexFile, 'utf8');
  const appendFailure = spawnSync(process.execPath, ['--require', failurePreload, writer, appendFailureRule, '--source', 'append-failure',
    '--authorization', appendFailureCapability, '--scope-task', 'checkout recovery', '--scope-role', 'coordinator'],
  { cwd: workspace, encoding: 'utf8', env });
  const appendFailureAuth = lastRequest(appendFailureWorkflow);
  check(appendFailure.status !== 0 && !appendFailure.stdout.includes('[Success]') &&
    fs.readFileSync(failureIndexFile, 'utf8') === appendBeforeFailureIndex &&
    fs.readFileSync(path.join(workspace, 'memories/repo/RULES.md'), 'utf8') === rulesBeforeAppendFailure &&
    appendFailureAuth.result === 'failed',
    'append index failure rolls RULES.md back, marks consumed authorization failed and reports no success');

  const rollbackRule = 'Always verify rollback-fixture-two.test.js after tracing database transaction boundaries and retry recovery';
  const { capability: rollbackCapability } = route('disposition-rollback-failure');
  const rollbackWorkflow = workflowFile('disposition-rollback-failure');
  const rollbackPreload = path.join(temp, 'fail-index-and-rollback.js');
  fs.writeFileSync(rollbackPreload, `const fs = require('fs'); const rename = fs.renameSync; let rules=0; fs.renameSync = function(from,to) { const dest=String(to); if (dest.endsWith('memory-index.json')) { const e=new Error('injected index rename failure'); e.code='EIO'; throw e; } if (dest.endsWith('RULES.md') && ++rules === 2) { const e=new Error('injected rollback failure'); e.code='EIO'; throw e; } return rename.call(this,from,to); };`);
  const rollbackBeforeIndex = fs.readFileSync(failureIndexFile, 'utf8');
  const rollbackBeforeRules = fs.readFileSync(path.join(workspace, 'memories/repo/RULES.md'), 'utf8');
  const rollbackFailure = spawnSync(process.execPath, ['--require', rollbackPreload, writer, rollbackRule, '--source', 'rollback-failure',
    '--authorization', rollbackCapability, '--scope-task', 'checkout regression', '--scope-role', 'coordinator'],
  { cwd: workspace, encoding: 'utf8', env });
  const rollbackAuth = lastRequest(rollbackWorkflow);
  check(rollbackFailure.status !== 0 && rollbackFailure.stderr.includes('rollback failed') && !rollbackFailure.stdout.includes('[Success]') &&
    fs.readFileSync(failureIndexFile, 'utf8') === rollbackBeforeIndex && fs.readFileSync(path.join(workspace, 'memories/repo/RULES.md'), 'utf8') !== rollbackBeforeRules &&
    rollbackAuth.result === 'failed',
    'append reports index publication plus failed RULES rollback, consumes before publish and never claims success',
    `exit=${rollbackFailure.status}; stdout=${rollbackFailure.stdout}; stderr=${rollbackFailure.stderr}; used=${rollbackAuth.usedAt}; result=${rollbackAuth.result}`);

  const raceA = route('disposition-append-race-a');
  const raceB = route('disposition-append-race-b');
  const appendRace = race([
    { args: [writer, 'Always verify alpha-race.test.js after comparing distributed lease expiry with retry recovery and cache invalidation', '--source', 'race-a', '--authorization', raceA.capability, '--scope-task', 'checkout concurrency', '--scope-role', 'coordinator'] },
    { args: [writer, 'Check beta-race.test.js by measuring event-loop cancellation boundaries and idempotent resource cleanup', '--source', 'race-b', '--authorization', raceB.capability, '--scope-task', 'checkout concurrency', '--scope-role', 'coordinator'] },
  ]);
  const afterAppendRace = JSON.parse(fs.readFileSync(failureIndexFile, 'utf8'));
  const appendRaceSuccesses = appendRace.filter(row => row.status === 0).length;
  check(appendRaceSuccesses === 2 || (appendRaceSuccesses === 1 && appendRace.some(row => row.status === 4 && row.stderr.includes('index-locked'))),
    'append/append race preserves both updates or explicitly refuses one on the shared lock');
  check(afterAppendRace.records.some(record => record.source === 'race-a') || appendRace[0].status === 4,
    'append/append race does not silently lose the first attempted update');

  const { record: raceTarget } = persist('Check disposition-race.test.js after comparing service authorization with the database adapter transaction boundary', 'disposition-race-target', 'race-target');
  const raceRetire = route('disposition-race-retire');
  const raceAppend = route('disposition-race-append');
  const mixedRace = race([
    { args: [writer, '--disposition', 'stale', '--authorization', raceRetire.capability, '--id', raceTarget.id, '--expect-hash', raceTarget.contentSha256,
      '--expect-status', 'active', '--reason-code', 'race-control', '--reason', 'Concurrent writer control.', '--evidence-ref', 'evidence/race.json', '--source', raceTarget.source] },
    { args: [writer, 'Verify concurrent-append.test.js by tracing asynchronous queue fairness and durable retry semantics', '--source', 'mixed-race-append', '--authorization', raceAppend.capability,
      '--scope-task', 'checkout concurrency', '--scope-role', 'coordinator'] },
  ]);
  const afterMixedRace = JSON.parse(fs.readFileSync(failureIndexFile, 'utf8'));
  const targetAfterRace = afterMixedRace.records.find(record => record.id === raceTarget.id);
  const mixedSuccesses = mixedRace.filter(row => row.status === 0).length;
  check(mixedSuccesses === 2 || (mixedSuccesses === 1 && mixedRace.some(row => row.status === 4 && row.stderr.includes('index-locked'))),
    'append/disposition race serializes writers or explicitly refuses one');
  check(targetAfterRace?.status === 'stale' || mixedRace[0].status === 4,
    'append/disposition race preserves the retirement or reports its lock refusal');
} catch (error) {
  console.error(`  FAIL test setup or execution: ${error.stack || error}`);
  failures++;
} finally {
  const status = spawnSync('git', ['status', '--short'], { cwd: ROOT, encoding: 'utf8' });
  check(status.status === 0 && status.stdout === initialTree.stdout, 'fixture tests do not add repository changes beyond their starting state', status.stdout || status.stderr);
  fs.rmSync(temp, { recursive: true, force: true });
}
console.log(`\n${failures ? 'FAIL' : 'PASS'}: #633 governed memory disposition (${failures} failure${failures === 1 ? '' : 's'})`);
process.exit(failures ? 1 : 0);

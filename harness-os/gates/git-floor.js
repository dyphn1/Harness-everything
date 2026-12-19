'use strict';

// Move 3, phase 0: git is the floor every host shares. A push that changes code must carry a
// passing verification fact bound to the exact tree being pushed. Hooks inside a host only guide;
// this check (and CI from phase 1) is what enforces, so "required gates are 100%" holds on any host
// that uses git, including hosts that do not exist yet.
//
// decide() is pure; runPrePush() does the git and ledger I/O around it.

const fs = require('fs');
const { isCode, isPrivateData } = require('./policy');
const { git, gitDir, commitTreeHash } = require('../recorder/tree');
const ledger = require('../recorder/ledger');
const { gitFloorMode } = require('../core/flags');

const ZERO = /^0+$/;

// changedFiles: repo-relative paths changed by the push; tipTree: tree hash of the pushed tip;
// checks: tool.check events from the ledger; publicRepo: whether the private-data rule applies.
function decide({ changedFiles, tipTree, checks, publicRepo = false }) {
  const reasons = [];
  if (publicRepo) {
    const leaked = changedFiles.filter(isPrivateData);
    if (leaked.length) reasons.push({ code: 'private-data-in-public-repo', files: leaked });
  }
  const code = changedFiles.filter(isCode);
  if (code.length) {
    const matching = checks.filter(check => check.tree && check.tree === tipTree);
    const passed = matching.some(check => check.ok);
    if (!passed) {
      reasons.push({
        code: matching.length ? 'verification-failed-on-tree' : 'no-verification-for-tree',
        tree: tipTree,
        codeFiles: code.length,
        hint: 'Run your checks with `node harness-os/bin/hos.js check -- <command>` on this exact tree, then push again.',
      });
    }
  }
  return { decision: reasons.length ? 'block' : 'allow', reasons };
}

function parsePrePushLines(text) {
  return String(text || '').split('\n').map(line => line.trim()).filter(Boolean).map(line => {
    const [localRef, localSha, remoteRef, remoteSha] = line.split(/\s+/);
    return { localRef, localSha, remoteRef, remoteSha };
  });
}

function changedFilesFor(cwd, update) {
  let out = '';
  if (update.remoteSha && !ZERO.test(update.remoteSha)) {
    try { out = git(cwd, ['diff', '--name-only', `${update.remoteSha}..${update.localSha}`]); } catch (_) { out = ''; }
    if (out) return out.split('\n').filter(Boolean);
  }
  out = git(cwd, ['log', '--name-only', '--format=', update.localSha, '--not', '--remotes']);
  return [...new Set(out.split('\n').filter(Boolean))];
}

function allChecks(dir) {
  const checks = [];
  for (const run of ledger.listRuns(dir)) {
    for (const event of ledger.readEvents(ledger.runFile(dir, run))) if (event.kind === 'tool.check') checks.push(event);
  }
  return checks;
}

function isPublicRepo(cwd) {
  try { return git(cwd, ['config', '--get', 'harness-os.visibility']) === 'public'; } catch (_) { return false; }
}

function runPrePush({ cwd, stdinText, env = process.env, log = console.error, now = () => new Date().toISOString() }) {
  const dir = ledger.ledgerDir(gitDir(cwd));
  const checks = allChecks(dir);
  const publicRepo = isPublicRepo(cwd);
  const mode = gitFloorMode(env);
  const results = [];
  for (const update of parsePrePushLines(stdinText)) {
    if (!update.localSha || ZERO.test(update.localSha)) continue; // branch deletion
    const changedFiles = changedFilesFor(cwd, update);
    const tipTree = commitTreeHash(cwd, update.localSha);
    const result = { ref: update.localRef, ...decide({ changedFiles, tipTree, checks, publicRepo }) };
    results.push(result);
    try {
      ledger.appendEvents(dir, 'git-floor', [{ at: now(), kind: 'gate.decision', source: 'git', gate: 'git-floor-pre-push', decision: result.decision, tree: tipTree }]);
    } catch (_) { /* recording a decision must never change it */ }
  }
  const blocked = results.filter(result => result.decision === 'block');
  for (const result of blocked) {
    log(`harness-os git floor: ${mode === 'block' ? 'blocked' : 'would block'} ${result.ref}`);
    for (const reason of result.reasons) log(`  - ${reason.code}${reason.files ? `: ${reason.files.join(', ')}` : ''}${reason.hint ? `\n    ${reason.hint}` : ''}`);
  }
  return { exitCode: blocked.length && mode === 'block' ? 1 : 0, mode, results };
}

function readStdin() {
  try { return fs.readFileSync(0, 'utf8'); } catch (_) { return ''; }
}

module.exports = { decide, parsePrePushLines, changedFilesFor, allChecks, isPublicRepo, runPrePush, readStdin };

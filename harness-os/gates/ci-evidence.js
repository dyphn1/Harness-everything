'use strict';

// Move 3 + move 4, phase 1: CI re-reads the evidence pack for the head commit of a pull request.
// The pre-push check can be skipped with `git push --no-verify`; this job cannot, because it runs
// on the server. Together they make "verification cannot be skipped" (floor 2) a fact about the
// branch rather than a promise from the model.
//
// decideCi() is pure; runCiGate() does the git I/O around it.
//
// Mode: CI starts in report mode. The job always passes and writes what it would have decided to
// the job summary. Setting the repository variable HARNESS_OS_CI_GATE=block makes it fail the
// build instead. Turning that on changes who can merge, so it is a human's switch (floor 4), the
// same way the pre-push check only runs where someone installed it.

const { isCode, isPrivateData } = require('./policy');
const { packSatisfies } = require('../evidence');

const REASONS = Object.freeze([
  'private-data-in-public-repo', // floor 3, re-checked on the server
  'no-evidence-pack',            // head commit has no note in refs/notes/harness-os
  'pack-invalid',                // a note exists but is not a valid evidence pack
  'pack-tree-mismatch',          // the pack proves a different tree than the head commit has
  'pack-not-satisfied',          // no check bound to the tree, or the newest result of a check failed
]);

function decideCi({ changedFiles, headTree, pack, packError = null, publicRepo = false }) {
  const reasons = [];
  if (publicRepo) {
    const leaked = changedFiles.filter(isPrivateData);
    if (leaked.length) reasons.push({ code: 'private-data-in-public-repo', files: leaked });
  }
  const code = changedFiles.filter(isCode);
  if (code.length) {
    if (packError) reasons.push({ code: 'pack-invalid', error: packError });
    else if (!pack) reasons.push({ code: 'no-evidence-pack', codeFiles: code.length });
    else if (pack.tree !== headTree) reasons.push({ code: 'pack-tree-mismatch', packTree: pack.tree, headTree });
    else if (!packSatisfies(pack)) reasons.push({ code: 'pack-not-satisfied', checks: pack.checks.length });
  }
  return { decision: reasons.length ? 'block' : 'allow', reasons, codeFiles: code.length };
}

function ciGateMode(env = process.env) {
  return env.HARNESS_OS_CI_GATE === 'block' ? 'block' : 'report';
}

function summarize(result, mode, head) {
  const verb = result.decision === 'allow' ? 'allow' : (mode === 'block' ? 'block' : 'would block (report mode)');
  const lines = [`### Harness OS evidence gate: ${verb}`, '', `Head \`${head.slice(0, 12)}\`, ${result.codeFiles} code file(s) changed, mode \`${mode}\`.`];
  for (const reason of result.reasons) lines.push(`- \`${reason.code}\`${reason.files ? `: ${reason.files.join(', ')}` : ''}`);
  if (result.reasons.some(reason => reason.code === 'no-evidence-pack')) {
    lines.push('', 'Record a passing check on this tree and attach it: `node harness-os/bin/hos.js check -- npm test`, then `hos evidence write` and `hos evidence push`.');
  }
  return `${lines.join('\n')}\n`;
}

function runCiGate({ cwd, head, base = null, publicRepo = false, env = process.env }) {
  const { git, commitTreeHash } = require('../recorder/tree');
  const { readNote } = require('../evidence');
  const headSha = git(cwd, ['rev-parse', '--verify', `${head}^{commit}`]);
  const range = base ? `${base}...${headSha}` : `${headSha}~1..${headSha}`;
  let changed = '';
  try { changed = git(cwd, ['diff', '--name-only', range]); } catch (_) { changed = git(cwd, ['show', '--name-only', '--format=', headSha]); }
  const changedFiles = changed.split('\n').filter(Boolean);
  const note = readNote({ cwd, commit: headSha });
  const result = decideCi({ changedFiles, headTree: commitTreeHash(cwd, headSha), pack: note.pack, packError: note.error || null, publicRepo });
  const mode = ciGateMode(env);
  return { ...result, mode, head: headSha, exitCode: result.decision === 'block' && mode === 'block' ? 1 : 0, summary: summarize(result, mode, headSha) };
}

module.exports = { REASONS, decideCi, ciGateMode, runCiGate, summarize };

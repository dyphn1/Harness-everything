'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { sha256 } = require('../../hooks/scripts/lib/hash');
const spawnSync = (...args) => require('node:child_process').spawnSync(...args); // loaded when a program starts
const { repoRoot, stateDir } = require('./paths');
const { plainWords } = require('../../hooks/scripts/lib/command-name');

const TEST_CMD_RE =
  /\b(npm|pnpm|yarn|bun)\s+(run\s+)?(test|verify)[\w:-]*|\bnode(?:\.exe)?\s+\S+\.test\.[cm]?js\b|\bnode\s+--test\b|\bpytest\b|\bgo\s+test\b|\bcargo\s+test\b|\b(jest|vitest|mocha)\b/;
const DOC_RE = /\.(md|txt|rst)$/i;

function canonicalExisting(p) {
  const resolved = path.resolve(p);
  try {
    return fs.realpathSync.native(resolved);
  } catch {
    const parts = [];
    let cur = resolved;
    while (true) {
      const parent = path.dirname(cur);
      if (parent === cur) return resolved;
      parts.unshift(path.basename(cur));
      cur = parent;
      try {
        return path.join(fs.realpathSync.native(cur), ...parts);
      } catch {
        // Walk up until an existing ancestor is found.
      }
    }
  }
}

function resolveInsideRepo(root, filePath, cwd) {
  if (typeof filePath !== 'string' || !filePath) return null;
  const abs = path.isAbsolute(filePath)
    ? filePath
    : path.resolve(cwd || process.cwd(), filePath);
  const canon = canonicalExisting(abs);
  const rel = path.relative(root, canon);
  if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
    return null;
  }
  const posixRel = rel.split(path.sep).join('/');
  if (posixRel === '.harness' || posixRel.startsWith('.harness/')) {
    return null;
  }
  return posixRel;
}

function isGitIgnored(root, rel) {
  const res = spawnSync('git', ['check-ignore', '-q', '--', rel], { cwd: root, encoding: 'utf8', windowsHide: true });
  return res.status === 0;
}

function appendJsonl(filePath, obj) {
  fs.appendFileSync(filePath, JSON.stringify(obj) + '\n', 'utf8');
}

function readJsonl(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8');
  const rows = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    rows.push(JSON.parse(trimmed));
  }
  return rows;
}

// keepObjects: false hashes into a throwaway object folder, for callers that only compare the hash.
function treeHash(cwd, { keepObjects = true } = {}) {
  const root = repoRoot(cwd);
  if (!root) return null;

  const baseEnv = { ...process.env };
  delete baseEnv.GIT_INDEX_FILE;

  const idxRes = spawnSync('git', ['rev-parse', '--git-path', 'index'], {
    cwd: root,
    env: baseEnv,
    encoding: 'utf8',
    windowsHide: true,
  });
  if (idxRes.error || idxRes.status !== 0) return null;
  const idxRel = (idxRes.stdout || '').trim();
  if (!idxRel) return null;
  const indexPath = path.resolve(root, idxRel);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-tree-'));
  const tmpIndex = path.join(tmpDir, 'index');
  try {
    if (fs.existsSync(indexPath)) {
      fs.copyFileSync(indexPath, tmpIndex);
      // Keep the real index mtime: git re-reads entries not older than the index ("racy git"),
      // and a fresh copy mtime would hide same-size edits made in the same second.
      const st = fs.statSync(indexPath);
      fs.utimesSync(tmpIndex, st.atime, st.mtime);
    }
    const gitEnv = { ...baseEnv, GIT_INDEX_FILE: tmpIndex };
    if (!keepObjects) {
      const objects = spawnSync('git', ['rev-parse', '--git-path', 'objects'], { cwd: root, env: baseEnv, encoding: 'utf8', windowsHide: true });
      if (objects.error || objects.status !== 0) return null;
      gitEnv.GIT_OBJECT_DIRECTORY = path.join(tmpDir, 'objects');
      gitEnv.GIT_ALTERNATE_OBJECT_DIRECTORIES = [path.resolve(root, objects.stdout.trim()), baseEnv.GIT_ALTERNATE_OBJECT_DIRECTORIES].filter(Boolean).join(path.delimiter);
      fs.mkdirSync(gitEnv.GIT_OBJECT_DIRECTORY);
    }
    const addRes = spawnSync('git', ['add', '-A'], {
      cwd: root,
      env: gitEnv,
      encoding: 'utf8',
      windowsHide: true,
    });
    if (addRes.error || addRes.status !== 0) return null;
    // Harness bookkeeping (board witness, drafts) must never change the tree it witnesses,
    // whether or not the repo gitignores it (an ignored pathspec would make `git add` fail).
    const rmRes = spawnSync('git', ['rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', '.harness/board', '.harness/drafts'], {
      cwd: root,
      env: gitEnv,
      encoding: 'utf8',
      windowsHide: true,
    });
    if (rmRes.error || rmRes.status !== 0) return null;

    const wtRes = spawnSync('git', ['write-tree'], {
      cwd: root,
      env: gitEnv,
      encoding: 'utf8',
      windowsHide: true,
    });
    if (wtRes.error || wtRes.status !== 0) return null;
    const hash = (wtRes.stdout || '').trim();
    return hash || null;
  } catch {
    return null;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function stripQuoted(cmd) {
  return cmd.replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, '');
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesCommand(cmd, targetCmd) {
  if (typeof cmd !== 'string' || !cmd) return false;
  if (typeof targetCmd !== 'string') return false;
  const target = targetCmd.trim();
  if (!target) return false;
  const stripped = stripQuoted(cmd);
  const boundaryRe = new RegExp(
    `(?:^|;|&&|\\|\\||\\|)\\s*(?:[A-Za-z_]\\w*=\\S*\\s+)*${escapeRegExp(target)}(?=$|\\s|[;|&])`
  );
  return boundaryRe.test(stripped);
}

function matchesAccept(cmd, accept) {
  if (typeof cmd !== 'string' || typeof accept !== 'string' || !accept.trim()) return false;
  // Plain settings only: `A=1;echo node test.js` and `A=\ node test.js` run no test. The rest must be
  // the same text, because spaces inside an argument have a meaning.
  return cmd.trim().replace(/^(?:[A-Za-z_]\w*=[\w./:=,@%+-]*[ \t]+)+/, '') === accept.trim();
}

function isTestCommand(cmd, fp) {
  if (typeof cmd !== 'string' || !cmd) return false;
  const plain = plainWords(stripQuoted(cmd));
  if (fp && (matchesCommand(cmd, fp.test_cmd) || matchesCommand(plain, fp.test_cmd))) return true;
  return TEST_CMD_RE.test(plain);
}

function itemWitnessPath(boardDir, itemId) {
  return path.join(boardDir, 'witness', `${itemId}.jsonl`);
}

function isValidItemId(itemId) {
  return (
    typeof itemId === 'string' &&
    itemId.length > 0 &&
    !itemId.includes('/') &&
    !itemId.includes('\\') &&
    itemId !== '.' &&
    itemId !== '..'
  );
}

function recordItemAccept(boardDir, itemId, rec = {}) {
  if (typeof boardDir !== 'string' || !boardDir) {
    throw new Error('recordItemAccept requires boardDir');
  }
  if (!isValidItemId(itemId)) {
    throw new Error('recordItemAccept requires a valid itemId');
  }
  const file = itemWitnessPath(boardDir, itemId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const entry = {
    ts: (rec && rec.ts) || new Date().toISOString(),
    item: itemId,
    session: (rec && rec.session) || 'cli',
    kind: 'accept',
    cmd: rec && rec.cmd !== undefined ? rec.cmd : '',
    exitCode: rec && rec.exitCode !== undefined ? rec.exitCode : null,
    treeHash: rec && rec.treeHash !== undefined ? rec.treeHash : null,
    durationMs: rec && rec.durationMs !== undefined ? rec.durationMs : null,
    outOfScope: rec && Array.isArray(rec.outOfScope) ? rec.outOfScope : [],
  };
  appendJsonl(file, entry);
  return entry;
}

function recordItemConfirm(boardDir, itemId, { session, what, evidence, by }) {
  if (!isValidItemId(itemId)) throw new Error('recordItemConfirm requires a valid itemId');
  const file = itemWitnessPath(boardDir, itemId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const entry = { ts: new Date().toISOString(), item: itemId, session, kind: 'confirm', what, evidence, by };
  appendJsonl(file, entry);
  return entry;
}

function readItemWitness(boardDir, itemId) {
  if (typeof boardDir !== 'string' || !boardDir || !isValidItemId(itemId)) return [];
  const file = itemWitnessPath(boardDir, itemId);
  if (!fs.existsSync(file)) return [];
  const raw = fs.readFileSync(file, 'utf8');
  const rows = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        rows.push(parsed);
      }
    } catch {
      // Skip malformed JSONL lines so partial writes never break reads.
    }
  }
  return rows;
}

function headCommit(cwd) {
  const root = repoRoot(cwd);
  if (!root) return null;
  const res = spawnSync('git', ['rev-parse', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  });
  if (res.error || res.status !== 0) return null;
  const head = (res.stdout || '').trim();
  return head || null;
}

function record(cwd, rec) {
  const ts = rec.ts || new Date().toISOString();
  const session = rec.session;
  let entry;

  if (rec.kind === 'session-start') {
    const th = rec.treeHash !== undefined ? rec.treeHash : treeHash(cwd);
    const head = rec.head !== undefined ? rec.head : headCommit(cwd);
    entry = { ts, session, kind: 'session-start', treeHash: th, head };
  } else if (rec.kind === 'baseline') {
    // V3: after a pull, merge, rebase, switch or checkout moves HEAD, the tree changed because of
    // someone else's work; the Stop check measures shell-made changes from here instead of session start.
    const th = rec.treeHash !== undefined ? rec.treeHash : treeHash(cwd);
    const head = rec.head !== undefined ? rec.head : headCommit(cwd);
    entry = { ts, session, kind: 'baseline', treeHash: th, head };
  } else if (rec.kind === 'run') {
    const th = rec.treeHash !== undefined ? rec.treeHash : treeHash(cwd);
    entry = {
      ts,
      session,
      kind: 'run',
      cmd: rec.cmd,
      exitCode: rec.exitCode,
      treeHash: th,
    };
  } else if (rec.kind === 'edit') {
    const root = repoRoot(cwd);
    if (!root) return null;
    const relPath = resolveInsideRepo(root, rec.path, cwd);
    if (!relPath || isGitIgnored(root, relPath)) return null;
    const th = rec.treeHash !== undefined ? rec.treeHash : treeHash(cwd);
    entry = { ts, session, kind: 'edit', path: relPath, treeHash: th };
  } else {
    throw new Error(`Unknown witness record kind: ${rec.kind}`);
  }

  appendJsonl(path.join(stateDir(cwd), 'witness.jsonl'), entry);
  return entry;
}

function diffTreeHasNonDoc(cwd, start, end) {
  const root = repoRoot(cwd);
  if (!root) return false;
  const res = spawnSync(
    'git',
    ['-c', 'core.quotePath=false', 'diff-tree', '-r', '--name-only', start, end],
    { cwd: root, encoding: 'utf8', windowsHide: true }
  );
  if (res.error || res.status !== 0) return false;
  const { isJunk } = require('./affected');
  for (const line of (res.stdout || '').split(/\r?\n/)) {
    const file = line.trim();
    if (file && !DOC_RE.test(file) && !isJunk(file)) return true;
  }
  return false;
}

// Commands that bring in other people's changes (V3). `git stash pop`, `git restore`, path
// checkouts (`git checkout [<tree>] -- <paths>`), and branch creation (`-b`/`-B`/`-c`/`-C`/
// `--create`/`--force-create`/`--orphan`) are excluded because they keep or create local work.
const GIT_VALUE_OPTS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--exec-path']);
const BRANCH_CREATE_FLAGS = new Set(['-b', '-B', '-c', '-C', '--create', '--force-create', '--orphan']);
function isSyncCommand(cmd) {
  if (typeof cmd !== 'string') return false;
  const segments = stripQuoted(cmd).split(/\|\||&&|[;|\n]/);
  for (const seg of segments) {
    const trimmed = seg.trim().replace(/^(?:[A-Za-z_]\w*=\S*\s+)*/, '');
    if (!trimmed) continue;
    const tokens = trimmed.split(/\s+/);
    if (tokens[0] !== 'git') continue;
    let i = 1;
    while (i < tokens.length && tokens[i].startsWith('-')) {
      const opt = tokens[i];
      if (GIT_VALUE_OPTS.has(opt)) i += 2;
      else i += 1;
    }
    const sub = tokens[i];
    if (sub === 'pull' || sub === 'merge' || sub === 'rebase') return true;
    if (sub === 'switch' || sub === 'checkout') {
      const args = tokens.slice(i + 1);
      const createsBranchOrRestoresPaths = args.some(
        (a) =>
          a === '--' ||
          BRANCH_CREATE_FLAGS.has(a) ||
          a.startsWith('--create=') ||
          a.startsWith('--force-create=') ||
          a.startsWith('--orphan=') ||
          /^-[A-Za-z]*[bBcC]/.test(a)
      );
      if (!createsBranchOrRestoresPaths) return true;
    }
  }
  return false;
}

function rebaselineIfHeadMoved(cwd, session) {
  const rows = readJsonl(path.join(stateDir(cwd), 'witness.jsonl'));
  let startRec = null;
  for (const r of rows) {
    if (r.session === session && (r.kind === 'session-start' || r.kind === 'baseline')) {
      startRec = r;
    }
  }
  if (!startRec || startRec.head === undefined) return null;
  const currentHead = headCommit(cwd);
  if (currentHead === null || currentHead === startRec.head) return null;
  return record(cwd, { session, kind: 'baseline', head: currentHead });
}

function gap(cwd, session, fp) {
  if (!fp || fp.test_cmd === null || fp.test_cmd === undefined) return null;

  const dir = stateDir(cwd);
  const sessRecs = readJsonl(path.join(dir, 'witness.jsonl')).filter(
    (r) => r.session === session
  );
  const H = treeHash(cwd);

  const hasNonDocEdit = sessRecs.some(
    (r) => r.kind === 'edit' && typeof r.path === 'string' && !DOC_RE.test(r.path)
  );
  let changed = hasNonDocEdit;
  // The newest baseline: session start, or the tree right after a pull/merge/switch (V3).
  let startRec = null;
  for (const r of sessRecs) if (r.kind === 'session-start' || r.kind === 'baseline') startRec = r;
  const start = startRec ? startRec.treeHash : null;
  if (!changed) {
    if (start !== null && start !== undefined && H !== null && H !== start) {
      changed = diffTreeHasNonDoc(cwd, start, H);
    }
  }
  if (!changed) return null;

  let lastEdit = -1;
  for (let i = sessRecs.length - 1; i >= 0; i -= 1) {
    if (sessRecs[i].kind === 'edit') {
      lastEdit = i;
      break;
    }
  }

  for (let i = lastEdit + 1; i < sessRecs.length; i += 1) {
    const r = sessRecs[i];
    if (
      r.kind === 'run' &&
      isTestCommand(r.cmd, fp) &&
      r.exitCode === 0 &&
      (H === null || r.treeHash === H)
    ) {
      return null;
    }
  }

  // V1: name the tests that cover the change; the full suite is offered, not prescribed.
  const { affected, testLine } = require('./affected');
  let found = null;
  try { found = affected(cwd, fp, { base: start || null }); } catch { found = null; }
  return `Harness: files changed but no passing test run on the current tree. Run ${testLine(fp, found)}, or say why not.`;
}

function deliver(cwd, rec) {
  const entry = {
    ts: rec.ts || new Date().toISOString(),
    session: rec.session,
    phase: rec.phase,
    exp_ids: Array.isArray(rec.exp_ids) ? rec.exp_ids : [],
    channel: rec.channel,
  };
  if (rec && rec.item !== undefined && rec.item !== null && rec.item !== '') {
    entry.item = rec.item;
  }
  appendJsonl(path.join(stateDir(cwd), 'deliveries.jsonl'), entry);
  return entry;
}

const sha = (...parts) => sha256(parts.join('\0')).slice(0, 16);
const claimDir = (cwd, { session, host }) => path.join(stateDir(cwd), 'shown', sha(session, host));

// True for the first caller only: hooks of one session can run at the same time.
function claim(dir, ...parts) {
  fs.mkdirSync(dir, { recursive: true });
  try { fs.writeFileSync(path.join(dir, sha(...parts)), '', { flag: 'wx' }); return true; } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw error;
  }
}

const claimLesson = (cwd, { session, host, agent, phase, id }) => claim(claimDir(cwd, { session, host }), agent || '', phase, id);

function resetLessonClaims(cwd, who) {
  fs.rmSync(claimDir(cwd, who), { recursive: true, force: true });
}

function observe(cwd, obs) {
  const session = obs && obs.session;
  const dir = stateDir(cwd);
  const seen = new Set();
  const delivered_exp_ids = [];

  for (const d of readJsonl(path.join(dir, 'deliveries.jsonl'))) {
    if (d.session !== session || !Array.isArray(d.exp_ids)) continue;
    for (const id of d.exp_ids) {
      if (!seen.has(id)) {
        seen.add(id);
        delivered_exp_ids.push(id);
      }
    }
  }

  const final_tree_hash =
    obs && obs.final_tree_hash !== undefined ? obs.final_tree_hash : treeHash(cwd);
  const witness_pass =
    obs && typeof obs.witness_pass === 'boolean'
      ? obs.witness_pass
      : gap(cwd, session, obs && obs.fp) === null;

  const entry = {
    ts: (obs && obs.ts) || new Date().toISOString(),
    session,
    host: (obs && (obs.host ?? (obs.fp && obs.fp.host))) ?? 'unknown',
    delivered_exp_ids,
    final_tree_hash,
    witness_pass,
  };
  if (obs && obs.item !== undefined && obs.item !== null && obs.item !== '') {
    entry.item = obs.item;
  }
  appendJsonl(path.join(dir, 'observations.jsonl'), entry);
  return entry;
}

module.exports = {
  claim,
  canonicalExisting,
  treeHash,
  headCommit,
  matchesCommand,
  matchesAccept,
  isTestCommand,
  isSyncCommand,
  rebaselineIfHeadMoved,
  record,
  recordItemAccept,
  recordItemConfirm,
  readItemWitness,
  gap,
  observe,
  deliver,
  claimLesson,
  resetLessonClaims,
};

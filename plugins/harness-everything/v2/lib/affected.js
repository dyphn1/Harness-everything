'use strict';

// V1 (A/B 2026-12-19): with no work card, the header and the Stop reminder named the repo's whole
// suite (`npm test`), and a light model ran a 10-minute suite six times where none/v1 ran it zero
// times (token v2/v1 1.49). This module names the tests that cover the change instead: changed
// files from git, matched to test files by name, turned into one focused command when the runner is
// known. When nothing matches, callers give a hint, never the full suite as the default.

const fs = require('node:fs');
const path = require('node:path');
const spawnSync = (...args) => require('node:child_process').spawnSync(...args); // loaded when a program starts
const { repoRoot } = require('./paths');

// OS and editor droppings that are never work (V3: an untracked .DS_Store asked for npm test).
const JUNK_RE = /(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini|\._[^/]*|[^/]*~|\.#[^/]*|[^/]*\.swp)$/i;
const TEST_FILE_RE = /(^|\/)(test|tests|__tests__|spec|specs)\/|[._-](test|spec)\.[a-z0-9]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py|rb)$/i;
const GENERIC_STEMS = new Set(['index', 'main', 'utils', 'lib']);
const MAX_FILES = 8;

function git(root, args) {
  const r = spawnSync('git', ['-c', 'core.quotePath=false', ...args], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  return r.status === 0 ? r.stdout : null;
}

function lines(text) { return String(text || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean); }

function isJunk(rel) { return JUNK_RE.test(rel) || rel === '.harness' || rel.startsWith('.harness/'); }

// Changed paths, repo-relative with '/': against `base` (a tree or commit) when given, else HEAD,
// plus untracked files git does not ignore. Junk is left out.
function changedFiles(cwd, base = null) {
  const root = repoRoot(cwd);
  if (!root) return [];
  const tracked = lines(git(root, ['diff', '--name-only', base || 'HEAD']) || git(root, ['diff', '--name-only']));
  const untracked = lines(git(root, ['ls-files', '--others', '--exclude-standard']));
  return [...new Set([...tracked, ...untracked])].filter(rel => !isJunk(rel)).sort();
}

function stem(rel) {
  const base = rel.split('/').pop();
  return base.replace(/\.[^.]+$/, '').replace(/[._-](test|spec)$/i, '').replace(/^test_/i, '').replace(/_test$/i, '').toLowerCase();
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function testFilesFor(root, changed) {
  if (!changed.length) return [];
  const all = lines(git(root, ['ls-files', '--cached', '--others', '--exclude-standard'])).filter(rel => TEST_FILE_RE.test(rel) && !isJunk(rel));
  const exists = rel => fs.existsSync(path.join(root, rel));
  const exact = new Set(changed.filter(rel => TEST_FILE_RE.test(rel) && exists(rel)));
  const stems = new Set(
    changed
      .filter(rel => !TEST_FILE_RE.test(rel))
      .map(stem)
      .filter(s => s.length >= 4 && !GENERIC_STEMS.has(s))
  );
  const segRes = [...stems].map(s => new RegExp(`(^|[-._])${escapeRegExp(s)}($|[-._])`));
  const segment = new Set();
  for (const rel of all) {
    if (exact.has(rel) || !exists(rel)) continue;
    const t = stem(rel);
    if (stems.has(t)) exact.add(rel);
    else if (segRes.some(re => re.test(t))) segment.add(rel);
  }
  return [...[...exact].sort(), ...[...segment].sort()].slice(0, MAX_FILES);
}

function testScript(root) {
  try { return String(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts?.test || ''); } catch { return ''; }
}

const quote = rel => (/^[\w./@-]+$/.test(rel) ? rel : `"${rel.replace(/"/g, '\\"')}"`);

// One command for these test files, or null when the runner is unknown.
function commandFor(root, fp, files) {
  if (!files.length) return null;
  const list = files.map(quote).join(' ');
  const js = files.every(rel => /\.[cm]?[jt]sx?$/.test(rel));
  if (fp && fp.test_cmd && /^(npm|pnpm|yarn|bun) test$/.test(fp.test_cmd) && js) {
    const script = testScript(root);
    if (/\bvitest\b/.test(script)) return `npx vitest run ${list}`;
    if (/\bjest\b/.test(script)) return `npx jest ${list}`;
    if (/\bmocha\b/.test(script)) return `npx mocha ${list}`;
    if (/\bnode(?:\.exe)?\s+(?:[^|;&]*\s)?--test\b/.test(script)) return `node --test ${list}`;
    return null;
  }
  if (fp && fp.test_cmd === 'pytest' && files.every(rel => rel.endsWith('.py'))) return `pytest ${list}`;
  if (fp && fp.test_cmd === 'go test ./...' && files.every(rel => rel.endsWith('_test.go'))) {
    return `go test ${[...new Set(files.map(rel => `./${path.posix.dirname(rel)}`))].join(' ')}`;
  }
  return null;
}

// { changed, files, cmd } for the current tree.
function affected(cwd, fp, { base = null } = {}) {
  const root = repoRoot(cwd);
  if (!root) return { changed: [], files: [], cmd: null };
  const changed = changedFiles(cwd, base);
  const files = testFilesFor(root, changed);
  return { changed, files, cmd: commandFor(root, fp, files) };
}

// The line the header and the Stop reminder use for "which test". Never the full suite by default.
function testLine(fp, found) {
  if (found && found.cmd) return found.cmd;
  if (!fp || !fp.test_cmd) return 'none';
  if (found && Array.isArray(found.files) && found.files.length) {
    return `tests that cover your change: ${found.files.join(', ')} (full suite: ${fp.test_cmd})`;
  }
  return `the tests that cover your change (full suite: ${fp.test_cmd})`;
}

module.exports = { JUNK_RE, TEST_FILE_RE, isJunk, changedFiles, testFilesFor, commandFor, affected, testLine };

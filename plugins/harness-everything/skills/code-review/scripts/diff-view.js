#!/usr/bin/env node
'use strict';

// Script-derived view of a diff for code review (#632).
// Lists every changed file and hunk, and says whether a cited path:line
// intersects a changed range on the cited side. Reviewer input and diagnostics
// only: exit 0 means valid input whatever the answers, and nothing gates on it.
//
// Cite syntax:
//   path:line        new side (default)
//   path:new:line    new side, explicit
//   path:old:line    old side; the only way to address deleted-only hunks
// Exit codes: 0 ok, 1 git could not run or failed, 2 invalid input.

const { spawnSync } = require('node:child_process');
const path = require('node:path');

const EXIT_GIT = 1;
const EXIT_INPUT = 2;
const MAX_BUFFER = 256 * 1024 * 1024;
const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
const LINE_NUMBER = /^[1-9]\d*$/;
const C_ESCAPES = { '\\': 0x5c, '"': 0x22, a: 0x07, b: 0x08, f: 0x0c, n: 0x0a, r: 0x0d, t: 0x09, v: 0x0b };
const RENAME_FROM = 'rename from';
const RENAME_TO = 'rename to';

class DiffViewError extends Error {
  constructor(message, exitCode) {
    super(message);
    this.name = 'DiffViewError';
    this.exitCode = exitCode;
  }
}

// Same plumbing style as scripts/providers/check-packet-write-set.js: argv only,
// no shell, GIT_* from the caller's environment removed so hooks cannot redirect it.
function git(args, cwd) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_') || ['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_SYSTEM'].includes(key)),
  );
  env.GIT_TERMINAL_PROMPT = '0';
  const result = spawnSync('git', ['-c', 'core.quotePath=false', '-c', 'diff.suppressBlankEmpty=false', ...args], {
    cwd, env, shell: false, maxBuffer: MAX_BUFFER, encoding: 'buffer',
  });
  if (result.error) throw new DiffViewError(`could not run git: ${result.error.message}`, EXIT_GIT);
  return result;
}

function firstLine(buffer) {
  return buffer.toString('utf8').split(/\r?\n/).find(Boolean) || 'no detail';
}

function assertRepository(cwd) {
  if (git(['rev-parse', '--show-toplevel'], cwd).status !== 0) {
    throw new DiffViewError('not inside a Git repository', EXIT_GIT);
  }
}

function resolveCommit(ref, label, cwd) {
  const result = git(['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`], cwd);
  if (result.status !== 0) throw new DiffViewError(`invalid ${label} ref: ${JSON.stringify(ref)}`, EXIT_INPUT);
  return result.stdout.toString('utf8').trim();
}

function parseCite(raw) {
  const text = String(raw);
  const colon = text.lastIndexOf(':');
  const lineText = colon === -1 ? '' : text.slice(colon + 1);
  let body = colon === -1 ? '' : text.slice(0, colon);
  let side = 'new';
  const suffix = /:(old|new)$/.exec(body);
  if (suffix && suffix.index > 0) {
    side = suffix[1];
    body = body.slice(0, suffix.index);
  }
  body = body.replace(/^\.\//, '');
  const malformed = !body || !LINE_NUMBER.test(lineText) || path.posix.isAbsolute(body)
    || body.split('/').includes('..') || body.includes('\\');
  if (malformed) {
    throw new DiffViewError(
      `malformed cite ${JSON.stringify(text)}: expected a repository-relative path:line, path:old:line or path:new:line`,
      EXIT_INPUT,
    );
  }
  return { raw: text, path: body, line: Number(lineText), side };
}

function parseError() {
  return new DiffViewError('could not parse git diff output', EXIT_GIT);
}

function unquoteName(token) {
  const body = token.slice(1, -1);
  // Split only at escapes, so multi-byte UTF-8 text is never cut mid-character.
  const parts = body.split(/(\\[0-7]{1,3}|\\[\s\S])/);
  const bytes = [];
  parts.forEach((part, index) => {
    if (index % 2 === 0) {
      bytes.push(...Buffer.from(part, 'utf8'));
    } else if (/^\\[0-7]/.test(part)) {
      bytes.push(parseInt(part.slice(1), 8));
    } else if (Object.prototype.hasOwnProperty.call(C_ESCAPES, part[1])) {
      bytes.push(C_ESCAPES[part[1]]);
    } else {
      throw parseError();
    }
  });
  return Buffer.from(bytes).toString('utf8');
}

function closingQuote(text) {
  for (let index = 1; index < text.length; index += 1) {
    if (text[index] === '\\') index += 1;
    else if (text[index] === '"') return index;
  }
  return -1;
}

function nameValue(text) {
  return text.startsWith('"') ? unquoteName(text) : text;
}

function stripSide(name, prefix) {
  if (!name.startsWith(prefix)) throw parseError();
  return name.slice(prefix.length);
}

// Names from "diff --git a/X b/Y". Returns null when the names differ and cannot be
// split safely (a rename), in which case the rename extended lines supply them.
function parseHeaderNames(rest) {
  if (rest.startsWith('"')) {
    const end = closingQuote(rest);
    if (end === -1 || rest[end + 1] !== ' ') throw parseError();
    const first = rest.slice(0, end + 1);
    const second = rest.slice(end + 2);
    return {
      a: stripSide(unquoteName(first), 'a/'),
      b: stripSide(second.startsWith('"') ? unquoteName(second) : second, 'b/'),
    };
  }
  const half = (rest.length - 5) / 2;
  const same = Number.isInteger(half) && half > 0 && rest.startsWith('a/')
    && rest.slice(2 + half, 5 + half) === ' b/' && rest.slice(5 + half) === rest.slice(2, 2 + half);
  if (!same) return null;
  const name = rest.slice(2, 2 + half);
  return { a: name, b: name };
}

function startFile(rest) {
  return { names: parseHeaderNames(rest), renameFrom: null, renameTo: null, added: false, deleted: false, binary: false, hunks: [] };
}

function finishFile(file) {
  const renamed = file.renameFrom !== null || file.renameTo !== null;
  let oldPath;
  let newPath;
  if (renamed) {
    if (file.renameFrom === null || file.renameTo === null) throw parseError();
    oldPath = file.renameFrom;
    newPath = file.renameTo;
  } else {
    if (!file.names) throw parseError();
    oldPath = file.names.a;
    newPath = file.names.b;
  }
  let status = 'modified';
  if (renamed) status = 'renamed';
  else if (file.added) status = 'added';
  else if (file.deleted) status = 'deleted';
  else if (file.binary) status = 'binary';
  return { path: newPath, oldPath: renamed ? oldPath : null, status, hunks: file.hunks };
}

// Parses `git diff -U0` output. Body lines start with + - space or backslash, so the
// header keywords matched here can never be confused with content.
function parseUnifiedDiff(text) {
  const files = [];
  let file = null;
  for (const raw of text.split('\n')) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (line.startsWith('diff --git ')) {
      file = startFile(line.slice('diff --git '.length));
      files.push(file);
    } else if (!file) {
      continue;
    } else if (line.startsWith('new file mode ')) {
      file.added = true;
    } else if (line.startsWith('deleted file mode ')) {
      file.deleted = true;
    } else if (line.startsWith(`${RENAME_FROM} `)) {
      file.renameFrom = nameValue(line.slice(RENAME_FROM.length + 1));
    } else if (line.startsWith(`${RENAME_TO} `)) {
      file.renameTo = nameValue(line.slice(RENAME_TO.length + 1));
    } else if (line.startsWith('Binary files ') || line.startsWith('GIT binary patch')) {
      file.binary = true;
    } else {
      const hunk = HUNK.exec(line);
      if (hunk) {
        file.hunks.push({
          old: { start: Number(hunk[1]), lines: hunk[2] === undefined ? 1 : Number(hunk[2]) },
          new: { start: Number(hunk[3]), lines: hunk[4] === undefined ? 1 : Number(hunk[4]) },
        });
      }
    }
  }
  return files.map(finishFile);
}

function diffText(baseSha, headSha, cwd) {
  const result = git([
    'diff', '--no-color', '--no-ext-diff', '--no-textconv',
    '--src-prefix=a/', '--dst-prefix=b/', '--no-relative', '--inter-hunk-context=0',
    '--diff-algorithm=myers', '--no-indent-heuristic', '--ignore-submodules=none',
    '--submodule=short',
    '-U0', '--find-renames', '-l0', baseSha, headSha,
  ], cwd);
  if (result.status !== 0) throw new DiffViewError(`git diff failed: ${firstLine(result.stderr)}`, EXIT_GIT);
  return result.stdout.toString('utf8');
}

function inRange(line, range) {
  return range.lines > 0 && line >= range.start && line <= range.start + range.lines - 1;
}

// True only when the cited path and line fall inside a changed range on the cited side.
function intersects(cite, files) {
  for (const file of files) {
    if (cite.side === 'new') {
      if (file.status === 'deleted' || file.path !== cite.path) continue;
      if (file.hunks.some(hunk => inRange(cite.line, hunk.new))) return true;
    } else {
      if (file.status === 'added' || (file.oldPath ?? file.path) !== cite.path) continue;
      if (file.hunks.some(hunk => inRange(cite.line, hunk.old))) return true;
    }
  }
  return false;
}

function countLines(buffer) {
  if (buffer.length === 0) return 0;
  let count = 0;
  for (const byte of buffer) if (byte === 0x0a) count += 1;
  return buffer[buffer.length - 1] === 0x0a ? count : count + 1;
}

function evaluateCite(cite, context) {
  const commit = cite.side === 'old' ? context.baseSha : context.headSha;
  const blob = git(['cat-file', 'blob', `${commit}:${cite.path}`], context.cwd);
  if (blob.status !== 0) {
    throw new DiffViewError(`cite path not present on ${cite.side} side: ${JSON.stringify(cite.raw)}`, EXIT_INPUT);
  }
  const lines = countLines(blob.stdout);
  if (cite.line > lines) {
    throw new DiffViewError(
      `cite line ${cite.line} is past the end of ${cite.path} (${lines} lines) on ${cite.side} side`,
      EXIT_INPUT,
    );
  }
  return { raw: cite.raw, path: cite.path, line: cite.line, side: cite.side, intersects: intersects(cite, context.files) };
}

function buildDiffView(options = {}) {
  const cwd = options.cwd || process.cwd();
  const base = options.base;
  const head = options.head || 'HEAD';
  if (typeof base !== 'string' || !base) throw new DiffViewError('--base is required', EXIT_INPUT);
  const cites = (options.cites || []).map(parseCite);
  assertRepository(cwd);
  const baseSha = resolveCommit(base, 'base', cwd);
  const headSha = resolveCommit(head, 'head', cwd);
  const files = parseUnifiedDiff(diffText(baseSha, headSha, cwd))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const context = { baseSha, headSha, cwd, files };
  return { base: baseSha, head: headSha, files, cites: cites.map(cite => evaluateCite(cite, context)) };
}

function renderText(view) {
  const lines = [`base ${view.base.slice(0, 12)} head ${view.head.slice(0, 12)}`];
  for (const file of view.files) {
    const from = file.oldPath === null ? '' : ` (from ${JSON.stringify(file.oldPath)})`;
    lines.push(`${file.status} ${JSON.stringify(file.path)}${from} hunks=${file.hunks.length}`);
    for (const hunk of file.hunks) {
      lines.push(`  old ${hunk.old.start},${hunk.old.lines} new ${hunk.new.start},${hunk.new.lines}`);
    }
  }
  for (const cite of view.cites) {
    lines.push(`cite ${cite.raw} side=${cite.side} intersects=${cite.intersects}`);
  }
  return `${lines.join('\n')}\n`;
}

function parseArgs(argv) {
  const options = { base: undefined, head: 'HEAD', cites: [], json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--json') {
      options.json = true;
      continue;
    }
    if (!['--base', '--head', '--cite'].includes(arg)) {
      throw new DiffViewError(`unknown argument ${JSON.stringify(arg)}`, EXIT_INPUT);
    }
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new DiffViewError(`${arg} needs a value`, EXIT_INPUT);
    index += 1;
    if (arg === '--base') options.base = value;
    else if (arg === '--head') options.head = value;
    else options.cites.push(value);
  }
  return options;
}

function main(argv, io = {}) {
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;
  try {
    const options = parseArgs(argv);
    const view = buildDiffView({ ...options, cwd: io.cwd });
    stdout.write(options.json ? `${JSON.stringify(view, null, 2)}\n` : renderText(view));
    return 0;
  } catch (error) {
    const exitCode = error instanceof DiffViewError ? error.exitCode : EXIT_GIT;
    stderr.write(`diff-view: ${error.message.split('\n')[0]}\n`);
    return exitCode;
  }
}

module.exports = { DiffViewError, buildDiffView, intersects, main, parseCite, parseUnifiedDiff };

if (require.main === module) process.exitCode = main(process.argv.slice(2));

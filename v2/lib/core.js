'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { sense, summary } = require('./sense');
const { load, match, render } = require('./experience');
const { stateDir, repoRoot } = require('./paths');
const witness = require('./witness');

// Experience `path` regexes are repo-relative with '/'; hosts give absolute (possibly aliased) paths.
function repoRel(cwd, file) {
  const root = repoRoot(cwd);
  if (!root || !file) return file;
  const abs = path.resolve(cwd, file);
  let dir = path.dirname(abs);
  try { dir = fs.realpathSync.native(dir); } catch { /* new file in a new dir: keep as given */ }
  const rel = path.relative(fs.realpathSync.native(root), path.join(dir, path.basename(abs)));
  return rel.startsWith('..') || path.isAbsolute(rel) ? abs : rel.split(path.sep).join('/');
}

function handle(event) {
  const { host = 'unknown', hook, session, cwd } = event;
  if (!cwd || !session || !hook) return { context: null, stopReason: null };
  const fp = sense({ cwd, host });
  const exps = load({ cwd });
  const dir = stateDir(cwd);
  const sensedFile = path.join(dir, 'sessions', `${session}.json`);
  const readSensed = () => { try { return JSON.parse(fs.readFileSync(sensedFile, 'utf8')).cwd; } catch { return null; } };
  const saveSensed = () => { fs.mkdirSync(path.dirname(sensedFile), { recursive: true }); fs.writeFileSync(sensedFile, JSON.stringify({ cwd: path.resolve(cwd) })); };
  const deliver = (phase, ids, channel) => witness.deliver(cwd, { session, phase, exp_ids: ids, channel });

  if (hook === 'session-start') {
    witness.record(cwd, { session, kind: 'session-start' });
    const entries = match(exps, { phase: hook, fp });
    deliver(hook, entries.map(e => e.id), 'additionalContext');
    saveSensed();
    return { context: [summary(fp, exps), render(entries)].filter(Boolean).join('\n'), stopReason: null };
  }
  if (hook === 'pre-action') {
    const changed = readSensed() !== path.resolve(cwd);
    const entries = match(exps, { phase: hook, action: event.action, command: event.command, path: repoRel(cwd, event.path), content: event.content, fp });
    const context = [changed ? summary(fp, exps) : null, entries.length ? render(entries) : null].filter(Boolean).join('\n') || null;
    if (context) deliver(hook, entries.map(e => e.id), 'additionalContext');
    saveSensed();
    return { context, stopReason: null };
  }
  if (hook === 'post-action') {
    if (event.action === 'Bash' || event.action === 'PowerShell') witness.record(cwd, { session, kind: 'run', cmd: event.command || '', exitCode: event.exitCode ?? 0 });
    else witness.record(cwd, { session, kind: 'edit', path: event.path });
    return { context: null, stopReason: null };
  }
  if (hook === 'stop') {
    const reason = witness.gap(cwd, session, fp);
    witness.observe(cwd, { session, host, fp, witness_pass: reason === null });
    if (reason && !event.stopActive) {
      deliver(hook, [], 'stop-reason');
      return { context: null, stopReason: reason };
    }
    return { context: null, stopReason: null };
  }
  return { context: null, stopReason: null };
}

module.exports = { handle };

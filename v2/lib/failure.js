'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { harnessHome, repoRoot, stateDir } = require('./paths');
const experience = require('./experience');
const { plainName } = require('../../hooks/scripts/lib/command-name');

function redact(value) {
  return String(value || '')
    .replace(/(\bauthorization\s*:\s*bearer\s+)\S+/gi, '$1<REDACTED>')
    .replace(/(--?(?:password|token|secret|key|auth)[=:\s]+)\S+/gi, '$1<REDACTED>')
    .replace(/(\b[A-Z_]*(?:TOKEN|SECRET|KEY|PASSWORD)=)\S+/g, '$1<REDACTED>')
    .replace(/\bgh[pousr]_\w+/g, '<REDACTED>')
    .replace(/\bsk-[\w-]+/g, '<REDACTED>')
    .replace(/\/Users\/[^\s:'"`]+/g, '~');
}

function denoise(text) {
  return redact(text)
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
    .replace(/"(?:\\.|[^"\\]){1,200}"/g, '"<STR>"').replace(/'(?:\\.|[^'\\]){1,200}'/g, "'<STR>'")
    .replace(/[A-Za-z]:\\(?:[\w. ()-]+\\)*[\w. ()-]+/g, '<PATH>')
    .replace(/\.\.?\/[\w./@-]+/g, '<PATH>')
    .replace(/(?<![\w./])\/[\w.@-]+(?:\/[\w.@-]+)+/g, '<PATH>')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<HEX>')
    .replace(/\b0x[0-9a-f]+\b/gi, '<HEX>').replace(/\b[0-9a-f]{7,40}\b/gi, '<HEX>')
    .replace(/:\d+(?::\d+)?/g, ':<N>').replace(/\b\d+(?:\.\d+)?(?:ms|s|kb|mb|b)?\b/gi, '<N>')
    .replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 160);
}

function actionClass(event = {}) {
  const action = event.action || 'Bash';
  if (event.isAccept || (typeof event.cmd === 'string' && event.accept && require('./witness').matchesAccept(event.cmd, event.accept))) return 'accept';
  if (action === 'Edit' || action === 'Write') return `${action}:${path.extname(event.path || '').toLowerCase() || 'noext'}`;
  let cmd = String(event.cmd || '').replace(/^(?:[A-Za-z_]\w*=\S*\s+)*/, '').trim();
  const final = cmd.split(/&&|\|\||[;|]/).pop().trim();
  const tokens = final.match(/(?:"(?:\\.|[^"\\])*"|'[^']*'|\S+)/g) || [];
  let executable = (tokens.shift() || '').replace(/^['"]|['"]$/g, '');
  if (plainName(path.basename(executable)).toLowerCase() === 'node' && tokens[0] && !tokens[0].startsWith('-')) {
    return `${action}:node-${path.basename(tokens[0]).replace(/\.js$/i, '').toLowerCase()}`;
  }
  const exe = plainName(path.basename(executable)).toLowerCase();
  const multi = new Set(['git','npm','pnpm','yarn','bun','npx','node','codex','claude','opencode','agy','cargo','go','docker','gh']);
  let sub = '';
  if (multi.has(exe)) {
    if (exe === 'node' && tokens.some(token => token === '--test')) sub = 'test';
    for (let i = 0; i < tokens.length; i++) {
      if (sub) break;
      const token = tokens[i].replace(/^['"]|['"]$/g, '');
      if ((exe === 'git' && token === '-C') || /^-[^-]/.test(token) && ['-f'].includes(token)) { i++; continue; }
      if (token.startsWith('-')) continue;
      sub = token.toLowerCase().replace(/[^a-z0-9-].*$/, ''); break;
    }
  }
  return `${action}:${exe || 'unknown'}${sub ? `-${sub}` : ''}`;
}

// First executable of a command, past `cd x &&` and `VAR=val` prefixes.
function executable(cmd) {
  return String(cmd || '').trim().replace(/^(?:cd\s+\S+\s*(?:&&|;)\s*)+/, '').replace(/^(?:[A-Za-z_]\w*=\S*\s+)+/, '');
}
// Probes whose exit 1 with no output means "no match / differs", not a failure.
function isProbe(cmd) {
  const c = executable(cmd);
  if (/&&|\|\||;|\|/.test(c)) return false; // a compound command's exit belongs to its last step
  return /^(?:\S*\/)?(?:grep|egrep|fgrep|rg|test|\[|diff|cmp)(?:\s|$)/.test(c) || /^git\s+diff\b.*--(?:quiet|exit-code)\b/.test(c);
}

function classifyError(text, { action = 'Bash', exitCode, cmd = '', fp } = {}) {
  // banner lines echo the command, never the tool's own diagnostic
  const s = String(text || '').split(/\r?\n/).filter(line => line.trim() && !/^Exit code \d+$/.test(line.trim()) && !/^Command failed:/.test(line.trim())).join('\n');
  if (/\b(ETIMEDOUT|timed?\s*out|hang|hung|deadline exceeded|SIGKILL|SIGTERM)\b/i.test(s) || exitCode === 124) return 'timeout-or-hang';
  if (/\b(ENOENT|command not found|not recognized as an internal or external command|is not recognized as the name of a cmdlet|No such file or directory)\b/i.test(s) || exitCode === 127) return 'command-not-found';
  if (/\b(EACCES|EPERM|Permission denied|Access is denied|Operation not permitted)\b/i.test(s) || exitCode === 126) return 'permission-denied';
  if (/\b(commitlint|husky|pre-commit|commit-msg|subject-case|header-max-length|eslint|prettier)\b/i.test(s)) return 'git-hook-or-lint';
  if (/\b(non-fast-forward|failed to push some refs|already checked out|not a git repository|worktree|rejected\s+.*->)\b/i.test(s)) return 'git-rejected-or-worktree';
  if (action === 'Edit' && /\b(not found in file|no match|multiple matches|old_string|unique)\b/i.test(s)) return 'edit-match-failed';
  if (/\b(SyntaxError|TypeError|ReferenceError|ParseError|TS\d{4}|cannot find module|ERR_MODULE_NOT_FOUND)\b/i.test(s)) return 'syntax-or-type-error';
  if (/\b(AssertionError|not ok \d+|Expected .* received|failed \d+ test|✖|FAIL\b)/i.test(s) || (!isProbe(cmd) && require('./witness').isTestCommand(executable(cmd), fp) && exitCode !== 0)) return 'test-assertion-failed';
  if ((action === 'Bash' || action === 'PowerShell') && exitCode !== 0) return !s.trim() && exitCode === 1 && isProbe(cmd) ? null : 'exit-nonzero';
  return 'tool-failure';
}

function fingerprint(event = {}) {
  const errorText = String(event.error || '');
  const error_class = classifyError(errorText, event);
  const lines = errorText.split(/\r?\n/).filter(x => x.trim() && !/^Exit code \d+$/.test(x.trim()) && !/^Command failed:/.test(x.trim()) && !/^>\s/.test(x.trim()));
  const chosen = lines.find(x => /\[[a-z0-9-]+\]/i.test(x)) || lines.find(x => /error|fail|✖|ENOENT|ETIMEDOUT|rejected|not found|denied|subject-case|exception/i.test(x)) || lines[0] || '';
  const diagnostic = redact(chosen).replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').slice(0, 200);
  const skeleton = denoise(diagnostic);
  const action_class = actionClass(event);
  const fingerprint_id = crypto.createHash('sha256').update(`${error_class}\0${skeleton}\0${action_class}`).digest('hex').slice(0, 12);
  return { error_class, diagnostic, skeleton, action_class, fingerprint_id };
}

function proposeAddress(event = {}, fp = {}, fp3 = fingerprint(event)) {
  const action = event.action || 'Bash';
  const shell = action === 'Bash' || action === 'PowerShell';
  const address = { phase: ['pre-action'], action: shell ? ['Bash', 'PowerShell'] : ['Edit', 'Write'] };
  const cmd = String(event.cmd || '');
  const final = cmd.replace(/^(?:[A-Za-z_]\w*=\S*\s+)+/, '').split(/&&|\|\||[;|]/).pop().trim();
  const tokens = final.match(/(?:"(?:\\.|[^"\\])*"|'[^']*'|\S+)/g) || [];
  let executable = (tokens[0] || '').replace(/^['"]|['"]$/g, '');
  let sub = '';
  if (plainName(path.basename(executable)).toLowerCase() === 'node' && tokens[1] && !tokens[1].startsWith('-')) {
    const script = path.basename(tokens[1]);
    address.command = `\\bnode\\b.*\\b${script.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`;
  }
  const exe = plainName(path.basename(executable)).toLowerCase();
  if (!sub) sub = fp3.action_class.split(':').slice(1).join(':').split('-').slice(1).join('-');
  const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (shell && exe && !address.command) address.command = sub ? `\\b${esc(exe)}\\b.*\\b${esc(sub)}\\b` : `\\b${esc(exe)}\\b`;
  if (exe === 'codex') address.command_not = '\\/dev\\/null';
  if (!shell) {
    const extension = path.extname(event.path || '');
    address.path = extension ? `\\.${esc(extension.slice(1))}$` : `(?:^|/)${esc(path.basename(event.path || ''))}$`;
  }
  if (fp.worktree === 'linked' && (fp3.error_class === 'git-rejected-or-worktree' || exe === 'git')) address.worktree = ['linked'];
  const errorText = String(event.error || '');
  if (fp.os === 'win32' && (fp3.error_class === 'command-not-found' || /\.cmd|spawn|ENOENT|EPERM|realpath/i.test(errorText))) address.os = ['win32'];
  if (fp.host && fp.host !== 'unknown' && ['codex','claude','opencode','agy'].includes(exe)) address.host = [fp.host];
  const repoSpecificPath = Boolean(address.path);
  const scoped = address.os || address.host;
  return { address, scope: scoped && !repoSpecificPath ? 'machine' : 'repo' };
}

function captureFailure(cwd, event = {}, { env = process.env, fp } = {}) {
  if (event.interrupted === true || (event.exitCode === 130 && !/timeout|timed?\s*out|ETIMEDOUT/i.test(String(event.error || '')))) return null;
  const f = fingerprint(event);
  if (f.error_class === null) return null; // a no-match probe is not a failure
  const ts = event.ts || new Date().toISOString();
  const session = event.session || env.HARNESS_SESSION_ID || 'unknown';
  const proposed = proposeAddress(event, fp || {}, f);
  const id = `draft-${f.error_class}-${f.fingerprint_id}`;
  const root = repoRoot(cwd);
  const redactPath = value => {
    if (!value) return null;
    if (root) {
      const relative = path.relative(root, String(value));
      if (relative && !relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative)) return relative.split(path.sep).join('/');
      if (path.resolve(value) === root) return '.';
    }
    return redact(value);
  };
  const safeCmd = redact(event.cmd || '');
  const safePath = redactPath(event.path);
  const experiencesDir = root && path.join(root, '.harness', 'experiences');
  if (experiencesDir && fs.existsSync(experiencesDir)) {
    for (const name of fs.readdirSync(experiencesDir).filter(name => name.endsWith('.json'))) {
      try {
        const entry = JSON.parse(fs.readFileSync(path.join(experiencesDir, name), 'utf8'));
        if (experience.load({ cwd, env }).some(entry => entry.fingerprint_id === f.fingerprint_id)) {
          const record = { ts, session, host: fp?.host || 'unknown', item: event.item || null, action: event.action || 'Bash', cmd: safeCmd || null, path: safePath, exitCode: event.exitCode ?? null, ...f, draft_id: null, delivered_exp_ids: event.delivered_exp_ids || [] };
          const state = stateDir(cwd, env);
          fs.appendFileSync(path.join(state, 'failures.jsonl'), `${JSON.stringify(record)}\n`, 'utf8');
          return { record, draftId: null, error_class: f.error_class, isNew: false };
        }
      } catch {}
    }
  }
  const draftsDir = root ? path.join(root, '.harness', 'drafts') : path.join(harnessHome(env), 'drafts');
  const draftPath = path.join(draftsDir, `${id}.json`);
  fs.mkdirSync(draftsDir, { recursive: true });
  if (root) {
    const exclude = spawnGitPath(root);
    const rule = '.harness/drafts/';
    const existing = fs.existsSync(exclude) ? fs.readFileSync(exclude, 'utf8').split(/\r?\n/) : [];
    if (!existing.includes(rule)) fs.appendFileSync(exclude, `${existing.length && existing.at(-1) ? '\n' : ''}${rule}\n`, 'utf8');
  }
  let draft;
  let isNew = !fs.existsSync(draftPath);
  if (isNew) {
    draft = { id, scope: proposed.scope, status: 'draft', address: proposed.address,
      text: `TODO: ${f.error_class} on ${f.action_class} — ${f.diagnostic}`, witness: '',
      witness_candidate: `${safeCmd.slice(0, 100)} exits 0`, source: `auto-draft:${f.fingerprint_id}`,
      error_class: f.error_class, skeleton: f.skeleton, action_class: f.action_class, fingerprint_id: f.fingerprint_id,
      occurrences: 1, first_seen: ts, last_seen: ts, samples: [] };
  } else {
    draft = JSON.parse(fs.readFileSync(draftPath, 'utf8'));
    draft.occurrences = (Number(draft.occurrences) || 1) + 1;
    draft.last_seen = ts;
  }
  const sample = { ts, session, exitCode: event.exitCode ?? null };
  if (event.cmd) sample.cmd = safeCmd;
  if (event.path) sample.path = safePath;
  draft.samples = [...(Array.isArray(draft.samples) ? draft.samples : []), sample].slice(-5);
  fs.writeFileSync(draftPath, `${JSON.stringify(draft, null, 2)}\n`, 'utf8');
  const record = { ts, session, host: fp?.host || 'unknown', item: event.item || null, action: event.action || 'Bash', cmd: safeCmd || null,
    path: safePath, exitCode: event.exitCode ?? null, ...f, draft_id: id, delivered_exp_ids: event.delivered_exp_ids || [] };
  const state = stateDir(cwd, env);
  fs.appendFileSync(path.join(state, 'failures.jsonl'), `${JSON.stringify(record)}\n`, 'utf8');
  return { record, draftId: id, error_class: f.error_class, isNew };
}

function spawnGitPath(root) {
  const { spawnSync } = require('node:child_process');
  const result = spawnSync('git', ['-C', root, 'rev-parse', '--git-path', 'info/exclude'], { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) throw new Error(`unable to locate git info/exclude: ${result.stderr || result.error}`);
  const target = result.stdout.trim();
  return path.isAbsolute(target) ? target : path.resolve(root, target);
}

module.exports = { redact, denoise, classifyError, actionClass, fingerprint, proposeAddress, captureFailure };

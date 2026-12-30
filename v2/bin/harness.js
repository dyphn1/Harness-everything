#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { sense, summary } = require('../lib/sense');
const { load, validate, match, render } = require('../lib/experience');
const experience = require('../lib/experience');
const { harnessHome, repoRoot, cliCommand, packageCommand } = require('../lib/paths');
const { record, observe, isTestCommand, recordItemAccept, treeHash } = require('../lib/witness');
const board = require('../lib/board');
const failure = require('../lib/failure');

const argv = process.argv.slice(2);
const cwd = process.cwd();
const env = process.env;

function usage() {
  process.stderr.write('usage: harness sense [--json] | doctor | exp list [--drafts] [--all] | exp approve <id> [--machine|--repo] [--witness "<s>"] [--text "<s>"] | exp reject <id> | exp stale <id> [--reason "<s>"] | verify [--item <id>] -- <cmd...> | board init|add|show|view|next|confirm|done|count ...\n');
}

function dieUsage() {
  usage();
  process.exit(2);
}

// Name what is missing and show this command only; the usage of all commands hides it.
function dieMissing(what, form) {
  process.stderr.write(`Harness: ${what} is missing. Usage: harness ${form}\n`);
  process.exit(2);
}

// The same for a word that is wrong or missing after `board` or `exp`.
function dieSub(verb, sub, known) {
  process.stderr.write(`Harness: ${sub ? `unknown ${verb} command "${sub}"` : `the ${verb} command is missing`}. Use one of: ${known}\n`);
  process.exit(2);
}

function noBoard() {
  process.stderr.write(`Harness: no board found (run \`${cliCommand(['board', 'init'])}\`)\n`);
  process.exit(1);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function readStdin() {
  return fs.readFileSync(0, 'utf8');
}

function argValue(name, args = argv) {
  const i = args.indexOf(name);
  if (i < 0 || i + 1 >= args.length) return null;
  return args[i + 1];
}

function readDraftsFrom(dir) {
  if (!dir || !fs.existsSync(dir)) return [];
  const names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort();
  const out = [];
  for (const name of names) {
    const file = path.join(dir, name);
    try {
      out.push({ entry: readJson(file), file });
    } catch (error) {
      process.stderr.write(`Harness: skipped ${file} (${error.message})\n`);
    }
  }
  return out;
}

function listDrafts() {
  const root = repoRoot(cwd);
  const dirs = [];
  if (root) dirs.push(path.join(root, '.harness', 'drafts'));
  dirs.push(path.join(harnessHome(env), 'drafts'));
  const seen = new Set();
  const out = [];
  for (const dir of dirs) {
    for (const { entry, file } of readDraftsFrom(dir)) {
      if (!entry || typeof entry.id !== 'string' || seen.has(entry.id)) continue;
      seen.add(entry.id);
      out.push({ ...entry, _file: file });
    }
  }
  out.sort((a, b) => (Number(b.occurrences) || 0) - (Number(a.occurrences) || 0)
    || String(b.last_seen || '').localeCompare(String(a.last_seen || ''))
    || String(a.id || '').localeCompare(String(b.id || '')));
  return out;
}

function isOlderThanDays(ts, days) {
  const t = Date.parse(ts);
  if (!Number.isFinite(t)) return false;
  return (Date.now() - t) > days * 24 * 60 * 60 * 1000;
}

function draftLine(entry) {
  const phase = Array.isArray(entry.address && entry.address.phase) ? entry.address.phase.join(',') : '';
  const text = String(entry.text || '').replace(/\s+/g, ' ').slice(0, 60);
  const occ = Number(entry.occurrences) || 0;
  const old = isOlderThanDays(entry.first_seen, 7) ? ' >7d' : '';
  // Keep legacy prefix (id scope status phase text) for existing consumers/tests.
  return `${entry.id}  ${entry.scope || 'repo'}  ${entry.status || 'draft'}  ${phase}  ${text}  occ=${occ}${old}${entry.error_class ? `  ${entry.error_class}` : ''}`;
}

function lineFor(entry) {
  const phase = Array.isArray(entry.address && entry.address.phase) ? entry.address.phase.join(',') : '';
  const text = String(entry.text || '').replace(/\s+/g, ' ').slice(0, 60);
  return `${entry.id}  ${entry.scope}  ${entry.status}  ${phase}  ${text}`;
}

function cmdSense() {
  const json = argv.includes('--json');
  const fp = sense({ cwd, env });
  if (json) {
    process.stdout.write(JSON.stringify(fp) + '\n');
    return;
  }
  const exps = load({ cwd, env });
  const matched = match(exps, { phase: 'session-start', fp }, { limit: 3 });
  // V2: a host without hooks has only this command to learn which tests cover the change.
  let out = summary(fp, matched, { found: require('../lib/affected').affected(cwd, fp) });
  const rendered = render(matched);
  if (rendered) out += '\n' + rendered;
  process.stdout.write(out + '\n');
}

function findDraft(id, root = repoRoot(cwd)) {
  const candidates = [];
  if (root) candidates.push(path.join(root, '.harness', 'drafts', `${id}.json`));
  candidates.push(path.join(harnessHome(env), 'drafts', `${id}.json`));
  for (const file of candidates) {
    if (fs.existsSync(file)) return { file, entry: readJson(file) };
  }
  return null;
}

function cmdExp() {
  const sub = argv[1];
  if (sub === 'list') {
    const drafts = argv.includes('--drafts');
    const all = argv.includes('--all');
    const unknown = argv.slice(2).find((arg) => !['--drafts', '--all'].includes(arg));
    if (unknown) {
      process.stderr.write(`Harness: unknown option ${unknown}. Usage: harness exp list [--drafts] [--all]\n`);
      process.exit(2);
    }
    if (drafts) {
      const entries = listDrafts();
      let warned = false;
      for (const entry of entries) {
        if (!warned && isOlderThanDays(entry.first_seen, 7)) {
          process.stderr.write('Harness: warning: draft(s) older than 7 days exist\n');
          warned = true;
        }
        process.stdout.write(draftLine(entry) + '\n');
      }
      return;
    }
    if (all) {
      const entries = load({ cwd, env, includeStale: true });
      const overlay = experience.readStaleOverlay ? experience.readStaleOverlay(cwd, env) : {};
      const seen = new Set();
      for (const entry of entries) {
        seen.add(entry.id);
        const reason = entry.status === 'stale'
          ? (entry.stale_reason || (overlay[entry.id] && overlay[entry.id].reason) || 'stale')
          : (overlay[entry.id] && overlay[entry.id].reason);
        const suffix = reason ? `  reason=${String(reason).replace(/\s+/g, ' ')}` : '';
        process.stdout.write(lineFor(entry) + suffix + '\n');
      }
      for (const [id, ov] of Object.entries(overlay || {})) {
        if (seen.has(id)) continue;
        const reason = ov && ov.reason ? ov.reason : 'stale';
        process.stdout.write(`${id}  ?  stale  runtime  reason=${String(reason).replace(/\s+/g, ' ')}\n`);
      }
      return;
    }
    const entries = load({ cwd, env });
    for (const entry of entries) process.stdout.write(lineFor(entry) + '\n');
    if (!entries.length) process.stderr.write(`Harness: no active lessons yet. Drafts that wait for approval: \`${packageCommand('exp list --drafts')}\`.\n`);
    return;
  }
  if (sub === 'approve') {
    const id = argv[2];
    const machine = argv.includes('--machine');
    const repo = argv.includes('--repo');
    const witnessArg = argValue('--witness');
    const textArg = argValue('--text');
    if (!id || id.startsWith('-')) dieMissing('the id of the draft', 'exp approve <id> [--machine|--repo] [--witness "<text>"] [--text "<text>"]');
    if (machine && repo) {
      process.stderr.write('Harness: cannot combine --machine and --repo\n');
      process.exit(1);
    }
    const root = repoRoot(cwd);
    let found;
    try {
      found = findDraft(id, root);
    } catch (error) {
      process.stderr.write(`Harness: cannot read draft ${id} (${error.message})\n`);
      process.exit(1);
    }
    if (!found) {
      process.stderr.write(`Harness: cannot read draft ${id} (not found)\n`);
      process.exit(1);
    }
    const { file: draftFile, entry } = found;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      process.stderr.write('Harness: entry must be an object\n');
      process.exit(1);
    }
    const scope = machine ? 'machine' : repo ? 'repo' : (entry.scope || 'repo');
    if (scope === 'repo' && !root) {
      process.stderr.write('Harness: not in a git repository\n');
      process.exit(1);
    }
    if (textArg !== null) entry.text = textArg;
    if (witnessArg !== null) entry.witness = witnessArg;
    entry.status = 'active';
    entry.scope = scope;
    const errors = validate(entry);
    const nameOk = entry.id === id;
    const text = typeof entry.text === 'string' ? entry.text.trim() : '';
    const witness = typeof entry.witness === 'string' ? entry.witness.trim() : '';
    if (!witness) errors.push('active entry requires non-empty witness');
    if (!text || text.startsWith('TODO:')) errors.push('active entry requires non-placeholder text');
    const uniqErrors = [...new Set(errors)];
    if (uniqErrors.length || !nameOk) {
      for (const err of uniqErrors) process.stderr.write(`Harness: ${err}\n`);
      if (!nameOk) process.stderr.write(`Harness: draft id must match filename\n`);
      process.exit(1);
    }
    // Strip draft-only transient fields; keep error_class/fingerprint_id (Slice 3 §10).
    delete entry.occurrences;
    delete entry.first_seen;
    delete entry.last_seen;
    delete entry.samples;
    delete entry.witness_candidate;
    const targetDir = scope === 'machine'
      ? path.join(harnessHome(env), 'experiences')
      : path.join(root, '.harness', 'experiences');
    fs.mkdirSync(targetDir, { recursive: true });
    fs.writeFileSync(path.join(targetDir, `${id}.json`), JSON.stringify(entry, null, 2) + '\n');
    fs.rmSync(draftFile);
    process.stdout.write(`approved ${id} -> ${scope}\n`);
    return;
  }
  if (sub === 'reject') {
    const id = argv[2];
    if (!id || id.startsWith('-')) dieMissing('the id of the draft', 'exp reject <id>');
    const found = findDraft(id, repoRoot(cwd));
    if (!found) {
      process.stderr.write(`Harness: cannot reject ${id} (not found)\n`);
      process.exit(1);
    }
    try {
      fs.rmSync(found.file);
    } catch (error) {
      process.stderr.write(`Harness: cannot reject ${id} (${error.message})\n`);
      process.exit(1);
    }
    process.stdout.write(`rejected ${id}\n`);
    return;
  }
  if (sub === 'stale') {
    const id = argv[2];
    const reason = argValue('--reason') || undefined;
    if (!id || id.startsWith('-')) dieMissing('the id of the lesson', 'exp stale <id> [--reason "<text>"]');
    const entry = experience.markStaleOnDisk(cwd, id, reason, { env });
    if (!entry) {
      process.stderr.write(`Harness: cannot stale ${id} (not found)\n`);
      process.exit(1);
    }
    process.stdout.write(`staled ${id}\n`);
    return;
  }
  dieSub('exp', sub, 'list, approve, reject, stale');
}

function cmdBoard() {
  const sub = argv[1];
  if (sub === 'init') {
    const force = argv.includes('--force');
    const overview = argValue('--overview') || '';
    const dir = env.HARNESS_BOARD ? path.resolve(env.HARNESS_BOARD) : board.boardHome(cwd, env);
    if (!dir) {
      process.stderr.write('Harness: not in a git repository\n');
      process.exit(1);
    }
    if (fs.existsSync(dir) && !force) {
      process.stderr.write(`Harness: board already exists at ${dir} (use --force to overwrite)\n`);
      process.exit(1);
    }
    try {
      const out = board.init(cwd, { overview, force, env });
      process.stdout.write(out + '\n');
      process.stderr.write(`Harness: board created. Next: add a card with \`${cliCommand(['board', 'add', '<id>', '--json', '<file>'])}\`; see \`${packageCommand('board --help')}\`.\n`);
    } catch (error) {
      process.stderr.write(`Harness: ${error.message}\n`);
      process.exit(1);
    }
    return;
  }

  if (sub === 'add') {
    const id = argv[2];
    const jsonArg = argValue('--json');
    if (!id || id.startsWith('-')) dieMissing('the id of the card', 'board add <id> --json <file|->');
    if (!jsonArg) dieMissing('--json', 'board add <id> --json <file|->');
    const boardDir = board.findBoard(cwd, env);
    if (!boardDir) {
      noBoard();
    }
    let card;
    try {
      const raw = jsonArg === '-' ? readStdin() : fs.readFileSync(path.resolve(cwd, jsonArg), 'utf8');
      card = JSON.parse(raw);
    } catch (error) {
      process.stderr.write(`Harness: cannot read card JSON (${error.message})\n`);
      process.exit(1);
    }
    if (card && typeof card === 'object' && card.id === undefined) card = { id, ...card };
    if (!card || typeof card !== 'object' || Array.isArray(card) || card.id !== id) {
      process.stderr.write(`Harness: card id must match ${id}\n`);
      process.exit(1);
    }
    try {
      board.addCard(boardDir, card);
      process.stdout.write(`added ${id}
Work on it here: ${cliCommand(['board', 'view', id])}   (an agent that starts with HARNESS_ITEM=${id} gets it at once)
Hand it out: ${cliCommand(['board', 'view', id])} > task.md, then ${packageCommand('dispatch --help')}\n`);
      if (card.accept && !board.runnable(card.accept, cwd)) process.stderr.write(`Harness: "${card.accept.trim().split(/\s+/)[0]}" in accept is no command here, and then the card never closes. For something that a person confirms, use check instead of accept.\n`);
      for (const { id: other, paths } of board.overlaps(boardDir, card)) process.stderr.write(`Harness: ${id} and ${other} may change the same files (${paths.join(', ')}). Split the paths, or let one wait for the other with depends_on.\n`);
    } catch (error) {
      process.stderr.write(`Harness: ${error.message}\n`);
      process.exit(1);
    }
    return;
  }

  if (sub === 'show') {
    const boardDir = board.findBoard(cwd, env);
    if (!boardDir) {
      noBoard();
    }
    if (argv.includes('--json')) {
      const cards = board.listCards(boardDir).map((card) => {
        const derived = board.deriveStatus(boardDir, card.id, cwd);
        return { ...card, derived_status: derived.status, last_accept: derived.lastAccept, tree_hash: derived.treeHash };
      });
      process.stdout.write(JSON.stringify({ board: boardDir, cards }, null, 2) + '\n');
      return;
    }
    process.stdout.write(board.show(boardDir, { cwd }) + '\n');
    return;
  }

  if (sub === 'view') {
    const id = argv[2];
    if (!id || id.startsWith('-')) dieMissing('the id of the card', 'board view <id>');
    const boardDir = board.findBoard(cwd, env);
    if (!boardDir) {
      noBoard();
    }
    const out = board.view(boardDir, id, { cwd });
    if (out === null) {
      process.stderr.write(`Harness: unknown item ${id}\n`);
      process.exit(1);
    }
    process.stdout.write(out + '\n');
    return;
  }

  if (sub === 'done') {
    const id = argv[2];
    if (!id || id.startsWith('-')) dieMissing('the id of the card', 'board done <id>');
    const boardDir = board.findBoard(cwd, env);
    if (!boardDir) {
      noBoard();
    }
    const card = board.loadCard(boardDir, id);
    if (!card) {
      process.stderr.write(`Harness: unknown item ${id}\n`);
      process.exit(1);
    }
    const derived = board.deriveStatus(boardDir, id, cwd);
    process.stdout.write(`${id}: ${derived.status}\n`);
    process.exit(['done', 'confirmed'].includes(derived.status) ? 0 : 1);
  }

  if (sub === 'confirm' || sub === 'count' || sub === 'next') {
    const boardDir = board.findBoard(cwd, env);
    if (!boardDir) {
      noBoard();
    }
    if (sub === 'next') {
      const current = board.resolveItem(boardDir, cwd, env);
      const ready = board.readyCards(boardDir, cwd);
      const { line } = board.nextStep(boardDir, current, { cwd, env });
      if (argv.includes('--json')) process.stdout.write(JSON.stringify({ current, next: line, ready: ready.map((c) => ({ id: c.id, title: c.title, owner: c.owner, write_set: c.write_set, overlaps: board.overlaps(boardDir, c).map(({ id }) => id), skill: c.skill || null })) }, null, 2) + '\n');
      else process.stdout.write(`${line}\n${ready.map((c) => {
        const shared = board.overlaps(boardDir, c).map(({ id }) => id);
        return `- ${c.id}: ${c.title}${c.skill ? ` (${c.skill.id})` : ''}\n  owner ${c.owner}; files ${c.write_set.join(', ')}${shared.length ? `; may change the same files as ${shared.join(', ')}` : ''}\n`;
      }).join('')}`);
      return;
    }
    if (sub === 'count') {
      const rows = board.countCompleted(boardDir);
      process.stdout.write(argv.includes('--json') ? JSON.stringify(rows, null, 2) + '\n'
        : `| month | passed a command | confirmed |\n|---|---|---|\n${rows.map((r) => `| ${r.month} | ${r.command} | ${r.confirmed} |\n`).join('')}`);
      return;
    }
    const id = argv[2];
    if (!id || id.startsWith('-')) dieMissing('the id of the card', 'board confirm <id> --what "<text>" --evidence "<text>" --by "<name>"');
    try {
      board.confirm(boardDir, id, { what: argValue('--what'), evidence: argValue('--evidence'), by: argValue('--by'), session: env.HARNESS_SESSION_ID || 'cli' });
    } catch (error) {
      process.stderr.write(`Harness: ${error.message}\n`);
      process.exit(1);
    }
    process.stdout.write(`${id}: confirmed\n${board.nextStep(boardDir, id, { cwd, env }).line}\n`);
    return;
  }

  dieSub('board', sub, 'init, add, show, view, next, confirm, done, count');
}

function cmdVerify() {
  const sep = argv.indexOf('--'); // what follows `--` belongs to the wrapped command
  const own = sep < 0 ? argv : argv.slice(0, sep);
  const itemId = argValue('--item', own);
  if (own.includes('--item') && (!itemId || itemId.startsWith('-'))) dieMissing('the id of the card', 'verify --item <id>');
  if (itemId) {
    const boardDir = board.findBoard(cwd, env);
    if (!boardDir) {
      noBoard();
    }
    const card = board.loadCard(boardDir, itemId);
    if (!card) {
      process.stderr.write(`Harness: unknown item ${itemId}\n`);
      process.exit(1);
    }
    if (card.check !== undefined) {
      process.stderr.write(`Harness: item ${itemId} has no accept command; use ${cliCommand(['board', 'confirm', itemId])}\n`);
      process.exit(1);
    }
    const started = Date.now();
    const result = spawnSync(card.accept, { shell: true, stdio: 'inherit', cwd, env });
    const exitCode = typeof result.status === 'number' ? result.status : 1;
    const durationMs = Date.now() - started;
    const currentHash = treeHash(cwd);
    const outOfScope = board.writeSetDiff(cwd, card);
    const session = env.HARNESS_SESSION_ID || 'cli';
    recordItemAccept(boardDir, itemId, { session, cmd: card.accept, exitCode, treeHash: currentHash, durationMs, outOfScope });
    const fp = sense({ cwd, env });
    record(cwd, { session, kind: 'run', cmd: card.accept, exitCode, treeHash: currentHash });
    observe(cwd, { session, host: fp.host, fp, item: itemId, witness_pass: exitCode === 0, final_tree_hash: currentHash });
    process.stderr.write(`harness: item ${itemId} witness (${exitCode === 0 ? 'pass' : 'fail'})\n${board.nextStep(boardDir, itemId, { cwd, env }).line}\n`);
    process.exit(exitCode);
  }

  if (sep < 0 || sep + 1 >= argv.length) dieUsage();
  const args = argv.slice(sep + 1);
  const cmd = args.join(' ');
  // One argument = a shell string; several = argv kept intact. On Windows only a bare command name
  // (npm, npx: .cmd shims need PATHEXT) goes through cmd.exe; a path or .exe keeps its argv quoting.
  const needsShell = process.platform === 'win32' && !/[\\/]/.test(args[0]) && !/\.(exe|com)$/i.test(args[0]);
  // shortcut: piped then written to terminal (no live streaming) so we can capture output for failure drafts.
  const result = args.length === 1
    ? spawnSync(args[0], { shell: true, stdio: ['inherit', 'pipe', 'pipe'], env, encoding: 'utf8' })
    : spawnSync(args[0], args.slice(1), { shell: needsShell, stdio: ['inherit', 'pipe', 'pipe'], env, encoding: 'utf8' });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  const exitCode = typeof result.status === 'number' ? result.status : 1;
  const session = env.HARNESS_SESSION_ID || 'cli';
  const fp = sense({ cwd, env });
  record(cwd, { session, kind: 'run', cmd, exitCode });
  const witnessPass = exitCode === 0 && isTestCommand(cmd, fp);
  observe(cwd, { session, host: fp.host, fp, witness_pass: witnessPass });
  if (exitCode !== 0) {
    const error = [result.stdout || '', result.stderr || ''].filter(Boolean).join('\n').slice(-4096);
    try {
      failure.captureFailure(cwd, { session, action: 'Bash', cmd, exitCode, error, ts: new Date().toISOString() }, { env, fp });
    } catch (_) {
      // shortcut: capture is best-effort; verify still reports the original exit code.
    }
  }
  process.stderr.write(exitCode === 0 && !witnessPass
    ? 'harness: command passed, but Harness does not recognize it as a test command, so it does not count as verification\n'
    : `harness: witness recorded (${witnessPass ? 'pass' : 'fail'})\n`);
  process.exit(exitCode);
}

// I2 / H1: every mechanism probe, passing or not. Exit 1 when one fails.
function cmdDoctor() {
  const { probes, nameProbes, codexRuntimeProbe, deliveryProbe } = require('../lib/probes');
  const home = env.HOME || env.USERPROFILE || undefined;
  const results = [...probes({ home }), ...nameProbes({ home, env }), codexRuntimeProbe({ home, env }), deliveryProbe({ home, env })];
  for (const r of results) process.stdout.write(`${r.ok ? 'ok  ' : 'WARN'} ${r.id}${r.ok ? '' : `: ${r.message}`}\n`);
  const overlay = experience.readStaleOverlay(cwd, env);
  const switchedOff = new Map(Object.entries(overlay).map(([id, state]) => [id, { reason: state.reason || 'stale', evidence: state.evidence || '' }]));
  for (const entry of experience.load({ cwd, env, includeStale: true }).filter(entry => entry.status === 'stale')) {
    if (!switchedOff.has(entry.id)) switchedOff.set(entry.id, { reason: entry.stale_reason || 'stale', evidence: '' });
  }
  for (const [id, state] of switchedOff) process.stdout.write(`off  experience ${id}: ${state.reason}${state.evidence ? ` (${state.evidence})` : ''}\n`);
  const warnings = results.filter(r => !r.ok).length;
  // Each check looks for one known problem, so a machine without Harness passes them all.
  process.stdout.write(`\n${warnings ? `${warnings} of ${results.length} checks found a problem.` : `None of the ${results.length} known problems found.`} This does not show whether Harness is installed: run \`${packageCommand('verify-install')}\` in the project, or with --global.\n`);
  process.exit(results.every(r => r.ok) ? 0 : 1);
}

function main() {
  const verb = argv[0];
  if (verb === 'doctor') return cmdDoctor();
  if (verb === 'sense') return cmdSense();
  if (verb === 'exp') return cmdExp();
  if (verb === 'verify') return cmdVerify();
  if (verb === 'board') return cmdBoard();
  dieUsage();
}

if (argv[0] === 'board') {
  const boardDir = board.findBoard(cwd, env);
  for (const { file, message } of boardDir ? board.readCards(boardDir).broken : []) process.stderr.write(`Harness: this card cannot be read and is left out, repair or delete it: ${file} (${message})\n`);
}
try { main(); } catch (error) {
  process.stderr.write(`Harness: ${error.message}\n`);
  process.exit(1);
}

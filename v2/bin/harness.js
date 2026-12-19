#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { sense, summary } = require('../lib/sense');
const { load, validate, match, render } = require('../lib/experience');
const { harnessHome, repoRoot } = require('../lib/paths');
const { record, observe, isTestCommand, recordItemAccept, treeHash } = require('../lib/witness');
const board = require('../lib/board');

const argv = process.argv.slice(2);
const cwd = process.cwd();
const env = process.env;

function usage() {
  process.stderr.write('usage: harness sense [--json] | exp list [--drafts] | exp approve <id> [--machine] | exp reject <id> | verify [--item <id>] -- <cmd...> | board init|add|show|view|done ...\n');
}

function dieUsage() {
  usage();
  process.exit(2);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function readStdin() {
  return fs.readFileSync(0, 'utf8');
}

function argValue(name) {
  const i = argv.indexOf(name);
  if (i < 0 || i + 1 >= argv.length) return null;
  return argv[i + 1];
}

function listDrafts() {
  const root = repoRoot(cwd);
  if (!root) return [];
  const dir = path.join(root, '.harness', 'drafts');
  if (!fs.existsSync(dir)) return [];
  const names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort();
  const out = [];
  for (const name of names) {
    try {
      const entry = readJson(path.join(dir, name));
      out.push(entry);
    } catch (error) {
      process.stderr.write(`Harness: skipped ${path.join(dir, name)} (${error.message})\n`);
    }
  }
  return out;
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
  let out = summary(fp, matched);
  const rendered = render(matched);
  if (rendered) out += '\n' + rendered;
  process.stdout.write(out + '\n');
}

function cmdExp() {
  const sub = argv[1];
  if (sub === 'list') {
    const drafts = argv.includes('--drafts');
    const entries = drafts ? listDrafts() : load({ cwd, env });
    for (const entry of entries) process.stdout.write(lineFor(entry) + '\n');
    return;
  }
  if (sub === 'approve') {
    const id = argv[2];
    const machine = argv.includes('--machine');
    if (!id || id.startsWith('-')) dieUsage();
    const root = repoRoot(cwd);
    if (!root) {
      process.stderr.write('Harness: not in a git repository\n');
      process.exit(1);
    }
    const draftFile = path.join(root, '.harness', 'drafts', `${id}.json`);
    let entry;
    try {
      entry = readJson(draftFile);
    } catch (error) {
      process.stderr.write(`Harness: cannot read draft ${id} (${error.message})\n`);
      process.exit(1);
    }
    const errors = validate(entry);
    const nameOk = entry && entry.id === id;
    if (errors.length || !nameOk) {
      for (const err of errors) process.stderr.write(`Harness: ${err}\n`);
      if (!nameOk) process.stderr.write(`Harness: draft id must match filename\n`);
      process.exit(1);
    }
    entry.status = 'active';
    entry.scope = machine ? 'machine' : 'repo';
    const targetDir = machine
      ? path.join(harnessHome(env), 'experiences')
      : path.join(root, '.harness', 'experiences');
    fs.mkdirSync(targetDir, { recursive: true });
    fs.writeFileSync(path.join(targetDir, `${id}.json`), JSON.stringify(entry, null, 2) + '\n');
    fs.rmSync(draftFile);
    process.stdout.write(`approved ${id} -> ${machine ? 'machine' : 'repo'}\n`);
    return;
  }
  if (sub === 'reject') {
    const id = argv[2];
    if (!id || id.startsWith('-')) dieUsage();
    const root = repoRoot(cwd);
    if (!root) {
      process.stderr.write('Harness: not in a git repository\n');
      process.exit(1);
    }
    const draftFile = path.join(root, '.harness', 'drafts', `${id}.json`);
    try {
      fs.rmSync(draftFile);
    } catch (error) {
      process.stderr.write(`Harness: cannot reject ${id} (${error.message})\n`);
      process.exit(1);
    }
    process.stdout.write(`rejected ${id}\n`);
    return;
  }
  dieUsage();
}

function cmdBoard() {
  const sub = argv[1];
  if (sub === 'init') {
    const force = argv.includes('--force');
    const overview = argValue('--overview') || '';
    const root = repoRoot(cwd);
    if (!root) {
      process.stderr.write('Harness: not in a git repository\n');
      process.exit(1);
    }
    const dir = path.join(root, '.harness', 'board');
    if (fs.existsSync(dir) && !force) {
      process.stderr.write(`Harness: board already exists at ${dir} (use --force to overwrite)\n`);
      process.exit(1);
    }
    try {
      const out = board.init(cwd, { overview, force });
      process.stdout.write(out + '\n');
    } catch (error) {
      process.stderr.write(`Harness: ${error.message}\n`);
      process.exit(1);
    }
    return;
  }

  if (sub === 'add') {
    const id = argv[2];
    const jsonArg = argValue('--json');
    if (!id || id.startsWith('-') || !jsonArg) dieUsage();
    const boardDir = board.findBoard(cwd, env);
    if (!boardDir) {
      process.stderr.write('Harness: no board found (run `harness board init`)\n');
      process.exit(1);
    }
    let card;
    try {
      const raw = jsonArg === '-' ? readStdin() : fs.readFileSync(path.resolve(cwd, jsonArg), 'utf8');
      card = JSON.parse(raw);
    } catch (error) {
      process.stderr.write(`Harness: cannot read card JSON (${error.message})\n`);
      process.exit(1);
    }
    if (!card || typeof card !== 'object' || Array.isArray(card) || card.id !== id) {
      process.stderr.write(`Harness: card id must match ${id}\n`);
      process.exit(1);
    }
    try {
      board.addCard(boardDir, card);
      process.stdout.write(`added ${id}\n`);
    } catch (error) {
      process.stderr.write(`Harness: ${error.message}\n`);
      process.exit(1);
    }
    return;
  }

  if (sub === 'show') {
    const boardDir = board.findBoard(cwd, env);
    if (!boardDir) {
      process.stderr.write('Harness: no board found\n');
      process.exit(1);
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
    if (!id || id.startsWith('-')) dieUsage();
    const boardDir = board.findBoard(cwd, env);
    if (!boardDir) {
      process.stderr.write('Harness: no board found\n');
      process.exit(1);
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
    if (!id || id.startsWith('-')) dieUsage();
    const boardDir = board.findBoard(cwd, env);
    if (!boardDir) {
      process.stderr.write('Harness: no board found\n');
      process.exit(1);
    }
    const card = board.loadCard(boardDir, id);
    if (!card) {
      process.stderr.write(`Harness: unknown item ${id}\n`);
      process.exit(1);
    }
    const derived = board.deriveStatus(boardDir, id, cwd);
    process.stdout.write(`${id}: ${derived.status}\n`);
    process.exit(derived.status === 'done' ? 0 : 1);
  }

  dieUsage();
}

function cmdVerify() {
  const itemId = argValue('--item');
  if (itemId) {
    const boardDir = board.findBoard(cwd, env);
    if (!boardDir) {
      process.stderr.write('Harness: no board found\n');
      process.exit(1);
    }
    const card = board.loadCard(boardDir, itemId);
    if (!card) {
      process.stderr.write(`Harness: unknown item ${itemId}\n`);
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
    process.stderr.write(`harness: item ${itemId} witness (${exitCode === 0 ? 'pass' : 'fail'})\n`);
    process.exit(exitCode);
  }

  const sep = argv.indexOf('--');
  if (sep < 0 || sep + 1 >= argv.length) dieUsage();
  const args = argv.slice(sep + 1);
  const cmd = args.join(' ');
  // One argument = a shell string; several = argv kept intact. On Windows only a bare command name
  // (npm, npx: .cmd shims need PATHEXT) goes through cmd.exe; a path or .exe keeps its argv quoting.
  const needsShell = process.platform === 'win32' && !/[\\/]/.test(args[0]) && !/\.(exe|com)$/i.test(args[0]);
  const result = args.length === 1
    ? spawnSync(args[0], { shell: true, stdio: 'inherit', env })
    : spawnSync(args[0], args.slice(1), { shell: needsShell, stdio: 'inherit', env });
  const exitCode = typeof result.status === 'number' ? result.status : 1;
  const session = env.HARNESS_SESSION_ID || 'cli';
  const fp = sense({ cwd, env });
  record(cwd, { session, kind: 'run', cmd, exitCode });
  const witnessPass = exitCode === 0 && isTestCommand(cmd, fp);
  observe(cwd, { session, host: fp.host, fp, witness_pass: witnessPass });
  process.stderr.write(`harness: witness recorded (${witnessPass ? 'pass' : 'fail'})\n`);
  process.exit(exitCode);
}

function main() {
  const verb = argv[0];
  if (verb === 'sense') return cmdSense();
  if (verb === 'exp') return cmdExp();
  if (verb === 'verify') return cmdVerify();
  if (verb === 'board') return cmdBoard();
  dieUsage();
}

main();

#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { sense, summary } = require('../lib/sense');
const { load, validate, match, render } = require('../lib/experience');
const { harnessHome, repoRoot } = require('../lib/paths');
const { record, observe, isTestCommand } = require('../lib/witness');

const argv = process.argv.slice(2);
const cwd = process.cwd();
const env = process.env;

function usage() {
  process.stderr.write('usage: harness sense [--json] | exp list [--drafts] | exp approve <id> [--machine] | exp reject <id> | verify -- <cmd...>\n');
}

function dieUsage() {
  usage();
  process.exit(2);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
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

function cmdVerify() {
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
  dieUsage();
}

main();

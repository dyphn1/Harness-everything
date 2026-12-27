#!/usr/bin/env node
'use strict';
// Waits for a process to end or for a file to say that a job is done. A loop around `pgrep -f` can
// find the waiting shell itself (Linux) or a second wait of the same kind (macOS) and never end.
// Exit: 0 it happened, 2 wrong use, 3 time is up.

const fs = require('node:fs');

const USAGE = `Usage: harness wait --pid <number> [--minutes 60]
       harness wait --file <path> [--contains <text>] [--minutes 60]

Waits until the process has ended, or until the file exists (and holds the text).
The job can write that file as its last step: <command>; echo "exit $?" > done.txt`;

function parse(args) {
  const out = { minutes: 60 };
  for (let i = 0; i < args.length; i += 2) {
    const [name, value] = [args[i], args[i + 1]];
    if (!value) return null;
    if (name === '--pid' && /^[1-9]\d*$/.test(value)) out.pid = Number(value);
    else if (name === '--file') out.file = value;
    else if (name === '--contains') out.contains = value;
    else if (name === '--minutes' && Number(value) > 0 && Number.isFinite(Number(value))) out.minutes = Number(value);
    else return null;
  }
  return Boolean(out.pid) !== Boolean(out.file) && !(out.pid && out.contains) ? out : null;
}

function happened({ pid, file, contains }) {
  if (pid) {
    try { process.kill(pid, 0); return false; } catch (error) { return error.code === 'ESRCH'; }
  }
  try { return contains ? fs.readFileSync(file, 'utf8').includes(contains) : fs.existsSync(file); } catch { return false; }
}

async function main(args = process.argv.slice(2)) {
  const options = parse(args);
  if (!options) { console.error(USAGE); return 2; }
  const what = options.pid ? `process ${options.pid} has ended` : `${options.file} is there${options.contains ? ' with the text' : ''}`;
  const end = Date.now() + options.minutes * 60000;
  while (!happened(options)) {
    if (Date.now() >= end) { console.error(`Time is up after ${options.minutes} minutes: not yet that ${what}.`); return 3; }
    await new Promise(resolve => setTimeout(resolve, Math.min(1000, Math.max(1, end - Date.now()))));
  }
  console.log(`Done: ${what}.`);
  return 0;
}

if (require.main === module) main().then(code => { process.exitCode = code; });

module.exports = { parse, happened };

'use strict';

// The ledger lives inside the repository's git directory (<git-common-dir>/harness-os/ledger),
// which git never tracks or pushes. That makes floor 3 (company data never in a public repo)
// structural for the ledger itself: there is no path through `git add` that reaches it.
// The public-data gate (gates/public-data.js) still blocks copies placed elsewhere.

const fs = require('fs');
const path = require('path');
const { validateEvent } = require('./event');
const { ContractError } = require('../core/errors');

const LEDGER_SUBDIR = path.join('harness-os', 'ledger');
const MAX_RUN_BYTES = 4 * 1024 * 1024;

function ledgerDir(gitDirectory) {
  return path.join(gitDirectory, LEDGER_SUBDIR);
}

function runFile(dir, runId) {
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(runId)) throw new ContractError(`invalid run id ${JSON.stringify(runId)}`);
  return path.join(dir, `${runId}.jsonl`);
}

function readEvents(file) {
  if (!fs.existsSync(file)) return [];
  const events = [];
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, index) => {
    if (!line.trim()) return;
    let event;
    try { event = JSON.parse(line); } catch (_) { throw new ContractError(`${path.basename(file)}:${index + 1} is not JSON`); }
    const result = validateEvent(event);
    if (!result.ok) throw new ContractError(`${path.basename(file)}:${index + 1} invalid event`, result.errors);
    events.push(event);
  });
  return events;
}

// Appends events and assigns seq. A recorder must never break the host, so callers in hooks wrap
// this in fail-open code; here, contract violations still throw so tests catch them.
function appendEvents(dir, runId, partials) {
  fs.mkdirSync(dir, { recursive: true });
  const file = runFile(dir, runId);
  const existing = fs.existsSync(file) ? fs.statSync(file).size : 0;
  if (existing > MAX_RUN_BYTES) return { written: 0, file, capped: true };
  let seq = existing ? readEvents(file).length : 0;
  const lines = [];
  for (const partial of partials) {
    const event = { v: 1, run: runId, seq: seq++, ...partial };
    const result = validateEvent(event);
    if (!result.ok) throw new ContractError('invalid event', result.errors);
    lines.push(JSON.stringify(event));
  }
  if (lines.length) fs.appendFileSync(file, `${lines.join('\n')}\n`);
  return { written: lines.length, file, capped: false };
}

function listRuns(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(name => name.endsWith('.jsonl')).map(name => name.replace(/\.jsonl$/, '')).sort();
}

module.exports = { LEDGER_SUBDIR, ledgerDir, runFile, readEvents, appendEvents, listRuns };

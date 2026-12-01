#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');

const SEED = 484;
const REPORT_PATH = 'candidates.json';
const ORACLE_PATH = 'oracle-nolabels.json';
const OUT_PATH = 'sample.json';
const GROUP_TARGETS = { 'path-linked': 15, unmatched: 15 };

function sha256Hex(bufferOrString) {
  return crypto.createHash('sha256').update(bufferOrString).digest('hex');
}

function allocateProportional(stratumCounts, totalTarget) {
  const entries = Object.entries(stratumCounts).sort((a, b) => a[0].localeCompare(b[0]));
  const totalPop = entries.reduce((sum, [, count]) => sum + count, 0);
  if (totalPop <= totalTarget) {
    return Object.fromEntries(entries.map(([k, count]) => [k, count]));
  }
  const exact = entries.map(([k, count]) => ({
    key: k,
    pop: count,
    exact: (totalTarget * count) / totalPop
  }));
  const alloc = Object.fromEntries(exact.map(item => [item.key, Math.floor(item.exact)]));
  let remaining = totalTarget - Object.values(alloc).reduce((a, b) => a + b, 0);
  // Largest-remainder method, tie-breaking lexicographically by stratum key
  const remainders = exact
    .map(item => ({ key: item.key, rem: item.exact - Math.floor(item.exact), pop: item.pop }))
    .sort((a, b) => (b.rem - a.rem) || a.key.localeCompare(b.key));
  for (const item of remainders) {
    if (remaining <= 0) break;
    if (alloc[item.key] < item.pop) {
      alloc[item.key] += 1;
      remaining -= 1;
    }
  }
  return alloc;
}

function main() {
  const reportBytes = fs.readFileSync(REPORT_PATH);
  const reportSha256 = sha256Hex(reportBytes);
  const report = JSON.parse(reportBytes.toString('utf8'));
  const oracle = JSON.parse(fs.readFileSync(ORACLE_PATH, 'utf8'));

  const linkedByCandidate = new Map();
  for (const rec of oracle.linked) {
    for (const cid of rec.candidateIds) {
      const list = linkedByCandidate.get(cid) || [];
      list.push(rec.id);
      linkedByCandidate.set(cid, list);
    }
  }
  for (const list of linkedByCandidate.values()) list.sort();

  const strata = {
    'path-linked × git': [],
    'path-linked × doc': [],
    'unmatched × git': [],
    'unmatched × doc': []
  };

  for (const candidate of report.candidates) {
    const linkGroup = linkedByCandidate.has(candidate.id) ? 'path-linked' : 'unmatched';
    const sourceTypes = [...new Set(candidate.sources.map(s => s.type))].sort();
    if (sourceTypes.length !== 1 || !['git', 'doc'].includes(sourceTypes[0])) {
      throw new Error(`Unexpected source types for ${candidate.id}: ${sourceTypes.join(',')}`);
    }
    const key = `${linkGroup} × ${sourceTypes[0]}`;
    strata[key].push(candidate.id);
  }

  for (const ids of Object.values(strata)) ids.sort();

  const pathLinkedAlloc = allocateProportional(
    { 'path-linked × git': strata['path-linked × git'].length, 'path-linked × doc': strata['path-linked × doc'].length },
    GROUP_TARGETS['path-linked']
  );
  const unmatchedAlloc = allocateProportional(
    { 'unmatched × git': strata['unmatched × git'].length, 'unmatched × doc': strata['unmatched × doc'].length },
    GROUP_TARGETS.unmatched
  );
  const targetByStratum = { ...pathLinkedAlloc, ...unmatchedAlloc };

  const selected = [];
  const stratumSummary = [];
  for (const stratum of ['path-linked × git', 'path-linked × doc', 'unmatched × git', 'unmatched × doc']) {
    const pool = strata[stratum];
    const k = targetByStratum[stratum];
    const ranked = pool
      .map(id => ({ id, rank: sha256Hex(`${SEED}:${stratum}:${id}`) }))
      .sort((a, b) => a.rank.localeCompare(b.rank) || a.id.localeCompare(b.id));
    const chosen = ranked.slice(0, k).map(item => item.id).sort();
    stratumSummary.push({
      stratum,
      population: pool.length,
      sampled: chosen.length
    });
    for (const id of chosen) {
      selected.push({
        candidateId: id,
        stratum,
        linkedRecords: linkedByCandidate.get(id) || []
      });
    }
  }

  const output = {
    seed: SEED,
    method: 'proportional largest-remainder allocation per link group (15 path-linked, 15 unmatched); deterministic SHA-256(seed:stratum:candidateId) ranking within each stratum',
    reportPath: REPORT_PATH,
    reportSha256,
    populationTotal: report.candidates.length,
    sampleTotal: selected.length,
    strata: stratumSummary,
    selected
  };

  fs.writeFileSync(OUT_PATH, `${JSON.stringify(output, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({ ok: true, out: OUT_PATH, strata: stratumSummary, sampleTotal: selected.length })}\n`);
}

main();

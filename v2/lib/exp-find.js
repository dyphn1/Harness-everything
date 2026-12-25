'use strict';

// Search past experience by description: the stored experiences and the error ledger of the repository.
// Plain word matching. shortcut: no synonyms and no translation, add them when real questions miss.

const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./experience');
const { repoRoot } = require('./paths');

const STOP = new Set('a about add after all an and any are as at be been before but by can do does for from get had has have how i if in into is it its my no not of on one or our out run should so than that the their then there this to too use used was were what when where which while why will with would you your'.split(' '));
const stem = word => word.replace(/(?:ing|ed|es|s)$/, match => (word.length - match.length >= 3 ? '' : match));
const terms = text => new Set((String(text).toLowerCase().match(/[a-z0-9][a-z0-9_]*|\p{Script=Han}{2}/gu) || []).filter(word => word.length > 1 && !STOP.has(word)).map(stem));

function ledgerEntries(cwd) {
  const dir = path.join(repoRoot(cwd) || cwd, '.agents', 'harness-everything', 'errors');
  let rows;
  try { rows = fs.readFileSync(path.join(dir, 'index.jsonl'), 'utf8').split('\n').filter(Boolean).map(JSON.parse); } catch { return []; }
  return rows.filter(row => row.scope !== 'out' && row.status !== 'retired').flatMap(row => {
    try {
      const text = fs.readFileSync(path.join(dir, path.basename(row.file || `${row.id}.md`)), 'utf8');
      const section = name => new RegExp(`^## ${name}\\s*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm').exec(text)?.[1].trim() || '';
      const cue = section('Cue');
      return [{ id: row.id, title: row.title, key: [row.title, row.signature], more: [cue, section('Lesson')], body: [`${row.id}: ${row.title}`, cue && `When: ${cue}`, section('Lesson') && `Lesson: ${section('Lesson')}`].filter(Boolean).join('\n\n') }];
    } catch { return []; }
  });
}

function entries(cwd, env) {
  const stored = load({ cwd, env, quiet: true }).map(entry => ({
    id: entry.id, title: entry.title || entry.text.split(/(?<=[.;:])\s/)[0], key: [entry.id.replace(/-/g, ' '), entry.title || ''], more: [entry.text],
    body: `${entry.id}: ${entry.text}\n\nWitness: ${entry.witness}`,
  }));
  return [...stored, ...ledgerEntries(cwd)];
}

// Coverage is the share of the question an entry answers. Measured on 51 answerable and 54 unanswerable
// questions: no cut-off separates them, so weak matches are marked and the reader decides.
// A rare word counts more than a common one, and a word in the title more than one in the text.
function find(question, { cwd = process.cwd(), env = process.env, limit = 3 } = {}) {
  const asked = [...terms(question)];
  const all = entries(cwd, env).map(entry => ({ ...entry, keyTerms: terms(entry.key.join(' ')), moreTerms: terms(entry.more.join(' ')) }));
  const weight = Object.fromEntries(asked.map(word => {
    const seen = all.filter(entry => entry.keyTerms.has(word) || entry.moreTerms.has(word)).length;
    return [word, Math.log(1 + all.length / Math.max(seen, 1))]; // a word nobody wrote counts as rare
  }));
  return all.map(entry => {
    const hits = asked.filter(word => entry.keyTerms.has(word) || entry.moreTerms.has(word));
    const coverage = hits.reduce((sum, word) => sum + weight[word], 0) / asked.reduce((sum, word) => sum + weight[word], 0);
    return { ...entry, hits: hits.length, coverage, weak: coverage < 0.4, score: hits.reduce((sum, word) => sum + weight[word] * (entry.keyTerms.has(word) ? 2 : 1), 0) };
  }).filter(entry => entry.hits >= Math.min(2, asked.length) && entry.hits > 0 && entry.coverage >= 0.2)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).slice(0, limit);
}

const show = (id, { cwd = process.cwd(), env = process.env } = {}) => entries(cwd, env).find(entry => entry.id === id)?.body || null;

module.exports = { find, show };

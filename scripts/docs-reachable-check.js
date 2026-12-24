#!/usr/bin/env node
'use strict';

// Every .md under docs/<topic>/ must be reachable by links from
// docs/<topic>/README.md, or from docs/README.md when the topic has none.
// docs/ itself holds only README.md.

const fs = require('node:fs');
const path = require('node:path');

const rootArg = process.argv.indexOf('--root');
const root = rootArg === -1 ? path.resolve(__dirname, '..') : path.resolve(process.argv[rootArg + 1]);

// Targets are matched against this list, so letter case counts on every OS.
const documents = new Set(fs.readdirSync(path.join(root, 'docs'), { recursive: true })
  .map(file => `docs/${file.split(path.sep).join('/')}`)
  .filter(file => file.endsWith('.md')));

function linked(document) {
  if (!documents.has(document)) return [];
  const text = fs.readFileSync(path.join(root, document), 'utf8')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^ *(```|~~~)[\s\S]*?^ *\1.*$/gm, '')
    .replace(/`[^`\n]*`/g, 'code');
  const targets = [];
  const folder = path.posix.dirname(document);
  // shortcut: inline links only; add reference-style links when a page uses them.
  for (const [, link] of text.matchAll(/\]\(<?([^)\s>#]+)/g)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(link)) continue;
    const target = path.posix.join(folder, link).replace(/\/$/, '');
    if (documents.has(target)) targets.push(target);
    // A link back to its own or a parent folder names no document.
    else if (!`${folder}/`.startsWith(`${target}/`)) targets.push(...[...documents].filter(file => path.posix.dirname(file) === target));
  }
  return targets;
}

function reachableFrom(start) {
  const seen = new Set([start]);
  // A Set iterates over entries added during the loop.
  for (const document of seen) for (const target of linked(document)) seen.add(target);
  return seen;
}

const starts = new Map();
const missed = [...documents].sort().filter(document => {
  const [, topic, rest] = document.split('/');
  if (!rest) return document !== 'docs/README.md';
  const own = `docs/${topic}/README.md`;
  const start = documents.has(own) ? own : 'docs/README.md';
  if (!starts.has(start)) starts.set(start, reachableFrom(start));
  return !starts.get(start).has(document);
});

for (const document of missed) console.error(`UNREACHABLE ${document}`);
if (missed.length) {
  console.error(`DOCS REACHABILITY FAILED: ${missed.length} document(s); link each from the page of its topic.`);
  process.exit(1);
}
console.log('ALL TOPIC DOCUMENTS ARE REACHABLE.');

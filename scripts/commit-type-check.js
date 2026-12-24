#!/usr/bin/env node
'use strict';

// Fails when a pull request changes skill or hook behaviour but no commit in it triggers a release.
// One releasing commit is enough, so a rejected branch is repaired with a new commit, not a rewrite.
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

const BEHAVIOUR = /^(?:skills\/(?:.*\/)?(?:SKILL\.md$|(?:references|scripts)\/)|hooks\/.*\.(?:js|cjs|mjs|json)$)/;

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true });

const [base = process.env.PR_BASE_SHA, head = process.env.PR_HEAD_SHA] = process.argv.slice(2);
if (!base || !head) {
  console.error('commit-type-check: pass <base> <head> or set PR_BASE_SHA and PR_HEAD_SHA');
  process.exit(2);
}

const { plugins } = JSON.parse(fs.readFileSync('.releaserc.json', 'utf8'));
const analyzer = plugins.find(entry => entry[0] === '@semantic-release/commit-analyzer')[1];
const types = analyzer.releaseRules.filter(rule => rule.type && rule.release).map(rule => rule.type);
const breaking = new RegExp(`^[\\s|*]*(?:${analyzer.parserOpts.noteKeywords.join('|')})[:\\s]`, 'im');

let releases = false;
const found = [];
for (const sha of git('rev-list', '--no-merges', `${base}..${head}`).split('\n').filter(Boolean)) {
  const message = git('show', '-s', '--format=%B', sha);
  const subject = message.split('\n', 1)[0];
  const [, type, bang] = /^(\w+)(?:\(.*\))?(!?): /.exec(subject) || [];
  if (subject.startsWith('chore(release)')) continue;
  // Assumed from the analyzer's default rules: git's own "Revert ..." message releases a patch.
  if (types.includes(type) || bang || breaking.test(message) || /^Revert\b[\s\S]*This reverts commit \w+\./i.test(message)) {
    releases = true;
    break;
  }
  const files = git('diff-tree', '--no-commit-id', '--name-only', '-r', '-z', '--no-renames', '--root', sha)
    .split('\0').filter(file => BEHAVIOUR.test(file));
  if (!files.length) continue;
  found.push(`${sha.slice(0, 8)} "${subject}" changes behaviour:`, ...files.map(file => `  ${file}`));
}

if (found.length && !releases) {
  console.error(found.join('\n'));
  console.error(`Nothing here triggers a release, so users would not get the change. Add a commit with a type that releases (${types.join(', ')}); an empty one that describes the change is fine.`);
  process.exit(1);
}
console.log('commit-type-check: PASS');

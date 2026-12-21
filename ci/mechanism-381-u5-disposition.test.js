#!/usr/bin/env node
'use strict';

// #381: the U5 evaluator accepts REVIEW_REQUIRED only for an owner review bound
// to the exact candidate head, with the owner's U5 label still applied.

const assert = require('node:assert/strict');
const test = require('node:test');
const { evaluateU5, REVIEW_HEADING } = require('../scripts/doc-governance-u5');

const OWNER = 'repo-owner';
const HEAD = 'a'.repeat(40);
const OLD_HEAD = 'b'.repeat(40);

function reviewBody(sha, heading = REVIEW_HEADING) {
  return `${heading}\n\n- **Reviewed final candidate SHA:** \`${sha}\` (\`feature\`)\n- **U5 Label:** \`U5\` applied at this head\n`;
}

function labelEvent(event, actor, name = 'U5') {
  return { event, actor: { login: actor }, label: { name }, created_at: '2026-12-21T00:00:00Z' };
}

function fakeApi({ ownerType = 'User', head = HEAD, events = [], comments = [], fail } = {}) {
  const calls = [];
  const api = async route => {
    calls.push(route);
    if (fail && route.includes(fail)) throw new Error('GitHub API returned 500');
    if (route === '/repos/o/r') return { owner: { login: OWNER, type: ownerType } };
    if (route === '/repos/o/r/pulls/7') return { head: { sha: head } };
    const page = Number(/[?&]page=(\d+)/.exec(route)?.[1] || 1);
    const list = route.startsWith('/repos/o/r/issues/7/events') ? events
      : route.startsWith('/repos/o/r/issues/7/comments') ? comments : null;
    if (!list) throw new Error(`unexpected route ${route}`);
    return list.slice((page - 1) * 100, page * 100);
  };
  return { api, calls };
}

const accepted = () => ({
  events: [labelEvent('labeled', OWNER)],
  comments: [{ id: 1, user: { login: OWNER }, body: reviewBody(HEAD), html_url: 'https://example.invalid/c/1' }]
});

async function run(overrides = {}) {
  const { api } = fakeApi({ ...accepted(), ...overrides });
  return evaluateU5({ api, owner: 'o', repo: 'r', number: 7, headSha: HEAD });
}

test('an owner review naming the exact head plus the owner U5 label is accepted', async () => {
  const result = await run();
  assert.equal(result.accepted, true, JSON.stringify(result.reasons));
  assert.equal(result.authority, OWNER);
  assert.equal(result.review.id, 1);
  assert.equal(result.label.actor, OWNER);
});

test('a CRLF comment body is read the same way', async () => {
  const result = await run({ comments: [{ id: 2, user: { login: OWNER }, body: reviewBody(HEAD).replace(/\n/g, '\r\n') }] });
  assert.equal(result.accepted, true, JSON.stringify(result.reasons));
});

test('without the U5 label, or after it was removed, the verdict is not accepted', async () => {
  assert.equal((await run({ events: [] })).accepted, false);
  const removed = await run({ events: [labelEvent('labeled', OWNER), labelEvent('unlabeled', OWNER)] });
  assert.equal(removed.accepted, false);
  assert.match(removed.reasons.join('\n'), /label is not applied/);
  const otherLabel = await run({ events: [labelEvent('labeled', OWNER, 'documentation')] });
  assert.equal(otherLabel.accepted, false);
});

test('a U5 label applied last by someone other than the owner is not accepted', async () => {
  const result = await run({ events: [labelEvent('labeled', OWNER), labelEvent('unlabeled', 'contributor'), labelEvent('labeled', 'contributor')] });
  assert.equal(result.accepted, false);
  assert.match(result.reasons.join('\n'), /someone other than the repository owner/);
});

test('a review for another head, a new head, or a forged review is not accepted', async () => {
  const stale = await run({ comments: [{ id: 3, user: { login: OWNER }, body: reviewBody(OLD_HEAD) }] });
  assert.equal(stale.accepted, false, 'a review of an older head does not carry over');
  const moved = await run({ head: OLD_HEAD });
  assert.equal(moved.accepted, false, 'the PR moved after the guard ran');
  assert.match(moved.reasons.join('\n'), /no longer the candidate/);
  const forged = await run({ comments: [{ id: 4, user: { login: 'contributor' }, body: reviewBody(HEAD) }] });
  assert.equal(forged.accepted, false, 'a non-owner comment with the right text is ignored');
  const wrongHeading = await run({ comments: [{ id: 5, user: { login: OWNER }, body: reviewBody(HEAD, '## U5 disposition — APPROVED') }] });
  assert.equal(wrongHeading.accepted, false, 'only the fixed heading counts');
  const quoted = await run({ comments: [{ id: 6, user: { login: OWNER }, body: `Note\n${reviewBody(HEAD)}` }] });
  assert.equal(quoted.accepted, false, 'the heading must open the comment');
});

test('organization-owned repositories and unreadable metadata fail closed', async () => {
  assert.equal((await run({ ownerType: 'Organization' })).accepted, false);
  const { api } = fakeApi({ ...accepted(), fail: '/comments' });
  await assert.rejects(evaluateU5({ api, owner: 'o', repo: 'r', number: 7, headSha: HEAD }), /500/);
  const invalid = await evaluateU5({ api, owner: 'o', repo: 'r', number: 7, headSha: 'not-a-sha' });
  assert.equal(invalid.accepted, false);
});

test('label events and comments are read across pages', async () => {
  const filler = Array.from({ length: 150 }, () => labelEvent('labeled', OWNER, 'other'));
  const comments = Array.from({ length: 120 }, (_, id) => ({ id, user: { login: 'bot' }, body: 'noise' }));
  comments.push({ id: 999, user: { login: OWNER }, body: reviewBody(HEAD) });
  const { api, calls } = fakeApi({ events: [...filler, labelEvent('labeled', OWNER)], comments });
  const result = await evaluateU5({ api, owner: 'o', repo: 'r', number: 7, headSha: HEAD });
  assert.equal(result.accepted, true, JSON.stringify(result.reasons));
  assert.ok(calls.some(route => route.includes('/events') && route.includes('page=2')));
  assert.ok(calls.some(route => route.includes('/comments') && route.includes('page=2')));
});

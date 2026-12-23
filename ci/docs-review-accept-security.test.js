#!/usr/bin/env node
'use strict';

// #381: the U5 evaluator accepts REVIEW_REQUIRED only for an owner review bound
// to the exact base and candidate the guard checked, with U5 still applied by the owner.

const assert = require('node:assert/strict');
const test = require('node:test');
const { evaluateU5, REVIEW_HEADING } = require('../scripts/docs-review-accept');

const OWNER = 'repo-owner';
const HEAD = 'a'.repeat(40);
const OLD_HEAD = 'b'.repeat(40);
const BASE = 'c'.repeat(40);
const NEW_BASE = 'd'.repeat(40);

function reviewBody(sha, base = BASE, heading = REVIEW_HEADING) {
  const baseLine = base === null ? '' : `- **Reviewed base SHA:** \`${base}\`\n`;
  return `${heading}\n\n- **Reviewed final candidate SHA:** \`${sha}\` (\`feature\`)\n${baseLine}- **U5 Label:** \`U5\` applied at this head\n`;
}

function labelEvent(event, actor, name = 'U5') {
  return { event, actor: { login: actor }, label: { name }, created_at: '2026-12-21T00:00:00Z' };
}

function fakeApi({ ownerType = 'User', head = HEAD, base = BASE, labels = ['U5'], events = [], comments = [], fail } = {}) {
  const calls = [];
  const api = async route => {
    calls.push(route);
    if (fail && route.includes(fail)) throw new Error('GitHub API returned 500');
    if (route === '/repos/o/r') return { owner: { login: OWNER, type: ownerType } };
    if (route === '/repos/o/r/pulls/7') return { head: { sha: head }, base: { sha: base }, labels: labels.map(name => ({ name })) };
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

async function run(overrides = {}, guardBase = BASE) {
  const { api } = fakeApi({ ...accepted(), ...overrides });
  return evaluateU5({ api, owner: 'o', repo: 'r', number: 7, headSha: HEAD, baseSha: guardBase });
}

test('an owner review naming the exact base and head plus the owner U5 label is accepted', async () => {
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

test('the review is bound to the guarded base as well as the head', async () => {
  const advanced = await run({ base: NEW_BASE }, NEW_BASE);
  assert.equal(advanced.accepted, false, 'a review of the same head against an older base does not carry over');
  assert.match(advanced.reasons.join('\n'), /with the base/);
  const fresh = await run({ base: NEW_BASE, comments: [
    { id: 3, user: { login: OWNER }, body: reviewBody(HEAD) },
    { id: 4, user: { login: OWNER }, body: reviewBody(HEAD, NEW_BASE) }
  ] }, NEW_BASE);
  assert.equal(fresh.accepted, true, `a fresh owner review for the new pair is accepted: ${JSON.stringify(fresh.reasons)}`);
  assert.equal(fresh.review.id, 4);
  const moved = await run({ base: NEW_BASE });
  assert.equal(moved.accepted, false, 'the PR base moved after the guard ran');
  assert.match(moved.reasons.join('\n'), /base is no longer/);
  const legacy = await run({ comments: [{ id: 5, user: { login: OWNER }, body: reviewBody(HEAD, null) }] });
  assert.equal(legacy.accepted, false, 'a head-only review without a base line is not reinterpreted as approval');
});

test('without the U5 label, or after it was removed, the verdict is not accepted', async () => {
  assert.equal((await run({ events: [], labels: [] })).accepted, false);
  const removed = await run({ events: [labelEvent('labeled', OWNER), labelEvent('unlabeled', OWNER)], labels: [] });
  assert.equal(removed.accepted, false);
  assert.match(removed.reasons.join('\n'), /label is not applied/);
  const otherLabel = await run({ events: [labelEvent('labeled', OWNER, 'documentation')], labels: ['documentation'] });
  assert.equal(otherLabel.accepted, false);
});

test('current labels and label events must agree', async () => {
  const eventOnly = await run({ labels: [] });
  assert.equal(eventOnly.accepted, false, 'a labeled event without U5 in the current labels is not accepted');
  assert.match(eventOnly.reasons.join('\n'), /current labels/);
  const labelOnly = await run({ events: [labelEvent('labeled', OWNER), labelEvent('unlabeled', OWNER)], labels: ['U5'] });
  assert.equal(labelOnly.accepted, false, 'a current label whose latest event is unlabeled is not accepted');
  const relabeled = await run({ events: [labelEvent('labeled', OWNER), labelEvent('unlabeled', OWNER), labelEvent('labeled', OWNER)] });
  assert.equal(relabeled.accepted, true, `revoke then re-apply by the owner is accepted: ${JSON.stringify(relabeled.reasons)}`);
});

test('a U5 label applied last by someone other than the owner is not accepted', async () => {
  const result = await run({ events: [labelEvent('labeled', OWNER), labelEvent('unlabeled', 'contributor'), labelEvent('labeled', 'contributor')] });
  assert.equal(result.accepted, false);
  assert.match(result.reasons.join('\n'), /someone other than the repository owner/);
});

test('a review for another head, a new head, or a forged review is not accepted', async () => {
  const stale = await run({ comments: [{ id: 6, user: { login: OWNER }, body: reviewBody(OLD_HEAD) }] });
  assert.equal(stale.accepted, false, 'a review of an older head does not carry over');
  const moved = await run({ head: OLD_HEAD });
  assert.equal(moved.accepted, false, 'the PR moved after the guard ran');
  assert.match(moved.reasons.join('\n'), /head is no longer/);
  const forged = await run({ comments: [{ id: 7, user: { login: 'contributor' }, body: reviewBody(HEAD) }] });
  assert.equal(forged.accepted, false, 'a non-owner comment with the right text is ignored');
  const wrongHeading = await run({ comments: [{ id: 8, user: { login: OWNER }, body: reviewBody(HEAD, BASE, '## U5 disposition — APPROVED') }] });
  assert.equal(wrongHeading.accepted, false, 'only the fixed heading counts');
  const quoted = await run({ comments: [{ id: 9, user: { login: OWNER }, body: `Note\n${reviewBody(HEAD)}` }] });
  assert.equal(quoted.accepted, false, 'the heading must open the comment');
});

test('organization-owned repositories, invalid input and unreadable metadata fail closed', async () => {
  assert.equal((await run({ ownerType: 'Organization' })).accepted, false);
  const { api } = fakeApi({ ...accepted(), fail: '/comments' });
  await assert.rejects(evaluateU5({ api, owner: 'o', repo: 'r', number: 7, headSha: HEAD, baseSha: BASE }), /500/);
  assert.equal((await evaluateU5({ api, owner: 'o', repo: 'r', number: 7, headSha: 'not-a-sha', baseSha: BASE })).accepted, false);
  assert.equal((await evaluateU5({ api, owner: 'o', repo: 'r', number: 7, headSha: HEAD })).accepted, false, 'a missing base is refused');
});

test('label events and comments are read across pages', async () => {
  const filler = Array.from({ length: 150 }, () => labelEvent('labeled', OWNER, 'other'));
  const comments = Array.from({ length: 120 }, (_, id) => ({ id, user: { login: 'bot' }, body: 'noise' }));
  comments.push({ id: 999, user: { login: OWNER }, body: reviewBody(HEAD) });
  const { api, calls } = fakeApi({ events: [...filler, labelEvent('labeled', OWNER)], comments });
  const result = await evaluateU5({ api, owner: 'o', repo: 'r', number: 7, headSha: HEAD, baseSha: BASE });
  assert.equal(result.accepted, true, JSON.stringify(result.reasons));
  assert.ok(calls.some(route => route.includes('/events') && route.includes('page=2')));
  assert.ok(calls.some(route => route.includes('/comments') && route.includes('page=2')));
});

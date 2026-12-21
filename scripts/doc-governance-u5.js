#!/usr/bin/env node
'use strict';

// #381: owner U5 disposition for a document-governance REVIEW_REQUIRED verdict.
//
// The base-owned guard's verdict never changes. This evaluator only decides
// whether an owner review, bound to the exact candidate head, accepts that
// verdict for the job result. It reads trusted GitHub metadata only:
//   1. the PR head is still the candidate the guard checked;
//   2. the latest `U5` label event on the PR is `labeled`, by the repository owner;
//   3. a PR comment by the repository owner opens with REVIEW_HEADING and names
//      the exact candidate SHA on its "Reviewed final candidate SHA" line.
// Anything missing, stale, revoked or unreadable leaves the verdict unaccepted.

const REVIEW_HEADING = '## External / Independent Review (U5) — APPROVED';
const U5_LABEL = 'U5';
const SHA_LINE = /^- \*\*Reviewed final candidate SHA:\*\* `([0-9a-f]{40}|[0-9a-f]{64})`/m;
const MAX_PAGES = 20;

function isSha(value) {
  return typeof value === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value);
}

function firstLine(body) {
  return String(body || '').replace(/\r\n?/g, '\n').split('\n').find(line => line.trim())?.trim() || '';
}

function reviewedSha(body) {
  const found = SHA_LINE.exec(String(body || '').replace(/\r\n?/g, '\n'));
  return found ? found[1] : null;
}

async function paginate(api, route) {
  const items = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const separator = route.includes('?') ? '&' : '?';
    const batch = await api(`${route}${separator}per_page=100&page=${page}`);
    if (!Array.isArray(batch)) throw new Error(`unexpected response for ${route}`);
    items.push(...batch);
    if (batch.length < 100) return items;
  }
  throw new Error(`more than ${MAX_PAGES} pages for ${route}`);
}

async function evaluateU5({ api, owner, repo, number, headSha }) {
  const reasons = [];
  if (typeof api !== 'function') throw new Error('api function is required');
  if (!owner || !repo || !Number.isInteger(number) || number < 1 || !isSha(headSha)) {
    return { accepted: false, reasons: ['invalid evaluation input'] };
  }
  const base = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  const repository = await api(base);
  const repoOwner = repository?.owner;
  if (!repoOwner || repoOwner.type !== 'User' || typeof repoOwner.login !== 'string') {
    return { accepted: false, reasons: ['repository owner is not a single user account; no U5 authority is defined'] };
  }
  const authority = repoOwner.login;

  const pull = await api(`${base}/pulls/${number}`);
  if (pull?.head?.sha !== headSha) reasons.push('the PR head is no longer the candidate the guard checked');

  const labelEvents = (await paginate(api, `${base}/issues/${number}/events`))
    .filter(event => (event.event === 'labeled' || event.event === 'unlabeled') && event.label?.name === U5_LABEL);
  const lastLabel = labelEvents.at(-1);
  if (!lastLabel || lastLabel.event !== 'labeled') {
    reasons.push(`the ${U5_LABEL} label is not applied`);
  } else if (lastLabel.actor?.login !== authority) {
    reasons.push(`the latest ${U5_LABEL} label was applied by someone other than the repository owner`);
  }

  const reviews = (await paginate(api, `${base}/issues/${number}/comments`))
    .filter(comment => comment.user?.login === authority && firstLine(comment.body) === REVIEW_HEADING);
  const review = reviews.filter(comment => reviewedSha(comment.body) === headSha).at(-1);
  if (!review) reasons.push(`no owner review comment names the candidate head ${headSha}`);

  return {
    accepted: reasons.length === 0,
    reasons,
    authority,
    ...(lastLabel ? { label: { event: lastLabel.event, actor: lastLabel.actor?.login || null, at: lastLabel.created_at || null } } : {}),
    ...(review ? { review: { id: review.id, url: review.html_url || null, at: review.created_at || null } } : {})
  };
}

function githubApi(token, apiUrl = 'https://api.github.com') {
  return async route => {
    const response = await fetch(`${apiUrl}${route}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'harness-doc-governance-u5'
      }
    });
    if (!response.ok) throw new Error(`GitHub API ${route} returned ${response.status}`);
    return response.json();
  };
}

async function main() {
  const env = process.env;
  const [owner, repo] = String(env.GITHUB_REPOSITORY || '').split('/');
  const number = Number(env.HARNESS_GUARD_PR_NUMBER);
  const headSha = String(env.HARNESS_GUARD_CANDIDATE_SHA || '').toLowerCase();
  let result;
  try {
    if (!env.GITHUB_TOKEN) throw new Error('GITHUB_TOKEN is unavailable');
    result = await evaluateU5({ api: githubApi(env.GITHUB_TOKEN, env.GITHUB_API_URL || undefined), owner, repo, number, headSha });
  } catch (error) {
    result = { accepted: false, reasons: [`U5 evidence could not be read: ${error.message || String(error)}`] };
  }
  process.stdout.write(`${JSON.stringify({ u5: result }, null, 2)}\n`);
  process.exitCode = result.accepted ? 0 : 2;
}

if (require.main === module) main();

module.exports = { evaluateU5, REVIEW_HEADING, U5_LABEL, reviewedSha, firstLine };

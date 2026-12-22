#!/usr/bin/env node
'use strict';

// #381: owner U5 disposition for a document-governance REVIEW_REQUIRED verdict.
//
// The base-owned guard's verdict never changes. This evaluator only decides
// whether an owner review accepts that verdict for the job result. The guard
// is a function of base + candidate, so the review is bound to that exact pair.
// It reads trusted GitHub metadata only:
//   1. the PR head and base are still the candidate and base the guard checked;
//   2. U5 is in the PR's current labels, and the latest `U5` label event is
//      `labeled` by the repository owner;
//   3. a PR comment by the repository owner opens with REVIEW_HEADING and names
//      the exact candidate on its "Reviewed final candidate SHA" line and the
//      exact base on its "Reviewed base SHA" line.
// Anything missing, stale or unreadable leaves the verdict unaccepted. To revoke,
// remove U5: the unlabeled event re-runs the job. Editing or deleting the review
// comment alone does not re-run it, so an earlier result stays until the next run.

const REVIEW_HEADING = '## External / Independent Review (U5) — APPROVED';
const U5_LABEL = 'U5';
const SHA_LINE = /^- \*\*Reviewed final candidate SHA:\*\* `([0-9a-f]{40}|[0-9a-f]{64})`/m;
const BASE_LINE = /^- \*\*Reviewed base SHA:\*\* `([0-9a-f]{40}|[0-9a-f]{64})`/m;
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

function reviewedBaseSha(body) {
  const found = BASE_LINE.exec(String(body || '').replace(/\r\n?/g, '\n'));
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

async function evaluateU5({ api, owner, repo, number, headSha, baseSha }) {
  const reasons = [];
  if (typeof api !== 'function') throw new Error('api function is required');
  if (!owner || !repo || !Number.isInteger(number) || number < 1 || !isSha(headSha) || !isSha(baseSha)) {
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
  if (pull?.base?.sha !== baseSha) reasons.push('the PR base is no longer the base the guard checked');
  const currentLabels = Array.isArray(pull?.labels) ? pull.labels.map(label => label?.name) : [];
  if (!currentLabels.includes(U5_LABEL)) reasons.push(`the ${U5_LABEL} label is not in the PR's current labels`);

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
  const review = reviews.filter(comment => reviewedSha(comment.body) === headSha && reviewedBaseSha(comment.body) === baseSha).at(-1);
  if (!review) reasons.push(`no owner review comment names the candidate head ${headSha} with the base ${baseSha}`);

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
  const baseSha = String(env.HARNESS_GUARD_BASE_SHA || '').toLowerCase();
  let result;
  try {
    if (!env.GITHUB_TOKEN) throw new Error('GITHUB_TOKEN is unavailable');
    result = await evaluateU5({ api: githubApi(env.GITHUB_TOKEN, env.GITHUB_API_URL || undefined), owner, repo, number, headSha, baseSha });
  } catch (error) {
    result = { accepted: false, reasons: [`U5 evidence could not be read: ${error.message || String(error)}`] };
  }
  process.stdout.write(`${JSON.stringify({ u5: result }, null, 2)}\n`);
  process.exitCode = result.accepted ? 0 : 2;
}

if (require.main === module) main();

module.exports = { evaluateU5, REVIEW_HEADING, U5_LABEL, reviewedSha, reviewedBaseSha, firstLine };

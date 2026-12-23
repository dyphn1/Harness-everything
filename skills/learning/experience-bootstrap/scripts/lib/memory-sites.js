'use strict';

// Pure helper: extract tracked repo-relative paths ("memory sites") from free text (#545).
//
// 1. A Markdown link `[label](target)` is one whole unit when it stands alone:
//    preceded by start, whitespace or an opening wrapper, and followed by end,
//    whitespace, a closing wrapper or punctuation. The label is opaque; only the
//    target is validated and looked up.
// 2. Everything else is split on whitespace. A token that still carries a `](`
//    after its wrappers are peeled is not a whole link, so it yields nothing.
// Forbidden context anywhere in a target or token rejects it before lookup.

const OPENERS = '([{<"\'`|';
// optional image marker; target: <anything>, or a run with at most one level of parentheses
const LINK = /(?<=^|[\s([{<"'`|])!?\[(?:[^[\]\n]|\[[^[\]\n]{0,256}\]){0,512}\]\((?:<([^<>\n]{1,512})>|((?:[^()\s]|\([^()\s]{0,128}\)){1,512}))\)(?=$|[\s)\]}>"'`|,.;:!?])/g;

const WRAPPER_PAIRS = [['(', ')'], ['[', ']'], ['{', '}'], ['<', '>'], ['"', '"'], ["'", "'"], ['`', '`'], ['|', '|']];

function isForbidden(value) {
  return /[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(value) || // scheme://
    /(?<![A-Za-z0-9])file:/i.test(value) || // file:
    /^[/~]/.test(value) || // absolute or home
    value.includes('\\') ||
    /(?:^|\/)\.{1,2}(?:\/|$)/.test(value) || // ./ and ../ segments
    /^[A-Za-z]:/.test(value); // drive letter, with or without a slash
}

// Peels punctuation and wrappers one step at a time, returning every intermediate
// value so a tracked name that itself carries wrapper characters ([slug].js,
// (group)/layout.js) is found before it is peeled away.
function peelSteps(token) {
  const steps = [token];
  let current = token;
  for (;;) {
    let next = current.replace(/[,;:!?]+$/, '').replace(/\.$/, '');
    if (next === current) {
      const pair = WRAPPER_PAIRS.find(([open, close]) => current.length >= 2 && current.startsWith(open) && current.endsWith(close));
      if (pair) next = current.slice(1, -1);
      else if (OPENERS.includes(current[0] || '')) next = current.slice(1);
      else if (/[)\]}>"'`|]$/.test(current)) next = current.slice(0, -1);
    }
    if (next === current || !next) return steps;
    steps.push(next);
    current = next;
  }
}

function lookup(value, tracked) {
  return value && !isForbidden(value) && tracked.has(value) ? value : null;
}

function extractMemorySites(text, trackedFiles) {
  const tracked = trackedFiles instanceof Set ? trackedFiles : new Set(trackedFiles || []);
  if (!tracked.size) return [];
  const sites = new Set();
  const rest = String(text || '').replace(LINK, (whole, angled, plain) => {
    const site = lookup(angled || plain, tracked);
    if (site) sites.add(site);
    return ' '.repeat(whole.length);
  });
  for (const [token] of rest.matchAll(/\S+/g)) {
    // a token can be the opener of a wrapped whole link already consumed above
    if (isForbidden(token.replace(/^[([{<"'`|]+/, ''))) continue;
    const steps = peelSteps(token);
    if (steps[steps.length - 1].includes('](')) continue; // not a whole Markdown link
    const site = steps.map(step => lookup(step, tracked)).find(Boolean);
    if (site) sites.add(site);
  }
  return [...sites].sort();
}

module.exports = { extractMemorySites };

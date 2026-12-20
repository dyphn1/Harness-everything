'use strict';

// Conservative syntax-only classifier: decides whether a process-view site string
// is a comparable repo-relative path or is treated as prose / non-comparable.
// Returns the normalized path, or null when the value is not a comparable path.

function normalizeProcessSite(value, platform) {
  if (typeof value !== 'string') return null;
  const raw = value.trim().replace(/\s+\(.*\)\s*$/, '').trim();
  if (!raw) return null;
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(raw) || /^[a-z]:/i.test(raw) || /^[/\\]/.test(raw) || /^~(?:[/\\]|$)/.test(raw)) {
    return null;
  }
  const slashed = raw.replace(/\\/g, '/');
  if (slashed.includes('//') || /[*?[\]{}]/.test(slashed) || /[\x00-\x1f\x7f\t\r\n"'`<>|:;#=$!,]/.test(slashed)) {
    return null;
  }
  const parts = slashed.split('/');
  while (parts.length && parts[0] === '.') parts.shift();
  if (parts.length > 1 && parts[parts.length - 1] === '') parts.pop();
  if (!parts.length) return null;
  for (const segment of parts) {
    if (!segment || segment === '.' || segment === '..') return null;
    if (/^\s|\s$|\s{2,}/.test(segment)) return null;
    if (!/^[A-Za-z0-9._+@()-]+(?: [A-Za-z0-9._+@()-]+)*$/.test(segment)) return null;
  }
  // Prose guard: a leading segment of more than two words reads as a clause
  // ("PR 448 fails in foo.js", "worker timed out running scripts/x.js"); deeper
  // segments may carry spaces (docs/how to contribute.md). Syntax-only: two-word
  // prose prefixes ("in ci/foo.js") remain a stated limit (#541 advisor).
  if (parts[0].split(' ').length > 2) return null;
  const last = parts[parts.length - 1];
  const hasSpace = parts.some(segment => segment.includes(' '));
  const extension = /^.+?\.([A-Za-z0-9]{1,12})$/.exec(last);
  // The extension must contain a letter, so version strings such as "2.1.4" are rejected.
  const hasExtension = Boolean(extension) && !last.startsWith('.') && /[A-Za-z]/.test(extension[1]);
  const isDotfile = parts.length === 1 && /^\.[A-Za-z0-9][A-Za-z0-9._-]*$/.test(last) && !hasSpace;
  if (!hasExtension && !(parts.length >= 2 && !hasSpace) && !isDotfile) {
    return null;
  }
  const normalized = parts.join('/');
  return platform === 'win32' ? normalized.toLowerCase() : normalized;
}

function normalizedProcessSites(sites, platform) {
  return new Set(sites.map(site => normalizeProcessSite(site, platform)).filter(Boolean));
}

module.exports = {
  normalizeProcessSite,
  normalizedProcessSites,
};

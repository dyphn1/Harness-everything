'use strict';
// Finds secret values in tool output. It looks at the output, not the command: real leaks came from a
// process list and a dumped object, which no list of dangerous commands would name.

const PLACEHOLDER = /\[harness-hidden:[\w-]+\]/;
const SECRET_NAME = /(?:^|_)(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|PAT|CREDENTIALS?)(?:_|$)|APIKEY/i;
// Prefixes that occur in no ordinary word need no boundary before them.
const SHAPES = [
  ['api-key', /sk-(?:or-v1|ant|proj|svcacct)-[A-Za-z0-9_-]{32,}|\bsk-[A-Za-z0-9_-]{32,}/g],
  ['nvidia-key', /nvapi-[A-Za-z0-9_-]{32,}/g],
  ['google-key', /AIza[A-Za-z0-9_-]{35}|\bAQ\.[A-Za-z0-9_-]{30,}/g],
  ['github-token', /gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,}/g],
  ['gitlab-token', /glpat-[A-Za-z0-9_-]{20,}/g],
  ['npm-token', /\bnpm_[A-Za-z0-9]{36}\b/g],
  ['huggingface-token', /\bhf_[A-Za-z0-9]{30,}/g],
  ['slack-token', /xox[abeprs]-[A-Za-z0-9-]{20,}/g],
  ['aws-key-id', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
];
// A header with key material behind it, also cut off or on one line of JSON; a header alone is only code.
const PRIVATE_KEY = /-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----(?:(?:\s|\\[nr])+[A-Za-z0-9+/=]{40,})+(?:(?:\s|\\[nr])+[A-Za-z0-9+/=]{1,64})?(?:(?:\s|\\[nr])*-----END [A-Z ]{0,30}PRIVATE KEY-----)?/g;
// NAME=value, NAME="value" and "NAME":"value" (also with escaped quotes), for upper-case names that hold a
// secret. A quoted value ends at its quote, another one at a space or a separator, so no part is left over.
const ASSIGNED = /\b([A-Z][A-Z0-9_]{0,80})(\\?"\s?:\s?\\?"|=\\?")([^"\\\r\n]{12,})|\b([A-Z][A-Z0-9_]{0,80})(=')([^'\r\n]{12,})|\b([A-Z][A-Z0-9_]{0,80})(=)([^\s"'`;,|<>\\]{12,})/g;
const ASSIGNED_NAME = /(?:API_?KEY|ACCESS_KEY|PRIVATE_KEY|SECRET|TOKEN|PASSWORD|PASSWD|(?:^|_)PAT)(?:_|$)/;
const EXAMPLE = /example|your[-_]|placeholder|dummy|change-?me|sample|\$[({A-Za-z]|%\w+%|process\.env|\[harness-hidden:/i;

// Real keys look random; examples such as abcdef123456, xxxx or your-key-here do not.
function looksRandom(value) {
  if (!/\d/.test(value) || !/[A-Za-z]/.test(value) || EXAMPLE.test(value)) return false;
  const counts = new Map();
  let ordered = 0;
  for (let i = 0; i < value.length; i++) {
    counts.set(value[i], (counts.get(value[i]) || 0) + 1);
    const step = i ? value.charCodeAt(i) - value.charCodeAt(i - 1) : 9;
    if (step === 0 || step === 1) ordered++;
  }
  let entropy = 0;
  for (const n of counts.values()) entropy -= n / value.length * Math.log2(n / value.length);
  return entropy >= 3 && ordered / value.length < 0.35;
}

function knownValues(env) {
  return Object.entries(env)
    .filter(([name, value]) => SECRET_NAME.test(name) && typeof value === 'string'
      && !/\s|^[~./]|^[A-Za-z]:[\\/]|:\/\//.test(value) && (value.length >= 16 || (value.length >= 8 && looksRandom(value))))
    .sort((a, b) => b[1].length - a[1].length);
}

function createMasker(env = process.env) {
  const known = knownValues(env);
  const found = new Set();
  const hide = (name, value) => { found.add(value); return `[harness-hidden:${/^\w[\w-]{0,60}$/.test(name) ? name : 'secret'}]`; };
  function text(input) {
    let out = input.replace(PRIVATE_KEY, value => hide('private-key', value));
    for (const [name, value] of known) if (out.includes(value)) out = out.split(value).join(hide(name, value));
    out = out.replace(ASSIGNED, (all, ...g) => {
      const [name, between, value] = g[0] ? g : g[3] ? g.slice(3) : g.slice(6);
      return ASSIGNED_NAME.test(name) && looksRandom(value) ? `${name}${between}${hide(name, value)}` : all;
    });
    for (const [name, shape] of SHAPES) out = out.replace(shape, value => looksRandom(value) ? hide(name, value) : value);
    return out;
  }
  // Same shape back: a host drops a replacement whose shape differs. An image is left as it is.
  function value(input, depth = 0) {
    if (typeof input === 'string') return text(input);
    if (!input || typeof input !== 'object' || input.type === 'image') return input;
    if (depth > 100) return flat(input);
    if (Array.isArray(input)) return input.map(item => value(item, depth + 1));
    return Object.fromEntries(Object.entries(input).map(([k, v]) => [text(k), value(v, depth + 1)]));
  }
  function flat(input) {
    const before = found.size;
    let out;
    try { out = text(JSON.stringify(input)); } catch { return hide('nested-data', 'nested-data'); }
    return found.size > before ? out : input;
  }
  return { value, count: () => found.size };
}

module.exports = { createMasker, PLACEHOLDER };

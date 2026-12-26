'use strict';
// Finds secret values in tool output. It looks at the output, not the command: real leaks came from a
// process list and a dumped object, which no list of dangerous commands would name.

const PLACEHOLDER = /\[harness-hidden:[\w-]+\]/;
const SECRET_NAME = /(?:^|_)(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|PAT|CREDENTIALS?)(?:_|$)|APIKEY/i;
const SHAPES = [
  ['api-key', /\bsk-(?:or-v1-|ant-|proj-|svcacct-)?[A-Za-z0-9_-]{32,}/g],
  ['nvidia-key', /\bnvapi-[A-Za-z0-9_-]{32,}/g],
  ['google-key', /\bAIza[A-Za-z0-9_-]{35}|\bAQ\.[A-Za-z0-9_-]{30,}/g],
  ['github-token', /\bgh[pousr]_[A-Za-z0-9]{36,}|\bgithub_pat_[A-Za-z0-9_]{60,}/g],
  ['gitlab-token', /\bglpat-[A-Za-z0-9_-]{20,}/g],
  ['npm-token', /\bnpm_[A-Za-z0-9]{36}\b/g],
  ['huggingface-token', /\bhf_[A-Za-z0-9]{30,}/g],
  ['slack-token', /\bxox[abeprs]-[A-Za-z0-9-]{20,}/g],
  ['aws-key-id', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
];
const PRIVATE_KEY = /-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]{0,30}PRIVATE KEY-----|$)/g;
// NAME=value, NAME="value" and "NAME":"value" (also with escaped quotes), for upper-case names that hold a secret.
const ASSIGNED = /\b([A-Z][A-Z0-9_]{0,80})(\\?"\s?:\s?\\?"|=\\?["']?)([A-Za-z0-9_\-+/=.~]{16,})/g;
const ASSIGNED_NAME = /(?:API_?KEY|ACCESS_KEY|PRIVATE_KEY|SECRET|TOKEN|PASSWORD|PASSWD)(?:_|$)/;

// Real keys look random; examples such as abcdef123456, xxxx or your-key-here do not.
function looksRandom(value) {
  if (!/\d/.test(value) || !/[A-Za-z]/.test(value)) return false;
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
    .filter(([name, value]) => SECRET_NAME.test(name) && typeof value === 'string' && value.length >= 12
      && !/\s|^[~./]|^[A-Za-z]:[\\/]|:\/\//.test(value) && looksRandom(value))
    .sort((a, b) => b[1].length - a[1].length);
}

function createMasker(env = process.env) {
  const known = knownValues(env);
  const found = new Set();
  const hide = (name, value) => { found.add(value); return `[harness-hidden:${name}]`; };
  function text(input) {
    let out = input.replace(PRIVATE_KEY, value => hide('private-key', value));
    for (const [name, value] of known) if (out.includes(value)) out = out.split(value).join(hide(name, value));
    out = out.replace(ASSIGNED, (all, name, between, value) =>
      ASSIGNED_NAME.test(name) && looksRandom(value) ? `${name}${between}${hide(name, value)}` : all);
    for (const [name, shape] of SHAPES) out = out.replace(shape, value => looksRandom(value) ? hide(name, value) : value);
    return out;
  }
  // Same shape back: a host drops a replacement whose shape differs.
  function value(input, key) {
    if (typeof input === 'string') return key === 'base64' || key === 'data' ? input : text(input);
    if (Array.isArray(input)) return input.map(item => value(item));
    if (input && typeof input === 'object') return Object.fromEntries(Object.entries(input).map(([k, v]) => [k, value(v, k)]));
    return input;
  }
  return { value, count: () => found.size };
}

module.exports = { createMasker, PLACEHOLDER };

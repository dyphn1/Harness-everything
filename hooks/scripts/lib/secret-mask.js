'use strict';
// Finds secret values in tool output. It looks at the output, not the command: real leaks came from a
// process list and a dumped object, which no list of dangerous commands would name.

const fs = require('node:fs');

const SECRET_NAME = /(?:^|_)(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|PAT|CREDENTIALS?)(?:_|$)|APIKEY/i;
// These describe a secret and are none.
const ABOUT_SECRET = /_(?:LIMIT|COUNT|SIZE|LENGTH|TTL|AT|EXPIRY|EXPIRES|EXPIRATION|TYPE|NAME|ID|PATH|FILE|DIR|HOST|VERSION)$/i;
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
// NAME=value, NAME="value", NAME='value' and "NAME":"value", the last one also inside a JSON text with escaped
// quotes. A quoted value ends at its quote, another one at a space or a separator, so no part is left over.
const ASSIGNED = /\b([A-Z][A-Z0-9_]{0,80})(?:(?:\\"\s?:\s?\\"|=\\")([^"\\\r\n]{12,4096})|(?:"\s?:\s?"|=")((?:[^"\\\r\n]|\\[^\r\n]){12,4096})|='([^'\r\n]{12,4096})|=([^\s"'`;,|<>\\]{12,4096}))/g;
const ASSIGNED_NAME = /(?:API_?KEY|ACCESS_KEY|PRIVATE_KEY|SECRET|TOKEN|PASSWORD|PASSWD|(?:^|_)PAT)(?:_|$)/;
const EXAMPLE = /^(?:\$|%|<|process\.env|change-?me|\[harness-hidden:)|(?:^|[-_])(?:example|sample|dummy|placeholder|your)(?:[-_]|$)/i;

// Real keys look random; examples such as abcdef123456, xxxx or your-key-here do not.
function looksRandom(value) {
  return /\d/.test(value) && /[A-Za-z]/.test(value) && !/^\d{4}-\d\d-\d\d/.test(value) && !looksMadeUp(value);
}

function looksMadeUp(value) {
  if (EXAMPLE.test(value)) return true;
  const counts = new Map();
  let ordered = 0;
  for (let i = 0; i < value.length; i++) {
    counts.set(value[i], (counts.get(value[i]) || 0) + 1);
    const step = i ? value.charCodeAt(i) - value.charCodeAt(i - 1) : 9;
    if (step === 0 || step === 1) ordered++;
  }
  let entropy = 0;
  for (const n of counts.values()) entropy -= n / value.length * Math.log2(n / value.length);
  return entropy < 3 || ordered / value.length >= 0.35;
}

function knownValues(env) {
  return Object.entries(env).filter(([name, value]) => SECRET_NAME.test(name) && !ABOUT_SECRET.test(name)
    && typeof value === 'string' && (value.length >= 16 || (value.length >= 8 && /\d/.test(value) && /[A-Za-z]/.test(value)))
    && !(/^[~./]|^[A-Za-z]:[\\/]/.test(value) && fs.existsSync(value)));
}

// Every text in a result, property names included. Images are left out. No recursion: a result can be very deep.
function texts(result) {
  const found = [], open = [result];
  while (open.length) {
    const item = open.pop();
    if (typeof item === 'string') found.push(item);
    else if (item && typeof item === 'object' && item.type !== 'image' && item.isImage !== true) {
      for (const [key, value] of Object.entries(item)) { if (!Array.isArray(item)) found.push(key); open.push(value); }
    }
  }
  return found;
}

// Map of secret value -> placeholder. Two secrets with one name get different placeholders.
function findSecrets(result, env = process.env) {
  const known = knownValues(env);
  const secrets = new Map(), used = new Map();
  const add = (name, value) => {
    if (secrets.has(value)) return;
    const label = /^\w[\w-]{0,60}$/.test(name) ? name : 'secret';
    const n = (used.get(label) || 0) + 1;
    used.set(label, n);
    secrets.set(value, `[harness-hidden:${label}${n > 1 ? `-${n}` : ''}]`);
  };
  for (const text of texts(result)) {
    for (const [name, value] of known) if (text.includes(value)) add(name, value);
    for (const [value] of text.matchAll(PRIVATE_KEY)) add('private-key', value);
    for (const [, name, ...values] of text.matchAll(ASSIGNED)) {
      const value = values.find(Boolean);
      if (ASSIGNED_NAME.test(name) && !ABOUT_SECRET.test(name) && looksRandom(value)) add(name, value);
    }
    for (const [name, shape] of SHAPES) for (const [value] of text.matchAll(shape)) {
      // A bare sk- also begins ordinary names with dashes; the other prefixes are proof enough.
      if (/^sk-(?!(?:or-v1|ant|proj|svcacct)-)/.test(value) ? looksRandom(value) : !looksMadeUp(value)) add(name, value);
    }
  }
  return secrets;
}

// Replaces in the JSON text of the result, so its shape stays and every occurrence goes.
function hide(result, secrets) {
  let json = JSON.stringify(result);
  for (const [value, placeholder] of [...secrets].sort((a, b) => b[0].length - a[0].length)) {
    json = json.split(JSON.stringify(value).slice(1, -1)).join(placeholder);
  }
  return JSON.parse(json);
}

module.exports = { findSecrets, hide };

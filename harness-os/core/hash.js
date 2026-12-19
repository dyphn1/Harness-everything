'use strict';

const crypto = require('crypto');

function sha256(value) {
  return crypto.createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
}

// Same 16-hex key the reference branch uses for hashed file paths, so migrated facts keep their keys.
function sha16(value) {
  return sha256(String(value)).slice(0, 16);
}

// Stable JSON: object keys sorted, so a hash of a record does not depend on insertion order.
function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

module.exports = { sha256, sha16, stableStringify };

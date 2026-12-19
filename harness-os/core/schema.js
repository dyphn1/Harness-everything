'use strict';

// A deliberately small JSON Schema validator (draft 2020-12 subset), so Harness OS stays
// dependency-free like the rest of the package. Supported keywords: type, const, enum, required,
// properties, additionalProperties (boolean), items, minItems, minLength, minimum, pattern,
// oneOf, $ref to "#/$defs/<name>". Anything else in a schema is rejected, so a schema can never
// look stricter than the validator really is.

const fs = require('fs');
const path = require('path');
const { ContractError } = require('./errors');

const SCHEMA_DIR = path.join(__dirname, '..', 'schemas');
const SUPPORTED = new Set([
  '$schema', '$id', '$defs', '$ref', 'title', 'description', 'type', 'const', 'enum', 'required',
  'properties', 'additionalProperties', 'items', 'minItems', 'minLength', 'minimum', 'pattern', 'oneOf',
]);

const cache = new Map();

function loadSchema(name) {
  if (!cache.has(name)) {
    const file = path.join(SCHEMA_DIR, `${name}.schema.json`);
    const schema = JSON.parse(fs.readFileSync(file, 'utf8'));
    assertSupported(schema, name);
    cache.set(name, schema);
  }
  return cache.get(name);
}

function assertSupported(node, where) {
  if (!node || typeof node !== 'object') return;
  for (const key of Object.keys(node)) {
    if (!SUPPORTED.has(key)) throw new ContractError(`schema ${where} uses unsupported keyword "${key}"`);
  }
  for (const sub of Object.values(node.properties || {})) assertSupported(sub, where);
  for (const sub of Object.values(node.$defs || {})) assertSupported(sub, where);
  if (node.items) assertSupported(node.items, where);
  for (const sub of node.oneOf || []) assertSupported(sub, where);
}

function typeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (Number.isInteger(value)) return 'integer';
  return typeof value;
}

function typeMatches(value, type) {
  const actual = typeOf(value);
  if (type === 'number') return actual === 'number' || actual === 'integer';
  return actual === type;
}

function check(value, schema, root, at, errors) {
  if (schema.$ref) {
    const name = schema.$ref.replace(/^#\/\$defs\//, '');
    const target = root.$defs && root.$defs[name];
    if (!target) { errors.push(`${at}: unresolved $ref ${schema.$ref}`); return; }
    check(value, target, root, at, errors);
    return;
  }
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some(type => typeMatches(value, type))) {
      errors.push(`${at}: expected ${types.join('|')}, got ${typeOf(value)}`);
      return;
    }
  }
  if ('const' in schema && value !== schema.const) errors.push(`${at}: must equal ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${at}: ${JSON.stringify(value)} is not one of ${schema.enum.join(', ')}`);
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push(`${at}: shorter than ${schema.minLength}`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(`${at}: does not match ${schema.pattern}`);
  }
  if (typeof value === 'number' && schema.minimum !== undefined && value < schema.minimum) errors.push(`${at}: below ${schema.minimum}`);
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${at}: fewer than ${schema.minItems} items`);
    if (schema.items) value.forEach((item, index) => check(item, schema.items, root, `${at}[${index}]`, errors));
  }
  if (typeOf(value) === 'object') {
    for (const key of schema.required || []) if (!(key in value)) errors.push(`${at}: missing ${key}`);
    const props = schema.properties || {};
    for (const [key, sub] of Object.entries(value)) {
      if (props[key]) check(sub, props[key], root, `${at}.${key}`, errors);
      else if (schema.additionalProperties === false) errors.push(`${at}: unexpected property ${key}`);
    }
  }
  if (schema.oneOf) {
    const matches = schema.oneOf.filter(sub => { const e = []; check(value, sub, root, at, e); return e.length === 0; });
    if (matches.length !== 1) errors.push(`${at}: matches ${matches.length} of oneOf (expected exactly 1)`);
  }
}

function validate(name, value) {
  const schema = loadSchema(name);
  const errors = [];
  check(value, schema, schema, '$', errors);
  return { ok: errors.length === 0, errors };
}

function assertValid(name, value) {
  const result = validate(name, value);
  if (!result.ok) throw new ContractError(`invalid ${name}`, result.errors);
  return value;
}

function listSchemas() {
  return fs.readdirSync(SCHEMA_DIR).filter(file => file.endsWith('.schema.json')).map(file => file.replace(/\.schema\.json$/, '')).sort();
}

module.exports = { validate, assertValid, loadSchema, listSchemas, SCHEMA_DIR };

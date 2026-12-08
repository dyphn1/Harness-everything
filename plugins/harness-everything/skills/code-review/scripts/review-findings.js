#!/usr/bin/env node
'use strict';

// Explicit, opt-in validation for code-review finding JSON. This is advisory
// evidence only; it is not connected to report acceptance, hooks, Stop, or dispatch.
const fs = require('node:fs');
const path = require('node:path');
const diffView = require('./diff-view.js');

const SHA = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i;
const EVIDENCE_TIERS = new Set(['executed', 'source-traced', 'inconclusive']);
const SCOPES = new Set(['in-scope', 'out-of-scope', 'unresolved']);
const SEVERITIES = new Set(['P1', 'P2', 'P3']);
const REVIEW_DISPOSITIONS = new Set([
  'blocker', 'follow-up', 'owner-decision', 'resolved', 'still-open', 'superseded', 'inconclusive',
]);
const ROOT_KEYS = ['schemaVersion', 'reviewedDiff', 'findings'];
const FINDING_KEYS = [
  'id', 'title', 'location', 'violates', 'witness', 'evidenceTier', 'evidenceRef', 'scope',
  'severity', 'reviewDisposition', 'cause', 'suggestion', 'boundary', 'minimalChange',
  'acceptance', 'insideDiff',
];
const REPAIR_FIELDS = ['cause', 'suggestion', 'boundary', 'minimalChange', 'acceptance'];

function diagnostic(pathname, message) {
  return { path: pathname, message };
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function exactKeys(value, allowed, fieldPath, errors) {
  if (!isObject(value)) {
    errors.push(diagnostic(fieldPath, 'must be an object'));
    return false;
  }
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) errors.push(diagnostic(`${fieldPath}.${key}`, 'unknown field'));
  }
  return true;
}

function requiredText(value, fieldPath, errors) {
  if (!nonEmpty(value)) errors.push(diagnostic(fieldPath, 'must be a non-empty string'));
}

function safeRepoPath(value, fieldPath, errors) {
  if (!nonEmpty(value)) {
    errors.push(diagnostic(fieldPath, 'must be a non-empty repository-relative path'));
    return false;
  }
  const parts = value.split('/');
  if (value.startsWith('/') || value.includes('\\') || value.includes(':') || /[\u0000-\u001f\u007f]/.test(value)
    || parts.some(part => part === '' || part === '.' || part === '..')) {
    errors.push(diagnostic(fieldPath, 'must be a portable repository-relative path without traversal'));
    return false;
  }
  return true;
}

function validateBoundary(value, fieldPath, errors) {
  if (!exactKeys(value, ['paths', 'limits'], fieldPath, errors)) return;
  if (!Array.isArray(value.paths) || value.paths.length === 0) {
    errors.push(diagnostic(`${fieldPath}.paths`, 'must be a non-empty array of repository-relative paths'));
  } else {
    value.paths.forEach((item, index) => safeRepoPath(item, `${fieldPath}.paths[${index}]`, errors));
  }
  if (value.limits !== null && !nonEmpty(value.limits)) {
    errors.push(diagnostic(`${fieldPath}.limits`, 'must be a non-empty string or null'));
  }
}

function validateAcceptance(value, fieldPath, errors) {
  if (!exactKeys(value, ['check', 'expected', 'regression'], fieldPath, errors)) return;
  requiredText(value.check, `${fieldPath}.check`, errors);
  requiredText(value.expected, `${fieldPath}.expected`, errors);
  if (!exactKeys(value.regression, ['negative', 'positiveControl'], `${fieldPath}.regression`, errors)) return;
  requiredText(value.regression.negative, `${fieldPath}.regression.negative`, errors);
  requiredText(value.regression.positiveControl, `${fieldPath}.regression.positiveControl`, errors);
}

function validateWitness(value, fieldPath, errors) {
  if (!exactKeys(value, ['start', 'input', 'expected', 'actual', 'positiveControl'], fieldPath, errors)) return;
  for (const key of ['start', 'input', 'expected', 'actual', 'positiveControl']) {
    requiredText(value[key], `${fieldPath}.${key}`, errors);
  }
}

function validateFinding(value, index, errors, ids) {
  const fieldPath = `findings[${index}]`;
  if (!exactKeys(value, FINDING_KEYS, fieldPath, errors)) return;
  if (hasOwn(value, 'insideDiff')) {
    errors.push(diagnostic(`${fieldPath}.insideDiff`, 'is derived by diff-view and must not be supplied'));
  }
  const { id } = value;
  requiredText(id, `${fieldPath}.id`, errors);
  if (nonEmpty(id)) {
    if (ids.has(id)) errors.push(diagnostic(`${fieldPath}.id`, `duplicate id ${JSON.stringify(id)}`));
    ids.add(id);
  }
  requiredText(value.title, `${fieldPath}.title`, errors);

  if (exactKeys(value.location, ['path', 'side', 'line'], `${fieldPath}.location`, errors)) {
    safeRepoPath(value.location.path, `${fieldPath}.location.path`, errors);
    if (!['old', 'new'].includes(value.location.side)) {
      errors.push(diagnostic(`${fieldPath}.location.side`, 'must be "old" or "new"'));
    }
    if (!Number.isSafeInteger(value.location.line) || value.location.line < 1) {
      errors.push(diagnostic(`${fieldPath}.location.line`, 'must be a positive safe integer'));
    }
  }

  if (value.violates !== null && !nonEmpty(value.violates)) {
    errors.push(diagnostic(`${fieldPath}.violates`, 'must be a non-empty anchor clause or null'));
  }
  validateWitness(value.witness, `${fieldPath}.witness`, errors);
  if (!EVIDENCE_TIERS.has(value.evidenceTier)) {
    errors.push(diagnostic(`${fieldPath}.evidenceTier`, 'must be executed, source-traced, or inconclusive'));
  }
  requiredText(value.evidenceRef, `${fieldPath}.evidenceRef`, errors);
  if (!SCOPES.has(value.scope)) errors.push(diagnostic(`${fieldPath}.scope`, 'must be in-scope, out-of-scope, or unresolved'));
  if (!SEVERITIES.has(value.severity)) errors.push(diagnostic(`${fieldPath}.severity`, 'must be P1, P2, or P3'));
  if (!REVIEW_DISPOSITIONS.has(value.reviewDisposition)) {
    errors.push(diagnostic(`${fieldPath}.reviewDisposition`, 'is not a supported review disposition'));
  }

  const mayBeUnresolved = value.scope === 'unresolved' || value.evidenceTier === 'inconclusive';
  if (value.scope === 'unresolved' && value.violates !== null) {
    errors.push(diagnostic(`${fieldPath}.violates`, 'must be null when scope is unresolved'));
  } else if (value.scope !== 'unresolved' && !nonEmpty(value.violates)) {
    errors.push(diagnostic(`${fieldPath}.violates`, 'must quote the applicable anchor clause'));
  }

  for (const key of REPAIR_FIELDS) {
    const repairPath = `${fieldPath}.${key}`;
    if (mayBeUnresolved && value[key] === null) continue;
    if (key === 'boundary') validateBoundary(value[key], repairPath, errors);
    else if (key === 'acceptance') validateAcceptance(value[key], repairPath, errors);
    else requiredText(value[key], repairPath, errors);
  }
}

function validateShape(document) {
  const errors = [];
  if (!exactKeys(document, ROOT_KEYS, '$', errors)) return errors;
  if (document.schemaVersion !== 1) errors.push(diagnostic('schemaVersion', 'must equal 1'));
  if (exactKeys(document.reviewedDiff, ['base', 'head'], 'reviewedDiff', errors)) {
    for (const key of ['base', 'head']) {
      if (typeof document.reviewedDiff[key] !== 'string' || !SHA.test(document.reviewedDiff[key])) {
        errors.push(diagnostic(`reviewedDiff.${key}`, 'must be a resolved 40- or 64-character commit id'));
      }
    }
  }
  if (!Array.isArray(document.findings)) errors.push(diagnostic('findings', 'must be an array'));
  else {
    const ids = new Set();
    document.findings.forEach((finding, index) => validateFinding(finding, index, errors, ids));
  }
  return errors;
}

function citeFor(finding) {
  const { path: repoPath, side, line } = finding.location;
  return `${repoPath}:${side}:${line}`;
}

function checkReview({ document, base, head, repo = process.cwd() } = {}) {
  const errors = validateShape(document);
  if (typeof base !== 'string' || !base) errors.push(diagnostic('--base', 'is required'));
  if (typeof head !== 'string' || !head) errors.push(diagnostic('--head', 'is required'));
  if (errors.length) return { ok: false, diagnostics: errors };

  let view;
  try {
    view = diffView.buildDiffView({
      cwd: repo,
      base,
      head,
      cites: document.findings.map(citeFor),
    });
  } catch (error) {
    if (error instanceof diffView.DiffViewError && error.exitCode === 2) {
      return { ok: false, diagnostics: [diagnostic('findings[].location', error.message)] };
    }
    if (!(error instanceof diffView.DiffViewError) || error.exitCode !== 1) {
      return { ok: false, diagnostics: [diagnostic('reviewedDiff', `could not check Git/diff evidence: ${error.message}`)] };
    }
    const reason = error.message;
    const normalized = {
      ...document,
      findings: document.findings.map(finding => ({
        ...finding,
        insideDiff: { status: 'unchecked', diagnostic: reason },
      })),
    };
    return {
      ok: true,
      verification: 'unchecked',
      diagnostics: [diagnostic('reviewedDiff', `Git/diff evidence unavailable: ${reason}`)],
      report: normalized,
    };
  }

  if (document.reviewedDiff.base.toLowerCase() !== view.base.toLowerCase()) {
    errors.push(diagnostic('reviewedDiff.base', `does not match resolved --base (${view.base})`));
  }
  if (document.reviewedDiff.head.toLowerCase() !== view.head.toLowerCase()) {
    errors.push(diagnostic('reviewedDiff.head', `does not match resolved --head (${view.head})`));
  }
  if (errors.length) return { ok: false, diagnostics: errors };

  const cites = new Map(view.cites.map(cite => [`${cite.path}\0${cite.side}\0${cite.line}`, cite]));
  const normalized = {
    ...document,
    reviewedDiff: { base: view.base, head: view.head },
    findings: document.findings.map(finding => {
      const cite = cites.get(`${finding.location.path}\0${finding.location.side}\0${finding.location.line}`);
      return { ...finding, insideDiff: cite.intersects };
    }),
  };
  return { ok: true, verification: 'checked', diagnostics: [], report: normalized };
}

function parseArgs(argv) {
  const options = { command: null, file: null, base: null, head: null, repo: process.cwd(), json: false };
  let index = 0;
  if (argv[index] === 'check') options.command = argv[index++];
  for (; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--json') {
      options.json = true;
      continue;
    }
    if (!['--file', '--base', '--head', '--repo'].includes(arg)) throw new Error(`unknown argument ${JSON.stringify(arg)}`);
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`${arg} needs a value`);
    options[arg.slice(2)] = value;
    index += 1;
  }
  if (options.command !== 'check') throw new Error('expected command: check');
  if (!options.file) throw new Error('--file is required');
  if (!options.base) throw new Error('--base is required');
  if (!options.head) throw new Error('--head is required');
  return options;
}

function main(argv, io = {}) {
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    const result = { ok: false, diagnostics: [diagnostic('$', error.message)] };
    if (argv.includes('--json')) stdout.write(`${JSON.stringify(result)}\n`);
    else stderr.write(`review-findings: ${error.message}\n`);
    return 2;
  }

  let document;
  try {
    document = JSON.parse(fs.readFileSync(options.file, 'utf8'));
  } catch (error) {
    const result = { ok: false, diagnostics: [diagnostic('$', `invalid JSON: ${error.message.split('\n')[0]}`)] };
    if (options.json) stdout.write(`${JSON.stringify(result)}\n`);
    else stderr.write(`review-findings: ${result.diagnostics[0].message}\n`);
    return 2;
  }

  const result = checkReview({ document, base: options.base, head: options.head, repo: path.resolve(options.repo) });
  if (options.json) stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  else if (result.ok) stdout.write(`review-findings: ${result.verification}\n`);
  else stderr.write(`review-findings: ${result.diagnostics.map(item => `${item.path}: ${item.message}`).join('\n')}\n`);
  if (!result.ok) return 2;
  return result.verification === 'unchecked' ? 3 : 0;
}

module.exports = { checkReview, main, validateShape };

if (require.main === module) process.exitCode = main(process.argv.slice(2));

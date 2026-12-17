'use strict';

// What the git floor treats as code, and what may never leave the machine through a public repo.
// Both lists are data so a repo can extend them without touching gate logic.

const CODE_EXTENSIONS = Object.freeze([
  '.js', '.cjs', '.mjs', '.ts', '.tsx', '.jsx', '.py', '.go', '.rs', '.java', '.kt', '.cs', '.rb',
  '.php', '.swift', '.c', '.h', '.cc', '.cpp', '.hpp', '.sh', '.ps1', '.sql',
]);

// Matched against repo-relative paths with forward slashes.
const PRIVATE_DATA_PATTERNS = Object.freeze([
  /(^|\/)zh-routing-eval(\/|$)/,
  /(^|\/)harness-system-one-data(\/|$)/,
  /(^|\/)harness-os\/ledger(\/|$)/,
  /(^|\/)step-facts\.jsonl$/,
  /\.ledger\.jsonl$/,
  /(^|\/)\.harness-os\/(ledger|replays|evals)(\/|$)/,
]);

function isCode(file) {
  const lower = file.toLowerCase();
  return CODE_EXTENSIONS.some(ext => lower.endsWith(ext));
}

function isPrivateData(file) {
  const normalized = file.replace(/\\/g, '/');
  return PRIVATE_DATA_PATTERNS.some(pattern => pattern.test(normalized));
}

module.exports = { CODE_EXTENSIONS, PRIVATE_DATA_PATTERNS, isCode, isPrivateData };

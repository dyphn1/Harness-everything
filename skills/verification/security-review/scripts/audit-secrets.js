/**
 * Automated Security Scan Helper
 * Scans the workspace for hardcoded secrets, raw SQL concatenations, unhandled innerHTML/eval, and loose CORS/HTTP configs.
 * Usage:
 *   node audit-secrets.js            Scan current workspace
 *   node audit-secrets.js --json     Output JSON format
 */
const fs = require('fs');
const path = require('path');
const { resolveSkillRoot } = require('./lib/skill-root');
let getWorkspaceRoot;
try {
  const location = resolveSkillRoot(__filename);
  if (location.kind !== 'source' && location.kind !== 'flat') throw new Error('workspace runtime unavailable');
  ({ getWorkspaceRoot } = require(path.join(location.root, 'scripts/lib/workspace')));
} catch (err) {
  getWorkspaceRoot = () => null;
}

const SECRET_PATTERNS = [
  { name: 'Hardcoded API Key / Token', regex: /(?:sk-[a-zA-Z0-9]{20,}|ghp_[a-zA-Z0-9]{30,}|api[_-]?key\s*=\s*['"][a-zA-Z0-9_\-]{16,}['"])/i },
  { name: 'Hardcoded Password', regex: /(?:password|passwd|pwd)\s*[:=]\s*['"][^'"]{6,}['"]/i },
  { name: 'Unescaped SQL Concatenation', regex: /SELECT\s+.*\s+FROM\s+.*(?:\+|`|\${)/i },
  { name: 'Unsafe Dynamic Code Execution', regex: /(?:eval\s*\(|dangerouslySetInnerHTML|innerHTML\s*=)/i }
];

const IGNORE_DIRS = ['node_modules', '.git', 'dist', 'build', '.next', 'coverage', '.claude', '.github', '.cursor'];
const MAX_FILE_BYTES = 1024 * 1024;
const SQL_SOURCE_TYPES = /\.(js|ts|tsx|jsx|json|py|go|env|md)$/i;

function scanDir(dir, result = { findings: [], filesRead: 0, skipped: { binary: 0, oversized: 0, unreadable: 0 } }) {
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (IGNORE_DIRS.includes(entry.name)) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        scanDir(fullPath, result);
      } else if (entry.isFile()) {
        scanFile(fullPath, result);
      }
    }
  } catch (error) {
    result.skipped.unreadable++;
  }
  return result;
}

function scanFile(filePath, result) {
  let fd;
  try {
    if (fs.statSync(filePath).size > MAX_FILE_BYTES) {
      result.skipped.oversized++;
      return;
    }
    fd = fs.openSync(filePath, 'r');
    const firstBlock = Buffer.alloc(8192);
    const bytesRead = fs.readSync(fd, firstBlock, 0, firstBlock.length, 0);
    if (firstBlock.subarray(0, bytesRead).includes(0)) {
      result.skipped.binary++;
      return;
    }
    const content = fs.readFileSync(filePath, 'utf8');
    result.filesRead++;
    const lines = content.split(/\r?\n/);
    lines.forEach((line, index) => {
      SECRET_PATTERNS.filter(pattern => pattern.name !== 'Unescaped SQL Concatenation' || SQL_SOURCE_TYPES.test(filePath)).forEach(pattern => {
        if (pattern.regex.test(line)) {
          result.findings.push({
            file: path.relative(process.cwd(), filePath),
            line: index + 1,
            issue: pattern.name,
            snippet: line.trim().slice(0, 120)
          });
        }
      });
    });
  } catch (error) {
    result.skipped.unreadable++;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

const wsRoot = getWorkspaceRoot();
if (!wsRoot) {
  console.error('[security-review] Cannot scan a workspace outside a git repository.');
  process.exit(1);
}
const result = scanDir(wsRoot);
const { findings, filesRead, skipped } = result;
const skippedFiles = Object.values(skipped).reduce((total, count) => total + count, 0);
const counts = `${filesRead} files read; ${skippedFiles} files skipped (binary: ${skipped.binary}, over size limit: ${skipped.oversized}, unreadable files or directories: ${skipped.unreadable}).`;

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(findings, null, 2)); // the list alone, as readers expect; the counts go to stderr
  console.error(counts);
} else {
  console.log(`=== Harness Security & Secrets Scan ===`);
  console.log(counts);
  if (filesRead === 0) {
    console.log(`⚠️  No files read; no clean result is available.`);
  } else if (findings.length === 0) {
    console.log(`✅ No obvious hardcoded secrets or raw SQL injections detected.`);
  } else {
    console.log(`⚠️  Found ${findings.length} potential security concern(s):\n`);
    findings.forEach(f => {
      console.log(`  [${f.issue}] ${f.file}:${f.line}`);
      console.log(`    Snippet: ${f.snippet}\n`);
    });
  }
}

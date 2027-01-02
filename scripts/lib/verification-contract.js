'use strict';

const fs = require('fs');
const path = require('path');
const spawnSync = (...args) => require('child_process').spawnSync(...args); // loading it takes 8 ms, and most events start no program

const CONTRACT_RELATIVE = path.join('.harness', 'verify.json');
const CONTRACT_VERSION = 1;
const MAX_TIMEOUT_SEC = 3600;

function runGit(cwd, args) {
  return spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 5000,
  });
}

function findGitRoot(cwd = process.cwd()) {
  const result = runGit(cwd, ['rev-parse', '--show-toplevel']);
  return result.status === 0 ? path.resolve(result.stdout.trim()) : path.resolve(cwd);
}

function within(root, target) {
  const relative = path.relative(path.resolve(root), path.resolve(target));
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep));
}

function resolveContained(root, value, label, { mustExist = true } = {}) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} must be a non-empty relative path`);
  if (path.isAbsolute(value)) throw new Error(`${label} must stay inside the repository`);
  const resolved = path.resolve(root, value);
  if (!within(root, resolved)) throw new Error(`${label} escapes the repository`);
  if (mustExist && !fs.existsSync(resolved)) throw new Error(`${label} does not exist: ${value}`);
  if (mustExist) {
    const physicalRoot = fs.realpathSync.native(path.resolve(root));
    const physicalTarget = fs.realpathSync.native(resolved);
    if (!within(physicalRoot, physicalTarget)) throw new Error(`${label} escapes the repository through a symbolic link`);
    return physicalTarget;
  }
  return resolved;
}

function assertKnownFields(value, allowed, label) {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) throw new Error(`${label} contains unknown field: ${key}`);
  }
}

function readContract(repoRoot) {
  const contractPath = path.join(repoRoot, CONTRACT_RELATIVE);
  if (!fs.existsSync(contractPath)) return null;

  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(contractPath, 'utf8'));
  } catch (error) {
    throw new Error(`verify.json is invalid JSON: ${error.message}`);
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('verify.json must contain a JSON object');
  assertKnownFields(raw, new Set(['version', 'roots', 'checks']), 'verify.json');
  if (raw.version !== CONTRACT_VERSION) throw new Error(`verify.json version must be ${CONTRACT_VERSION}`);
  if (!Array.isArray(raw.checks) || raw.checks.length === 0) throw new Error('verify.json checks must be a non-empty array');

  const rootValues = raw.roots === undefined ? ['.'] : raw.roots;
  if (!Array.isArray(rootValues) || rootValues.length === 0) throw new Error('verify.json roots must be a non-empty array');
  const seenRoots = new Set();
  const roots = rootValues.map((value, index) => {
    const resolved = resolveContained(repoRoot, value, `verify.json roots[${index}]`);
    const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    if (seenRoots.has(key)) throw new Error(`verify.json has duplicate root: ${value}`);
    seenRoots.add(key);
    return { declared: value, path: resolved };
  });

  const ids = new Set();
  const checks = raw.checks.map((check, index) => {
    if (!check || typeof check !== 'object' || Array.isArray(check)) throw new Error(`verify.json checks[${index}] must be an object`);
    assertKnownFields(check, new Set(['id', 'run', 'cwd', 'timeoutSec']), `verify.json checks[${index}]`);
    if (typeof check.id !== 'string' || !check.id.trim()) throw new Error(`verify.json checks[${index}].id must be non-empty`);
    if (ids.has(check.id)) throw new Error(`verify.json check id is duplicated: ${check.id}`);
    ids.add(check.id);
    if (typeof check.run !== 'string' || !check.run.trim()) throw new Error(`verify.json checks[${index}].run must be non-empty`);
    const cwdValue = check.cwd === undefined ? '.' : check.cwd;
    const cwd = resolveContained(repoRoot, cwdValue, `verify.json checks[${index}].cwd`);
    const timeoutSec = check.timeoutSec === undefined ? 600 : check.timeoutSec;
    if (!Number.isInteger(timeoutSec) || timeoutSec < 1 || timeoutSec > MAX_TIMEOUT_SEC) {
      throw new Error(`verify.json checks[${index}].timeoutSec must be an integer from 1 to ${MAX_TIMEOUT_SEC}`);
    }
    return {
      id: check.id,
      run: check.run.trim(),
      cwd,
      cwdDeclared: cwdValue,
      timeoutSec,
      source: 'contract',
    };
  });

  for (const check of checks) {
    const owners = roots.filter(root => within(root.path, check.cwd))
      .sort((a, b) => b.path.length - a.path.length);
    if (!owners.length) throw new Error(`verify.json check ${check.id} cwd is outside declared roots`);
    check.root = owners[0].path;
  }

  return { path: contractPath, roots, checks };
}

function detectRunner(dir) {
  if (fs.existsSync(path.join(dir, 'pnpm-lock.yaml'))) return 'pnpm';
  if (fs.existsSync(path.join(dir, 'yarn.lock'))) return 'yarn';
  if (fs.existsSync(path.join(dir, 'bun.lockb')) || fs.existsSync(path.join(dir, 'bun.lock'))) return 'bun';
  return 'npm';
}

function packageCommand(runner, name) {
  return `${runner} run ${name}`;
}

function addCandidate(list, seen, candidate) {
  const key = [candidate.source, candidate.run, candidate.cwd].join('\0');
  if (seen.has(key)) return;
  seen.add(key);
  list.push(candidate);
}

function readTextIfExists(file) {
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
}

function detectRoot(root) {
  const checks = [];
  const candidates = [];
  const seen = new Set();
  const pkgPath = path.join(root, 'package.json');

  if (fs.existsSync(pkgPath)) {
    let pkg;
    try {
      pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    } catch (error) {
      throw new Error(`package.json at ${root} is unreadable/invalid JSON (${error.message})`);
    }
    const scripts = pkg && typeof pkg === 'object' && pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {};
    const runner = detectRunner(root);
    for (const name of ['lint', 'test']) {
      const script = scripts[name];
      if (typeof script === 'string' && script.trim() && !/no test specified/i.test(script)) {
        checks.push({
          id: `package-${name}`,
          run: packageCommand(runner, name),
          cwd: root,
          timeoutSec: 600,
          source: 'package-auto',
          root,
        });
      }
    }
    for (const name of ['check', 'typecheck', 'verify', 'build']) {
      const script = scripts[name];
      if (typeof script === 'string' && script.trim()) {
        addCandidate(candidates, seen, { source: `package:${name}`, run: packageCommand(runner, name), cwd: root });
      }
    }
  }

  if (fs.existsSync(path.join(root, '.pre-commit-config.yaml')) || fs.existsSync(path.join(root, '.pre-commit-config.yml'))) {
    addCandidate(candidates, seen, { source: 'pre-commit', run: 'pre-commit run --all-files', cwd: root });
  }

  const makeText = readTextIfExists(path.join(root, 'Makefile'));
  if (makeText) {
    const targets = new Set([...makeText.matchAll(/^([A-Za-z0-9_.-]+)\s*:(?![=])/gm)].map(match => match[1]));
    for (const target of ['test', 'check', 'lint', 'ci']) {
      if (targets.has(target)) addCandidate(candidates, seen, { source: 'make', run: `make ${target}`, cwd: root });
    }
  }

  const justText = readTextIfExists(path.join(root, 'justfile')) || readTextIfExists(path.join(root, 'Justfile'));
  if (justText) {
    const recipes = new Set([...justText.matchAll(/^([A-Za-z0-9_-]+)\s*(?:[^:=\r\n]*)?:\s*$/gm)].map(match => match[1]));
    for (const recipe of ['test', 'check', 'ci']) {
      if (recipes.has(recipe)) addCandidate(candidates, seen, { source: 'just', run: `just ${recipe}`, cwd: root });
    }
  }

  const pyproject = readTextIfExists(path.join(root, 'pyproject.toml'));
  if (/\[tool\.pytest(?:\.|\])/m.test(pyproject)) {
    addCandidate(candidates, seen, { source: 'pyproject:pytest', run: 'pytest', cwd: root });
    addCandidate(candidates, seen, { source: 'pyproject:pytest', run: 'uv run pytest', cwd: root });
  }
  if (/\[tool\.ruff(?:\.|\])/m.test(pyproject)) {
    addCandidate(candidates, seen, { source: 'pyproject:ruff', run: 'ruff check .', cwd: root });
    addCandidate(candidates, seen, { source: 'pyproject:ruff', run: 'uv run ruff check .', cwd: root });
  }
  if (fs.existsSync(path.join(root, 'tsconfig.json'))) addCandidate(candidates, seen, { source: 'typescript', run: 'npx tsc --noEmit', cwd: root });
  if (['eslint.config.js', 'eslint.config.mjs', 'eslint.config.cjs', '.eslintrc', '.eslintrc.json', '.eslintrc.js', '.eslintrc.cjs'].some(name => fs.existsSync(path.join(root, name)))) {
    addCandidate(candidates, seen, { source: 'eslint', run: 'npx eslint .', cwd: root });
  }
  if (fs.existsSync(path.join(root, 'tox.ini'))) addCandidate(candidates, seen, { source: 'tox', run: 'tox', cwd: root });
  if (fs.existsSync(path.join(root, 'noxfile.py'))) addCandidate(candidates, seen, { source: 'nox', run: 'nox', cwd: root });
  if (fs.existsSync(path.join(root, 'mkdocs.yml')) || fs.existsSync(path.join(root, 'mkdocs.yaml'))) {
    addCandidate(candidates, seen, { source: 'mkdocs', run: 'mkdocs build --strict', cwd: root });
    if (/\[tool\.poetry(?:\.|\])/m.test(pyproject)) {
      addCandidate(candidates, seen, { source: 'mkdocs:poetry', run: 'poetry run mkdocs build --strict', cwd: root });
    }
  }
  if (fs.existsSync(path.join(root, 'Cargo.toml'))) addCandidate(candidates, seen, { source: 'cargo', run: 'cargo test', cwd: root });
  if (fs.existsSync(path.join(root, 'go.mod'))) addCandidate(candidates, seen, { source: 'go', run: 'go test ./...', cwd: root });

  if (hasCommitHook(root)) {
    addCandidate(candidates, seen, { source: 'git-hook', run: 'git commit (pre-commit hook configured)', cwd: root });
  }

  return { checks, candidates };
}

function enumerateSubmoduleRoots(repoRoot) {
  const roots = [path.resolve(repoRoot)];
  const result = runGit(repoRoot, ['submodule', 'status', '--recursive']);
  if (result.status !== 0 || !result.stdout.trim()) return roots;
  for (const line of result.stdout.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const match = line.match(/^[ +-U]?([0-9a-fA-F]{40,64})\s+(.+?)(?:\s+\(.+\))?$/);
    if (!match) continue;
    const candidate = path.resolve(repoRoot, match[2]);
    if (within(repoRoot, candidate) && fs.existsSync(candidate)) roots.push(candidate);
  }
  return [...new Set(roots)];
}

function hookIsRunnable(stat, platform = process.platform) {
  return !!stat && stat.isFile() && (platform === 'win32' || (stat.mode & 0o111) !== 0);
}

function hasCommitHook(repoRoot, platform = process.platform) {
  const result = runGit(repoRoot, ['rev-parse', '--git-path', 'hooks/pre-commit']);
  if (result.status !== 0) return false;
  const value = result.stdout.trim();
  if (!value) return false;
  const hook = path.isAbsolute(value) ? value : path.resolve(repoRoot, value);
  let stat;
  try { stat = fs.statSync(hook); }
  catch (_) { return false; }
  return hookIsRunnable(stat, platform);
}

function normalizeCommand(command) {
  return String(command || '').trim().replace(/\s+/g, ' ');
}

// Same rule as hooks/scripts/lib/command-name.js. This file also runs alone, so it keeps its own copy;
// ci/routing-command-name-behavior.test.js compares them.
function stripWindowsEnding(command) {
  return String(command || '').replace(/^([\w+-][\w.+-]*)\.(?:exe|cmd|bat|com)(?=\s|$)/i, (_, name) => name.toLowerCase());
}

function hasControlOperators(command) {
  return /(?:&&|\|\||[;|\r\n])/.test(command);
}

function commandMatches(command, expected) {
  const actual = normalizeCommand(command);
  const target = normalizeCommand(expected);
  if (!actual || !target || hasControlOperators(actual)) return false;
  const normalizedActual = stripWindowsEnding(actual);
  const normalizedTarget = stripWindowsEnding(target);
  return normalizedActual === normalizedTarget || normalizedActual.startsWith(normalizedTarget + ' ');
}

function isGitCommit(command) {
  const actual = normalizeCommand(command);
  return /^git\s+commit(?:\s|$)/i.test(actual);
}

function bypassesHooks(command) {
  const actual = normalizeCommand(command);
  if (/(?:^|\s)--no-verify(?:\s|$)/i.test(actual) || /(?:^|\s)-n(?:\s|$)/.test(actual)) return true;

  // Git accepts boolean short options in clusters, e.g. `git commit -an`.
  // Treat a cluster containing -n as hook bypass only when every clustered
  // option is a no-argument commit flag; this avoids mistaking attached
  // arguments such as `-S<key>` or `-m<message>` for --no-verify.
  return actual.split(/\s+/).some(token =>
    /^-[avqseipon]+$/i.test(token) && token.length > 2 && token.slice(1).toLowerCase().includes('n')
  );
}

const NODE_TEST_RE = /^node\s+--test(?:\s|$)/i;
const DOC_BUILD_RE = /^(?:(?:uv|poetry)\s+run\s+mkdocs(?:\.exe)?\s+build|(?:(?:\.?[/\\])?(?:\.?venv|env)[/\\](?:Scripts|bin)[/\\])?(?:mkdocs(?:\.exe)?\s+build|sphinx-build(?:\.exe)?))(?:\s|$)/i;

// `go build -n` prints what it would do; the others print help or a version.
const GO_CARGO_INFO_RE = /^(?:go\s(?:.*\s)?-(?:n|h)|(?:go|cargo)\s(?:.*\s)?(?:--?help|--version|-h|-V))(?:\s|$)/;

function isVerifierInfoQuery(command) {
  if (GO_CARGO_INFO_RE.test(command.split(/\s--\s/)[0])) return true;
  const nodeTest = NODE_TEST_RE.exec(command);
  const verifier = nodeTest || DOC_BUILD_RE.exec(command);
  if (!verifier) return false;

  // Keep quoted argument values together, while recognizing quoted switches.
  const args = command.slice(verifier[0].length).match(/(?:[^\s"'\x60\\]|\\.|\x60.|"[^"]*"|'[^']*')+/g) || [];
  const options = args.map(arg => arg.replace(/["']/g, '').replace(/(?:\\|\x60)(?=[A-Za-z-])/g, ''));
  if (options[0] === '-M' && options[1] === 'help' && /sphinx-build(?:\.exe)?\s*$/i.test(verifier[0])) return true;
  const versionFlag = nodeTest ? '-v' : '-V';
  return options.some(option =>
    option === '--help' || option === '--version' || option === '-h' || option === versionFlag
  );
}

function legacyVerificationCommand(command) {
  const value = stripWindowsEnding(normalizeCommand(command));
  if (isVerifierInfoQuery(value)) return false;
  if (NODE_TEST_RE.test(value) || DOC_BUILD_RE.test(value)) return true;
  return /^(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:test|lint|build|typecheck|check|verify)\b|npx\s+(?:jest|vitest|mocha|tsc|eslint)\b|(?:jest|vitest|mocha|pytest|rspec|phpunit)\b|(?:uv|poetry)\s+run\s+(?:pytest|ruff)\b|(?:make|just)\s+(?:test|check|lint|ci)\b|cargo\s+(?:test|check|clippy|build|nextest\s+run)\b|go\s+(?:test|vet|build)\b|dotnet\s+(?:test|build)\b)/i.test(value);
}

// The commands of detectRoot that legacyVerificationCommand does not know. ci/verify-command-detect-behavior.test.js compares the two.
const DETECTED_ONLY_RE = /^(?:pre-commit|ruff|tox|nox)(?:\s|$)/;

function verificationCommandSet(cwd, options = {}) {
  const repoRoot = path.resolve(options.root || findGitRoot(cwd));
  let contract = null;
  try { contract = readContract(repoRoot); }
  catch (error) {
    // The verify gate treats an invalid authoritative contract as FAILED.
    // Preserve that fail-closed state here instead of falling through to
    // legacy recognition and manufacturing contradictory verification evidence.
    return {
      repoRoot,
      contract: null,
      contractInvalid: true,
      contractError: error && error.message ? error.message : String(error),
      commands: [],
      commitHookDeclared: false,
    };
  }

  if (contract) {
    return {
      repoRoot,
      contract,
      contractInvalid: false,
      commands: contract.checks.map(check => check.run),
      checks: contract.checks.map(check => ({ run: check.run, cwd: check.cwd })),
      commitHookDeclared: contract.checks.some(check => /^pre-commit\s+/i.test(normalizeCommand(check.run))),
    };
  }

  const root = findGitRoot(cwd);
  let detected;
  try { detected = detectRoot(root); }
  catch (_) { detected = { checks: [], candidates: [] }; }
  return {
    repoRoot,
    contract: null,
    contractInvalid: false,
    commands: [
      ...detected.checks.map(check => check.run),
      ...detected.candidates.filter(candidate => candidate.source !== 'git-hook').map(candidate => candidate.run),
    ],
    commitHookDeclared: false,
  };
}

// Hosts such as Claude Code on Windows Bash may prefix a shell call with a
// working-directory prelude: `cd <workspace> && <command>`. Recognize exactly
// one such prelude lexically (never evaluating shell text) and only when the
// target is an existing directory inside the repository root. Only spellings
// whose Bash destination is stable are accepted: absolute paths or explicit
// ./ and ../ relatives, and bare relatives while CDPATH is not set. Option-like
// targets (-, --, -P ...) change cd semantics, so they fail closed. The remaining
// command must be one plain command: no further control operators,
// redirection, substitution, expansion, subshell, or background syntax.
const CWD_PRELUDE_RE = /^cd\s+(?:"([^"]*)"|'([^']*)'|([A-Za-z0-9_./:@%+,-]+))\s*&&\s*([\s\S]+)$/;
// PowerShell 7 must stop on a failed location change before running the
// verifier. Match only a single-quoted filesystem path with explicit flags.
const PS_CWD_PRELUDE_RE = /^Set-Location[ \t]+-LiteralPath[ \t]+'([^'\r\n]+)'[ \t]+-ErrorAction[ \t]+Stop[ \t]*&&[ \t]*([^\r\n]+)$/i;
const UNSAFE_WRAPPED_RE = /[`$<>&|;()\r\n]/;
const UNSAFE_DOUBLE_QUOTED_RE = /[$`!]|\\[\\"$`]|\\$/;

function hostPathToNative(value, platform = process.platform) {
  if (platform !== 'win32') return value;
  const drive = value.match(/^\/([A-Za-z])(?:\/([\s\S]*))?$/);
  return drive ? `${drive[1].toUpperCase()}:\\${(drive[2] || '').replace(/\//g, '\\')}` : value;
}

function stableCdTarget(target, platform = process.platform) {
  if (target.startsWith('-')) return false;
  if (/^\.\.?(?:\/|$)/.test(target)) return true;
  if (/^\w[\w. -]*(?:\/\w[\w. -]*)*\/?$/.test(platform === 'win32' ? target.replace(/\\/g, '/') : target) && !target.endsWith(' ')) return !process.env.CDPATH;
  if (platform === 'win32') {
    if (/^\.\.?\\/.test(target) || /^[A-Za-z]:[\\/]/.test(target)) return true;
    // Git Bash maps only /<drive>/... onto Windows paths; other absolute
    // POSIX paths (/tmp, /usr) are MSYS mounts that Node cannot resolve alike.
    return /^\/[A-Za-z](?:\/|$)/.test(target);
  }
  return target.startsWith('/');
}

function stablePowerShellTarget(target, platform = process.platform) {
  const start = platform === 'win32' ? /^(?:[A-Za-z]:|\.)[/\\]/ : /^(?:\.)?\//;
  if (target === '.') return true;
  if (!start.test(target) || (platform !== 'win32' && target.includes('\\'))) return false;
  // Restrict segments to unambiguous filesystem names. In particular, a
  // parent component after a symlink can resolve differently from path.resolve.
  return target.replace(start, '').split(/[/\\]/).every(part =>
    /^[A-Za-z0-9_. -]*[A-Za-z0-9_-]$/.test(part) && !part.startsWith(' ')
  );
}

function parseCwdPrelude(command, options = {}) {
  const trimmed = String(command || '').trim();
  const bash = trimmed.match(CWD_PRELUDE_RE);
  const powerShell = bash ? null : trimmed.match(PS_CWD_PRELUDE_RE);
  if (!bash && !powerShell) return null;
  let target;
  let restRaw;
  if (bash) {
    const [, doubleQuoted, singleQuoted, bare, bashRest] = bash;
    target = doubleQuoted ?? singleQuoted ?? bare;
    if (!target || (doubleQuoted !== undefined && UNSAFE_DOUBLE_QUOTED_RE.test(target))) return null;
    if (!stableCdTarget(target, options.platform)) return null;
    target = hostPathToNative(target, options.platform);
    restRaw = bashRest;
  } else {
    [, target, restRaw] = powerShell;
    if (!stablePowerShellTarget(target, options.platform)) return null;
  }
  const rest = restRaw.trim();
  if (!rest) return null;
  if (UNSAFE_WRAPPED_RE.test(rest) || hasControlOperators(rest)) return null;

  const cwd = path.resolve(options.cwd || process.cwd());
  let resolved;
  let root;
  try {
    // Claude Code stays in the folder and reports that one after the command (#866).
    const start = fs.existsSync(path.resolve(cwd, target)) || path.isAbsolute(target) ? cwd : path.resolve(cwd, path.relative(target, '.'));
    resolved = fs.realpathSync.native(path.resolve(start, target));
    if (start !== cwd && resolved !== fs.realpathSync.native(cwd)) return null;
    if (!fs.statSync(resolved).isDirectory()) return null;
    root = fs.realpathSync.native(path.resolve(options.root || findGitRoot(cwd)));
  } catch (_) {
    return null;
  }
  if (!within(root, resolved)) return null;
  return { cwd: resolved, command: rest };
}

function isVerificationCommand(command, options = {}) {
  const wrapped = parseCwdPrelude(command, options);
  if (wrapped) return isPlainVerificationCommand(wrapped.command, { ...options, cwd: wrapped.cwd });
  return isPlainVerificationCommand(command, options);
}

function cwdKey(dir) {
  let resolved = path.resolve(dir);
  try { resolved = fs.realpathSync.native(resolved); } catch (_) {}
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isPlainVerificationCommand(command, options = {}) {
  const cwd = path.resolve(options.cwd || process.cwd());
  const actual = normalizeCommand(command);
  if (!actual || hasControlOperators(actual) || isVerifierInfoQuery(actual)) return false;
  const repoRoot = path.resolve(options.root || findGitRoot(cwd));
  let contract;
  // The verify gate treats an invalid authoritative contract as FAILED, so nothing counts as verification here.
  try { contract = readContract(repoRoot); } catch (_) { return false; }

  if (isGitCommit(actual)) {
    return Boolean(contract?.checks.some(check => /^pre-commit\s+/i.test(normalizeCommand(check.run)))) && !bypassesHooks(actual) && hasCommitHook(repoRoot);
  }
  // A declared contract check counts only when it ran in its declared cwd;
  // otherwise a matching command in another directory (e.g. a subproject)
  // would be credited as the root check.
  if (contract) {
    const executed = cwdKey(cwd);
    return contract.checks.some(check => commandMatches(actual, check.run) && cwdKey(check.cwd) === executed);
  }
  // What a repository offers is looked up, with two starts of git, only for a command that the list does not know.
  if (legacyVerificationCommand(actual)) return true;
  return DETECTED_ONLY_RE.test(stripWindowsEnding(actual)) && verificationCommandSet(cwd, options).commands.some(expected => commandMatches(actual, expected));
}

module.exports = {
  CONTRACT_RELATIVE,
  MAX_TIMEOUT_SEC,
  addCandidate,
  commandMatches,
  detectRoot,
  enumerateSubmoduleRoots,
  findGitRoot,
  hasCommitHook,
  hookIsRunnable,
  isVerificationCommand,
  legacyVerificationCommand,
  normalizeCommand,
  parseCwdPrelude,
  readContract,
  resolveContained,
  verificationCommandSet,
  within,
};

#!/usr/bin/env node
'use strict';

const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const REPORT_WRITER = path.join(__dirname, 'report-write.js');
const RUNNER_PROFILES_PATH = path.join(__dirname, 'runner-profiles.json');
const DISPATCH_LEDGER = path.join(__dirname, 'dispatch-experience-load.js');
const dispatchLedger = require(DISPATCH_LEDGER);
const { validateReport } = require('./report-write');
const USAGE = [
  'Usage: dispatch --runner <codex|opencode|agy> --model <id> --card <path> --worktree <path> --scratch <absolute-path> --report <path> [--effort <low|medium|high|xhigh>] [--codex-sandbox <workspace-write|read-only|host-unelevated>] [--skip-git-repo-check] [--agy-mode <auto|accept-edits|plan>] [--standalone] [--assignment <path>] [--admission-policy <path>] [--dry-run] [--json] [--help]',
  '       dispatch explain <codex|opencode|agy> [--json]',
  '       dispatch lint --runner <codex|opencode|agy> --card <path> [--json]',
].join('\n');
const VALUE_OPTIONS = new Set(['--runner', '--model', '--card', '--worktree', '--scratch', '--report', '--effort', '--codex-sandbox', '--agy-mode', '--assignment', '--admission-policy']);
const BOOL_OPTIONS = new Set(['--json', '--dry-run', '--help', '--standalone', '--skip-git-repo-check']);
const POOL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

function loadRunnerProfiles() {
  const parsed = JSON.parse(fs.readFileSync(RUNNER_PROFILES_PATH, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || parsed.schemaVersion !== 1 || !parsed.runners || typeof parsed.runners !== 'object' || Array.isArray(parsed.runners)) {
    throw new Error('runner-profiles.json must be an object with schemaVersion 1 and a runners map');
  }
  return parsed;
}

const RUNNER_PROFILES_DATA = loadRunnerProfiles();
const RUNNER_PROFILES = RUNNER_PROFILES_DATA.runners;
const SUPPORTED_RUNNERS = new Set(Object.keys(RUNNER_PROFILES));
const CODEX_EFFORTS = new Set(RUNNER_PROFILES.codex.argv.effortValues);
const READINESS_TIMEOUT_MS = 120000;
const EXECUTION_TIMEOUT_MS = 2700000;
// I544: one diagnostic-pair recognizer shared by readiness and execution. The captured `error:` line
// and its `AGY_ERROR` JSON companion must both be present, valid and describe the same supported pool.
// Advice text, reset value and redacted identifier are deliberately not pinned.
const AGY_QUOTA_SHAPE = RUNNER_PROFILES.agy.quotaShapes;
const AGY_QUOTA_ERROR_LINE = new RegExp(AGY_QUOTA_SHAPE.errorLineRegex);
const AGY_ERROR_LINE = new RegExp(AGY_QUOTA_SHAPE.envelopeLineRegex);

// #466 D-gate. Managed mode is entered only by --assignment <sidecar JSON>. C8 owns admission
// (one runner-profile decision + this registry); the assignment owns which actor runs each gate.
// `unsandboxed` gates need a loopback-capable profile; `any` gates are worker-compatible everywhere.
const GATE_REGISTRY = new Map([
  ['verify:all', 'unsandboxed'],
  ['verify:all --fast', 'unsandboxed'],
  ['npm run test:consistency', 'any'],
  ['npm run test:references', 'any'],
  ['npm run test:portability', 'any'],
]);
const FOCUSED_NODE_TEST_PREFIX = 'node --test ';
const FOCUSED_NODE_TEST_SEGMENT = /^[A-Za-z0-9_.-]+$/;
const GATE_ACTORS = new Set(['worker', 'coordinator']);

function isFocusedNodeTest(id) {
  if (!id.startsWith(FOCUSED_NODE_TEST_PREFIX)) return false;
  const operand = id.slice(FOCUSED_NODE_TEST_PREFIX.length);
  if (!operand.endsWith('.js') || operand.startsWith('/')) return false;
  const segments = operand.split('/');
  if (segments.some(seg => !seg || seg === '.' || seg === '..' || !FOCUSED_NODE_TEST_SEGMENT.test(seg))) return false;
  return segments.at(-1).length > 3;
}

// The single runner-profile decision read from scripts/runner-profiles.json.
function runnerProfile(runner) {
  return { sandboxed: Boolean(RUNNER_PROFILES[runner]?.sandboxed) };
}

function effectiveRunnerProfile(input) {
  const runner = input?.runner;
  const base = runner ? RUNNER_PROFILES[runner] : null;
  if (!base) return { sandboxed: false };
  if (runner === 'codex' && input?.codexSandbox === 'host-unelevated') {
    return { sandboxed: false, sandboxPolicy: 'host-configured' };
  }
  return { sandboxed: Boolean(base.sandboxed) };
}

function gateRequirement(id) {
  if (GATE_REGISTRY.has(id)) return GATE_REGISTRY.get(id);
  return isFocusedNodeTest(id) ? 'any' : null;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assignmentInvalid(message) {
  fail(19, 'GATE_ASSIGNMENT_INVALID', 'gate', message);
}

function loadGateAssignment(file, worktree, runner) {
  const resolved = pathFrom(worktree, file);
  let parsed;
  try {
    if (!fs.statSync(resolved).isFile()) assignmentInvalid('--assignment must name an existing file');
    parsed = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  } catch (cause) {
    if (cause instanceof DispatchFailure) throw cause;
    assignmentInvalid(`--assignment is unreadable or not JSON: ${cause.code || 'parse error'}`);
  }
  if (!isPlainObject(parsed) || Object.keys(parsed).sort().join() !== 'gates,schemaVersion') {
    assignmentInvalid('assignment must be an object with exactly schemaVersion and gates');
  }
  if (parsed.schemaVersion !== 1) assignmentInvalid('assignment schemaVersion must be 1');
  if (!Array.isArray(parsed.gates)) assignmentInvalid('assignment gates must be an array');
  const seen = new Set();
  const gates = { worker: [], coordinator: [] };
  const entries = [];
  for (const gate of parsed.gates) {
    if (!isPlainObject(gate) || Object.keys(gate).sort().join() !== 'actor,id') assignmentInvalid('each gate must be an object with exactly id and actor');
    if (typeof gate.id !== 'string' || !GATE_ACTORS.has(gate.actor)) assignmentInvalid('gate id must be a string and actor must be worker or coordinator');
    if (seen.has(gate.id)) assignmentInvalid(`duplicate gate id: ${gate.id}`);
    seen.add(gate.id);
    if (!gateRequirement(gate.id)) assignmentInvalid(`unknown gate id: ${gate.id}`);
    entries.push(gate);
  }
  // Admission is decided only after the whole assignment validates, so a bad entry is never masked by a refusal.
  for (const gate of entries) {
    if (gate.actor === 'worker' && gateRequirement(gate.id) === 'unsandboxed' && runnerProfile(runner).sandboxed) {
      const reason = runner === 'agy'
        ? 'agy requests --sandbox and is not treated as an unsandboxed loopback-capable profile'
        : `${runner} runs sandboxed`;
      fail(18, 'GATE_REFUSED', 'gate', `worker gate "${gate.id}" needs an unsandboxed profile; ${reason}. Assign it to the coordinator.`);
    }
    gates[gate.actor].push(gate.id);
  }
  return gates;
}
let evidencePaths = {};

class DispatchFailure extends Error {
  constructor(exitCode, code, phase, message) {
    super(message);
    this.exitCode = exitCode;
    this.code = code;
    this.phase = phase;
  }
}

function fail(exitCode, code, phase, message) {
  throw new DispatchFailure(exitCode, code, phase, message);
}

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (BOOL_OPTIONS.has(flag)) {
      if (options[flag]) fail(10, 'INVALID_INPUT', 'input', `duplicate option: ${flag}`);
      options[flag] = true;
    } else if (VALUE_OPTIONS.has(flag)) {
      if (options[flag] !== undefined) fail(10, 'INVALID_INPUT', 'input', `duplicate option: ${flag}`);
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) fail(10, 'INVALID_INPUT', 'input', `missing value for ${flag}`);
      options[flag] = value;
      index += 1;
    } else {
      fail(10, 'INVALID_INPUT', 'input', `unknown option: ${flag}`);
    }
  }
  return options;
}

function realPath(file) {
  try { return fs.realpathSync.native(file); } catch { return null; }
}

function hasGitMetadata(directory) {
  try {
    return fs.statSync(path.join(directory, 'HEAD')).isFile()
      && fs.statSync(path.join(directory, 'objects')).isDirectory()
      && fs.statSync(path.join(directory, 'refs')).isDirectory()
      && fs.statSync(path.join(directory, 'config')).isFile();
  } catch { return false; }
}

function isGitRoot(directory) {
  const marker = path.join(directory, '.git');
  try {
    const stat = fs.statSync(marker);
    if (stat.isDirectory()) return hasGitMetadata(marker);
    if (stat.isFile()) {
      const match = /^gitdir:\s*(.+)\s*$/i.exec(fs.readFileSync(marker, 'utf8'));
      if (!match) return false;
      const gitdir = path.resolve(directory, match[1]);
      const commonFile = path.join(gitdir, 'commondir');
      const commonDir = fs.existsSync(commonFile) ? path.resolve(gitdir, fs.readFileSync(commonFile, 'utf8').trim()) : gitdir;
      return hasGitMetadata(commonDir);
    }
  } catch {}
  return hasGitMetadata(directory);
}

function canonicalFuturePath(file) {
  let ancestor = path.resolve(file);
  const suffix = [];
  while (true) {
    try {
      fs.lstatSync(ancestor);
    } catch (cause) {
      if (cause?.code === 'ENOENT') {
        const parent = path.dirname(ancestor);
        if (parent === ancestor) break;
        suffix.unshift(path.basename(ancestor));
        ancestor = parent;
        continue;
      }
      return null;
    }
    const canonicalAncestor = realPath(ancestor);
    if (!canonicalAncestor) return null;
    return path.resolve(canonicalAncestor, ...suffix);
  }
  const canonicalRoot = realPath(ancestor);
  return canonicalRoot ? path.resolve(canonicalRoot, ...suffix) : path.resolve(file);
}

function gitAncestor(directory) {
  let current = directory;
  while (true) {
    if (isGitRoot(current)) return current;
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

function isPathInsideOrEqual(parent, child) {
  const rel = path.relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

function validateExternalDir(value, onFail, label) {
  if (typeof value !== 'string' || !value.trim() || !path.isAbsolute(value)) {
    onFail(`${label} must be an absolute path outside every Git repository or worktree`);
  }
  const canonical = canonicalFuturePath(value);
  if (!canonical) {
    onFail(`${label} cannot be resolved (dangling symlink or unresolved symlink chain)`);
  }
  if (fs.existsSync(value) && !fs.statSync(value).isDirectory()) {
    onFail(`${label} must be a directory outside every Git repository or worktree`);
  }
  const repository = gitAncestor(canonical);
  if (repository) onFail(`${label} is inside a Git repository or worktree: ${repository}`);
  return { resolved: path.resolve(value), canonical };
}

function validateScratch(value) {
  return validateExternalDir(value, message => fail(11, 'UNSAFE_SCRATCH', 'validation', message), 'scratch').resolved;
}

// #466 D-admission. Managed mode requires --admission-policy <path>, mapping opaque pool ids to
// positive integer caps and (runner, model) routes to a pool id, plus one shared external dir.
function admissionInvalid(message) {
  fail(21, 'ADMISSION_POLICY_INVALID', 'admission', message);
}

function loadAdmissionPolicy(file, worktree, scratch, runner, model) {
  if (file === undefined) admissionInvalid('managed mode requires --admission-policy <path>');
  const resolved = pathFrom(worktree, file);
  let parsed;
  try {
    if (!fs.statSync(resolved).isFile()) admissionInvalid('--admission-policy must name an existing file');
    parsed = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  } catch (cause) {
    if (cause instanceof DispatchFailure) throw cause;
    admissionInvalid(`--admission-policy is unreadable or not JSON: ${cause.code || 'parse error'}`);
  }
  if (!isPlainObject(parsed) || Object.keys(parsed).sort().join() !== 'dir,pools,routes,schemaVersion') {
    admissionInvalid('admission policy must be an object with exactly schemaVersion, dir, pools, and routes');
  }
  if (parsed.schemaVersion !== 1) admissionInvalid('admission policy schemaVersion must be 1');
  const dirInfo = validateExternalDir(parsed.dir, admissionInvalid, 'admission dir');
  const scratchCanonical = canonicalFuturePath(scratch);
  if (isPathInsideOrEqual(scratchCanonical, dirInfo.canonical) || isPathInsideOrEqual(dirInfo.canonical, scratchCanonical)) {
    admissionInvalid('admission dir must be outside --scratch so per-run cleanup cannot touch reservations');
  }
  if (!isPlainObject(parsed.pools) || Object.keys(parsed.pools).length === 0) {
    admissionInvalid('admission policy pools must be a non-empty object');
  }
  const pools = new Map();
  for (const [poolId, spec] of Object.entries(parsed.pools)) {
    if (!POOL_ID_PATTERN.test(poolId)) admissionInvalid(`invalid opaque pool id: ${poolId}`);
    if (!isPlainObject(spec) || Object.keys(spec).join() !== 'cap' || !Number.isSafeInteger(spec.cap) || spec.cap < 1) {
      admissionInvalid(`pool "${poolId}" must be an object with positive integer cap`);
    }
    pools.set(poolId, spec.cap);
  }
  if (!Array.isArray(parsed.routes)) admissionInvalid('admission policy routes must be an array');
  const routeMap = new Map();
  for (const route of parsed.routes) {
    if (!isPlainObject(route) || Object.keys(route).sort().join() !== 'model,pool,runner') {
      admissionInvalid('each admission route must be an object with exactly runner, model, and pool');
    }
    if (!SUPPORTED_RUNNERS.has(route.runner)) admissionInvalid(`unknown runner in admission route: ${route.runner}`);
    if (typeof route.model !== 'string' || !route.model.trim()) admissionInvalid('admission route model must be a non-empty string');
    if (typeof route.pool !== 'string' || !pools.has(route.pool)) admissionInvalid(`admission route references unknown pool: ${route.pool}`);
    const routeKey = `${route.runner}\0${route.model.trim()}`;
    if (routeMap.has(routeKey)) admissionInvalid(`duplicate admission route for ${route.runner} model "${route.model.trim()}"`);
    routeMap.set(routeKey, route.pool);
  }
  const selectedPool = routeMap.get(`${runner}\0${model}`);
  if (!selectedPool) admissionInvalid(`no admission pool configured for ${runner} model "${model}"`);
  return { dir: dirInfo.resolved, pool: selectedPool, cap: pools.get(selectedPool) };
}

function createSlotFile(slotPath, pool, slot) {
  const record = {
    schemaVersion: 1,
    pool,
    slot,
    holderPid: process.pid,
    childPid: null,
    startedAt: new Date().toISOString(),
  };
  fs.writeFileSync(slotPath, `${JSON.stringify(record)}\n`, { flag: 'wx' });
  return { ...record, slotPath, released: false };
}

// #466 F1: automatic stale-slot reclamation is disabled for the pilot. Any existing slot file
// (live, abandoned, corrupt, or indeterminate) counts as occupied until the normal owner releases
// it or the coordinator clears it with the pool quiesced and holder/child confirmed absent.
function acquireAdmissionSlot(admission) {
  const poolDir = path.join(admission.dir, admission.pool);
  fs.mkdirSync(poolDir, { recursive: true });
  const resolvedPoolDir = realPath(poolDir);
  const repository = resolvedPoolDir && gitAncestor(resolvedPoolDir);
  if (!resolvedPoolDir || repository) {
    admissionInvalid(`admission dir resolves inside a Git repository or worktree: ${repository || poolDir}`);
  }
  for (let slot = 0; slot < admission.cap; slot += 1) {
    const slotPath = path.join(poolDir, `slot-${slot}.json`);
    try {
      return createSlotFile(slotPath, admission.pool, slot);
    } catch (cause) {
      if (cause?.code !== 'EEXIST') throw cause;
    }
  }
  fail(22, 'ADMISSION_CAP_REACHED', 'admission', `admission pool "${admission.pool}" is at cap ${admission.cap}; refusing before spawn`);
}

function updateReservationChild(reservation, childPid) {
  if (!reservation || reservation.released) return;
  reservation.childPid = childPid;
  const payload = `${JSON.stringify({
    schemaVersion: 1,
    pool: reservation.pool,
    slot: reservation.slot,
    holderPid: reservation.holderPid,
    childPid: reservation.childPid,
    startedAt: reservation.startedAt,
  })}\n`;
  const tmpPath = `${reservation.slotPath}.tmp-${process.pid}-${Date.now()}`;
  try {
    fs.writeFileSync(tmpPath, payload);
    fs.renameSync(tmpPath, reservation.slotPath);
  } catch {
    try { fs.unlinkSync(tmpPath); } catch {}
    try { fs.writeFileSync(reservation.slotPath, payload); } catch {}
  }
}

function releaseAdmissionSlot(reservation) {
  if (!reservation || reservation.released) return;
  reservation.released = true;
  try {
    const parsed = JSON.parse(fs.readFileSync(reservation.slotPath, 'utf8'));
    if (parsed.holderPid === reservation.holderPid && parsed.startedAt === reservation.startedAt) {
      fs.unlinkSync(reservation.slotPath);
    }
  } catch {}
}

function pathFrom(base, value) {
  return path.resolve(base, value);
}

function existsOrSymlink(file) {
  try { fs.lstatSync(file); return true; } catch { return false; }
}

function worktreeRelativePath(worktree, target, label) {
  const canonical = canonicalFuturePath(target);
  if (!canonical) fail(10, 'INVALID_INPUT', 'input', `${label} cannot be resolved inside --worktree for agy`);
  const rel = path.relative(worktree, canonical);
  if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    fail(10, 'INVALID_INPUT', 'input', `${label} must be inside --worktree for agy`);
  }
  return rel.replace(/\\/g, '/');
}

function validateInput(options) {
  const runner = options['--runner'];
  const model = options['--model'];
  if (!SUPPORTED_RUNNERS.has(runner)) fail(10, 'INVALID_INPUT', 'input', '--runner must be codex, opencode, or agy');
  const profile = RUNNER_PROFILES[runner];
  if (!model || !model.trim()) fail(10, 'INVALID_INPUT', 'input', '--model must be a nonempty id');
  const effort = options['--effort'];
  const allowedEfforts = Array.isArray(profile.argv?.effortValues) ? new Set(profile.argv.effortValues) : null;
  if (effort !== undefined && !allowedEfforts) fail(10, 'INVALID_INPUT', 'input', '--effort is only supported for codex');
  if (effort !== undefined && !allowedEfforts.has(effort)) fail(10, 'INVALID_INPUT', 'input', '--effort must be low, medium, high, or xhigh');
  const codexSandbox = options['--codex-sandbox'];
  const sandboxModes = isPlainObject(profile.argv?.sandboxModes) ? profile.argv.sandboxModes : null;
  if (codexSandbox !== undefined && !sandboxModes) fail(10, 'INVALID_INPUT', 'input', '--codex-sandbox is only supported for codex');
  if (codexSandbox !== undefined && !Object.hasOwn(sandboxModes, codexSandbox)) {
    fail(10, 'INVALID_INPUT', 'input', `--codex-sandbox must be one of: ${Object.keys(sandboxModes).join(', ')}`);
  }
  const skipGitRepoCheck = Boolean(options['--skip-git-repo-check']);
  if (skipGitRepoCheck && runner !== 'codex') fail(10, 'INVALID_INPUT', 'input', '--skip-git-repo-check is only supported for codex');
  const agyMode = options['--agy-mode'];
  const allowedAgyModes = Array.isArray(profile.argv?.allowedModes) ? new Set(profile.argv.allowedModes) : null;
  if (agyMode !== undefined && !allowedAgyModes) fail(10, 'INVALID_INPUT', 'input', '--agy-mode is only supported for agy');
  if (agyMode !== undefined && !allowedAgyModes.has(agyMode)) {
    fail(10, 'INVALID_INPUT', 'input', `--agy-mode must be one of: ${[...allowedAgyModes].join(', ')}`);
  }
  const standalone = Boolean(options['--standalone']);
  if (standalone && runner !== 'opencode') fail(10, 'INVALID_INPUT', 'input', '--standalone is only supported for opencode');
  for (const flag of ['--card', '--worktree', '--scratch', '--report']) {
    if (!options[flag]) fail(10, 'INVALID_INPUT', 'input', `missing required option: ${flag}`);
  }

  const requestedWorktree = path.resolve(options['--worktree']);
  const worktree = realPath(requestedWorktree);
  if (!worktree || !fs.statSync(worktree).isDirectory() || !isGitRoot(worktree)) {
    fail(10, 'INVALID_INPUT', 'input', '--worktree must name an existing Git repository or worktree root');
  }
  const packet = pathFrom(worktree, options['--card']);
  if (!fs.existsSync(packet) || !fs.statSync(packet).isFile()) fail(10, 'INVALID_INPUT', 'input', '--card must name an existing file');
  const report = pathFrom(worktree, options['--report']);
  if (!fs.existsSync(path.dirname(report)) || !fs.statSync(path.dirname(report)).isDirectory()) {
    fail(10, 'INVALID_INPUT', 'input', '--report parent directory must already exist');
  }
  if (existsOrSymlink(report)) fail(10, 'INVALID_INPUT', 'input', '--report already exists; choose a fresh report path');
  const relativeOnly = Boolean(profile.pathRules?.relativeOnly);
  const packetRelative = relativeOnly ? worktreeRelativePath(worktree, packet, '--card') : undefined;
  const reportRelative = relativeOnly ? worktreeRelativePath(worktree, report, '--report') : undefined;
  const scratch = validateScratch(options['--scratch']);
  const trimmedModel = model.trim();
  const managed = options['--assignment'] !== undefined;
  if (!managed && options['--admission-policy'] !== undefined) {
    fail(10, 'INVALID_INPUT', 'input', '--admission-policy is only supported in managed mode (--assignment)');
  }
  const gates = managed ? loadGateAssignment(options['--assignment'], worktree, runner) : undefined;
  const admission = managed ? loadAdmissionPolicy(options['--admission-policy'], worktree, scratch, runner, trimmedModel) : undefined;
  return {
    runner,
    model: trimmedModel,
    effort,
    codexSandbox,
    skipGitRepoCheck,
    agyMode,
    standalone,
    packet,
    packetRelative,
    worktree,
    scratch,
    report,
    reportRelative,
    gates,
    admission,
  };
}

function response(options, outcome, evidence = evidencePaths, input) {
  let message = String(outcome.message || '');
  const result = {
    ok: outcome.exitCode === 0,
    code: outcome.code,
    phase: outcome.phase,
    message,
  };
  const runner = input?.runner ?? options['--runner'];
  const model = input?.model ?? options['--model'];
  if (SUPPORTED_RUNNERS.has(runner)) result.runner = runner;
  if (model) result.model = model;
  if (input?.effort) result.effort = input.effort;
  if (input?.codexSandbox) result.codexSandbox = input.codexSandbox;
  if (input?.skipGitRepoCheck) result.skipGitRepoCheck = true;
  if (input?.agyMode) result.agyMode = input.agyMode;
  if (input?.standalone) result.standalone = true;
  const effectiveProfile = input ? effectiveRunnerProfile(input) : null;
  if (effectiveProfile?.sandboxPolicy) {
    result.sandboxPolicy = effectiveProfile.sandboxPolicy;
    result.sandboxed = effectiveProfile.sandboxed;
  }
  if (SUPPORTED_RUNNERS.has(runner) && RUNNER_PROFILES[runner].sandboxStatus) {
    result.sandbox = RUNNER_PROFILES[runner].sandboxStatus;
  }
  if (input?.gates) result.gates = input.gates;
  if (input?.admission) {
    result.admission = input.admission.slot !== undefined
      ? { pool: input.admission.pool, cap: input.admission.cap, slot: input.admission.slot }
      : { pool: input.admission.pool, cap: input.admission.cap };
  }
  if (Object.hasOwn(outcome, 'usage')) {
    result.usage = outcome.usage ?? null;
    if (outcome.code === 'DONE') {
      message += outcome.usage
        ? `; total tokens incl. cache: ${outcome.usage.totalTokens}${outcome.usage.mark ? ` (${outcome.usage.mark})` : ''}`
        : '; total tokens incl. cache: unknown';
    }
  } else if (input && Object.hasOwn(input, 'measuredUsage')) result.usage = input.measuredUsage;
  else if (outcome.phase === 'execution') result.usage = null;
  result.message = message.slice(0, 1000);
  const humanMessage = message.slice(0, 1000);
  if (outcome.argv) result.argv = outcome.argv;
  if (outcome.cwd) result.cwd = outcome.cwd;
  const paths = Object.fromEntries(Object.entries(evidence).filter(([, value]) => value && fs.existsSync(value)));
  if (Object.keys(paths).length) result.evidence = paths;
  if (options['--json']) process.stdout.write(`${JSON.stringify(result)}\n`);
  else if (outcome.exitCode === 0) process.stdout.write(`${humanMessage}\n`);
  else process.stderr.write(`dispatch: ${humanMessage}\n`);
  process.exitCode = outcome.exitCode;
}

function childTimeout(timeout) {
  // Keep fixture timeout cases bounded while production retains its fixed limits.
  const testTimeout = Number(process.env.DISPATCH_TEST_TIMEOUT_MS);
  return process.env.NODE_ENV === 'test' && Number.isSafeInteger(testTimeout) && testTimeout > 0
    ? Math.min(timeout, testTimeout)
    : timeout;
}

// Codex sometimes writes its last message and then never exits. A report that ends with its status line
// and does not change any more is the end of the work.
function whenReportRests(reportFile, onRest) {
  if (!reportFile) return () => {};
  const testRest = Number(process.env.DISPATCH_TEST_REPORT_REST_MS);
  const rest = process.env.NODE_ENV === 'test' && testRest > 0 ? testRest : 60000;
  const timer = setInterval(() => {
    try {
      if (Date.now() - fs.statSync(reportFile).mtimeMs < rest) return;
      const text = fs.readFileSync(reportFile, 'utf8').replace(/^<!-- harness-label \{.*\} -->$/gm, '').trimEnd();
      validateReport(text.replace(/^\*\*(STATUS: .*[^\s*])\*\*$/gm, '$1'));
      onRest();
    } catch { /* not there or not complete yet */ }
  }, Math.min(rest, 5000));
  timer.unref();
  return () => clearInterval(timer);
}

// npm installs codex and opencode on Windows as a .cmd, which spawn() does not find. A shell would read the
// text of the card as commands, so this returns the program that the .cmd starts. Folders are searched in the
// order of PATH, as in a terminal. Everything else is left to spawn().
function programOf(command, env = process.env, platform = process.platform) {
  const bare = { file: command, before: [] };
  if (platform !== 'win32') return bare;
  const endings = (env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean);
  const file = (env.PATH || env.Path || '').split(';').filter(Boolean)
    .flatMap(dir => endings.map(ending => path.win32.join(dir, command + ending.toLowerCase()))).find(name => fs.existsSync(name));
  if (!file) return bare;
  if (!/\.(?:cmd|bat)$/.test(file)) return { file, before: [] };
  const [, target] = [...fs.readFileSync(file, 'utf8').matchAll(/"%(?:dp0%|~dp0)\\*([^"]+\.(?:[cm]?js|exe))"/gi)].findLast(([, name]) => !/^node\.exe$/i.test(name)) || [];
  if (!target) return bare;
  const program = path.win32.join(path.win32.dirname(file), target);
  return /\.exe$/i.test(target) ? { file: program, before: [] } : { file: process.execPath, before: [program] };
}

function runChild(command, args, worktree, scratch, logPath, timeout, appendLog = false, reservation = null, reportFile = null) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timedOut = false;
    let rested = false;
    let childError;
    const stdoutChunks = [];
    const stderrChunks = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    const maxBuffer = 16 * 1024 * 1024;

    const program = programOf(command);
    const child = spawn(program.file, [...program.before, ...args], {
      cwd: worktree,
      env: { ...process.env, TMPDIR: scratch, HARNESS_ROLE: 'worker' }, // the hooks of the worker read the role (#796)
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    if (reservation && Number.isSafeInteger(child.pid) && child.pid > 0) {
      updateReservationChild(reservation, child.pid);
    }

    const limit = childTimeout(timeout);
    let killTimer = null;
    const stop = () => {
      // Behind the start file of npm runs a second program, which would live on and keep the output open.
      if (process.platform === 'win32' && child.pid) spawnSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 10000 });
      try { child.kill('SIGTERM'); } catch {}
      killTimer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch {}
      }, 100);
      killTimer.unref();
    };
    const timer = setTimeout(() => { timedOut = true; stop(); }, limit);
    timer.unref();
    const stopWatching = whenReportRests(reportFile, () => {
      if (rested || timedOut) return;
      rested = true;
      stop();
    });

    function finish(status, signal) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stopWatching();
      if (killTimer) clearTimeout(killTimer);
      if (reservation) updateReservationChild(reservation, null);
      try {
        const stdout = Buffer.concat(stdoutChunks).toString('utf8');
        const stderr = Buffer.concat(stderrChunks).toString('utf8');
        const note = rested ? '\n[dispatch] the runner had written its report and did not exit; it was stopped\n' : '';
        const log = `${stdout}${stderr ? `${stdout ? '\n' : ''}[stderr]\n${stderr}` : ''}${note}`;
        if (appendLog) fs.appendFileSync(logPath, log);
        else fs.writeFileSync(logPath, log);
        const error = timedOut
          ? Object.assign(new Error(`spawn ${command} ETIMEDOUT`), { code: 'ETIMEDOUT' })
          : childError;
        resolve({ status: timedOut ? null : rested ? 0 : status, signal: rested ? null : signal, error, stdout, stderr });
      } catch (cause) {
        reject(cause);
      }
    }

    child.stdout?.on('data', chunk => {
      if (stdoutBytes < maxBuffer) {
        stdoutChunks.push(chunk);
        stdoutBytes += chunk.length;
      }
    });
    child.stderr?.on('data', chunk => {
      if (stderrBytes < maxBuffer) {
        stderrChunks.push(chunk);
        stderrBytes += chunk.length;
      }
    });
    child.on('error', err => {
      childError = err;
      finish(null, null);
    });
    child.on('close', (status, signal) => {
      finish(status, signal);
    });
  });
}

function agySettingsForMode(spec, mode) {
  const modeSetting = isPlainObject(spec.modeSettings) && Object.hasOwn(spec.modeSettings, mode)
    ? spec.modeSettings[mode]
    : spec.settings;
  return typeof modeSetting === 'string' ? modeSetting : JSON.stringify(modeSetting);
}

function runnerArgs(input, prompt, outputPath, timeoutMs = EXECUTION_TIMEOUT_MS, structured = false) {
  const spec = RUNNER_PROFILES[input.runner].argv;
  if (input.runner === 'codex') {
    const effortArgs = input.effort
      ? (spec.effortTemplate || ['-c', 'model_reasoning_effort="{effort}"']).map(arg => arg.replace('{effort}', input.effort))
      : [];
    const sandboxArgs = input.codexSandbox && isPlainObject(spec.sandboxModes) && Object.hasOwn(spec.sandboxModes, input.codexSandbox)
      ? spec.sandboxModes[input.codexSandbox]
      : (spec.sandboxArgs || []);
    const skipGitArgs = input.skipGitRepoCheck ? (spec.skipGitRepoCheckArgs || ['--skip-git-repo-check']) : [];
    return [
      spec.subcommand,
      '-m', input.model,
      ...effortArgs,
      ...sandboxArgs,
      ...skipGitArgs,
      '-C', input.worktree,
      '-o', outputPath,
      ...(structured ? (spec.structuredArgs || []) : []),
      prompt,
    ];
  }
  if (input.runner === 'agy') {
    const mode = input.agyMode || spec.mode;
    return [
      '-p', prompt,
      '--model', input.model,
      '--mode', mode,
      ...(spec.sandboxArgs || []),
      '--settings', agySettingsForMode(spec, mode),
      '--print-timeout', `${Math.ceil(timeoutMs / 1000)}s`,
      ...(structured ? (spec.structuredArgs || []) : []),
    ];
  }
  return [
    spec.subcommand,
    ...(spec.baseArgs || []),
    ...(input.standalone ? (spec.standaloneArgs || ['--standalone']) : []),
    '-m', input.model,
    ...(structured ? (spec.structuredArgs || []) : []),
    prompt,
  ];
}

function tokenCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function parseJsonLines(output) {
  if (typeof output !== 'string' || !output.trim()) return null;
  try {
    return output.trim().split(/\r?\n/).map(line => JSON.parse(line));
  } catch {
    return null;
  }
}

function codexTokenUsage(output) {
  const events = parseJsonLines(output);
  if (!events) return null;
  const completed = events.filter(event => event?.type === 'turn.completed');
  if (completed.length !== 1) return null;
  const usage = completed[0].usage;
  if (!tokenCount(usage?.input_tokens) || !tokenCount(usage?.cached_input_tokens) || !tokenCount(usage?.output_tokens)
    || usage.cached_input_tokens > usage.input_tokens) return null;
  if (usage.input_tokens === 0 && usage.cached_input_tokens === 0 && usage.output_tokens === 0) return null;
  const totalTokens = usage.input_tokens + usage.output_tokens;
  return tokenCount(totalTokens) ? totalTokens : null;
}

function openCodeTokenUsage(output) {
  const events = parseJsonLines(output);
  if (!events || !events.length) return null;
  const steps = events.filter(event => event?.type === 'step_finish');
  if (!steps.length || events.at(-1)?.type !== 'step_finish' || steps.at(-1)?.part?.reason !== 'stop') return null;
  const ids = new Set();
  let totalTokens = 0;
  for (const event of steps) {
    const part = event.part;
    const usage = part?.tokens;
    const cache = usage?.cache;
    if (part?.type !== 'step-finish' || typeof part.id !== 'string' || !part.id || ids.has(part.id)
      || !tokenCount(usage?.total) || !tokenCount(usage?.input) || !tokenCount(usage?.output)
      || !tokenCount(usage?.reasoning) || !tokenCount(cache?.read) || !tokenCount(cache?.write)
      || cache.write !== 0) return null;
    if (usage.total !== usage.input + usage.output + usage.reasoning + cache.read) return null;
    ids.add(part.id);
    totalTokens += usage.total;
    if (!tokenCount(totalTokens)) return null;
  }
  return totalTokens;
}

function agyTokenUsage(output) {
  if (typeof output !== 'string' || !output.trim()) return null;
  let envelope;
  try { envelope = JSON.parse(output); } catch { return null; }
  const usage = envelope?.usage;
  if (envelope?.status !== 'SUCCESS' || !tokenCount(usage?.input_tokens) || !tokenCount(usage?.output_tokens)
    || !tokenCount(usage?.thinking_tokens) || !tokenCount(usage?.cache_read_tokens) || !tokenCount(usage?.total_tokens)
    || usage.thinking_tokens > usage.output_tokens || usage.cache_read_tokens > usage.input_tokens
    || usage.total_tokens !== usage.input_tokens + usage.output_tokens) return null;
  return usage.total_tokens;
}

function measuredTokenUsage(runner, output) {
  const totalTokens = runner === 'codex' ? codexTokenUsage(output)
    : runner === 'opencode' ? openCodeTokenUsage(output)
      : runner === 'agy' ? agyTokenUsage(output) : null;
  if (totalTokens === null) return null;
  return { totalTokens, ...(totalTokens > 30_000_000 ? { mark: 'OVER-BUDGET' } : {}) };
}

const READINESS_DIAGNOSTICS = Object.fromEntries(
  Object.entries(RUNNER_PROFILES)
    .filter(([, profile]) => Array.isArray(profile.quotaShapes?.stderrLines))
    .map(([name, profile]) => [name, profile.quotaShapes.stderrLines]),
);

// A Harness host appends one hidden turn-label line to every final message (docs/routing-workflow/routing.md).
function withoutHostLabel(text) {
  const lines = text.split(/\r?\n/);
  const last = lines[lines.length - 1];
  const match = /^<!-- harness-label (\{.*\}) -->$/.exec(last);
  if (!match || lines.length < 2) return text;
  try {
    const value = JSON.parse(match[1]);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return text;
  } catch {
    return text;
  }
  return lines.slice(0, -1).join('\n').trim();
}

function stripAnsi(text) {
  return text.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '');
}

function agyQuotaDiagnostic(result) {
  if (result.status !== AGY_QUOTA_SHAPE.exitCode || result.signal || result.error) return null;
  const lines = stripAnsi(result.stderr).split(/\r?\n/);
  const errors = lines.filter(line => AGY_QUOTA_ERROR_LINE.test(line));
  const envelopes = lines.filter(line => line.startsWith('AGY_ERROR:'));
  if (errors.length !== 1 || envelopes.length !== 1) return null;
  const pool = AGY_QUOTA_ERROR_LINE.exec(errors[0])[1];
  let payload;
  try {
    payload = JSON.parse(AGY_ERROR_LINE.exec(envelopes[0])?.[1] ?? '');
  } catch {
    return null;
  }
  if (!isPlainObject(payload) || payload.status !== AGY_QUOTA_SHAPE.envelopeStatus || payload.error_code !== AGY_QUOTA_SHAPE.envelopeErrorCode) return null;
  if (typeof payload.short_error !== 'string' || !payload.short_error.includes(`${pool} quota reached.`)) return null;
  return { code: AGY_QUOTA_SHAPE.code, message: AGY_QUOTA_SHAPE.message };
}

function readinessDiagnostic(runner, result) {
  if (runner === 'agy') return agyQuotaDiagnostic(result);
  const output = stripAnsi(result.stderr);
  const lines = output.split(/\r?\n/);
  const matches = READINESS_DIAGNOSTICS[runner].filter(diagnostic => lines.includes(diagnostic.line));
  return matches.length === 1 ? matches[0] : null;
}

async function readiness(input, paths, reservation = null) {
  const outputPath = input.runner === 'codex' ? paths.readinessOutput : null;
  const prompt = 'Reply with the single word READY';
  const result = await runChild(input.runner, runnerArgs(input, prompt, outputPath, READINESS_TIMEOUT_MS), input.worktree, input.scratch, paths.readinessLog, READINESS_TIMEOUT_MS, false, reservation);
  if (result.status !== 0) {
    const diagnostic = Number.isInteger(result.status) && result.status !== 0 && !result.signal && !result.error
      ? readinessDiagnostic(input.runner, result)
      : null;
    if (diagnostic) fail(13, diagnostic.code, 'readiness', diagnostic.message);
    if (result.error && result.error.code !== 'ETIMEDOUT') fail(12, 'NOT_READY', 'readiness', `${input.runner} could not be started: ${result.error.message}. Is it installed, and is its folder on PATH?`);
    fail(12, 'NOT_READY', 'readiness', 'Readiness failed. Keep the available child evidence.');
  }
  const answer = input.runner === 'codex'
    ? (fs.existsSync(outputPath) ? fs.readFileSync(outputPath, 'utf8').trim() : '')
    : result.stdout.trim();
  const reply = withoutHostLabel(answer);
  if (reply !== 'READY' && reply !== 'READY.') fail(12, 'NOT_READY', 'readiness', 'Readiness failed. Keep the available child evidence.');
}

function isDispatchWritesReport(input) {
  return input.runner === 'codex' || (input.runner === 'agy' && input.agyMode === 'plan');
}

function formatDeniedActions(deniedActions) {
  if (!Array.isArray(deniedActions) || deniedActions.length === 0) return '';
  return deniedActions.map(item => {
    if (typeof item === 'string') return item;
    if (isPlainObject(item)) return item.action || item.tool || item.name || item.type || JSON.stringify(item);
    return String(item);
  }).filter(Boolean).join(', ');
}

function extractAgyPlanOutput(stdout) {
  const text = typeof stdout === 'string' ? stdout : '';
  const trimmed = text.trim();
  if (!trimmed) return { response: '', deniedActions: '', parsedJson: false };
  try {
    const envelope = JSON.parse(trimmed);
    if (isPlainObject(envelope)) {
      return {
        response: typeof envelope.response === 'string' ? envelope.response : '',
        deniedActions: formatDeniedActions(envelope.denied_actions),
        parsedJson: true,
      };
    }
  } catch {
    // Not JSON: treat plain stdout as the response text.
  }
  return { response: text, deniedActions: '', parsedJson: false };
}

function reportedStatus(raw, outputLabel = 'Codex') {
  const lines = raw.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  if (lines.at(-1)?.startsWith('<!-- harness-label ')) {
    lines.pop();
    while (lines.length && lines.at(-1).trim() === '') lines.pop(); // live codex -o: blank line before the label
  }
  const line = (lines.at(-1) || '').replace(/[ \t]+$/, '');
  if (line === 'STATUS: DONE') return { status: 'DONE' };
  const blocked = /^STATUS: BLOCKED: (.+)$/.exec(line);
  if (blocked && blocked[1] === blocked[1].trim() && blocked[1]) return { status: 'BLOCKED', reason: blocked[1] };
  fail(16, 'REPORT_INVALID', 'report', `${outputLabel} output must end with STATUS: DONE or STATUS: BLOCKED: <reason>. The full text is kept at ${evidencePaths.rawOutput}`);
}

async function reportWriter(input, paths, command, args) {
  const result = await runChild(process.execPath, [REPORT_WRITER, ...args], input.worktree, input.scratch, paths.writerLog, 120000, true);
  if (result.status !== 0) fail(16, 'REPORT_INVALID', 'report', result.stderr.trim() || `${command} rejected the report`);
  return result;
}

// Only this repository explains the report in its AGENTS.md; every other project gets it from here.
const REPORT_CONTRACT = 'End the report with one line of its own, without bold and outside a code fence: STATUS: DONE when the work is done and its check passed, or STATUS: BLOCKED: <reason>.';
const CARD_CONTRACT = 'You have no network. If a work card asks for `harness verify --item` or `npx harness-everything`, run the check itself and report its result: whoever sent you closes the card, so this is no reason for BLOCKED.';

function executionPrompt(input) {
  if (input.runner === 'codex') {
    const prompt = `Execute the packet at ${input.packet} and return the complete report body.\n${REPORT_CONTRACT}\n${CARD_CONTRACT}`;
    if (!input.ledgerDelivery) return prompt;
    const { manifestPath, snapshotDir, pages } = input.ledgerDelivery;
    const commands = pages.map(page => `- node "${DISPATCH_LEDGER}" page "${snapshotDir}" "${page.id}"`);
    return `${prompt}\n\n## Generated error-ledger delivery\nIndex: ${manifestPath}\nRead every page before the packet work, in this order:\n${commands.join('\n')}\nA page without its end marker means re-read that page; if it still has no end marker, report BLOCKED naming it. Record the E-ids applied.`;
  }
  if (input.runner === 'agy') {
    if (input.agyMode === 'plan') {
      return `Execute the packet at ${input.packetRelative} and return the complete report body. Use only paths relative to the current directory.\n${REPORT_CONTRACT}`;
    }
    return `Execute the packet at ${input.packetRelative} and write the complete report to ${input.reportRelative}. Use only paths relative to the current directory.\n${REPORT_CONTRACT}`;
  }
  return `Execute the packet at ${input.packet} and write the complete report to ${input.report}.\n${REPORT_CONTRACT}`;
}

function prepareLedgerDelivery(input, paths) {
  if (input.runner !== 'codex') return null;
  const ledgerDir = path.join(input.worktree, '.agents', 'harness-everything', 'errors');
  if (!existsOrSymlink(ledgerDir)) return null;
  const snapshotDir = path.join(input.scratch, `${path.basename(paths.runLog, '.run.log')}.ledger-snapshot`);
  let manifest;
  try {
    manifest = dispatchLedger.buildSnapshot(ledgerDir, snapshotDir);
    if (!manifest) throw new Error('ledger directory disappeared before snapshot creation');
    paths.ledgerManifest = path.join(snapshotDir, 'manifest.json');
    evidencePaths.ledgerManifest = paths.ledgerManifest;
    const testPage = process.env.NODE_ENV === 'test' ? process.env.DISPATCH_TEST_CORRUPT_LEDGER_PAGE : null;
    if (testPage) fs.writeFileSync(path.join(snapshotDir, 'pages', `${testPage}.bin`), Buffer.from('corrupt test page'));
    dispatchLedger.verifySnapshot(snapshotDir);
  } catch (cause) {
    fail(14, 'LEDGER_SNAPSHOT_INVALID', 'ledger', `Error ledger could not be delivered: ${cause.message}`);
  }
  return { manifestPath: paths.ledgerManifest, snapshotDir, pages: manifest.pages };
}

// #466 D-scratch. In managed mode --scratch is the canonical external ROOT; every attempt gets its own
// unique directory below it (the child TMPDIR). The root was validated outside every repository, and the
// created directory is re-checked after realpath so a swapped symlink cannot redirect it into one.
function createAttemptDir(input) {
  fs.mkdirSync(input.scratch, { recursive: true });
  const attempt = fs.mkdtempSync(path.join(input.scratch, 'attempt-'));
  const resolved = realPath(attempt);
  const repository = resolved && gitAncestor(resolved);
  if (!resolved || repository) {
    try { fs.rmSync(attempt, { recursive: true, force: true }); } catch {}
    fail(11, 'UNSAFE_SCRATCH', 'validation', `attempt directory resolves inside a Git repository or worktree: ${repository || attempt}`);
  }
  return attempt;
}

// A checked DONE copies its evidence to <root>/retained/<attempt>/ (outside the disposable run dir), verifies
// every copy, and only then removes its own attempt dir. Any failure keeps the run dir and its evidence.
function retainAndClean(input, attempt, paths) {
  const retained = path.join(input.scratchRoot, 'retained', path.basename(attempt));
  try {
    fs.mkdirSync(retained, { recursive: true });
    const moved = {};
    for (const [key, source] of Object.entries(evidencePaths)) {
      if (!source || source === input.report || !fs.existsSync(source)) continue;
      if (key === 'ledgerManifest') {
        const target = path.join(retained, 'ledger-snapshot');
        fs.cpSync(path.dirname(source), target, { recursive: true, errorOnExist: true });
        dispatchLedger.verifySnapshot(target);
        moved[key] = path.join(target, 'manifest.json');
        continue;
      }
      const target = path.join(retained, path.basename(source));
      fs.copyFileSync(source, target);
      if (fs.statSync(target).size !== fs.statSync(source).size) throw new Error(`copy of ${path.basename(source)} is incomplete`);
      moved[key] = target;
    }
    fs.rmSync(attempt, { recursive: true, force: true });
    evidencePaths = { ...evidencePaths, ...moved };
  } catch (cause) {
    fail(20, 'EVIDENCE_RETENTION_FAILED', 'retention', `evidence retention failed; the attempt directory and its evidence were kept: ${cause.message}`);
  }
}

async function execute(input, options) {
  const responseInput = input;
  const managed = input.gates !== undefined;
  let reservation = null;
  if (managed) {
    reservation = acquireAdmissionSlot(input.admission);
    input = { ...input, admission: { ...input.admission, slot: reservation.slot } };
  }
  let attempt = null;
  try {
    if (managed) {
      attempt = createAttemptDir(input);
      input = { ...input, scratchRoot: input.scratch, scratch: attempt };
    } else fs.mkdirSync(input.scratch, { recursive: true });
    const runId = `${process.pid}-${Date.now()}`;
    const paths = {
      readinessOutput: path.join(input.scratch, `${runId}.readiness.txt`),
      readinessLog: path.join(input.scratch, `${runId}.readiness.log`),
      rawOutput: path.join(input.scratch, `${runId}.raw.txt`),
      runLog: path.join(input.scratch, `${runId}.run.log`),
      writerLog: path.join(input.scratch, `${runId}.report-write.log`),
    };
    evidencePaths = {
      readinessOutput: input.runner === 'codex' ? paths.readinessOutput : null,
      readinessLog: paths.readinessLog,
      rawOutput: isDispatchWritesReport(input) ? paths.rawOutput : null,
      runLog: paths.runLog,
      reportWriterLog: paths.writerLog,
      report: input.report,
    };

    input = { ...input, ledgerDelivery: prepareLedgerDelivery(input, paths) };
    await readiness(input, paths, reservation);
    if (existsOrSymlink(input.report)) fail(16, 'REPORT_INVALID', 'report', 'report path was populated before execution; refusing stale delivery');
    const prompt = executionPrompt(input);
    const outputPath = input.runner === 'codex' ? paths.rawOutput : null;
    const run = await runChild(input.runner, runnerArgs(input, prompt, outputPath, EXECUTION_TIMEOUT_MS, true), input.worktree, input.scratch, paths.runLog, EXECUTION_TIMEOUT_MS, false, reservation, outputPath);
    if (run.status !== 0) {
      if (input.runner === 'agy' && !existsOrSymlink(input.report)) {
        const diagnostic = agyQuotaDiagnostic(run);
        if (diagnostic) fail(13, diagnostic.code, 'execution', diagnostic.message);
      }
      const timedOut = run.error?.code === 'ETIMEDOUT';
      fail(15, timedOut ? 'RUN_TIMEOUT' : 'RUN_FAILED', 'execution', timedOut ? 'runner execution timed out' : `runner execution failed${run.error ? `: ${run.error.message}` : ''}`);
    }
    input.measuredUsage = measuredTokenUsage(input.runner, run.stdout);
    responseInput.measuredUsage = input.measuredUsage;

    if (isDispatchWritesReport(input)) {
      const outputLabel = input.runner === 'codex' ? 'Codex' : 'agy plan mode';
      let agyPlanDeniedActions = '';
      if (input.runner === 'agy') {
        const extracted = extractAgyPlanOutput(run.stdout);
        if (!extracted.response.trim()) {
          const detail = extracted.deniedActions
            ? ` with denied_actions: ${extracted.deniedActions}`
            : '';
          fail(16, 'REPORT_INVALID', 'report', `agy plan mode returned an empty response${detail}. The full output is kept at ${paths.runLog}`);
        }
        agyPlanDeniedActions = extracted.deniedActions;
        fs.writeFileSync(paths.rawOutput, extracted.response);
        if (existsOrSymlink(input.report)) fail(16, 'REPORT_INVALID', 'report', 'fresh report path is already populated in dispatch-writes mode');
      } else if (!fs.existsSync(paths.rawOutput) || existsOrSymlink(input.report)) {
        fail(16, 'REPORT_INVALID', 'report', 'fresh Codex output or report path is missing');
      }
      const raw = fs.readFileSync(paths.rawOutput, 'utf8');
      // Some models write the last line in bold, or the label before it, because both are asked to be last.
      // Only these forms are put right, in a copy; the raw file stays.
      const plain = raw.replace(/^<!-- harness-label \{.*\} -->\r?\n(?:[ \t]*\r?\n)*(?=\*{0,2}STATUS: [^\r\n]*\s*$(?![\s\S]))/m, '').replace(/^\*\*(STATUS: (?:DONE|BLOCKED: [^\r\n]*[^\s*]))\*\*(?=[ \t]*\r?$)/gm, '$1');
      const source = plain === raw ? paths.rawOutput : `${paths.rawOutput}.plain.txt`;
      if (plain !== raw) fs.writeFileSync(source, plain);
      let status;
      try {
        status = reportedStatus(plain, outputLabel);
      } catch (cause) {
        if (input.runner === 'agy' && agyPlanDeniedActions) {
          fail(16, 'REPORT_INVALID', 'report', `agy plan mode returned no valid report with denied_actions: ${agyPlanDeniedActions}. The full text is kept at ${evidencePaths.rawOutput}`);
        }
        throw cause;
      }
      const writeArgs = ['write', '--from-codex-output', source, '--output', input.report, '--status', status.status];
      if (status.reason) writeArgs.push('--reason', status.reason);
      await reportWriter(input, paths, 'write', writeArgs);
    } else if (!existsOrSymlink(input.report) || !fs.lstatSync(input.report).isFile()) {
      fail(16, 'REPORT_INVALID', 'report', 'runner did not create a fresh report');
    }

    const checked = await reportWriter(input, paths, 'check', ['check', '--file', input.report]);
    if (/valid \(STATUS: BLOCKED: (.+)\)/.test(checked.stdout)) {
      const reason = /valid \(STATUS: BLOCKED: (.+)\)/.exec(checked.stdout)[1];
      fail(17, 'WORKER_BLOCKED', 'report', `worker delivered a valid BLOCKED report: ${reason}`);
    }
    if (managed) retainAndClean(input, attempt, paths);
  } finally {
    releaseAdmissionSlot(reservation);
  }
  response(options, {
    exitCode: 0,
    code: 'DONE',
    phase: 'report',
    message: `Dispatch completed and the report is valid: ${input.report}`,
    usage: input.measuredUsage,
  }, evidencePaths, input);
}

function formatExplainHuman(runner, profile) {
  const hasHostUnelevated = runner === 'codex' && profile.argv?.sandboxModes && Object.hasOwn(profile.argv.sandboxModes, 'host-unelevated');
  const lines = [
    `Runner profile: ${runner} (schemaVersion ${RUNNER_PROFILES_DATA.schemaVersion})`,
    `Sandboxed: ${profile.sandboxed ? 'yes' : 'no'}${profile.sandboxStatus ? ` (${profile.sandboxStatus})` : ''}${hasHostUnelevated ? ' (default; --codex-sandbox host-unelevated delegates sandboxing to host config.toml, not guaranteed sandboxed)' : ''}`,
    `Network: ${profile.network ? 'yes' : 'no'}${hasHostUnelevated ? ' (default; host-unelevated follows host config.toml)' : ''}`,
    `Command: ${profile.argv.command} ${(profile.argv.template || []).join(' ')}`,
    `Stdin: ${profile.argv.stdin}`,
    `Writable roots: ${profile.writableRoots}${hasHostUnelevated ? ' (default; host-unelevated follows host config.toml)' : ''}`,
    `Cannot write: ${profile.cannotWrite.length ? profile.cannotWrite.join(', ') : '(none)'}`,
    `Report mode: ${profile.reportMode.mode} — ${profile.reportMode.summary}`,
    `Path rules: ${profile.pathRules.relativeOnly ? 'relative-only' : 'relative-or-absolute'} — ${profile.pathRules.summary}`,
    `Concurrency: ${profile.concurrency.maxPerKey !== null ? `max ${profile.concurrency.maxPerKey} per key` : 'unbounded by fixed constant'} — ${profile.concurrency.note}`,
  ];
  if (Array.isArray(profile.quotaShapes?.stderrLines)) {
    lines.push('Quota shapes:');
    for (const shape of profile.quotaShapes.stderrLines) {
      lines.push(`  - [${shape.code}] ${shape.line}`);
    }
  } else if (profile.quotaShapes?.errorLineRegex) {
    lines.push('Quota shapes:');
    lines.push(`  - [${profile.quotaShapes.code}] exit ${profile.quotaShapes.exitCode}, error regex: ${profile.quotaShapes.errorLineRegex}`);
    lines.push(`  - envelope regex: ${profile.quotaShapes.envelopeLineRegex} (status=${profile.quotaShapes.envelopeStatus}, error_code=${profile.quotaShapes.envelopeErrorCode})`);
  }
  if (Array.isArray(profile.notes) && profile.notes.length) {
    lines.push('Notes:');
    for (const note of profile.notes) lines.push(`  - ${note}`);
  }
  return `${lines.join('\n')}\n`;
}

function emitSubcommandError(subcommand, jsonMode, message) {
  if (jsonMode) {
    process.stdout.write(`${JSON.stringify({ ok: false, code: 'INVALID_INPUT', phase: subcommand, message })}\n`);
  } else {
    process.stderr.write(`dispatch ${subcommand}: ${message}\n`);
  }
  process.exitCode = 2;
}

function runExplain(args) {
  let jsonMode = false;
  let helpMode = false;
  let runner = null;
  for (const arg of args) {
    if (arg === '--json') {
      if (jsonMode) return emitSubcommandError('explain', true, 'duplicate option: --json');
      jsonMode = true;
    } else if (arg === '--help') {
      helpMode = true;
    } else if (arg.startsWith('--')) {
      return emitSubcommandError('explain', args.includes('--json'), `unknown option: ${arg}`);
    } else if (runner === null) {
      runner = arg;
    } else {
      return emitSubcommandError('explain', args.includes('--json'), `unexpected argument: ${arg}`);
    }
  }
  if (helpMode) {
    const usage = 'Usage: dispatch explain <codex|opencode|agy> [--json]';
    if (jsonMode) process.stdout.write(`${JSON.stringify({ ok: true, code: 'HELP', phase: 'explain', message: usage })}\n`);
    else process.stdout.write(`${usage}\n`);
    process.exitCode = 0;
    return;
  }
  if (!runner) return emitSubcommandError('explain', jsonMode, 'missing required runner argument (<codex|opencode|agy>)');
  if (!SUPPORTED_RUNNERS.has(runner)) {
    return emitSubcommandError('explain', jsonMode, `unknown runner "${runner}"; expected one of: ${[...SUPPORTED_RUNNERS].join(', ')}`);
  }
  const profile = RUNNER_PROFILES[runner];
  if (jsonMode) {
    process.stdout.write(`${JSON.stringify({ schemaVersion: RUNNER_PROFILES_DATA.schemaVersion, runner, ...profile }, null, 2)}\n`);
  } else {
    process.stdout.write(formatExplainHuman(runner, profile));
  }
  process.exitCode = 0;
}

const CLAUSE_NEGATION = /\b(?:do\s+not|don't|never|must\s+not|mustn't|should\s+not|shouldn't|cannot|can't|no|not|without|skip|avoid|forbid(?:den)?|prohibit(?:ed)?|disallow(?:ed)?|exclud(?:e|ing|ed)|omit(?:ted)?|absent)\b/i;
const COORDINATOR_DELEGATION = /\b(?:coordinator\s+(?:runs?|will\s+run|executes?|handles?)|(?:run|executed|handled)\s+by\s+(?:the\s+)?coordinator|outside\s+the\s+sandbox)\b/i;
const REPORT_CLI_WRITE_RE = /\b(?:npm\s+run\s+(?:--silent\s+)?report\s+--\s+write|(?:node\s+)?(?:scripts\/)?report-write\.js\s+write)\b/i;
const REPORT_FILE_WRITE_RE = /\b(?:write|save|create|output|emit|put|redirect|append|overwrite|generate)\b[^\n()]*?(?:\.w\/[\w./-]*report[\w.-]*\.md|\breport\.md\b|\breport\s+file\b)/i;
const REPORT_PATH_RE = /(?:\.w\/[\w./-]*report[\w.-]*\.md|\breport\.md\b)/i;
const VERIFY_ALL_RE = /\b(?:verify:all|scripts\/gates-run\.js)\b/i;
const NETWORK_CMD_RE = /\b(?:gh\s+(?:pr|issue|run|api|release|repo|auth|gist|workflow|search)\b|(?:curl|wget)\s+\S|git\s+(?:fetch|pull|push)\b|git\s+clone\s+https?:\/\/|npm\s+(?:ci|install|publish)\b|pip3?\s+install\b)/i;
const NETWORK_PHRASE_RE = /\b(?:run|use|call|invoke|execute|require[sd]?|needs?)\b[^,\n()]*?\b(?:gh\b|network(?:\s+access)?)\b/i;
const WRITE_VERB_RE = /\b(?:edit|write|modify|update|create|delete|remove|touch|change|add|append|overwrite|mutate|regenerate|sync)\b/i;
const POSIX_KNOWN_ABS_RE = /(?:^|[\s`'"(=,\[:])(\/(?:Users|home|tmp|var|etc|opt|usr|private|mnt|Volumes|root|srv|workspace)\b(?:\/[^\s`'"<>|),;]*)*)/;
const POSIX_MULTI_ABS_RE = /(?:^|[\s`'"(=,\[:])(\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+(?:\/[^\s`'"<>|),;]*)*)/;
const WIN_ABS_RE = /(?:^|[\s`'"(=,\[:])([A-Za-z]:[\\\/][^\s`'"<>|),;]+)/;

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function splitClauses(text) {
  return text.split(/(?:\.(?:\s+|$)|[;—]|\s+-\s+|\(|\))/).filter(Boolean);
}

function prefixNegated(clause, matchIndex) {
  return CLAUSE_NEGATION.test(clause.slice(0, matchIndex));
}

function stripUrlsAndTags(text) {
  return text
    .replace(/[a-z][a-z0-9+.-]*:\/\/[^\s`'"<>)]+/gi, ' ')
    .replace(/<\/?[a-z][^>]*>/gi, ' ');
}

function findAbsolutePath(rawLine) {
  const cleaned = stripUrlsAndTags(rawLine);
  for (const regex of [POSIX_KNOWN_ABS_RE, POSIX_MULTI_ABS_RE, WIN_ABS_RE]) {
    const match = regex.exec(cleaned);
    if (match && match[1] && match[1] !== '/dev/null') return match[1];
  }
  return null;
}

function lintPacket(runner, packetText) {
  const profile = RUNNER_PROFILES[runner];
  const findings = [];
  const lines = packetText.split(/\r?\n/);
  const cannotWritePrefixes = (profile.cannotWrite || [])
    .map(glob => glob.replace(/\*+$/, '').replace(/\/+$/, ''))
    .filter(Boolean);

  let inWriteSet = false;
  let inOutOfScope = false;

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const lineNo = i + 1;
    const trimmed = rawLine.trim();
    const headingMatch = /^#{1,6}\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const title = headingMatch[1].trim();
      inWriteSet = /^write[\s-]?set\b/i.test(title);
      inOutOfScope = /^out\s+of\s+scope\b/i.test(title);
      continue;
    }
    if (!trimmed) continue;

    const lineOutOfScope = inOutOfScope || /^out\s+of\s+scope\s*:/i.test(trimmed);
    const plain = rawLine.replace(/`/g, '');
    const clauses = splitClauses(plain);
    const excerpt = trimmed.slice(0, 160);

    // 1. REPORT_SELF_WRITE (when runner profile forbids worker self-writing the report)
    if (!lineOutOfScope && profile.reportMode && profile.reportMode.workerWritesReport === false) {
      let reportHit = false;
      for (const clause of clauses) {
        const cliMatch = REPORT_CLI_WRITE_RE.exec(clause);
        if (cliMatch && !prefixNegated(clause, cliMatch.index)) {
          reportHit = true;
          break;
        }
        const writeMatch = REPORT_FILE_WRITE_RE.exec(clause);
        if (writeMatch && !prefixNegated(clause, writeMatch.index)) {
          reportHit = true;
          break;
        }
        if (inWriteSet) {
          const pathMatch = REPORT_PATH_RE.exec(clause);
          if (pathMatch && !prefixNegated(clause, pathMatch.index)) {
            reportHit = true;
            break;
          }
        }
      }
      if (reportHit) {
        findings.push({
          code: 'REPORT_SELF_WRITE',
          line: lineNo,
          excerpt,
          message: `${runner} must not write the report file (${profile.reportMode.summary}).`,
        });
      }
    }

    // 2. ABSOLUTE_PATH (when runner profile requires relative paths only)
    if (profile.pathRules?.relativeOnly) {
      const absPath = findAbsolutePath(rawLine);
      if (absPath) {
        findings.push({
          code: 'ABSOLUTE_PATH',
          line: lineNo,
          excerpt,
          message: `${runner} requires relative paths only; found absolute path "${absPath}".`,
        });
      }
    }

    // 3. PROTECTED_WRITE (when runner profile declares cannotWrite paths)
    if (!lineOutOfScope && cannotWritePrefixes.length) {
      const writeSetInline = /^write[\s-]?set\s*:/i.test(trimmed);
      for (const prefix of cannotWritePrefixes) {
        const prefixRe = new RegExp(`(?:^|[\\s'"(,/])${escapeRegex(prefix)}(?:\\/|\\b)`, 'i');
        let protectedHit = false;
        for (const clause of clauses) {
          const match = prefixRe.exec(clause);
          if (!match) continue;
          if (inWriteSet || writeSetInline) {
            if (!prefixNegated(clause, match.index)) {
              protectedHit = true;
              break;
            }
          } else {
            const before = clause.slice(0, match.index);
            const verbMatch = WRITE_VERB_RE.exec(before);
            if (verbMatch && !prefixNegated(clause, verbMatch.index)) {
              protectedHit = true;
              break;
            }
          }
        }
        if (protectedHit) {
          findings.push({
            code: 'PROTECTED_WRITE',
            line: lineNo,
            excerpt,
            message: `${runner} cannot write protected path "${prefix}/" (cannotWrite: ${profile.cannotWrite.join(', ')}).`,
          });
          break;
        }
      }
    }

    // 4. NETWORK_REQUIRED (when runner profile has network: false)
    if (!lineOutOfScope && profile.network === false) {
      let networkHit = false;
      for (const clause of clauses) {
        const cmdMatch = NETWORK_CMD_RE.exec(clause);
        if (cmdMatch && !prefixNegated(clause, cmdMatch.index)) {
          networkHit = true;
          break;
        }
        const phraseMatch = NETWORK_PHRASE_RE.exec(clause);
        if (phraseMatch && !prefixNegated(clause, phraseMatch.index)) {
          networkHit = true;
          break;
        }
      }
      if (networkHit) {
        findings.push({
          code: 'NETWORK_REQUIRED',
          line: lineNo,
          excerpt,
          message: `${runner} runs without network access; remove gh/network requirements or run them from the coordinator.`,
        });
      }
    }

    // 5. VERIFY_ALL_IN_SANDBOX (when runner profile is sandboxed)
    if (!lineOutOfScope && profile.sandboxed) {
      let verifyAllHit = false;
      for (const clause of clauses) {
        const match = VERIFY_ALL_RE.exec(clause);
        if (!match) continue;
        if (prefixNegated(clause, match.index)) continue;
        if (COORDINATOR_DELEGATION.test(clause)) continue;
        verifyAllHit = true;
        break;
      }
      if (verifyAllHit) {
        findings.push({
          code: 'VERIFY_ALL_IN_SANDBOX',
          line: lineNo,
          excerpt,
          message: `${runner} runs sandboxed and cannot run verify:all (loopback EPERM / timeout); assign verify:all to the coordinator.`,
        });
      }
    }
  }

  return findings;
}

// What a worker needs to know and a thin card leaves out. A remark: the exit code stays as it is.
function missingInCard(text) {
  return [
    [/[\w-]+[\\/][\w.*-]+|\b[\w-]+\.[A-Za-z]\w{0,5}\b|\b(?:Makefile|Dockerfile|LICENSE)\b|\b(?:no|any) files?\b/i, 'which files may change'],
    [/`[^`\n]+\s[^`\n]+`|\brun\s+[`\w]|\b(?:npm|npx|node|pnpm|yarn|go|cargo|pytest|python3?|make|git) [\w-]|\b(?:check|verify|test|accept|done when)\b/i, 'which check proves that it is done'],
  ].filter(([found]) => !found.test(text)).map(([, what]) => what);
}

function runLint(args) {
  let jsonMode = false;
  let helpMode = false;
  let runner;
  let packetArg;
  const hasJson = args.includes('--json');

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--json') {
      if (jsonMode) return emitSubcommandError('lint', true, 'duplicate option: --json');
      jsonMode = true;
    } else if (arg === '--help') {
      helpMode = true;
    } else if (arg === '--runner' || arg === '--card') {
      if ((arg === '--runner' && runner !== undefined) || (arg === '--card' && packetArg !== undefined)) {
        return emitSubcommandError('lint', hasJson, `duplicate option: ${arg}`);
      }
      const value = args[i + 1];
      if (!value || value.startsWith('--')) return emitSubcommandError('lint', hasJson, `missing value for ${arg}`);
      if (arg === '--runner') runner = value;
      else packetArg = value;
      i += 1;
    } else {
      return emitSubcommandError('lint', hasJson, `unknown option: ${arg}`);
    }
  }

  if (helpMode) {
    const usage = 'Usage: dispatch lint --runner <codex|opencode|agy> --card <path> [--json]';
    if (jsonMode) process.stdout.write(`${JSON.stringify({ ok: true, code: 'HELP', phase: 'lint', message: usage })}\n`);
    else process.stdout.write(`${usage}\n`);
    process.exitCode = 0;
    return;
  }

  if (!runner) return emitSubcommandError('lint', jsonMode, 'missing required option: --runner');
  if (!SUPPORTED_RUNNERS.has(runner)) {
    return emitSubcommandError('lint', jsonMode, `unknown runner "${runner}"; expected one of: ${[...SUPPORTED_RUNNERS].join(', ')}`);
  }
  if (!packetArg) return emitSubcommandError('lint', jsonMode, 'missing required option: --card');

  const packetPath = path.resolve(packetArg);
  let packetText;
  try {
    if (!fs.statSync(packetPath).isFile()) {
      return emitSubcommandError('lint', jsonMode, `--card must name an existing file: ${packetArg}`);
    }
    packetText = fs.readFileSync(packetPath, 'utf8');
  } catch (cause) {
    return emitSubcommandError('lint', jsonMode, `--card cannot be read (${cause.code || 'error'}): ${packetArg}`);
  }

  const findings = lintPacket(runner, packetText);
  const missing = missingInCard(packetText);
  if (jsonMode) {
    process.stdout.write(`${JSON.stringify({ ok: findings.length === 0, runner, packet: packetArg, findings, missing }, null, 2)}\n`);
  } else if (findings.length === 0) {
    process.stdout.write(`dispatch lint: OK (${runner}, 0 findings)\n${missing.length ? `The card does not say ${missing.join(', or ')}. A worker sees only the card, so it will guess.\n` : ''}`);
  } else {
    const lines = [`dispatch lint: ${findings.length} finding(s) for ${runner} in ${packetArg}:`];
    for (const f of findings) {
      lines.push(`  line ${f.line}: [${f.code}] ${f.message}`);
    }
    process.stdout.write(`${lines.join('\n')}\n`);
  }
  process.exitCode = findings.length === 0 ? 0 : 1;
}

async function main() {
  // --packet is the old name of --card.
  const argv = process.argv.slice(2).map(arg => (arg === '--packet' ? '--card' : arg));
  if (argv[0] === 'explain') {
    runExplain(argv.slice(1));
    return;
  }
  if (argv[0] === 'lint') {
    runLint(argv.slice(1));
    return;
  }
  const jsonRequested = argv.includes('--json');
  let options = { '--json': jsonRequested };
  let input;
  evidencePaths = {};
  try {
    if (argv.includes('--help')) {
      if (argv.some(arg => !['--help', '--json'].includes(arg))) fail(10, 'INVALID_INPUT', 'input', 'help cannot be combined with dispatch options');
      options = { '--json': jsonRequested };
      response(options, { exitCode: 0, code: 'HELP', phase: 'help', message: USAGE });
      return;
    }
    options = parseArgs(argv);
    input = validateInput(options);
    if (options['--dry-run']) {
      const outputPath = input.runner === 'codex' ? path.join(input.scratch, '<run-id>.raw.txt') : null;
      const effectiveProfile = effectiveRunnerProfile(input);
      const sandboxNote = effectiveProfile.sandboxPolicy === 'host-configured'
        ? '; sandboxPolicy host-configured (delegates sandbox/network/writable roots to host config.toml, not guaranteed sandboxed)'
        : '';
      response(options, {
        exitCode: 0,
        code: 'DRY_RUN_OK',
        phase: 'dry-run',
        message: `Validated ${input.runner} model ${input.model} for packet ${input.packet} in ${input.worktree}; scratch ${input.scratch}; report ${input.report}${sandboxNote}`,
        argv: [input.runner, ...runnerArgs(input, executionPrompt(input), outputPath, EXECUTION_TIMEOUT_MS, true)],
        cwd: input.worktree,
      }, evidencePaths, input);
      return;
    }
    await execute(input, options);
  } catch (cause) {
    if (cause instanceof DispatchFailure) {
      response(options, cause, evidencePaths, input);
      return;
    }
    response(options, new DispatchFailure(1, 'INTERNAL_ERROR', 'application', cause.message || 'unexpected dispatch error'), evidencePaths, input);
  }
}

if (require.main === module) main();
module.exports = { main, programOf };

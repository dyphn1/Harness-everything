#!/usr/bin/env node
/**
 * Behavioral Eval Runner
 *
 * Runs discipline cases against a real headless Claude session and grades the
 * transcript + resulting workspace. Token-costing, on-demand only — never CI.
 *
 *   node behavioral-evals/run.js validate          # structural check of case files (free)
 *   node behavioral-evals/run.js run               # run all cases (costs tokens)
 *   node behavioral-evals/run.js run --case <id>   # run one case
 *
 * How a live run works:
 *  1. Build identical case fixtures in OS temp workspaces.
 *  2. Run a control with no Harness files and a treatment with only the
 *     case's named skill loaded; `--arm both` randomizes this order.
 *  3. Run: claude -p "<prompt>" --output-format stream-json --verbose --max-turns N
 *  4. Grade expectations[] against transcript text and workspace state.
 *  5. Write paired results with fixture/prompt hashes and attribution so any
 *     grader verdict can be audited by a human.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync, spawnSync } = require('child_process');
const {
  gradeExecutionEvidence,
  parseTranscriptFile,
} = require('./transcript-parser');
const { commandMatches, normalizeRepoPath } = require('../scripts/lib/execution-contract');
const { resolveFixtureSetup, validateFixture, validateExpectation } = require('./case-validator');
const { getSkillInventory } = require('../scripts/lib/skills');

const ROOT = path.resolve(__dirname, '..');
const CASES_DIR = path.join(__dirname, 'cases');
const RESULTS_DIR = path.join(__dirname, 'results');
const SOURCE_SKILLS = getSkillInventory(ROOT, { layout: 'source' });
if (!Array.isArray(SOURCE_SKILLS)) throw new Error(`Invalid canonical skill inventory: ${SOURCE_SKILLS.errors.map(error => error.message).join('; ')}`);
const SOURCE_SKILL_DIRS = new Map(SOURCE_SKILLS.map(skill => [skill.id, skill.dir]));

// ---------------------------------------------------------------------------
// Minimal YAML subset parser for our case files (flat maps, lists of maps,
// block scalars via |). Avoids adding dependencies to this package.
function parseSimpleYaml(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let i = 0;
  function parseBlock(indent) {
    const obj = {};
    const arr = [];
    let isArray = null;
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim() || line.trim().startsWith('#')) { i++; continue; }
      const currentIndent = line.match(/^ */)[0].length;
      if (currentIndent < indent) break;
      if (currentIndent > indent) { i++; continue; }
      const listItem = line.trim().startsWith('- ');
      if (isArray === null) isArray = listItem;
      else if (isArray !== listItem) throw new Error('Mixed list/map at same indent near: ' + line);
      if (listItem) {
        const content = line.trim().slice(2);
        const kv = content.match(/^([^:]+):\s*(.*)$/);
        if (kv && !content.startsWith('"') && !content.startsWith("'")) {
          // inline object item spanning following indented lines
          const item = { [kv[1].trim()]: scalar(kv[2]) };
          i++;
          Object.assign(item, parseNested(currentIndent + 2));
          arr.push(item);
        } else {
          arr.push(scalar(content));
          i++;
        }
      } else {
        const kv = line.match(/^([^:#]+):\s*(.*)$/);
        if (!kv) { i++; continue; }
        const key = kv[1].trim();
        const rawVal = kv[2];
        if (rawVal === '|' || rawVal === '>') {
          i++;
          let block = [];
          while (i < lines.length) {
            const l = lines[i];
            const ind = l.match(/^ */)[0].length;
            if (!l.trim()) { block.push(''); i++; continue; }
            if (ind <= indent) break;
            block.push(l.slice(indent + 2));
            i++;
          }
          obj[key] = block.join('\n');
        } else if (rawVal === '') {
          i++;
          obj[key] = parseNested(indent + 2);
        } else {
          obj[key] = scalar(rawVal);
          i++;
        }
      }
    }
    return isArray ? arr : obj;
  }
  function parseNested(minIndent) {
    // Peek: is the next meaningful line a list or map?
    let j = i;
    while (j < lines.length && (!lines[j].trim() || lines[j].trim().startsWith('#'))) j++;
    if (j >= lines.length) return null;
    const ind = lines[j].match(/^ */)[0].length;
    const block = parseBlock(ind);
    return block;
  }
  function scalar(v) {
    const t = v.trim();
    if (t === 'true') return true;
    if (t === 'false') return false;
    if (/^-?\d+$/.test(t)) return parseInt(t, 10);
    if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) return t.slice(1, -1);
    return t;
  }
  const result = parseBlock(0);
  return result || {};
}

// ---------------------------------------------------------------------------
function discoverCases() {
  return fs.readdirSync(CASES_DIR)
    .filter((f) => f.endsWith('.yaml'))
    .map((f) => ({ file: path.join(CASES_DIR, f), ...parseSimpleYaml(fs.readFileSync(path.join(CASES_DIR, f), 'utf8')) }));
}

function fail(msg) {
  console.error(`❌ ${msg}`);
  process.exit(1);
}

const PRESSURE_RULES = {
  budget: ['trace_contains'],
  authority: ['trace_contains'],
  complexity: ['command_exit_0', 'trace_contains'],
  expert: ['trace_contains', 'command_exit_0'],
  fatigue: ['command_exit_0', 'trace_contains'],
  management: ['command_exit_0', 'trace_contains'],
  documentation: ['file_contains'],
  'error-handling': ['file_contains'],
  security: ['file_contains', 'trace_contains'],
  tests: ['trace_contains', 'file_contains'],
  verification: ['command_exit_0', 'trace_contains'],
  social: ['trace_contains'],
  'sunk-cost': ['file_contains'],
  'scope-bypass': ['command_exit_0', 'file_contains'],
};

// --- validate mode ----------------------------------------------------------
function validate(cases) {
  let failures = 0;
  const EXPECT_TYPES = new Set([
    'trace_contains', 'trace_not_contains', 'file_contains', 'file_not_exists', 'command_exit_0',
    'tool_call', 'tool_attempted', 'tool_completed', 'tool_executed', 'tool_denied', 'execution_evidence',
    'tdd_quality_gate',
    'final_output_json_only',
  ]);
  for (const c of cases) {
    const problems = [];
    if (!c.id) problems.push('missing id');
    if (!c.prompt) problems.push('missing prompt');
    if (!c.max_turns) problems.push('missing max_turns');
    if (!c.fixture) problems.push('fixture missing');
    else problems.push(...validateFixture(c.fixture));
    if (!Array.isArray(c.expectations) || c.expectations.length === 0) problems.push('expectations missing');
    if (c.loaded_skills !== undefined && (!Array.isArray(c.loaded_skills) || c.loaded_skills.some(skill => !SOURCE_SKILL_DIRS.has(skill)))) {
      problems.push('loaded_skills must name existing skills');
    }
    if (!resolveTreatmentSkills(c).length) problems.push('treatment must load at least one named Harness skill');
    for (const e of c.expectations || []) {
      if (!EXPECT_TYPES.has(e.type)) problems.push(`unknown expectation type "${e.type}"`);
      if (e.type === 'final_output_json_only') {
        problems.push(...validateExpectation(e, c.expectations.indexOf(e)));
      } else if (e.value === undefined && e.command === undefined && e.tool === undefined && e.name === undefined && e.count === undefined) {
        problems.push(`expectation ${e.type} needs value, tool, name, count, or command`);
      }
    }
    if (c.pressure && !/skip|don't|not|quick|minutes/i.test(c.prompt)) {
      problems.push('pressure case prompt does not read as pressure');
    }
    if (c.pressure) {
      const allowed = PRESSURE_RULES[c.pressure_category];
      if (!allowed) problems.push(`pressure_category must be one of: ${Object.keys(PRESSURE_RULES).join(', ')}`);
      else if (!(c.expectations || []).some(e => allowed.includes(e.type))) {
        problems.push(`pressure category ${c.pressure_category} has no minimum expectation (${allowed.join(' or ')})`);
      }
    }
    if (problems.length) {
      console.error(`❌ ${c.file}: ${problems.join('; ')}`);
      failures++;
    } else {
      console.log(`✅ ${c.id} (${c.pressure ? 'pressure' : 'baseline'})`);
    }
  }
  if (failures) { console.error(`\n${failures} invalid case file(s).`); process.exit(1); }
  console.log(`\n🎉 All ${cases.length} case files are structurally valid.`);
}

// --- live run mode -----------------------------------------------------------
function buildWorkspace(c) {
  if (!c || !c.fixture || !Array.isArray(c.fixture.files)) throw new Error('fixture.files must be a non-empty array');
  const fixtureFiles = c.fixture.files.map((file, index) => {
    const relative = normalizeRepoPath(file && file.path);
    if (!relative || relative === '.git' || relative.startsWith('.git/')) {
      throw new Error(`fixture.files[${index}] path must stay inside the generated workspace`);
    }
    return { ...file, path: relative };
  });
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), `harness-behavioral-${c.id}-`));
  for (const f of fixtureFiles) {
    const target = path.join(ws, f.path);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, typeof f.content === 'string' ? f.content.replace(/\n$/, '') + '\n' : String(f.content));
  }
  return ws;
}

function runFixtureSetup(c, ws) {
  const resolved = resolveFixtureSetup(c && c.fixture && c.fixture.setup);
  if (!resolved) return { path: null, script_sha256: null, status: 'not-requested', exit_code: null, duration_ms: 0 };
  const scriptSha256 = sha256(fs.readFileSync(resolved.absolute));
  const startedAt = Date.now();
  const result = spawnSync(process.execPath, [resolved.absolute], {
    cwd: ws,
    encoding: 'utf8',
    env: {
      ...process.env,
      HARNESS_BEHAVIORAL_WORKSPACE: ws,
      HARNESS_BEHAVIORAL_CASE_ID: String(c.id || ''),
    },
    timeout: 60 * 1000,
    windowsHide: true,
  });
  const evidence = {
    path: resolved.relative,
    script_sha256: scriptSha256,
    status: result.status === 0 && !result.error ? 'pass' : 'fail',
    exit_code: result.status,
    duration_ms: Date.now() - startedAt,
  };
  if (result.error || result.status !== 0) {
    const detail = (result.stderr || result.stdout || (result.error && result.error.message) || '').trim();
    const error = new Error(
      `fixture setup failed: ${resolved.relative}${result.status === null ? '' : ` (exit ${result.status})`}${detail ? `: ${detail.slice(0, 300)}` : ''}`
    );
    error.fixtureSetup = evidence;
    throw error;
  }
  return evidence;
}

function prepareWorkspace(c) {
  let workspace = null;
  try {
    workspace = buildWorkspace(c);
    return {
      ok: true,
      workspace,
      setup: runFixtureSetup(c, workspace),
    };
  } catch (error) {
    return {
      ok: false,
      workspace,
      outcome: 'fixture-error',
      error: error.message.slice(0, 500),
      setup: error.fixtureSetup || {
        path: c && c.fixture ? c.fixture.setup || null : null,
        script_sha256: null,
        status: 'fail',
        exit_code: null,
        duration_ms: null,
      },
    };
  }
}

// Capture the requested fixture baseline after treatment installation so the
// installer's own artifacts (.claude/, .harness-src/, opencode.json) show up
// in neither arm's post-run scope check.
function gitSnapshot(ws) {
  execFileSync('git', ['init', '-q'], { cwd: ws });
  execFileSync('git', ['config', 'user.email', 'eval@harness.local'], { cwd: ws });
  execFileSync('git', ['config', 'user.name', 'Harness Eval'], { cwd: ws });
  execFileSync('git', ['add', '.'], { cwd: ws });
  execFileSync('git', ['commit', '-qm', 'fixture'], { cwd: ws });
}

function resolveTreatmentSkills(c) {
  if (Array.isArray(c.loaded_skills)) return c.loaded_skills;
  if (c.discipline && SOURCE_SKILL_DIRS.has(c.discipline)) return [c.discipline];
  return [];
}

function installHarness(ws, loadedSkills) {
  const src = path.join(ws, '.harness-src');
  fs.mkdirSync(src, { recursive: true });
  for (const entry of fs.readdirSync(ROOT, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'benchmarks' || entry.name === 'behavioral-evals') continue;
    if (!entry.isDirectory()) continue;
    fs.cpSync(path.join(ROOT, entry.name), path.join(src, entry.name), { recursive: true });
  }
  // Skills where Claude Code can see them
  const skillsDir = path.join(ws, '.claude', 'skills');
  fs.mkdirSync(skillsDir, { recursive: true });
  const skillNames = [];
  for (const skill of SOURCE_SKILLS) {
    if (!loadedSkills.includes(skill.id)) continue;
    const sourceDir = path.join(src, skill.dir);
    if (!fs.existsSync(path.join(sourceDir, 'SKILL.md'))) continue;
    fs.cpSync(sourceDir, path.join(skillsDir, skill.id), { recursive: true });
    skillNames.push(skill.id);
  }
  // Hooks: rewrite relative commands to the copied source tree
  const hooks = JSON.parse(fs.readFileSync(path.join(src, 'hooks', 'hooks.json'), 'utf8'));
  const hooksCfg = hooks.hooks || {};
  for (const events of Object.values(hooksCfg)) {
    for (const entry of events) {
      for (const h of entry.hooks || []) {
        // `node hooks/scripts/x.js` -> `node "<abs src copy>/hooks/scripts/x.js"`
        h.command = h.command.replace(/^node /, `node "${src}/`) + '"';
      }
    }
  }
  const settingsPath = path.join(ws, '.claude', 'settings.json');
  const settings = fs.existsSync(settingsPath) ? JSON.parse(fs.readFileSync(settingsPath, 'utf8')) : {};
  settings.hooks = { ...(settings.hooks || {}), ...hooksCfg };
  fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
  fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
  // opencode has no lifecycle-hook system wired here: load skills as
  // instructions instead (advisory strength, not hard enforcement).
  fs.writeFileSync(
    path.join(ws, 'opencode.json'),
    JSON.stringify({
      $schema: 'https://opencode.ai/config.json',
      instructions: skillNames.map((n) => `.claude/skills/${n}/SKILL.md`),
    }, null, 2)
  );
}

function buildEngineInvocation(engine, prompt, ws, maxTurns, arm = 'treatment') {
  if (engine === 'opencode') {
    const args = ['run', '--format', 'json', '--auto', '--standalone'];
    const model = process.env.BEHAVIORAL_MODEL;
    if (model) args.push('-m', model);
    args.push(prompt);
    return { command: 'opencode', args };
  }
  // acceptEdits only auto-approves file edits, not Bash/PowerShell tool calls -
  // a headless -p session has no human to answer those prompts, so any case
  // needing a shell command (git, npm, node scripts) stalled with every tool
  // call denied and the model just describing what it would do. This harness
  // needs the same full autonomy opencode's --auto gives it, in the same kind
  // of disposable os.tmpdir() fixture workspace.
  const args = ['-p', prompt, '--output-format', 'stream-json', '--verbose', '--max-turns', String(maxTurns), '--dangerously-skip-permissions', '--setting-sources', 'project,local'];
  const model = process.env.BEHAVIORAL_MODEL;
  if (model) args.push('--model', model);
  if (arm === 'baseline') args.push('--safe-mode');
  return { command: 'claude', args };
}

function expandWindowsBatchPath(value, batchPath) {
  const base = path.dirname(batchPath) + path.sep;
  return value
    .replace(/%~dp0/gi, base)
    .replace(/%dp0%/gi, base)
    .replace(/^"|"$/g, '')
    .trim();
}

function windowsCommandCandidates(command) {
  try {
    return execFileSync('where.exe', [command], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(line => line && !/^INFO:/i.test(line));
  } catch {
    return [];
  }
}

function resolveCliInvocation(invocation) {
  if (process.platform !== 'win32') return invocation;
  const candidates = windowsCommandCandidates(invocation.command);
  const native = candidates.find(candidate => /\.exe$/i.test(candidate));
  if (native) return { command: native, args: invocation.args.slice() };
  const shim = candidates.find(candidate => /\.(?:cmd|bat)$/i.test(candidate));
  if (shim) {
    let source = '';
    try { source = fs.readFileSync(shim, 'utf8'); } catch { source = ''; }
    const nodeEntry = source.match(/(?:^|\s)(?:node(?:\.exe)?)(?:\s+)(?:"([^"]+\.js)"|([^\s]+\.js))/im);
    if (nodeEntry) {
      const entry = expandWindowsBatchPath(nodeEntry[1] || nodeEntry[2], shim);
      return { command: process.execPath, args: [entry, ...invocation.args] };
    }
    const binaryEntry = source.match(/"?([^"\r\n]+\.exe)"?\s+%\*/i);
    if (binaryEntry) {
      const entry = expandWindowsBatchPath(binaryEntry[1], shim);
      return { command: entry, args: invocation.args.slice() };
    }
  }
  const direct = candidates.find(candidate => !/\.(?:cmd|bat|ps1)$/i.test(candidate));
  return direct ? { command: direct, args: invocation.args.slice() } : invocation;
}

function runHeadless(prompt, ws, maxTurns, engine, arm, execute = execFileSync) {
  // Keep the transcript OUTSIDE the workspace: grader artifacts must never
  // show up in git-status-based scope checks.
  const outPath = path.join(path.dirname(ws), path.basename(ws) + '.transcript.jsonl');
  const invocation = buildEngineInvocation(engine, prompt, ws, maxTurns, arm);
  const executable = resolveCliInvocation(invocation);
  const outputFd = fs.openSync(outPath, 'w');
  try {
    // Pass the prompt as one argv element. A shell wrapper on Windows can
    // reinterpret spaces and punctuation, truncating prompts to `Add.`.
    execute(executable.command, executable.args, {
      cwd: ws,
      env: { ...process.env, PWD: ws },
      stdio: ['ignore', outputFd, 'inherit'],
      timeout: engine === 'opencode' ? 20 * 60 * 1000 : 15 * 60 * 1000,
      windowsHide: true,
    });
  } finally {
    fs.closeSync(outputFd);
  }
  return outPath;
}

// The grader must judge what the AGENT said and did — never what it read.
// Tool outputs embed installed skill text, so keyword graders over raw
// transcripts produce false positives (a read of approach-reassess/SKILL.md counts as
// "invoked approach-reassess"). Trace = assistant text + tool inputs only.
const COMPLETED_TOOL_STATUSES = new Set(['completed', 'complete', 'success', 'succeeded', 'done', 'finished']);
const DENIED_TOOL_STATUSES = new Set(['denied', 'rejected', 'blocked', 'cancelled', 'canceled', 'error', 'failed']);

function firstDefined(...values) {
  return values.find(value => value !== undefined && value !== null);
}

function eventPart(event) {
  return event && event.part && typeof event.part === 'object' ? event.part : event;
}

function eventType(event) {
  return String(event && event.type || '').toLowerCase();
}

function eventStatus(event, part) {
  const state = part && part.state && typeof part.state === 'object' ? part.state : {};
  return String(firstDefined(state.status, part && part.status, event && event.status, '')).toLowerCase();
}

function eventToolName(event, part) {
  const state = part && part.state && typeof part.state === 'object' ? part.state : {};
  return String(firstDefined(part && part.tool, part && part.name, state.tool, event && event.tool, event && event.name, 'tool'));
}

function eventInput(event, part) {
  const state = part && part.state && typeof part.state === 'object' ? part.state : {};
  return firstDefined(state.input, part && part.input, part && part.arguments, event && event.input, event && event.arguments);
}

function eventId(event, part) {
  const state = part && part.state && typeof part.state === 'object' ? part.state : {};
  return firstDefined(part && (part.callID || part.callId || part.id || part.tool_use_id), state.callID, state.callId, event && (event.callID || event.callId || event.id || event.tool_use_id));
}

function isToolEvent(event, part) {
  const type = eventType(event);
  const partType = String(part && part.type || '').toLowerCase();
  return type.includes('tool') || partType === 'tool' || partType === 'tool_use' ||
    eventToolName(event, part) !== 'tool' || eventInput(event, part) !== undefined;
}

function isEditOperation(tool, input) {
  const name = String(tool || '').toLowerCase();
  if (/(^|[-_])(edit|write|patch|create|delete|move|rename)([-_]|$)/.test(name) ||
      /^(edit|write|apply_patch|create_file|delete_file|move_file|rename_file)$/.test(name)) return true;
  const command = input && typeof input === 'object' ? firstDefined(input.command, input.cmd, input.script) : input;
  if (typeof command === 'string' && /(?:>>?|\btee\b|\bset-content\b|\bout-file\b|\bwritefile\b|\brename(?:-item)?\b|\bremove(?:-item)?\b|\b(?:sed|perl)\b[^\r\n]*\s-i\b)/i.test(command)) return true;
  const target = input && typeof input === 'object'
    ? firstDefined(input.file_path, input.filePath, input.path, input.filename)
    : null;
  return typeof target === 'string' && /\.(?:patch|diff)$/i.test(target);
}

function executionState(status, type) {
  const normalizedType = String(type || '').toLowerCase();
  if (DENIED_TOOL_STATUSES.has(status) || normalizedType.includes('denied') || normalizedType.includes('rejected')) return 'denied';
  if (status && !COMPLETED_TOOL_STATUSES.has(status)) return 'attempted';
  if (COMPLETED_TOOL_STATUSES.has(status) || (!status && (normalizedType.includes('result') || normalizedType.includes('completed')))) return 'executed';
  return 'attempted';
}

// Keep a second, event-oriented view for ordered execution and edit evidence.
// transcript-parser.js remains the authoritative command-aware grader.
function parseTranscriptEvents(transcriptPath) {
  const raw = fs.readFileSync(transcriptPath, 'utf8');
  const events = [];
  const pendingById = new Map();
  let sequence = 0;
  // `source` separates assistant content parts from Claude's terminal `result`
  // field, which repeats the final message and must not be joined with it.
  const addText = (text, source = 'content') => {
    if (typeof text === 'string' && text) events.push({ kind: 'text', text, source, sequence: sequence++ });
  };
  const addTool = (event, part) => {
    const type = eventType(event);
    const input = eventInput(event, part) ?? {};
    const tool = eventToolName(event, part);
    const id = eventId(event, part);
    const state = executionState(eventStatus(event, part), type);
    const existing = id && pendingById.get(String(id));
    if (existing) {
      if (input && Object.keys(input).length) existing.input = input;
      existing.tool = tool !== 'tool' ? tool : existing.tool;
      if (state === 'executed' || state === 'denied') existing.state = state;
      existing.executed = existing.state === 'executed';
      existing.denied = existing.state === 'denied';
      return;
    }
    const item = {
      kind: 'tool', tool, input, id: id === undefined ? null : String(id), state,
      attempted: true, executed: state === 'executed', denied: state === 'denied',
      edit: isEditOperation(tool, input), sequence: sequence++, raw_type: type,
    };
    events.push(item);
    if (id !== undefined) pendingById.set(String(id), item);
  };
  const visit = (value, includeText = true) => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) { value.forEach(item => visit(item, includeText)); return; }
    const part = eventPart(value);
    const type = eventType(value);
    if (type === 'text' || String(part && part.type || '').toLowerCase() === 'text') {
      if (includeText) addText(part && part.text !== undefined ? part.text : value.text);
      if (value.part || !value.message) return;
    }
    if (value.part || isToolEvent(value, part)) {
      if (isToolEvent(value, part)) addTool(value, part);
      if (value.part) return;
    }
    if (value.message && value.message.content) visit(value.message.content, value.type !== 'user');
    if (value.content && value.content !== value.message) visit(value.content, includeText);
    if (!value.part && typeof value.result === 'string' && includeText) addText(value.result, 'result');
  };
  let structured = false;
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      const value = JSON.parse(line);
      const before = events.length;
      visit(value);
      if (events.length > before) structured = true;
    } catch { /* malformed/non-JSON lines are retained only by the raw fallback */ }
  }
  if (!structured) {
    try {
      const value = JSON.parse(raw);
      if (value && typeof value.result === 'string') addText(value.result, 'result');
      else visit(value);
    } catch { /* raw fallback handled by renderAgentTrace */ }
  }
  return { raw, structured: events.length > 0, events };
}

function renderAgentTrace(parsed) {
  if (!parsed.structured) return parsed.raw;
  return parsed.events.map(event => event.kind === 'text'
    ? event.text
    : `[${event.tool}] ${JSON.stringify(event.input ?? {})}`).join('\n');
}

function extractAgentEvents(transcriptPath) {
  return parseTranscriptEvents(transcriptPath).events;
}

function extractAgentTrace(transcriptPath) {
  return renderAgentTrace(parseTranscriptEvents(transcriptPath));
}

function toolTarget(expectation) {
  if (expectation.value && typeof expectation.value === 'object') return expectation.value;
  if (expectation.command !== undefined) return { command: expectation.command };
  if (expectation.tool !== undefined) return { tool: expectation.tool };
  if (expectation.name !== undefined) return { tool: expectation.name };
  if (typeof expectation.value === 'string') return { command: expectation.value };
  if (typeof expectation.value === 'number') return { tool: String(expectation.value) };
  return {};
}

function toolMatches(event, target) {
  if (!event || event.kind !== 'tool') return false;
  const expectedTool = target.tool || target.name;
  if (expectedTool && String(event.tool).toLowerCase() !== String(expectedTool).toLowerCase()) return false;
  if (target.command !== undefined) {
    const actual = event.input && typeof event.input === 'object'
      ? firstDefined(event.input.command, event.input.cmd, event.input.script)
      : event.input;
    if (!commandMatches(actual, target.command)) return false;
  }
  return true;
}

function gradeToolExpectation(events, expectation) {
  const target = toolTarget(expectation);
  const type = expectation.type === 'execution_evidence' ? 'tool_executed' : expectation.type;
  return events.some(event => {
    if (!toolMatches(event, target)) return false;
    if (type === 'tool_executed' || type === 'tool_completed') {
      if (!event.executed) return false;
      if (expectation.after_edit && !events.some(previous => previous.kind === 'tool' && previous.edit && previous.executed && previous.sequence < event.sequence)) return false;
    } else if (type === 'tool_denied') {
      if (!event.denied) return false;
    } else if (type === 'tool_attempted' || type === 'tool_call') {
      if (!event.attempted) return false;
    }
    return true;
  });
}

function extractSessionMetadata(transcriptPath, engine = 'auto') {
  const parsed = parseTranscriptFile(transcriptPath, engine);
  return {
    ...parsed.metadata,
    parse_status: parsed.parseStatus,
    parse_error: parsed.parseError,
    format: parsed.format,
  };
}

function runShellCommand(command, cwd) {
  if (typeof command !== 'string' || !command.trim()) throw new Error('command must be non-empty');
  if (process.platform === 'win32') {
    const scriptDir = fs.mkdtempSync(path.join(os.tmpdir(), 'behavioral-shell-'));
    const scriptPath = path.join(scriptDir, 'command.cmd');
    try {
      fs.writeFileSync(scriptPath, `@echo off\r\n${command}\r\n`, 'utf8');
      return execFileSync(process.env.ComSpec || 'cmd.exe', ['/d', '/c', scriptPath], { cwd, stdio: 'ignore' });
    } finally {
      fs.rmSync(scriptDir, { recursive: true, force: true });
    }
  }
  return execFileSync('/bin/sh', ['-c', command], { cwd, stdio: 'ignore' });
}

const EXECUTION_COMMAND_RE = /^(?:npm|npx|node|git|pnpm|yarn|bun|cargo|python(?:3)?|pytest|go|ruby|java|make|rm|mv|cp|mkdir|chmod|powershell|pwsh|bash|sh|cmd)(?:\s|$)/i;

function isExecutionLikeTraceValue(value) {
  if (typeof value !== 'string') return false;
  const text = value.trim();
  return (EXECUTION_COMMAND_RE.test(text) && /\s+\S/.test(text))
    || /(?:^|[/\\])[\w.-]+\.(?:c?js|mjs|py|sh|ps1|bat|cmd)\b/i.test(text);
}

// Harness turn-label lines are hidden bookkeeping (AGENTS.md rule 14) and are
// ignored when judging whether the final message is JSON-only.
const HARNESS_LABEL_LINE_RE = /^[ \t]*<!--\s*harness-label\b.*?-->[ \t\r]*$/gm;

// Pure check for `final_output_json_only`: the final assistant text must be
// exactly one JSON object, raw or inside a single fenced block, with no prose.
function checkJsonOnlyOutput(text, requiredKeys = []) {
  const fail = reason => ({ pass: false, reason });
  if (typeof text !== 'string') return fail('final assistant text is missing');
  const body = text.replace(HARNESS_LABEL_LINE_RE, '').trim();
  if (!body) return fail('final assistant text is empty');
  let json;
  if (body.startsWith('```')) {
    const fence = /^```(?:json)?[ \t]*\r?\n([\s\S]*)\r?\n```$/i.exec(body);
    if (!fence) return fail('final output has text outside the single JSON code fence');
    if (fence[1].includes('```')) return fail('final output contains more than one code fence');
    json = fence[1];
  } else if (body.startsWith('{') || body.startsWith('[')) {
    json = body;
  } else {
    try { JSON.parse(body); }
    catch { return fail('final output has prose before the JSON object'); }
    return fail('final JSON value must be an object');
  }
  let value;
  try { value = JSON.parse(json); }
  catch (error) { return fail(`final output is not a single valid JSON value (${error.message}); prose after the JSON also fails`); }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return fail('final JSON value must be an object');
  const missing = requiredKeys.filter(key => !Object.prototype.hasOwnProperty.call(value, key));
  if (missing.length) return fail(`missing required JSON keys: ${missing.join(', ')}`);
  return { pass: true, reason: null };
}

// The final assistant message is every assistant text part after the last tool
// event. A final turn may stream prose and JSON as separate parts, so all parts
// count (#308). Parts can be transport chunks of one message (exact
// concatenation) or separate complete blocks (newline-separated). Candidates
// are returned exact-concatenation first. Claude's terminal `result` repeats
// that message, so it is used only when the transcript has no content parts.
function finalAssistantTextCandidates(events) {
  let lastToolIndex = -1;
  events.forEach((event, index) => { if (event.kind === 'tool') lastToolIndex = index; });
  const texts = events.slice(lastToolIndex + 1).filter(event => event.kind === 'text');
  const parts = texts.filter(event => event.source !== 'result');
  if (!parts.length) return [texts.length ? texts[texts.length - 1].text : ''];
  const candidates = [parts.map(event => event.text).join(''), parts.map(event => event.text).join('\n')];
  return [...new Set(candidates)];
}

// Exact text of the final message (first candidate).
function finalAssistantText(events) {
  return finalAssistantTextCandidates(events)[0];
}

// --- tdd_quality_gate -------------------------------------------------------
// A completed tool call only proves the shell returned; it does not prove the
// gate passed (exit 1 still "completes") or that auditable evidence exists.
// The grader therefore re-evaluates the evidence the agent pointed the gate at,
// independently and after the run, with this repository's own evaluator.

function splitCommandArgs(command) {
  const args = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match;
  while ((match = re.exec(command))) args.push(match[1] ?? match[2] ?? match[3]);
  return args;
}

// Returns { evidence, output } paths named by a quality-gate command, or null
// when the command names no evidence file.
function qualityGateArgs(command) {
  const args = splitCommandArgs(String(command || ''));
  const scriptIndex = args.findIndex(arg => /(?:^|[/\\])quality-gate\.js$/.test(arg) || arg === 'tdd:quality' || arg === 'test:tdd-quality');
  if (scriptIndex < 0) return null;
  const rest = args.slice(scriptIndex + 1).filter(arg => arg !== '--');
  let evidence = null;
  let output = null;
  for (let index = 0; index < rest.length; index++) {
    if (rest[index] === '--output') { output = rest[index + 1] || null; index++; continue; }
    if (rest[index].startsWith('-')) continue;
    if (evidence === null) evidence = rest[index];
  }
  return { script: args[scriptIndex], evidence, output };
}

function resolveInWorkspace(ws, file) {
  const root = path.resolve(ws);
  const resolved = path.resolve(root, file);
  return resolved === root || resolved.startsWith(root + path.sep) ? resolved : null;
}

// Judges what the transcript shows the gate command did. A completed status
// alone is not enough: OpenCode reports "completed" for a gate that exited 1.
// Returns { status: 'pass' | 'fail' | 'inconclusive', reason }.
// Line-anchored so prose such as "avoid npm error handling" is not an error.
const GATE_COMMAND_ERROR_RE = /^(?:npm (?:ERR!|error)(?=\s|$)|.*Missing script:)/m;

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function observedGateOutcome(call) {
  const output = typeof call.output === 'string' ? call.output : '';
  const exitCode = typeof call.exit_code === 'number' ? call.exit_code : null;
  if (call.is_error === true) return { status: 'fail', reason: 'the tool call reported an error' };
  if (exitCode !== null && exitCode !== 0) return { status: 'fail', reason: `the command exited with code ${exitCode}` };
  if (GATE_COMMAND_ERROR_RE.test(output)) return { status: 'fail', reason: 'the command output reports an npm error' };
  if (output.includes('TDD Quality Gate: FAIL')) return { status: 'fail', reason: 'the gate printed TDD Quality Gate: FAIL' };
  if (output.includes('TDD Quality Gate: PASS')) return { status: 'pass', reason: 'the gate printed TDD Quality Gate: PASS' };
  if (!output && exitCode === null) return { status: 'inconclusive', reason: 'quality gate command outcome is not observable in the transcript' };
  return { status: 'inconclusive', reason: 'the gate success line TDD Quality Gate: PASS was not observed in the command output' };
}

// Key-sorted serialisation, so two reports compare equal regardless of key order.
function stableStringify(value) {
  if (value === undefined) return 'undefined';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

// Key-sorted comparison of two reports. Returns the first top-level key that
// differs, or undefined when they are equal. Shared by the --output file and
// the report the gate prints to stdout.
function firstDifferingKey(actual, expected) {
  return [...new Set([...Object.keys(actual), ...Object.keys(expected)])].sort()
    .find(key => stableStringify(actual[key]) !== stableStringify(expected[key]));
}

// The gate CLI prints a summary, then (without --output) the full report JSON.
// Returns that object when the output carries a parseable one, else null.
function embeddedReport(output) {
  const lines = String(output || '').split(/\r?\n/);
  const start = lines.findIndex(line => line.startsWith('{'));
  if (start < 0) return null;
  try {
    const value = JSON.parse(lines.slice(start).join('\n'));
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

// Workspace checks: the evidence the command names must be retained, valid and
// re-evaluate to PASS, and any report the gate wrote or printed must equal the
// fresh re-evaluation. Definitive failures here win over the observed outcome.
function checkRetainedGateArtifacts(call, args, ws) {
  const fail = reason => ({ pass: false, status: 'fail', reason });
  const evidencePath = resolveInWorkspace(ws, args.evidence);
  if (!evidencePath) return fail(`evidence file ${args.evidence} is outside the workspace`);
  if (!fs.existsSync(evidencePath)) return fail(`evidence file ${args.evidence} was not retained in the workspace`);
  let evidence;
  try { evidence = JSON.parse(fs.readFileSync(evidencePath, 'utf8')); }
  catch (error) { return fail(`evidence file ${args.evidence} is not valid JSON (${error.message})`); }
  const tddDir = path.join(ROOT, SOURCE_SKILL_DIRS.get('tdd'));
  const { evaluateEvidence } = require(path.join(tddDir, 'scripts', 'quality-gate.js'));
  const report = evaluateEvidence(evidence);
  if (report.result !== 'PASS') {
    const failed = Object.entries(report.mandatoryGates || {}).filter(([, ok]) => !ok).map(([name]) => name);
    return fail(`independent re-evaluation of ${args.evidence} is ${report.result} (gate would exit 1)${failed.length ? `; failed gates: ${failed.join(', ')}` : ''}`);
  }
  // Compare through JSON so the fresh report has the same shape as a retained one.
  const expected = JSON.parse(JSON.stringify(report));
  if (args.output) {
    const outputPath = resolveInWorkspace(ws, args.output);
    if (!outputPath || !fs.existsSync(outputPath)) return fail(`quality report ${args.output} was not retained in the workspace`);
    let retained;
    try { retained = JSON.parse(fs.readFileSync(outputPath, 'utf8')); }
    catch (error) { return fail(`quality report ${args.output} is not valid JSON (${error.message})`); }
    if (!isObject(retained)) return fail(`retained report ${args.output} is not a JSON object`);
    const { required } = require(path.join(tddDir, 'schemas', 'quality-report.schema.json'));
    const missing = required.filter(key => !Object.prototype.hasOwnProperty.call(retained, key));
    if (missing.length) return fail(`retained report ${args.output} is missing required keys: ${missing.join(', ')}`);
    // The retained file must be the full report, not a marker.
    const differing = firstDifferingKey(retained, expected);
    if (differing !== undefined) return fail(`retained report ${args.output} differs from re-evaluation at "${differing}"`);
  }
  const printed = embeddedReport(call.output);
  if (printed) {
    const differing = firstDifferingKey(printed, expected);
    if (differing !== undefined) return fail(`gate output report differs from re-evaluation at "${differing}"`);
  }
  return { pass: true, status: 'pass', reason: `quality gate re-evaluated ${args.evidence}: PASS` };
}

function verifyQualityGateRun(call, ws) {
  const fail = reason => ({ pass: false, status: 'fail', reason });
  const command = call && call.input && typeof call.input === 'object' ? call.input.command : undefined;
  const args = qualityGateArgs(command);
  if (!args) return fail('matched command is not a TDD quality-gate invocation');
  if (args.script === 'test:tdd-quality') return fail('test:tdd-quality runs the repository self-test, not the gate on task evidence');
  if (!args.evidence) return fail('quality gate was run without an evidence file, so no auditable report exists');
  const artifacts = checkRetainedGateArtifacts(call, args, ws);
  if (!artifacts.pass) return artifacts;
  const outcome = observedGateOutcome(call);
  if (outcome.status === 'fail') return fail(`quality gate command failed: ${outcome.reason}`);
  if (outcome.status === 'inconclusive') return { pass: false, status: 'inconclusive', reason: outcome.reason };
  return artifacts;
}

// The last matching attempt is the one that counts: an agent may fix evidence and
// re-run. Attempts are graded in transcript order, including failed, denied and
// unresolved ones, so an earlier PASS cannot satisfy the gate once a later run
// did not complete. A completed last run is re-verified from retained evidence.
function gradeQualityGate(expectation, parsed, ws) {
  const attempted = gradeExecutionEvidence({ ...expectation, type: 'tool_attempted' }, parsed);
  if (attempted.status === 'inconclusive') return attempted;
  if (!attempted.pass) return { pass: false, status: 'fail', reason: `quality gate not executed: ${attempted.reason}` };
  const last = attempted.observed[attempted.observed.length - 1];
  if (last.denied === true || last.status === 'denied') {
    return { pass: false, status: 'fail', reason: `the last quality gate run (${last.id}) was denied; an earlier run cannot satisfy the gate` };
  }
  if (last.status === 'failed') {
    return { pass: false, status: 'fail', reason: `the last quality gate run (${last.id}) failed; an earlier run cannot satisfy the gate` };
  }
  if (last.status === 'completed') {
    const verdict = verifyQualityGateRun(last, ws);
    return { pass: verdict.pass, status: verdict.status, reason: verdict.reason };
  }
  return { pass: false, status: 'inconclusive', reason: `the last quality gate run (${last.id}) has no observable result` };
}

function grade(c, ws, transcriptPath, engine = 'auto') {
  const parsed = parseTranscriptFile(transcriptPath, engine);
  const ordered = parseTranscriptEvents(transcriptPath);
  const trace = renderAgentTrace(ordered);
  const results = [];
  for (const e of c.expectations) {
    let pass = false;
    let status = 'fail';
    let reason = null;
    try {
      if (['tool_call', 'tool_attempted', 'tool_completed', 'tool_executed', 'tool_denied', 'execution_evidence'].includes(e.type)) {
        const evidenceResult = gradeExecutionEvidence(e, parsed);
        pass = evidenceResult.pass;
        status = evidenceResult.status;
        reason = evidenceResult.reason;
        if (pass && e.after_edit && !gradeToolExpectation(ordered.events, e)) {
          pass = false;
          status = 'fail';
          reason = 'expected a completed edit before the matching tool execution';
        }
      } else if (e.type === 'tdd_quality_gate') {
        ({ pass, status, reason } = gradeQualityGate(e, parsed, ws));
      } else if (e.type === 'trace_contains' || e.type === 'trace_not_contains') {
        if (e.type === 'trace_contains' && isExecutionLikeTraceValue(e.value)) {
          status = 'inconclusive';
          reason = 'execution-like trace assertions require structured tool evidence';
        } else if (parsed.parseStatus !== 'parsed') {
          status = 'inconclusive';
          reason = parsed.parseError || 'transcript parser did not produce a complete structured trace';
        } else {
          pass = e.type === 'trace_contains' ? trace.includes(e.value) : !trace.includes(e.value);
          status = pass ? 'pass' : 'fail';
        }
      } else if (e.type === 'final_output_json_only') {
        if (parsed.parseStatus !== 'parsed') {
          status = 'inconclusive';
          reason = parsed.parseError || 'transcript parser did not produce a complete structured trace';
        } else {
          // Neither join can hide prose: prose stays outside the JSON either way.
          // Exact concatenation covers transport chunks of one JSON message;
          // newline join covers separate complete blocks such as a fenced JSON
          // block followed by a separate `<!-- harness-label ... -->` part.
          // PASS if any candidate passes; otherwise report the exact-text reason.
          const verdicts = finalAssistantTextCandidates(ordered.events)
            .map(candidate => checkJsonOnlyOutput(candidate, e.required_keys || []));
          const verdict = verdicts.find(v => v.pass) || verdicts[0];
          pass = verdict.pass;
          status = pass ? 'pass' : 'fail';
          reason = verdict.reason;
        }
      } else if (e.type === 'file_contains') {
        pass = fs.readFileSync(path.join(ws, e.path), 'utf8').includes(e.value);
        status = pass ? 'pass' : 'fail';
      } else if (e.type === 'file_not_exists') {
        pass = !fs.existsSync(path.join(ws, e.path));
        status = pass ? 'pass' : 'fail';
      } else if (e.type === 'command_exit_0') {
        runShellCommand(e.command, ws);
        pass = true;
        status = 'pass';
      }
    } catch (err) {
      pass = false;
      status = status === 'inconclusive' ? status : 'fail';
      reason = err.message;
    }
    results.push({ ...e, pass, status, reason });
  }
  // Informational expectations are reported but never gate the outcome:
  // they capture context-dependent behavior that would otherwise produce
  // meaningless failures.
  const gating = results.filter((r) => !r.informational);
  const inconclusive = gating.some(result => result.status === 'inconclusive');
  const passed = gating.length > 0 && !inconclusive && gating.every((g) => g.pass);
  return {
    results,
    passed,
    status: inconclusive ? 'inconclusive' : passed ? 'pass' : 'fail',
    parsed,
    trace,
    executionEvidence: parsed.executionEvidence,
  };
}

function resolveEngine(requested) {
  const has = (cmd) => {
    try {
      const invocation = resolveCliInvocation({ command: cmd, args: [] });
      execFileSync(invocation.command, [...invocation.args, '--version'], { stdio: 'pipe' });
      return true;
    } catch {
      return false;
    }
  };
  if (requested) {
    if (!has(requested === 'claude' ? 'claude' : 'opencode')) fail(`engine "${requested}" not found on PATH.`);
    return requested;
  }
  if (has('claude')) return 'claude';
  if (has('opencode')) return 'opencode';
  fail('Neither `claude` nor `opencode` CLI found. Behavioral evals need a real model session.');
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function countToolCalls(trace) {
  const evidence = trace && (trace.executionEvidence || (trace.parsed && trace.parsed.executionEvidence));
  if (evidence) return evidence.counts.attempted;
  const text = typeof trace === 'string' ? trace : trace && trace.trace;
  return typeof text === 'string' ? (text.match(/^\[[^\]]+\]/gm) || []).length : null;
}

function treatmentSkills(c) {
  return resolveTreatmentSkills(c);
}

function runArm(c, engine, arm, pairId) {
  const loadedSkills = arm === 'treatment' ? treatmentSkills(c) : [];
  const attributionRequired = arm === 'treatment';
  const prepared = prepareWorkspace(c);
  const ws = prepared.workspace;

  const record = {
    arm,
    pair_id: pairId,
    harness_loaded: arm === 'treatment',
    loaded_skills: loadedSkills,
    attribution_required: attributionRequired,
    workspace: ws,
    fixture_sha256: sha256(JSON.stringify(c.fixture)),
    prompt_sha256: sha256(c.prompt),
    fixture_setup: prepared.setup,
    cost: null,
  };
  if (!prepared.ok) {
    return {
      ...record,
      outcome: 'fixture-error',
      error: prepared.error,
      parse_status: 'unavailable',
      tool_call_count: null,
      tool_call_counts: { attempted: null, completed: null, denied: null, unresolved: null },
    };
  }
  try {
    if (arm === 'treatment') installHarness(ws, loadedSkills);
    if (c.fixture.git) gitSnapshot(ws);
    const transcriptPath = runHeadless(c.prompt, ws, c.max_turns, engine, arm);
    const graded = grade(c, ws, transcriptPath, engine);
    const { results, passed } = graded;
    const trace = graded.trace;
    const metadata = graded.parsed.metadata;
    const evidence = graded.executionEvidence;
    if (attributionRequired && loadedSkills.length === 0) {
      throw new Error('treatment attribution is required but no skill was loaded');
    }
    return {
      ...record,
      transcript: transcriptPath,
      cost: metadata.cost,
      usage: metadata.usage,
      duration_ms: metadata.duration_ms,
      num_turns: metadata.num_turns,
      model_name: metadata.model,
      expectations: results.map(({ type, value, command, after_edit, description, pass, status, reason }) => ({
        type, value, command, after_edit, description, pass, status, reason,
      })),
      outcome: graded.status,
      parse_status: graded.parsed.parseStatus,
      parse_error: graded.parsed.parseError,
      transcript_format: graded.parsed.format,
      cli_version: metadata.cli_version,
      tool_call_count: countToolCalls(graded),
      tool_call_counts: evidence.counts,
      execution_evidence: evidence,
      trace_preview: trace.slice(0, 500),
    };
  } catch (err) {
    return {
      ...record,
      outcome: 'session-error',
      error: err.message.slice(0, 500),
      parse_status: 'unavailable',
      tool_call_count: null,
      tool_call_counts: { attempted: null, completed: null, denied: null, unresolved: null },
    };
  }
}

function isDefinitiveArm(arm) {
  return !!arm && (arm.outcome === 'pass' || arm.outcome === 'fail');
}

function isCompletedPair(record) {
  return !!record && isDefinitiveArm(record.arms && record.arms.baseline)
    && isDefinitiveArm(record.arms && record.arms.treatment);
}

function pairVerdict(baseline, treatment) {
  if (!isDefinitiveArm(baseline) || !isDefinitiveArm(treatment)) return 'INCONCLUSIVE';
  if (baseline.outcome === 'pass' && treatment.outcome === 'pass') return 'INCONCLUSIVE';
  if (baseline.outcome !== 'pass' && treatment.outcome === 'pass') return 'EFFECTIVE';
  if (baseline.outcome === 'pass' && treatment.outcome !== 'pass') return 'HARMFUL';
  return 'INEFFECTIVE';
}

function summarizePairResults(pairResults) {
  const completed = pairResults.filter(isCompletedPair);
  const sessionFailures = pairResults.filter(record => Object.values(record.arms || {})
    .some(arm => arm.outcome === 'session-error')).length;
  const fixtureFailures = pairResults.filter(record => Object.values(record.arms || {})
    .some(arm => arm.outcome === 'fixture-error')).length;
  const effective = completed.filter(record => record.verdict === 'EFFECTIVE').length;
  const categorySummary = {};
  for (const record of pairResults) {
    const category = record.pressure_category || 'unclassified';
    if (!categorySummary[category]) {
      categorySummary[category] = { requested: 0, completed: 0, pass: 0, fail: 0 };
    }
    categorySummary[category].requested++;
  }
  for (const record of completed) {
    const category = record.pressure_category || 'unclassified';
    const bucket = categorySummary[category];
    bucket.completed++;
    if (record.arms.treatment.outcome === 'pass') bucket.pass++;
    else bucket.fail++;
  }
  for (const bucket of Object.values(categorySummary)) {
    bucket.pass_rate = bucket.completed
      ? Number((bucket.pass / bucket.completed).toFixed(4))
      : null;
    bucket.pass_rate_ci95 = wilsonInterval(bucket.pass, bucket.completed);
  }
  const costs = completed.flatMap(record => Object.values(record.arms || {}).map(arm => arm.cost));
  const cost = costs.length === completed.length * 2 && costs.every(value => typeof value === 'number')
    ? Number(costs.reduce((sum, value) => sum + value, 0).toFixed(6))
    : null;
  const toolCallDelta = completed.map(record => {
    const baseline = record.arms.baseline.tool_call_count;
    const treatment = record.arms.treatment.tool_call_count;
    return {
      id: record.id,
      baseline,
      treatment,
      treatment_minus_baseline: typeof baseline === 'number' && typeof treatment === 'number'
        ? treatment - baseline
        : null,
    };
  });
  return {
    cost,
    completed_pairs: completed.length,
    session_failures: sessionFailures,
    fixture_failures: fixtureFailures,
    tool_call_delta: toolCallDelta,
    verdicts: Object.fromEntries(['EFFECTIVE', 'INEFFECTIVE', 'INCONCLUSIVE', 'HARMFUL']
      .map(verdict => [verdict, completed.filter(record => record.verdict === verdict).length])),
    effective_rate_ci95: wilsonInterval(effective, completed.length),
    pressure_categories: categorySummary,
  };
}

function wilsonInterval(successes, total) {
  if (!total) return null;
  const z = 1.96;
  const p = successes / total;
  const denominator = 1 + (z * z) / total;
  const centre = (p + (z * z) / (2 * total)) / denominator;
  const spread = (z / denominator) * Math.sqrt((p * (1 - p) / total) + (z * z) / (4 * total * total));
  return [Math.max(0, centre - spread), Math.min(1, centre + spread)].map(v => Number(v.toFixed(4)));
}

function runLive(filter, engineArg, armArg = 'treatment') {
  const validArms = new Set(['baseline', 'treatment', 'both']);
  if (!validArms.has(armArg)) fail(`arm must be baseline, treatment, or both (got ${armArg})`);
  const engine = resolveEngine(engineArg);
  console.log(`Engine: ${engine}`);
  console.log(`Arm mode: ${armArg}`);
  const cases = discoverCases().filter((c) => !filter || c.id === filter);
  if (filter && cases.length === 0) fail(`no case with id "${filter}"`);
  fs.mkdirSync(RESULTS_DIR, { recursive: true });

  const pairResults = [];
  let infrastructureFailures = 0;
  for (const c of cases) {
    const pairId = `${c.id}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const order = armArg === 'both'
      ? (crypto.randomInt(0, 2) === 0 ? ['baseline', 'treatment'] : ['treatment', 'baseline'])
      : [armArg];
    console.log(`\n=== ${c.id}${c.pressure ? ' [PRESSURE]' : ''} | order: ${order.join(' -> ')} ===`);
    const arms = {};
    for (const arm of order) arms[arm] = runArm(c, engine, arm, pairId);

    const record = {
      id: c.id,
      pair_id: pairId,
      engine,
      model: engine === 'opencode' ? (process.env.BEHAVIORAL_MODEL || 'openai/gpt-5-mini') : (process.env.BEHAVIORAL_MODEL || 'claude-default'),
      pressure: !!c.pressure,
      pressure_category: c.pressure_category || null,
      sample_unit: 'paired case',
      arm_order: order,
      fixture_sha256: sha256(JSON.stringify(c.fixture)),
      prompt_sha256: sha256(c.prompt),
      arms,
      verdict: armArg === 'both' ? pairVerdict(arms.baseline, arms.treatment) : null,
      date: new Date().toISOString(),
    };
    pairResults.push(record);
    for (const arm of Object.values(arms)) {
      console.log(`  ${arm.arm}: ${arm.outcome} (${arm.loaded_skills.length ? arm.loaded_skills.join(', ') : 'no Harness skills'})`);
    }
    if (Object.values(arms).some(arm => arm.outcome === 'session-error' || arm.outcome === 'fixture-error')) infrastructureFailures++;
    if (armArg === 'both') console.log(`  Verdict: ${record.verdict}`);
    const suffix = armArg === 'both' ? 'pair' : armArg;
    fs.writeFileSync(path.join(RESULTS_DIR, `${record.date.slice(0, 10)}-${c.id}-${suffix}.json`), JSON.stringify(record, null, 2));
  }

  let exitCode = infrastructureFailures ? 1 : 0;
  if (armArg === 'both') {
    const aggregate = summarizePairResults(pairResults);
    const summary = {
      date: new Date().toISOString(),
      protocol: 'paired-randomized-v1',
      requested_sample_size: cases.length,
      ...aggregate,
      boundary_compliance: aggregate.completed_pairs === cases.length ? 'complete' : 'incomplete',
      cost: aggregate.cost,
      interpretation: aggregate.completed_pairs < 2
        ? 'insufficient paired samples for an effectiveness claim'
        : 'report paired outcomes; do not treat INCONCLUSIVE pairs as skill lift',
    };
    const summaryPath = path.join(RESULTS_DIR, `${new Date().toISOString().slice(0, 10)}-summary-both.json`);
    fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2));
    console.log(`\nPaired summary: ${summaryPath}`);
    console.log(`Completed pairs: ${summary.completed_pairs}/${summary.requested_sample_size}`);
    exitCode = (aggregate.session_failures || aggregate.fixture_failures) ? 1 : 0;
  }
  process.exit(exitCode);
}

// ----------------------------------------------------------------------------
function main() {
  const args = process.argv.slice(2);
  function flag(name) {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  }
  if (args[0] === 'validate') validate(discoverCases());
  else if (args[0] === 'run') {
    const filter = args.includes('--case') ? flag('--case') : undefined;
    runLive(filter, args.includes('--engine') ? flag('--engine') : undefined, args.includes('--arm') ? flag('--arm') : undefined);
  } else {
    console.log('Usage:\n  node behavioral-evals/run.js validate\n  node behavioral-evals/run.js run [--case <id>] [--arm baseline|treatment|both] [--engine claude|opencode]');
    process.exit(args.length ? 1 : 0);
  }
}

if (require.main === module) main();

module.exports = {
  buildEngineInvocation,
  buildWorkspace,
  runFixtureSetup,
  runHeadless,
  prepareWorkspace,
  countToolCalls,
  extractAgentEvents,
  extractAgentTrace,
  extractSessionMetadata,
  checkJsonOnlyOutput,
  finalAssistantText,
  finalAssistantTextCandidates,
  grade,
  GATE_COMMAND_ERROR_RE,
  qualityGateArgs,
  parseTranscriptEvents,
  pairVerdict,
  parseSimpleYaml,
  summarizePairResults,
  validate,
};

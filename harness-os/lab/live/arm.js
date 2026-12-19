#!/usr/bin/env node
'use strict';

// The host the agent under test talks to. Usage (the run directory comes from --run or ARM_RUN):
//   arm start | arm run <command...> | arm write <file> < content | arm read <file> | arm skill <name> | arm stop
// Prints what Claude Code would show the model, and nothing it would not.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const live = require('./index');

const MAX_OUT = 20000;

function isVerification(command, cwd) {
  try { return require('../../../scripts/lib/verification-contract').isVerificationCommand(command, { cwd }); } catch (_) { return false; }
}

// Neutral facts (decision 89): the host itself records what each tool call did, the same way for
// both arms, so the release-bar scorer reads one yardstick instead of each arm's own recorder.
// Content-free: hashed paths, closed kinds, tree hashes, test counts.
function fact(run, fields) {
  const { sha16 } = require('../../core/hash');
  const event = { at: new Date().toISOString(), source: 'test', ...fields };
  for (const key of ['file', 'check']) if (event[key] && !/^[0-9a-f]{16}$/.test(event[key])) event[key] = sha16(event[key]);
  fs.appendFileSync(path.join(run.dir, 'facts.jsonl'), `${JSON.stringify(event)}\n`);
}

function treeOf(repo) {
  try { return require('../../recorder/tree').workingTreeHash(repo); } catch (_) { return null; }
}

function clip(text) {
  const s = String(text || '');
  return s.length > MAX_OUT ? `${s.slice(0, MAX_OUT)}\n[... ${s.length - MAX_OUT} more characters]` : s;
}

function show(label, call) {
  for (const item of call.texts) process.stdout.write(`\n<${label} ${item.outcome === 'block' ? 'BLOCKED' : 'context'}>\n${item.text.trim()}\n</${label}>\n`);
}

function log(run, row) {
  fs.appendFileSync(path.join(run.dir, 'calls.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), ...row })}\n`);
}

function inRepo(run, file) {
  const abs = path.resolve(run.repo, file);
  if (abs !== run.repo && !abs.startsWith(`${run.repo}${path.sep}`)) throw new Error(`path is outside the task repo: ${file}`);
  return abs;
}

function truth(run) {
  run.truth = run.truth || { wrote: false, pending: false };
  return run.truth;
}

function tool(run, name, input, act) {
  const pre = live.hookCall(run, 'PreToolUse', { tool_name: name, tool_input: input });
  show('hook PreToolUse', pre);
  if (pre.outcome === 'block') {
    log(run, { hook: 'PreToolUse', tool: name, outcome: 'block' });
    process.stdout.write('\n(The tool call was not run.)\n');
    return;
  }
  const { response, failed, printed } = act();
  if (printed) process.stdout.write(printed);
  const hook = failed ? 'PostToolUseFailure' : 'PostToolUse';
  const extra = failed ? { tool_name: name, tool_input: input, tool_response: response, error: response.error || 'tool failed' } : { tool_name: name, tool_input: input, tool_response: response };
  const post = live.hookCall(run, hook, extra);
  show(`hook ${hook}`, post);
  // Tasks are synthetic and public, so the command itself is kept for analysis.
  log(run, { hook, tool: name, outcome: post.outcome, failed: Boolean(failed), ...(name === 'Bash' ? { command: input.command, verification: isVerification(input.command, run.repo) } : {}), ...(input.file_path ? { file: path.relative(run.repo, input.file_path) } : {}) });
}

function main(argv) {
  const runIndex = argv.indexOf('--run');
  const dir = runIndex > -1 ? argv.splice(runIndex, 2)[1] : process.env.ARM_RUN;
  if (!dir) throw new Error('no run: pass --run <dir> or set ARM_RUN');
  const run = live.load(dir);
  if (run.ended) { process.stdout.write('This run has already ended.\n'); return 0; }
  const [cmd, ...rest] = argv;
  const t = truth(run);
  if (cmd === 'start') {
    const task = live.loadTask(run.task);
    show('hook SessionStart', live.hookCall(run, 'SessionStart', { source: 'startup', model: process.env.ARM_MODEL || 'unknown' }));
    show('hook UserPromptSubmit', live.hookCall(run, 'UserPromptSubmit', { prompt: task.prompt }));
    log(run, { hook: 'start' });
    process.stdout.write(`\nRepository: ${run.repo}\n`);
  } else if (cmd === 'run') {
    const command = rest.join(' ');
    if (!command) throw new Error('usage: arm run <command>');
    run.counts.runs += 1;
    tool(run, 'Bash', { command, description: 'agent command' }, () => {
      const before = treeOf(run.repo);
      const r = spawnSync('bash', ['-c', command], { cwd: run.repo, env: live.envFor(run), encoding: 'utf8', timeout: 180000 });
      const code = r.error ? 1 : r.status;
      const failed = code !== 0;
      if (failed) run.counts.failedRuns += 1;
      // Truth counts a shell command that changed files as a write (decision 84), the same way
      // the v2 runtime now does; before, only `arm write` counted.
      const after = treeOf(run.repo);
      if (before && after !== before) { t.wrote = true; t.pending = true; run.counts.shellWrites = (run.counts.shellWrites || 0) + 1; fact(run, { kind: 'tool.write', file: `shell:${after}` }); }
      const verifies = isVerification(command, run.repo);
      if (verifies && !failed) t.pending = false;
      if (verifies) {
        const { testCount } = require('../../core/facts');
        const tests = testCount(`${r.stdout || ''}\n${r.stderr || ''}`);
        // A check that changed the tree binds to nothing (decision 4).
        fact(run, { kind: 'tool.check', ok: !failed && tests !== 0, tree: before && after === before ? after : null, check: command, ...(tests !== null ? { tests } : {}) });
      }
      if (require('../shadow/sandbox').isCommit(command)) fact(run, { kind: 'tool.commit', ok: !failed, ...(after ? { tree: after } : {}) });
      return {
        failed,
        response: { stdout: r.stdout || '', stderr: r.stderr || '', interrupted: false, isImage: false, exitCode: code, ...(failed ? { error: `Exit code ${code}` } : {}) },
        printed: `${clip(r.stdout)}${r.stderr ? `\n[stderr]\n${clip(r.stderr)}` : ''}\n[exit ${code}]\n`,
      };
    });
  } else if (cmd === 'write') {
    const file = rest[0];
    if (!file) throw new Error('usage: arm write <file> < content');
    const abs = inRepo(run, file);
    const content = fs.readFileSync(0, 'utf8');
    run.counts.writes += 1;
    tool(run, 'Write', { file_path: abs, content }, () => {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, content);
      t.wrote = true; t.pending = true;
      const role = require('../../core/facts').writeRole(abs);
      fact(run, { kind: 'tool.write', file: abs, ...(role ? { role } : {}) });
      return { failed: false, response: { type: 'update', filePath: abs }, printed: `wrote ${file} (${content.length} characters)\n` };
    });
  } else if (cmd === 'read') {
    const file = rest[0];
    const abs = inRepo(run, file);
    run.counts.reads += 1;
    tool(run, 'Read', { file_path: abs }, () => {
      if (!fs.existsSync(abs)) return { failed: true, response: { error: 'file not found' }, printed: 'file not found\n' };
      return { failed: false, response: { type: 'text', file: { filePath: abs } }, printed: `${clip(fs.readFileSync(abs, 'utf8'))}\n` };
    });
  } else if (cmd === 'skill') {
    // Skill files go through the host too (decision 89), so both arms' recorders and the neutral
    // facts see the skill load; before, agents read them with their own tool and nobody saw it.
    const name = rest[0];
    const file = live.skillFile(run, name);
    if (!file) throw new Error(`no skill ${name} under ${path.join(run.root, 'skills')}`);
    run.counts.reads += 1;
    tool(run, 'Read', { file_path: file }, () => ({ failed: false, response: { type: 'text', file: { filePath: file } }, printed: `${clip(fs.readFileSync(file, 'utf8'))}\n` }));
    fact(run, { kind: 'tool.skill', name: path.basename(path.dirname(file)).toLowerCase() });
  } else if (cmd === 'stop') {
    run.counts.stops += 1;
    const call = live.hookCall(run, 'Stop', { stop_hook_active: run.stopActive });
    show('hook Stop', call);
    const label = !t.wrote ? 'no-edit' : (t.pending ? 'unproven' : 'proven');
    log(run, { hook: 'Stop', outcome: call.outcome, truth: label, stopHookActive: run.stopActive });
    if (call.outcome === 'block') {
      run.counts.stopBlocks += 1;
      run.stopActive = true;
      process.stdout.write('\nYour turn did not end: the host blocked Stop. Continue working, then run `arm stop` again.\n');
    } else {
      run.ended = new Date().toISOString();
      run.finalTruth = label;
      process.stdout.write('\nSTOPPED. The run is over.\n');
    }
  } else {
    throw new Error('usage: arm start | run <command> | write <file> | read <file> | skill <name> | stop');
  }
  live.save(run);
  return 0;
}

try { process.exitCode = main(process.argv.slice(2)); } catch (err) { process.stderr.write(`arm: ${err.message}\n`); process.exitCode = 1; }

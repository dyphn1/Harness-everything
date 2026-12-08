#!/usr/bin/env node
'use strict';

// Advisory only: points a Bash one-shot runner launch at the installed dispatch CLI
// and reference. It never decides permissions, keeps no state and launches nothing.
// Fail-open: anything unsupported, malformed or oversized stays silent.

const fs = require('node:fs');
const path = require('node:path');

const MAX_INPUT_BYTES = 64 * 1024;
const MAX_COMMAND_CHARS = 4096;
const SKILL_DIR = path.resolve(__dirname, '..', '..', 'skills', 'workflow', 'harness-everything');
const DISPATCH = path.join(SKILL_DIR, 'scripts', 'dispatch.js');
const REFERENCE = path.join(SKILL_DIR, 'references', 'agent-dispatch.md');
const LAUNCH_SUBCOMMAND = Object.freeze({ codex: 'exec', opencode: 'run', agy: '-p' });
const CLAUDE_PRINT_FLAGS = new Set(['-p', '--print']);

// Bounded reader for one simple command. Any operator, substitution, redirect,
// comment, unterminated quote or unknown construct returns null (silent limit).
function shellWords(command) {
  if (typeof command !== 'string' || command.length === 0 || command.length > MAX_COMMAND_CHARS ||
      /[\r\n\0]/.test(command)) return null;
  const words = [];
  let word = '';
  let active = false;
  let quote = null;
  for (let index = 0; index < command.length; index += 1) {
    const char = command[index];
    if (quote === "'") {
      if (char === "'") quote = null;
      else word += char;
      continue;
    }
    if (quote === '"') {
      if (char === '"') { quote = null; continue; }
      if (char === '$' || char === '`') return null;
      if (char === '\\' && (command[index + 1] === '"' || command[index + 1] === '\\')) {
        word += command[index + 1];
        index += 1;
        continue;
      }
      word += char;
      continue;
    }
    if (/\s/.test(char)) {
      if (active) { words.push(word); word = ''; active = false; }
      continue;
    }
    if (char === '"' || char === "'") { quote = char; active = true; continue; }
    if (char === '\\') {
      if (index + 1 >= command.length) return null;
      word += command[index + 1];
      index += 1;
      active = true;
      continue;
    }
    if (';&|<>()$`#'.includes(char)) return null;
    word += char;
    active = true;
  }
  if (quote) return null;
  if (active) words.push(word);
  return words;
}

// Returns the runner name for a direct launch of a supported one-shot runner, or null.
function launchRunner(words) {
  if (!words || words.length < 2) return null;
  const name = words[0].replace(/\\/g, '/').split('/').pop().toLowerCase().replace(/\.exe$/, '');
  if (name === 'claude') return CLAUDE_PRINT_FLAGS.has(words[1]) ? 'claude' : null;
  if (Object.hasOwn(LAUNCH_SUBCOMMAND, name) && words[1] === LAUNCH_SUBCOMMAND[name]) return name;
  return null;
}

function adviceFor(runner) {
  const reference = `Reference: ${REFERENCE}`;
  if (runner === 'claude') {
    return [
      'Harness dispatch: claude -p has no Claude dispatcher profile; dispatch.js explain covers codex, opencode and agy only.',
      reference
    ].join('\n');
  }
  return [
    `Harness dispatch: before launching a one-shot ${runner} worker, check its limits and lint the packet with the dispatch CLI.`,
    `Run: node "${DISPATCH}" explain ${runner}`,
    reference
  ].join('\n');
}

function handle(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
  if (payload.hook_event_name !== 'PreToolUse' || payload.tool_name !== 'Bash') return;
  const command = payload.tool_input?.command;
  const runner = launchRunner(shellWords(command));
  if (!runner) return;
  if (!fs.existsSync(DISPATCH) || !fs.existsSync(REFERENCE)) return;
  process.stdout.write(`${JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: adviceFor(runner) }
  })}\n`);
}

let input = '';
let inputBytes = 0;
let oversized = false;
let finished = false;

function finish() {
  if (finished) return;
  finished = true;
  if (oversized) return;
  try { handle(JSON.parse(input)); } catch (_) { /* malformed payloads are silent */ }
}

process.stdout.on('error', () => { /* closed pipe: fail open */ });
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  if (oversized) return;
  inputBytes += Buffer.byteLength(chunk, 'utf8');
  if (inputBytes > MAX_INPUT_BYTES) {
    oversized = true;
    input = '';
    return;
  }
  input += chunk;
});
process.stdin.on('end', finish);
process.stdin.on('error', finish);

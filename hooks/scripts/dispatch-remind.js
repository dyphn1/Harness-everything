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
const DISPATCH = path.join(SKILL_DIR, 'scripts', 'worker-dispatch.js');
const REFERENCE = path.join(SKILL_DIR, 'references', 'agent-dispatch.md');
const LAUNCH_SUBCOMMAND = Object.freeze({ codex: 'exec', opencode: 'run', agy: '-p' });
const CLAUDE_PRINT_FLAGS = new Set(['-p', '--print']);

// Bounded reader for one simple command and a trailing sequence of literal redirects.
// Any other operator, substitution, comment, unterminated quote or unknown construct
// returns null (silent limit).
function shellWords(command) {
  if (typeof command !== 'string' || command.length === 0 || command.length > MAX_COMMAND_CHARS ||
      /[\r\n\0]/.test(command)) return null;
  const words = [];
  let word = '';
  let active = false;
  let quote = null;
  let redirecting = false;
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
    if (char === '<' || char === '>') {
      let descriptor = '';
      if (char === '>' && active && /^\d+$/.test(word)) {
        descriptor = word;
        word = '';
        active = false;
      } else if (active) {
        words.push(word);
        word = '';
        active = false;
      }
      if (redirecting && words.length === 0) return null;
      redirecting = true;

      if (char === '<') {
        if (command[index + 1] === '<' || command[index + 1] === '>' || command[index + 1] === '&') return null;
        index = readRedirectTarget(command, index + 1);
      } else if (command[index + 1] === '&') {
        if (!descriptor) return null;
        const duplicate = command.slice(index).match(/^>&\d+/);
        if (!duplicate) return null;
        index += duplicate[0].length - 1;
      } else {
        if (command[index + 1] === '|' || command[index + 1] === '<') return null;
        if (command[index + 1] === '>') index += 1;
        index = readRedirectTarget(command, index + 1);
      }
      if (index < 0) return null;
      continue;
    }
    if (';&|()$`#'.includes(char) ||
        (redirecting && !/\s/.test(char) && !(/^\d/.test(char) && /^\d+>/.test(command.slice(index))))) return null;
    word += char;
    active = true;
  }
  if (quote) return null;
  if (active) words.push(word);
  return words;
}

// Consume one non-empty, literal redirect target. Quotes and escaped characters
// are data; shell expansion and command syntax remain outside this recognizer.
function readRedirectTarget(command, start) {
  let index = start;
  while (/\s/.test(command[index] || '')) index += 1;
  let target = '';
  let active = false;
  let quote = null;
  for (; index < command.length; index += 1) {
    const char = command[index];
    if (quote === "'") {
      if (char === "'") quote = null;
      else target += char;
      active = true;
      continue;
    }
    if (quote === '"') {
      if (char === '"') { quote = null; active = true; continue; }
      if (char === '$' || char === '`') return -1;
      if (char === '\\' && (command[index + 1] === '"' || command[index + 1] === '\\')) {
        target += command[index + 1];
        index += 1;
      } else target += char;
      active = true;
      continue;
    }
    if (/\s/.test(char)) break;
    if (char === '"' || char === "'") { quote = char; active = true; continue; }
    if (char === '\\') {
      if (index + 1 >= command.length) return -1;
      target += command[index + 1];
      index += 1;
      active = true;
      continue;
    }
    if (';&|<>()$`#'.includes(char)) return -1;
    target += char;
    active = true;
  }
  if (quote || !active || target.length === 0) return -1;
  return index - 1;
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
      'Harness dispatch: claude -p has no Claude dispatcher profile; worker-dispatch.js explain covers codex, opencode and agy only.',
      reference
    ].join('\n');
  }
  return [
    `Harness dispatch: before launching a one-shot ${runner} worker, check its limits and lint the packet with the dispatch CLI.`,
    `Run: node "${DISPATCH}" explain ${runner}`,
    reference
  ].join('\n');
}

function handle(payload, bytes = 0) {
  if (bytes > MAX_INPUT_BYTES) return;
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

module.exports = { handle };

if (require.main === module) {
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
}

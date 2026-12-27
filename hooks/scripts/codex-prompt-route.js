#!/usr/bin/env node
'use strict';
// Codex UserPromptSubmit adapter (docs/predictor/observations.md#hosts).
// Wrap router output in JSON hookSpecificOutput.additionalContext. Codex
// treats stdout beginning with "[" (including routing banners) as JSON-like.

const { spawnWithInput } = require('./lib/child-input');
const { resolveCoreScript } = require('./lib/binding-resolver');
const ROUTER = resolveCoreScript('prompt-route.js');

let input = '';
let finished = false;

function finish() {
  if (finished) return;
  finished = true;
  clearTimeout(timer);

  let payload = null;
  try { payload = JSON.parse(input || '{}'); } catch (_) { payload = null; }

  // All prompts, including any legacy approval spelling, pass through unchanged
  // to the normal router. Harness does not parse or intercept authorization
  // syntax in user prompts; native agent/task scope and native permissions
  // remain authoritative.
  if (!ROUTER) process.exit(0);
  const result = spawnWithInput(process.execPath, [ROUTER], { input, encoding: 'utf8', env: { ...process.env, HARNESS_CODEX_COMPACT_ROUTER: process.env.HARNESS_CODEX_PROFILE === 'compact' ? '1' : '' }, timeout: 25000 });
  const stderr = String(result.stderr || '');
  if (stderr) process.stderr.write(stderr);
  const registryDiagnostics = stderr.split(/\r?\n/)
    .filter(line => line.includes('cannot load step-type registry') && /(repair|restore|plugin:sync)/i.test(line));
  const context = [String(result.stdout || '').trim(), ...registryDiagnostics].filter(Boolean).join('\n').trim();
  if (context) {
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: context } }));
  }
  process.exit(0);
}

const timer = setTimeout(finish, 1000);
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { input += chunk; });
process.stdin.on('end', finish);
process.stdin.on('error', finish);

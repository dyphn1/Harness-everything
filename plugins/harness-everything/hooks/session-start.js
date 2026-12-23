#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const {
  getWorkspaceRoot,
  getSessionId,
  getSessionDir,
  writeCurrentSession,
  pruneStaleSessions
} = require('./scripts/lib/harness-state');

const POLICY = [
  'Harness Cognitive OS policy is active.',
  'Use Discover -> Think -> Try -> Summarize -> Record as a lightweight reasoning loop.',
  'Cross-cutting invariants:',
  '- Route before execution: establish task scope before mutating work.',
  '- Verify before claim: require objective evidence appropriate to the change.',
  '- Reassess when evidence warrants it: an agent may choose approach-reassess at the first meaningful signal or later; productive iteration may continue when attempts add evidence, narrow the cause, and justify the next check.',
  'Domain skills are advisory. Do not enforce a universal workflow order; choose the smallest useful skill/tool set.'
].join('\n');

function readPayload() {
  if (process.stdin.isTTY) return null;
  try {
    const raw = fs.readFileSync(0, 'utf8').trim();
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    return null;
  }
}

function removeIfPresent(file) {
  try {
    if (fs.existsSync(file)) fs.unlinkSync(file);
  } catch (err) {
    // Session cleanup is best effort.
  }
}

function handoffContext(sessionDir) {
  try {
    const handoff = JSON.parse(fs.readFileSync(path.join(sessionDir, 'handoff-state.json'), 'utf8'));
    if (handoff.status !== 'failed') return '';
    const detail = String(handoff.errorSummary || 'No error snippet available').trim().slice(-300);
    return `\nPrevious session checkpoint: ${handoff.tool || 'unknown'} failed${handoff.exitCode ? ` (exit ${handoff.exitCode})` : ''}.\nReview the failure evidence before continuing.\n${detail}`;
  } catch (err) {
    return '';
  }
}

function main() {
  const payload = readPayload();
  const root = getWorkspaceRoot(payload);
  const sessionId = getSessionId(payload);
  // Compact routing supplies the execution policy once at UserPromptSubmit.
  let additionalContext = process.env.HARNESS_CODEX_PROFILE === 'compact' ? '' : POLICY;

  if (root) {
    try {
      pruneStaleSessions(root);
      writeCurrentSession(root, sessionId);
      const sessionDir = getSessionDir(root, sessionId);
      removeIfPresent(path.join(sessionDir, 'subagent-scope-state.json'));
      additionalContext += handoffContext(sessionDir);
    } catch (err) {
      // Policy injection remains useful even if runtime state is unavailable.
    }
  }

  if (!additionalContext) { console.log('{}'); return; }
  console.log(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'SessionStart',
      additionalContext
    }
  }));
}

main();

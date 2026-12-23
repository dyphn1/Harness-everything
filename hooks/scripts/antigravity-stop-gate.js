#!/usr/bin/env node
'use strict';

/**
 * Antigravity (AGY) Stop Hook Adapter
 *
 * Implements the Verify-Before-Claim gate:
 * - Inspects real session verification state (handoff-state.json in sessionDir).
 * - If unverified edits exist or an unresolved tool failure exists, returns
 *   {"decision": "continue", "reason": "..."} to keep the agent in the loop.
 * - If verified (or no unverified edits), returns {"decision": "allow"}.
 * - Tracks the last continued state fingerprint in agy-stop-state.json so each
 *   unverified edit or failure triggers at most one forced continuation (preventing
 *   infinite loops on hosts that omit exitCode or continuationActive).
 * - Follows the official Stop input table (antigravity.google/docs/hooks/#stop)
 *   for continuationActive and termination reasons; also accepts the CLI v1.5.6
 *   continuation_active field and legacy stop_hook_active guard to prevent loops.
 */

const fs = require('fs');
const path = require('path');
const {
  readJsonStdin,
  getAgySessionId,
  normalizeAgyStatePayload
} = require('./lib/antigravity-adapter-core');
const { getWorkspaceRoot, getSessionDir } = require('./lib/harness-state');
const { workspaceFingerprint } = require('./lib/workflow-isolation');

const STOP_STATE_FILE = 'agy-stop-state.json';

function readStopState(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (_) {
    return null;
  }
}

function writeStopState(filePath, state) {
  let temp;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    temp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(state, null, 2) + '\n', 'utf8');
    fs.renameSync(temp, filePath);
    return true;
  } catch (_) {
    if (temp) { try { fs.unlinkSync(temp); } catch (_) {} }
    return false;
  }
}

function clearStopState(filePath) {
  try { fs.unlinkSync(filePath); } catch (_) {}
}

function pendingRevision(handoff, root, sessionId) {
  const directRevision = Number.isSafeInteger(handoff && handoff.agyDirectMutationRevision)
    ? handoff.agyDirectMutationRevision
    : null;
  let contentFingerprint = null;
  try { contentFingerprint = workspaceFingerprint(root, { maxPaths: 5000 }); } catch (_) {}
  return {
    revision: directRevision === null ? `session:${sessionId || 'default'}` : `direct:${directRevision}`,
    directRevision,
    contentFingerprint
  };
}

function samePendingRevision(saved, current) {
  if (!saved) return false;
  if (!saved.lastContinuedRevision) {
    // Older markers have no stable revision. Keep their session allowance
    // when handoff state is legacy too; the prior content baseline is unknown.
    return current.directRevision === null && Boolean(saved.lastContinuedFingerprint);
  }
  if (saved.lastContinuedRevision !== current.revision) return false;
  return !current.contentFingerprint || !saved.lastContinuedContentFingerprint
    || saved.lastContinuedContentFingerprint === current.contentFingerprint;
}

function stopMarker(revision, reason) {
  return {
    lastContinuedRevision: revision.revision,
    lastContinuedContentFingerprint: revision.contentFingerprint,
    lastContinuedFingerprint: `${revision.revision}${revision.contentFingerprint ? `|workspace:${revision.contentFingerprint}` : ''}`,
    lastContinuedReason: reason,
    updatedAt: new Date().toISOString()
  };
}

const ABNORMAL_TERMINATION_REASONS = new Set([
  'USER_CANCELED',
  'CANCELED',
  'CANCELLED',
  'ERROR',
  'MAX_INVOCATIONS',
  'MAX_FORCED_INVOCATIONS',
  'MAX_STEPS_EXCEEDED',
  'MAX_TOKEN_BUDGET_EXCEEDED',
  'TERMINAL_CUSTOM_HOOK',
  'INTERRUPTED',
  'ABORTED'
]);

function evaluateStop(payload) {
  if (!payload || typeof payload !== 'object') return { decision: 'allow' };

  // 1. The official Stop input table documents continuationActive;
  // https://antigravity.google/docs/hooks/#stop. AGY CLI v1.5.6 also emits
  // continuation_active. Keep stop_hook_active for legacy
  // compatibility. An affirmative guard prevents another continuation.
  if (payload.continuationActive || payload.continuation_active === true || payload.stop_hook_active) {
    return { decision: 'allow' };
  }

  // 2. The official Stop input table's limit/termination reasons allow stop.
  // Other reasons, including NO_TOOL_CALL, empty and unknown values, evaluate handoff state.
  const terminationReason = typeof payload.terminationReason === 'string'
    ? payload.terminationReason.trim().toUpperCase()
    : '';
  if (terminationReason && ABNORMAL_TERMINATION_REASONS.has(terminationReason)) {
    return { decision: 'allow' };
  }

  // 3. Locate session state using normalized AGY workspace/session context
  const normalized = normalizeAgyStatePayload(payload);
  const sessionId = getAgySessionId(payload);
  const root = getWorkspaceRoot(normalized) || normalized.cwd;
  const sessionDir = getSessionDir(root, sessionId);
  const handoffFile = path.join(sessionDir, 'handoff-state.json');

  let handoff = null;
  if (fs.existsSync(handoffFile)) {
    try {
      handoff = JSON.parse(fs.readFileSync(handoffFile, 'utf8'));
    } catch (_) {}
  }

  const lastEditAt = (handoff && handoff.lastEditAt) || 0;
  const lastVerifyAt = (handoff && handoff.lastVerifyAt) || 0;
  const isFailed = handoff && handoff.status === 'failed';

  // 4. Check for unverified edits or unresolved failure (bounded to 1 continuation per pending state)
  let pending = null;
  if (isFailed) {
    pending = {
      reason: 'Harness Verify-Before-Claim: pending tool failure must be resolved before claiming completion.'
    };
  } else if (lastEditAt > 0 && lastVerifyAt < lastEditAt) {
    pending = {
      reason: 'Harness Verify-Before-Claim: unverified edits exist in session. Run relevant test/build/lint verification before claiming completion.'
    };
  } else if (process.env.HARNESS_REQUIRE_VERIFICATION === '1' && (!lastVerifyAt || lastVerifyAt < lastEditAt)) {
    pending = {
      reason: 'Harness Verify-Before-Claim: objective test verification is required before claiming completion.'
    };
  }

  if (pending) {
    const stopStateFile = path.join(sessionDir, STOP_STATE_FILE);
    const saved = readStopState(stopStateFile);
    const revision = pendingRevision(handoff, root, sessionId);
    if (samePendingRevision(saved, revision)) {
      if (saved.lastContinuedReason !== pending.reason
        || saved.lastContinuedRevision !== revision.revision
        || (!saved.lastContinuedContentFingerprint && revision.contentFingerprint)) {
        const marker = stopMarker(revision, pending.reason);
        // A missed probe can refresh diagnostics, but cannot erase the last content baseline.
        if (!revision.contentFingerprint && saved.lastContinuedContentFingerprint) {
          marker.lastContinuedContentFingerprint = saved.lastContinuedContentFingerprint;
          marker.lastContinuedFingerprint = saved.lastContinuedFingerprint;
        }
        writeStopState(stopStateFile, {
          ...saved,
          ...marker
        });
      }
      return { decision: 'allow' };
    }
    if (!writeStopState(stopStateFile, stopMarker(revision, pending.reason))) return { decision: 'allow' };
    return {
      decision: 'continue',
      reason: pending.reason
    };
  }

  clearStopState(path.join(sessionDir, STOP_STATE_FILE));
  return { decision: 'allow' };
}

async function main() {
  const payload = await readJsonStdin();
  const result = evaluateStop(payload);
  process.stdout.write(JSON.stringify(result) + '\n');
}

if (require.main === module) {
  main().catch(() => {
    process.stdout.write('{"decision":"allow"}\n');
  });
}

module.exports = { main, evaluateStop };

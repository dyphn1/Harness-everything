'use strict';

const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');
const { atomicWriteJson, readJson } = require('./team-contracts');
const { loadWorkflow, OPEN_STATES } = require('./workflow-runtime');
const { isVerificationShell, workspaceFingerprint } = require('./workflow-isolation');

const TURN_FILE = 'codex-compact-turn.json';
// Unclear, test-only and review requests retain the full router contract.
const CHANGE_REQUEST = /^(?:(?:please|could you|can you|would you|now)\s+)*(?:fix|edit|modify|implement|refactor|update|add|create|change)\b|^(?:(?:請|幫我|麻煩)\s*)*(?:修正|修復|修改|實作|新增|更新|調整)/i;

function fingerprint(root) {
  try { return workspaceFingerprint(root, { maxPaths: 500 }); } catch (_) { return null; }
}

function beginCompactTurn(payload, plan, shape) {
  if (!payload?.session_id || !payload?.turn_id || !CHANGE_REQUEST.test(String(payload.prompt || '').trim()) || plan?.routingStatus !== 'ok' ||
      plan.tier !== 'tier2' || plan.strategySelection !== 'selected' || plan.strategy !== 'solo-iterate' ||
      plan.fallback?.disposition !== 'none' ||
      plan.verification?.mode !== 'objective' || plan.verification.independent ||
      plan.actionGate?.required || plan.ensemble || plan.mutationIsolation?.required ||
      plan.memory?.read !== 'none' || plan.memory?.write !== 'none' ||
      shape?.observedSignals?.readOnly || shape?.explicitRequest?.strategy || shape?.explicitRequest?.profile) return false;
  const context = loadWorkflow(payload);
  if (context.workflow && OPEN_STATES.has(context.workflow.state)) return false;
  const file = path.join(context.sessionDir, TURN_FILE);
  if (readJson(file)?.turnId !== payload.turn_id) {
    atomicWriteJson(file, { turnId: payload.turn_id, startedAt: Date.now(), baselineFingerprint: fingerprint(context.root) });
  }
  return true;
}

function compactTurn(context, payload) {
  const turn = readJson(path.join(context.sessionDir, TURN_FILE));
  return typeof payload?.turn_id === 'string' && turn?.turnId === payload.turn_id &&
    Number.isFinite(turn.startedAt) ? turn : null;
}

// CLI rollout item completions carry structured status even when tool hooks
// omit it. Only a correlated, successful, standalone check can earn credit.
// true: the last change was checked. false: it was not. null: the transcript does not say.
function transcriptVerified(context, payload, turn) {
  if (typeof payload.transcript_path !== 'string' || !payload.transcript_path) return null;
  try {
    const file = payload.transcript_path;
    // shortcut: bounded tasks use a small rollout; larger or unavailable traces need native hook evidence.
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > 4 * 1024 * 1024) return null;
    const root = fs.realpathSync(context.root);
    let verified = null;
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      const record = JSON.parse(line);
      const event = record.payload;
      if (record.type !== 'event_msg' || event?.type !== 'item_completed' ||
          event.thread_id !== context.sessionId || event.turn_id !== turn.turnId ||
          !Number.isFinite(event.completed_at_ms) || event.completed_at_ms < turn.startedAt) continue;
      const item = event.item;
      if (item?.type === 'CommandExecution') {
        const args = item.command;
        if (!Array.isArray(args) || !args.length || typeof args[0] !== 'string' || typeof item.cwd !== 'string') continue;
        let command;
        if (/^(?:sh|bash|zsh)$/.test(path.basename(args[0])) && args.length === 3 && ['-c', '-lc'].includes(args[1]) && typeof args[2] === 'string') {
          command = args[2];
        } else if (/^(?:powershell|pwsh)(?:\.exe)?$/i.test(path.win32.basename(args[0]))) {
          const commandFlag = args.findIndex(arg => typeof arg === 'string' && /^-(?:command|c)$/i.test(arg));
          if (commandFlag < 1 || commandFlag !== args.length - 2 || typeof args[commandFlag + 1] !== 'string') continue;
          command = args[commandFlag + 1];
        } else continue;
        const cwd = fs.realpathSync(item.cwd.startsWith('file:') ? fileURLToPath(item.cwd) : item.cwd);
        const relative = path.relative(root, cwd);
        const inScope = !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
        if (inScope && isVerificationShell(command, { cwd, root })) {
          verified = item.status === 'completed' && item.exit_code === 0;
        }
        // Any other command leaves the result as it is: whether it changed something cannot be told from
        // its text (git grep, a script), and both stop hooks would ask again after a check that passed.
      } else if (!['AgentMessage', 'UserMessage', 'Reasoning', 'Plan', 'HookPrompt', 'WebSearch', 'ImageView'].includes(item?.type)) {
        verified = false;
      }
    }
    return verified;
  } catch (_) { return null; }
}

function unchangedWorkspace(context, turn) {
  return Boolean(turn.baselineFingerprint && fingerprint(context.root) === turn.baselineFingerprint);
}

// A one-shot worker ends with a report whose last line is its status. `codex exec -o` keeps only the last
// message, so a reminder now would replace the report with the answer to it (#789). Whoever started the
// worker checks its work.
function endsWithReport(payload) {
  const lines = String(payload?.last_assistant_message || '').split(/\r?\n/)
    .filter(line => line.trim() && !/^<!-- harness-label \{.*\} -->\s*$/.test(line));
  return /^(\*{2})?STATUS: (?:DONE|BLOCKED: [^\s*].*?)\1\s*$/.test(lines.at(-1) || '');
}

module.exports = { endsWithReport, beginCompactTurn, compactTurn, transcriptVerified, unchangedWorkspace };

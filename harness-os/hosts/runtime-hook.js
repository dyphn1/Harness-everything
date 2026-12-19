#!/usr/bin/env node
'use strict';

// Host hook entry for the live runtime (phases 2-3). Generated host configs call:
//   node <root>/harness-os/hosts/runtime-hook.js --host <claude-code|codex> --hook <HookEvent>
// Off unless HARNESS_OS_RUNTIME is shadow, advise or enforce, or a switched host config passes
// --mode (phase 5; a human registers that config). HARNESS_OS_RUNTIME=off always wins, as a kill
// switch. Fail-open: any error leaves the host exactly as it would be without this hook.

const fs = require('fs');

function arg(name, fallback) {
  const index = process.argv.indexOf(name);
  return index > -1 ? process.argv[index + 1] : fallback;
}

function main() {
  const runtime = require('../runtime');
  const pinned = arg('--mode', null);
  const mode = pinned && process.env.HARNESS_OS_RUNTIME !== 'off'
    ? runtime.runtimeMode({ HARNESS_OS_RUNTIME: pinned })
    : runtime.runtimeMode();
  if (mode === 'off') return;
  const host = arg('--host', 'claude-code');
  const hook = arg('--hook', 'PostToolUse');
  // A failed tool call is the same fact stream as a successful one (a failing check is a fact);
  // it only has no delivery channel, which channelFor(hook) below enforces.
  const logical = hook === 'PostToolUseFailure' ? 'PostToolUse' : hook;
  const payload = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  const { getAdapter } = require('./index');
  const { ledger, tree } = require('../recorder');
  const adapter = getAdapter(host);
  const cwd = payload.cwd || process.cwd();
  const dir = ledger.ledgerDir(tree.gitDir(cwd));
  const run = runtime.runForHook(dir, runtime.runSlug(payload.session_id || payload.sessionId), logical, {
    host, now: () => new Date().toISOString(),
  });
  let isVerification = () => false;
  try { ({ isVerificationCommand: isVerification } = require('../../scripts/lib/verification-contract')); } catch (_) { /* optional */ }
  const normalized = logical === 'PostToolUse' ? adapter.normalize({ ...payload, hook_event_name: hook }, {
    cwd,
    isVerification: command => isVerification(command, { cwd }),
    treeHash: d => { try { return tree.workingTreeHash(d); } catch (_) { return null; } },
  }) : [];
  const events = ledger.readEvents(ledger.runFile(dir, run));
  const now = () => new Date().toISOString();
  const prompt = logical === 'UserPromptSubmit' && typeof payload.prompt === 'string' ? payload.prompt : null;
  const model = typeof payload.model === 'string' && payload.model ? payload.model : null;
  const config = runtime.readConfig(dir);
  if (process.env.HARNESS_OS_PROFILE) config.profile = process.env.HARNESS_OS_PROFILE;
  // The tree at the start of a turn is the baseline shell commands are compared with (decision 84).
  let turnTree = null;
  if (logical === 'UserPromptSubmit' || logical === 'SessionStart') { try { turnTree = tree.workingTreeHash(cwd); } catch (_) { turnTree = null; } }
  const result = runtime.onHook({ host, hook: logical, events, normalized, prompt, model, tree: turnTree, config, mode, stopHookActive: Boolean(payload.stop_hook_active), now });
  const append = [...result.append];
  let stdout = '';
  if (result.deliver && adapter.channelFor(hook) === result.channel) {
    const delivery = adapter.deliver(result.card, { hook, channel: result.channel });
    append.push({ at: now(), kind: 'delivery', source: host, delivered: delivery.delivered, ...(result.reason ? { reason: result.reason } : {}) });
    stdout = delivery.stdout || '';
  }
  ledger.appendEvents(dir, run, append);
  if (stdout) process.stdout.write(stdout);
}

try { main(); } catch (_) { /* fail-open */ }
process.exit(0);

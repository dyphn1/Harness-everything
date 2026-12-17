#!/usr/bin/env node
'use strict';

// Opt-in PostToolUse hook for the flight recorder. NOT registered in hooks/hooks.json: existing
// behaviour is unchanged unless someone adds this hook and sets HARNESS_OS_RECORDER=1.
// Usage in a host hook config: node <repo>/harness-os/hosts/record-hook.js --host claude-code
// Fail-open and silent: a recorder must never change what the host does.

const fs = require('fs');

function main() {
  const { isEnabled } = require('../core/flags');
  if (!isEnabled('RECORDER')) return;
  const hostIndex = process.argv.indexOf('--host');
  const host = hostIndex > -1 ? process.argv[hostIndex + 1] : 'claude-code';
  const payload = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  const { getAdapter } = require('./index');
  const { ledger, tree } = require('../recorder');
  const cwd = payload.cwd || process.cwd();
  let isVerification = () => false;
  try { ({ isVerificationCommand: isVerification } = require('../../scripts/lib/verification-contract')); } catch (_) { /* optional */ }
  const events = getAdapter(host).normalize(payload, {
    cwd,
    isVerification: command => isVerification(command, { cwd }),
    treeHash: dir => { try { return tree.workingTreeHash(dir); } catch (_) { return null; } },
  });
  if (!events.length) return;
  const run = String(payload.session_id || payload.sessionId || 'session').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+/, '') || 'session';
  ledger.appendEvents(ledger.ledgerDir(tree.gitDir(cwd)), run, events);
}

try { main(); } catch (_) { /* fail-open */ }
process.exit(0);

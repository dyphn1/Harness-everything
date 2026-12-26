'use strict';

// The v1 carriers ask the shared v2 runtime for the current board card and for the lessons stored
// for this machine and repository (#732), and to record the card's own accept run.
// Everything here is fail-open: null means nothing to add.

const fs = require('node:fs');
const path = require('node:path');

const HOOKS = new Set(['session-start', 'subagent-start', 'prompt', 'pre-action']); // v1 has its own Stop reminder
const ADAPTERS = { 'claude-code': 'claude-code.js', codex: 'codex.js' };

// Without a store or a board there is nothing to deliver: no git calls and no files under the home.
function hasSources(cwd, env, harnessHome) {
  const { superproject } = require('../../../v2/lib/paths');
  const home = harnessHome(env);
  if (env.HARNESS_BOARD || ['experiences', 'boards'].some(name => fs.existsSync(path.join(home, name)))) return true;
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, '.harness', 'experiences'))) return true;
    // Never above the repository, except from a submodule to its superproject.
    if ((fs.existsSync(path.join(dir, '.git')) && !superproject(dir)) || dir === path.dirname(dir)) return false;
  }
}

// Only a finished run with an exit code the host really reported may close or fail a card.
function isFinal(host, payload, event) {
  const response = payload.tool_response ?? payload.toolResponse;
  if (payload.tool_input?.run_in_background || response?.backgroundTaskId || response?.interrupted || payload.is_interrupt || event.interrupted) return false;
  const elsewhere = payload.tool_input?.workdir ?? payload.tool_input?.cwd; // Codex can run a command in another folder
  const { canonicalExisting } = require('../../../v2/lib/witness');
  if (elsewhere && canonicalExisting(path.resolve(payload.cwd, elsewhere)) !== canonicalExisting(payload.cwd)) return false;
  // Claude Code reports exit 1 of grep, diff or test as a success and explains it here.
  if (response?.returnCodeInterpretation) return false;
  // The v2 adapter fills in 1 for a failure without a code, so ask what the host really sent.
  if (host !== 'claude-code') {
    const { exitCode, outcome } = require('./codex-tool-outcome').readCodexToolOutcome(payload);
    return Number.isInteger(exitCode) && !(exitCode === 0 && outcome === 'failure'); // the host contradicts itself
  }
  return payload.hook_event_name !== 'PostToolUseFailure' || /^Exit code \d+/.test(event.error);
}

function workContext(host, payload, env = process.env) {
  try {
    if (typeof payload?.cwd !== 'string' || !path.isAbsolute(payload.cwd) || !payload.session_id) return null;
    const v2 = path.join(__dirname, '..', '..', '..', 'v2');
    const { harnessHome } = require(path.join(v2, 'lib', 'paths'));
    const after = /^PostToolUse(Failure)?$/.test(payload.hook_event_name);
    // After a command only a board matters, so without one nothing else is loaded.
    if (after ? !(env.HARNESS_BOARD || fs.existsSync(path.join(harnessHome(env), 'boards'))) : !hasSources(payload.cwd, env, harnessHome)) return null;
    // Someone who registered the v2 hooks already gets this from them.
    if (require(path.join(v2, 'lib', 'probes')).v2HooksRegistered(host, { event: payload.hook_event_name, tool: payload.tool_name, cwd: payload.cwd, env })) return null;
    const core = require(path.join(v2, 'lib', 'core'));
    const all = require(path.join(v2, 'hooks', ADAPTERS[host])).events(payload);
    if (after) {
      const run = all.find(event => event.action === 'Bash' || event.action === 'PowerShell');
      return run && isFinal(host, payload, run) ? core.ownAcceptRun({ ...run, env }) : null;
    }
    const events = all.filter(event => HOOKS.has(event.hook)).map(event => ({ ...event, env, quiet: true }));
    return core.handleAll(events).map(result => result.context).filter(Boolean).join('\n') || null;
  } catch (_) {
    return null;
  }
}

module.exports = { workContext };

'use strict';

// The v1 carriers ask the shared v2 runtime for the current board card and for the lessons stored
// for this machine and repository (#732). Everything here is fail-open: null means nothing to add.

const fs = require('node:fs');
const path = require('node:path');

const HOOKS = new Set(['session-start', 'prompt', 'pre-action']); // v1 has its own Stop reminder
const ADAPTERS = { 'claude-code': 'claude-code.js', codex: 'codex.js' };

// Without a store or a board there is nothing to deliver: no git calls and no files under the home.
function hasSources(cwd, env, harnessHome) {
  const home = harnessHome(env);
  if (env.HARNESS_BOARD || ['experiences', 'boards'].some(name => fs.existsSync(path.join(home, name)))) return true;
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, '.harness', 'experiences'))) return true;
    if (fs.existsSync(path.join(dir, '.git')) || dir === path.dirname(dir)) return false; // never above the repository
  }
}

function workContext(host, payload, env = process.env) {
  try {
    if (typeof payload?.cwd !== 'string' || !path.isAbsolute(payload.cwd) || !payload.session_id) return null;
    const v2 = path.join(__dirname, '..', '..', '..', 'v2');
    if (!hasSources(payload.cwd, env, require(path.join(v2, 'lib', 'paths')).harnessHome)) return null;
    // Someone who registered the v2 hooks already gets this from them.
    if (require(path.join(v2, 'lib', 'probes')).v2HooksRegistered(host, { event: payload.hook_event_name, tool: payload.tool_name, cwd: payload.cwd, env })) return null;
    const core = require(path.join(v2, 'lib', 'core'));
    const events = require(path.join(v2, 'hooks', ADAPTERS[host])).events(payload)
      .filter(event => HOOKS.has(event.hook)).map(event => ({ ...event, env, quiet: true }));
    return core.handleAll(events).map(result => result.context).filter(Boolean).join('\n') || null;
  } catch (_) {
    return null;
  }
}

module.exports = { workContext };

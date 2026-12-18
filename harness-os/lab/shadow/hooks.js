'use strict';

// Runs a host hook configuration (Claude Code hooks.json shape) against one hook call, exactly as
// the host would: every matching command gets the payload on stdin. Each result is classified by
// what the model would actually see on Claude Code, which is the comparison that matters:
//   block    the hook refused (exit 2, decision "block", or permissionDecision "deny")
//   context  text the model reads (additionalContext, or plain stdout on UserPromptSubmit/SessionStart)
//   notice   output the model never sees (exit-0 stderr, plain stdout elsewhere: problem P6)
//   silent   nothing

const { spawnSync } = require('child_process');

const RANK = Object.freeze({ silent: 0, notice: 1, context: 2, block: 3 });
const TOOL_EVENTS = new Set(['PreToolUse', 'PostToolUse', 'PostToolUseFailure']);
const PLAIN_STDOUT_VISIBLE = new Set(['UserPromptSubmit', 'SessionStart']);

function matches(matcher, tool) {
  if (!matcher || matcher === '*') return true;
  try { return new RegExp(`^(?:${matcher})$`).test(String(tool || '')); } catch (_) { return matcher === tool; }
}

function plan(config, hook, tool) {
  const entries = (config && config.hooks && config.hooks[hook]) || [];
  const out = [];
  entries.forEach((entry, index) => {
    if (TOOL_EVENTS.has(hook) && !matches(entry.matcher, tool)) return;
    for (const command of entry.hooks || []) {
      if (command.type === 'command' && command.command) out.push({ id: entry.id || `${hook}#${index}`, command: command.command });
    }
  });
  return out;
}

function classify(hook, { status, stdout, stderr }) {
  const out = String(stdout || '').trim();
  const err = String(stderr || '').trim();
  if (status === 2) return { outcome: 'block', visibleChars: err.length, noticeChars: 0 };
  let json = null;
  if (out.startsWith('{')) { try { json = JSON.parse(out); } catch (_) { json = null; } }
  if (json) {
    const specific = json.hookSpecificOutput || {};
    if (json.decision === 'block' || specific.permissionDecision === 'deny' || json.continue === false) {
      const reason = json.reason || specific.permissionDecisionReason || json.stopReason || '';
      return { outcome: 'block', visibleChars: String(reason).length, noticeChars: err.length };
    }
    const context = typeof specific.additionalContext === 'string' ? specific.additionalContext : '';
    if (context) return { outcome: 'context', visibleChars: context.length, noticeChars: err.length };
    return { outcome: err ? 'notice' : 'silent', visibleChars: 0, noticeChars: err.length };
  }
  if (out && PLAIN_STDOUT_VISIBLE.has(hook)) return { outcome: 'context', visibleChars: out.length, noticeChars: err.length };
  if (out || err) return { outcome: 'notice', visibleChars: 0, noticeChars: out.length + err.length };
  return { outcome: 'silent', visibleChars: 0, noticeChars: 0 };
}

function runCall(config, call, { root, env, timeoutMs = 20000 }) {
  const commands = plan(config, call.hook, call.payload.tool_name);
  const input = JSON.stringify(call.payload);
  const results = commands.map(({ id, command }) => {
    const resolved = command.split('${CLAUDE_PLUGIN_ROOT}').join(root);
    const result = spawnSync(resolved, { shell: true, input, encoding: 'utf8', cwd: call.payload.cwd, env: { ...env, CLAUDE_PLUGIN_ROOT: root }, timeout: timeoutMs });
    const status = result.error ? -1 : result.status;
    return { id, exit: status, ...classify(call.hook, { status, stdout: result.stdout, stderr: result.stderr }), stdout: result.stdout || '', stderr: result.stderr || '' };
  });
  const outcome = results.reduce((best, item) => (RANK[item.outcome] > RANK[best] ? item.outcome : best), 'silent');
  return {
    outcome,
    visibleChars: results.reduce((sum, item) => sum + item.visibleChars, 0),
    noticeChars: results.reduce((sum, item) => sum + item.noticeChars, 0),
    hooks: results.map(({ id, outcome: o, exit, visibleChars, noticeChars }) => ({ id, outcome: o, exit, visibleChars, noticeChars })),
    raw: results,
  };
}

module.exports = { RANK, matches, plan, classify, runCall };

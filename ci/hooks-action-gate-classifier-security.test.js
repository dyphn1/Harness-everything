#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const canonicalScript = path.join(ROOT, 'hooks', 'scripts', 'action-gate.js');
const canonicalRules = path.join(ROOT, 'hooks', 'scripts', 'action-gate-rules.json');
const actionGate = require(canonicalScript);

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-action-gate-hardening-'));
const sessionDir = path.join(temp, 'session');
fs.mkdirSync(path.join(sessionDir, 'scratch'), { recursive: true });

function payload(command, tool = 'Bash', cwd = ROOT) {
  return {
    session_id: 'classifier-hardening',
    hook_event_name: 'PreToolUse',
    tool_name: tool,
    tool_input: { command },
    cwd,
  };
}

function matched(table, command, expected, tool = 'Bash', cwd = ROOT) {
  const rule = actionGate.classify(payload(command, tool, cwd), table.rules, sessionDir);
  assert.ok(rule, `${command} should match ${expected}`);
  assert.strictEqual(rule.id, expected, `${command} should match ${expected}, got ${rule && rule.id}`);
}

function allowed(table, command, tool = 'Bash', cwd = ROOT) {
  const rule = actionGate.classify(payload(command, tool, cwd), table.rules, sessionDir);
  assert.strictEqual(rule, null, `${command} should not be classified as destructive`);
}

try {
  const table = actionGate.loadRuleTable(canonicalRules);
  assert.strictEqual(table.degraded, false, 'production rule table must load normally');

  const builtinById = new Map(actionGate.BUILTIN_RULES.map(rule => [rule.id, rule]));
  for (const rule of table.rules) {
    const fallback = builtinById.get(rule.id);
    assert.ok(fallback, `built-in fallback must contain ${rule.id}`);
    assert.deepStrictEqual(
      { tools: fallback.tools, pattern: fallback.pattern, flags: fallback.flags, reason: fallback.reason, scope: fallback.scope, class: fallback.class },
      { tools: rule.tools, pattern: rule.pattern, flags: rule.flags, reason: rule.reason, scope: rule.scope, class: rule.class },
      `built-in fallback must stay aligned with configured rule ${rule.id}`,
    );
  }

  // Confirmed fail-open variants from #100.
  matched(table, 'git -C . push --force origin main', 'git-force-push');
  matched(table, 'git push origin +main', 'git-force-push');
  matched(table, 'git push -uf origin main', 'git-force-push');
  matched(table, 'git reset -q --hard HEAD~1', 'git-reset-hard');
  matched(table, 'git -c key=value reset --hard', 'git-reset-hard');
  matched(table, 'sudo rm -rf /opt/x/app', 'recursive-delete');
  matched(table, 'bash -c "rm -rf C:/x/important"', 'recursive-delete');
  matched(table, 'ri -Recurse -Force C:\\repo\\x', 'powershell-recursive-force-delete', 'PowerShell');
  matched(table, 'rm -r -fo C:\\repo\\x', 'powershell-recursive-force-delete', 'PowerShell');

  // Quoted/descriptive text is not an executable destructive command.
  allowed(table, 'node -e "console.log(\'Remove-Item -Recurse -Force C:\\\\repo\\\\x\')"', 'Bash');
  allowed(table, 'echo "never DROP TABLE users"');
  allowed(table, 'grep -rn "npm publish" docs/');
  allowed(table, 'git push origin main');

  const unresolved = actionGate.classify(payload('rm -rf "$S"'), table.rules, sessionDir);
  assert.strictEqual(unresolved?.class, 'unclear', 'unread delete place returns to the agent');

  const secretKey = ['sk', 'proj', require('crypto').createHash('sha512').update('gate').digest('hex').slice(0, 48)].join('-');
  const secretPath = path.join(ROOT, secretKey, 'id_rsa');
  const secretDecision = actionGate.evaluatePreToolUse(payload(`rm "${secretPath}"`), { host: 'claude', sessionDir, ruleTable: table });
  assert.strictEqual(secretDecision.kind, 'ask');
  const secretReason = secretDecision.stdout.hookSpecificOutput.permissionDecisionReason;
  assert.ok(!secretReason.includes(secretKey));
  assert.ok(secretReason.includes('(its name holds a key)'));

  const longTarget = `${'a'.repeat(230)}`;
  const controlDecision = actionGate.evaluatePreToolUse(payload(`rm "${path.join(ROOT, `\x1b[31m\ue000${longTarget}`, 'id_rsa')}"`), { host: 'claude', sessionDir, ruleTable: table });
  const controlReason = controlDecision.stdout.hookSpecificOutput.permissionDecisionReason;
  assert.ok(!/[\u0000-\u001f\u007f-\u009f\ue000-\uf8ff]/.test(controlReason), 'must strip control and private-use chars');
  const shown = controlReason.split('This deletes ')[1].split(', which is')[0];
  assert.strictEqual(shown.length, 200, 'target is capped at 200 chars');  console.log('PASS: destructive-command classifier covers confirmed bypasses while suppressing quoted-text false positives');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

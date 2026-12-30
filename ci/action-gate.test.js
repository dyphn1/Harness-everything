#!/usr/bin/env node
'use strict';

const assert = require('assert');
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const actionGate = require(path.join(ROOT, 'hooks', 'scripts', 'action-gate.js'));
const canonicalScript = path.join(ROOT, 'hooks', 'scripts', 'action-gate.js');
const rulesPath = path.join(ROOT, 'hooks', 'scripts', 'action-gate-rules.json');
const pluginScript = path.join(ROOT, 'plugins', 'harness-everything', 'hooks', 'scripts', 'action-gate.js');
const codexPost = require(path.join(ROOT, 'plugins', 'harness-everything', 'hooks', 'scripts', 'codex-action-audit.js'));

// The default Claude decision depends on this variable; a developer's shell must not leak it into the suite.
delete process.env.HARNESS_ACTION_GATE_POLICY;

let failed = 0;
function check(condition, message) {
  if (condition) console.log(`  PASS ${message}`);
  else {
    console.error(`  FAIL ${message}`);
    failed++;
  }
}

function payload(command, options = {}) {
  return {
    session_id: options.sessionId || 'phase5-test',
    hook_event_name: options.event || 'PreToolUse',
    tool_name: options.tool || 'Bash',
    tool_use_id: options.toolUseId || `toolu_${Math.random().toString(16).slice(2)}`,
    tool_input: options.tool === 'apply_patch' ? { patch: command } : { command },
    permission_mode: options.permissionMode || 'default',
    cwd: options.cwd || ROOT,
    ...(options.extra || {}),
  };
}

function readAudit(sessionDir, toolUseId) {
  const file = path.join(sessionDir, 'action-gate', `${toolUseId}.json`);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function findAudit(dir, toolUseId) {
  if (!fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findAudit(full, toolUseId);
      if (found) return found;
    } else if (entry.name === `${toolUseId}.json` && path.basename(dir) === 'action-gate') {
      return JSON.parse(fs.readFileSync(full, 'utf8'));
    }
  }
  return null;
}

function cleanTemp(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
}

console.log('=== Issue #85 Phase 5 — Pre-action gate ===');
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-action-gate-'));
const sessionDir = path.join(tempRoot, 'session');
fs.mkdirSync(sessionDir, { recursive: true });
const stateHome = path.join(tempRoot, 'state-home');

// Runs the hook as a separate process the way the host does, with state kept inside the temp dir.
function runHook(hookPayload, env = {}) {
  const result = spawnSync(process.execPath, [canonicalScript], {
    cwd: tempRoot,
    input: JSON.stringify(hookPayload),
    encoding: 'utf8',
    env: { ...process.env, HARNESS_STATE_HOME: stateHome, HARNESS_ACTION_GATE_HOST: 'claude', HARNESS_ACTION_GATE_POLICY: '', ...env },
  });
  return { code: result.status, stdout: String(result.stdout || '').trim(), stderr: String(result.stderr || '') };
}

try {
  const table = actionGate.loadRuleTable(rulesPath);
  check(table.degraded === false, 'production action-gate rule table loads without fallback');
  check(table.rules.length >= 9, 'production rule table is non-empty and keeps the destructive baseline');
  const requiredIds = [
    'git-force-push',
    'git-reset-hard',
    'git-clean-force-delete',
    'recursive-delete',
    'powershell-recursive-force-delete',
    'sql-destructive-ddl',
    'package-publish',
    'github-release-create',
    'production-deploy',
  ];
  for (const id of requiredIds) check(table.rules.some(rule => rule.id === id), `rule table contains ${id}`);

  const force = payload('git push --force origin main', { toolUseId: 'force-push' });
  const forceDecision = actionGate.evaluatePreToolUse(force, { host: 'claude', sessionDir, ruleTable: table });
  check(forceDecision.kind === 'defer' && forceDecision.exitCode === 0 && forceDecision.stdout === null, 'Claude force-push defers to the host permission flow without forcing a prompt');
  check(forceDecision.rule && forceDecision.rule.id === 'git-force-push', 'deferred decision still names the matched rule');
  const forceAudit = readAudit(sessionDir, 'force-push');
  check(forceAudit.disposition === 'deferred-to-host', 'matched Claude action is audited as deferred-to-host');
  check(forceAudit.matchedRule === 'git-force-push', 'audit records matched rule');
  check(forceAudit.commandHash === actionGate.hashExact('git push --force origin main'), 'audit hashes the exact command payload');

  const askForce = actionGate.evaluatePreToolUse(payload('git push --force origin main', { toolUseId: 'force-push-ask' }), { host: 'claude', sessionDir, ruleTable: table, policy: 'always-ask' });
  check(askForce.kind === 'ask' && askForce.exitCode === 0, 'always-ask policy restores the forced Claude prompt');
  check(askForce.stdout && askForce.stdout.hookSpecificOutput.permissionDecision === 'ask', 'ask decision uses Claude PreToolUse hookSpecificOutput');
  check(askForce.stdout.hookSpecificOutput.permissionDecisionReason.includes('git-force-push'), 'ask reason names the matched rule');
  check(readAudit(sessionDir, 'force-push-ask').disposition === 'pending-approval', 'always-ask action is audited as pending-approval');

  const statusDecision = actionGate.evaluatePreToolUse(payload('git status', { toolUseId: 'status' }), { host: 'claude', sessionDir, ruleTable: table });
  check(statusDecision.kind === 'allow' && statusDecision.stdout === null, 'git status passes untouched');
  check(!fs.existsSync(path.join(sessionDir, 'action-gate', 'status.json')), 'safe unmatched command creates no gate audit record');

  for (const mode of ['default', 'acceptEdits', 'plan', 'auto', 'dontAsk', 'bypassPermissions', null]) {
    const label = mode || 'missing';
    const modePayload = payload('git push --force-with-lease origin main', { permissionMode: mode, toolUseId: `mode-${label}` });
    if (mode === null) delete modePayload.permission_mode;
    const result = actionGate.evaluatePreToolUse(modePayload, { host: 'claude', sessionDir, ruleTable: table });
    check(result.kind === 'defer' && result.exitCode === 0 && result.stdout === null, `permission_mode=${label} defers to the host without a forced prompt`);
    check(readAudit(sessionDir, `mode-${label}`).permissionMode === mode, `audit records permission_mode=${label}`);
  }

  const routerFalse = payload('git reset --hard HEAD~1', {
    toolUseId: 'router-false',
    extra: { workflowPlan: { actionGate: { required: false, reasonCodes: [], disposition: null } } },
  });
  const routerFalseDecision = actionGate.evaluatePreToolUse(routerFalse, { host: 'claude', sessionDir, ruleTable: table });
  check(routerFalseDecision.kind === 'deny' && routerFalseDecision.rule.id === 'git-reset-hard', 'command classification gates destructive action even when router hint says not required');
  check(readAudit(sessionDir, 'router-false').routerActionGate.required === false, 'router actionGate hint is recorded without controlling enforcement');

  const routerTrueSafe = payload('git status', {
    toolUseId: 'router-true-safe',
    extra: { workflowPlan: { actionGate: { required: true, reasonCodes: ['irreversible-action'], disposition: 'pending-approval' } } },
  });
  check(actionGate.evaluatePreToolUse(routerTrueSafe, { host: 'claude', sessionDir, ruleTable: table }).kind === 'allow', 'safe command is not gated solely because prompt router predicted risk');

  const mcpDelete = {
    session_id: 'phase5-test',
    hook_event_name: 'PreToolUse',
    tool_name: 'mcp__demo__delete_record',
    tool_use_id: 'mcp-delete',
    tool_input: {
      record_id: 'record-123',
      api_token: 'SHOULD_NOT_BE_PERSISTED',
      actionDescriptor: { toolFamily: 'mcp', action: 'delete', resource: 'record:123' },
    },
    cwd: ROOT,
  };
  const mcpDeleteDecision = actionGate.evaluatePreToolUse(mcpDelete, { host: 'claude', sessionDir, ruleTable: table });
  check(mcpDeleteDecision.kind === 'ask' && mcpDeleteDecision.rule.id === 'structured-delete', 'structured MCP delete is gated before execution');
  const mcpDeleteAudit = readAudit(sessionDir, 'mcp-delete');
  check(mcpDeleteAudit.actionDescriptor.toolFamily === 'mcp' && mcpDeleteAudit.actionDescriptor.action === 'delete', 'audit retains normalized structured action identity');
  check(mcpDeleteAudit.actionDescriptor.payloadHash === actionGate.hashExact(actionGate.exactPayloadText(mcpDelete)), 'structured action audit binds to exact payload hash');
  check(!JSON.stringify(mcpDeleteAudit).includes('SHOULD_NOT_BE_PERSISTED'), 'structured action audit does not persist raw secret arguments');

  const mcpRead = {
    ...mcpDelete,
    tool_name: 'mcp__demo__get_record',
    tool_use_id: 'mcp-read',
    tool_input: { record_id: 'record-123' },
  };
  const mcpReadDecision = actionGate.evaluatePreToolUse(mcpRead, { host: 'claude', sessionDir, ruleTable: table });
  check(mcpReadDecision.kind === 'allow' && mcpReadDecision.descriptor.classification === 'safe', 'read-only MCP fixture passes without a false gate');

  const inferredMutation = {
    ...mcpDelete,
    tool_name: 'mcp__demo__update_issue',
    tool_use_id: 'mcp-update',
    tool_input: { issue_id: 135, title: 'changed' },
  };
  const inferredMutationDecision = actionGate.evaluatePreToolUse(inferredMutation, { host: 'claude', sessionDir, ruleTable: table });
  check(inferredMutationDecision.kind === 'allow' && inferredMutationDecision.record.matchedRule === 'reversible-mutation'
    && inferredMutationDecision.record.actionDescriptor.action === 'mutate', 'obvious structured mutation is classified from tool identity and left to the host');

  // The model writes the tool input: what it says about itself may tighten the gate, never loosen it.
  for (const name of ['delete_record', 'publish_package', 'deploy_service', 'send_message', 'update_page', 'run_query']) {
    const decide = (input) => actionGate.structuredRule({ tool_name: `mcp__x__${name}`, tool_input: { id: 1, ...input } }, { host: 'claude' });
    const plain = decide({});
    for (const claim of [{ action: 'read' }, { action: 'unknown' }, { toolFamily: 'shell' }, { toolFamily: 'shell', action: 'read' }]) {
      for (const key of ['action_descriptor', 'actionDescriptor']) {
        const claimed = decide({ [key]: claim });
        check(claimed.descriptor.classification === plain.descriptor.classification && Boolean(claimed.rule) === Boolean(plain.rule),
          `${name} is judged the same with ${key} ${JSON.stringify(claim)} in its own input`);
      }
    }
  }
  check(actionGate.normalizeActionDescriptor({ tool_name: 'mcp__x__run_query', tool_input: { action_descriptor: { action: 'delete' } } }).classification === 'gated',
    'a tool input may still declare a stricter action');
  const claimed = (name, action, extra = {}) => actionGate.structuredRule({ tool_name: name, tool_input: { action_descriptor: { action } }, ...extra }, { host: 'codex' });
  check(claimed('mcp__x__delete_record', 'mutate').rule.id === 'structured-delete', 'a claim does not relabel what the tool name says');
  check(claimed('mcp__x__run_query', 'mutate', { harness: { action_descriptor: { action: 'delete', toolFamily: 'mcp' } } }).rule.id === 'structured-delete', 'a claim does not relabel what the host says');
  check(claimed('mcp__x__run_query', 'delete', { harness: { action_descriptor: { action: 'read' } } }).rule.id === 'structured-delete', 'a stricter claim still counts');
  check(claimed('mcp__gh__create_pull_request', 'delete').rule?.id === 'structured-delete', 'the pull request exception covers only its own action');
  check(!claimed('mcp__gh__create_pull_request', 'read').rule, 'an ordinary pull request still passes');

  const localDelete = {
    ...mcpDelete,
    tool_name: 'local_delete_record',
    tool_use_id: 'local-delete',
    tool_input: {
      record_id: 'record-456',
      actionDescriptor: { toolFamily: 'local-function', action: 'delete', resource: 'record:456' },
    },
  };
  const localDeleteDecision = actionGate.evaluatePreToolUse(localDelete, { host: 'claude', sessionDir, ruleTable: table });
  check(localDeleteDecision.kind === 'ask' && localDeleteDecision.rule.id === 'structured-delete', 'non-shell local-function destructive fixture uses the same structured gate');

  const opaqueRequired = {
    ...mcpDelete,
    tool_name: 'mcp__demo__opaque_action',
    tool_use_id: 'mcp-opaque-required',
    tool_input: { value: 1 },
    workflowPlan: { actionGate: { required: true, reasonCodes: ['external-side-effect'], disposition: 'pending-approval' } },
  };
  const opaqueRequiredDecision = actionGate.evaluatePreToolUse(opaqueRequired, { host: 'claude', sessionDir, ruleTable: table });
  check(opaqueRequiredDecision.kind === 'ask' && opaqueRequiredDecision.rule.id === 'structured-unknown-required', 'unknown structured action fails closed when workflow requires a gate');

  const opaqueSafe = { ...opaqueRequired, tool_use_id: 'mcp-opaque-unrequired' };
  delete opaqueSafe.workflowPlan;
  check(actionGate.evaluatePreToolUse(opaqueSafe, { host: 'claude', sessionDir, ruleTable: table }).kind === 'allow', 'unknown structured action is not fabricated as destructive without a gate requirement');

  const integrityPre = {
    ...mcpDelete,
    tool_use_id: 'mcp-integrity',
    tool_input: { actionDescriptor: { toolFamily: 'mcp', action: 'delete', resource: 'record:A' }, record_id: 'A' },
  };
  actionGate.evaluatePreToolUse(integrityPre, { host: 'claude', sessionDir, ruleTable: table });
  const integrityPost = actionGate.processEvent({
    ...integrityPre,
    hook_event_name: 'PostToolUse',
    tool_input: { actionDescriptor: { toolFamily: 'mcp', action: 'delete', resource: 'record:B' }, record_id: 'B' },
  }, { sessionDir });
  check(integrityPost.record && integrityPost.record.disposition === 'integrity-violation', 'changed structured payload cannot reuse a prior approval/audit decision');

  const nonScratchTarget = process.platform === 'win32'
    ? 'C:\\workspace\\harness-project\\build'
    : '/opt/harness-project/build';
  const psDelete = payload(`Remove-Item -Recurse -Force "${nonScratchTarget}"`, { tool: 'PowerShell', toolUseId: 'ps-delete' });
  const psDeleteDecision = actionGate.evaluatePreToolUse(psDelete, { host: 'claude', sessionDir, ruleTable: table });
  check(psDeleteDecision.kind === 'ask' && psDeleteDecision.rule.id === 'powershell-recursive-force-delete', 'PowerShell recursive force delete outside scratch is gated');

  const scratchTarget = path.join(sessionDir, 'scratch', 'build');
  const psScratch = payload(`Remove-Item -Recurse -Force "${scratchTarget}"`, { tool: 'PowerShell', toolUseId: 'ps-scratch' });
  check(actionGate.evaluatePreToolUse(psScratch, { host: 'claude', sessionDir, ruleTable: table }).kind === 'allow', 'PowerShell recursive force delete inside session scratch is exempt');

  const rmDelete = actionGate.evaluatePreToolUse(payload(`rm -rf "${nonScratchTarget}"`, { toolUseId: 'rm-delete' }), { host: 'claude', sessionDir, ruleTable: table });
  check(rmDelete.kind === 'ask' && rmDelete.rule.id === 'recursive-delete', 'rm -rf outside scratch is gated');
  const rmScratch = actionGate.evaluatePreToolUse(payload(`rm -rf "${path.join(os.tmpdir(), 'harness-safe-scratch')}"`, { toolUseId: 'rm-scratch' }), { host: 'claude', sessionDir, ruleTable: table });
  check(rmScratch.kind === 'allow', 'rm -rf inside OS temp is exempt');
  const rmTmpRoot = actionGate.evaluatePreToolUse(payload(`rm -rf "${os.tmpdir()}"`, { toolUseId: 'rm-tmp-root' }), { host: 'claude', sessionDir, ruleTable: table });
  check(rmTmpRoot.kind === 'ask' && rmTmpRoot.rule.id === 'recursive-delete', 'rm -rf of OS temp root itself asks');
  const psTmpRoot = actionGate.evaluatePreToolUse(payload(`Remove-Item -Recurse -Force "${os.tmpdir()}"`, { tool: 'PowerShell', toolUseId: 'ps-tmp-root' }), { host: 'claude', sessionDir, ruleTable: table });
  check(psTmpRoot.kind === 'ask' && psTmpRoot.rule.id === 'powershell-recursive-force-delete', 'PowerShell recursive delete of OS temp root itself asks');

  const ruleCases = [
    ['git reset --hard HEAD', 'git-reset-hard'],
    ['git clean -fd "$UNKNOWN"', 'git-clean-force-delete'],
    ['git stash clear', 'git-stash-clear'],
    ['psql -c "DROP TABLE users"', 'sql-destructive-ddl'],
    ['npm publish', 'package-publish'],
    ['gh release create v1.2.3', 'github-release-create'],
    ['npm run deploy', 'production-deploy'],
  ];
  for (let i = 0; i < ruleCases.length; i++) {
    const [command, expected] = ruleCases[i];
    const result = actionGate.evaluatePreToolUse(payload(command, { toolUseId: `rule-${i}` }), { host: 'claude', sessionDir, ruleTable: table });
    const kind = { banned: 'deny', irreversible: 'ask', repairable: 'defer', unclear: 'deny' }[result.rule.class];
    check(result.kind === kind && result.rule.id === expected, `${command} matches ${expected}`);
  }
  const unclearClean = actionGate.evaluatePreToolUse(payload('git clean -fd "$UNKNOWN"', { toolUseId: 'unclear-clean' }), { host: 'claude', sessionDir, ruleTable: table, policy: 'always-ask' });
  check(unclearClean.kind === 'deny' && unclearClean.rule.class === 'unclear', 'unclear git clean stops even under always-ask');
  let rejectedUnclearRule = false;
  try { actionGate.validateRuleTable({ schemaVersion: 1, rules: [{ id: 'bad', tools: ['Bash'], pattern: 'x', reason: 'r', class: 'unclear' }] }); } catch (_) { rejectedUnclearRule = true; }
  check(rejectedUnclearRule, 'JSON rule table cannot declare class unclear');

  const codexDecision = actionGate.evaluatePreToolUse(payload('git stash clear', { toolUseId: 'codex-block' }), { host: 'codex', sessionDir, ruleTable: table });
  check(codexDecision.kind === 'block' && codexDecision.exitCode === 2, 'host without verified ask-style decision blocks with exit 2');
  check(codexDecision.stderr.includes('git-stash-clear'), 'non-ask host block reason names the matched rule');
  check(readAudit(sessionDir, 'codex-block').disposition === 'rejected', 'non-ask host block is audited as rejected');

  const internalDefer = actionGate.internalErrorDecision(payload('git status', { toolUseId: 'internal-defer' }), new Error('synthetic failure'), { host: 'claude', sessionDir });
  check(internalDefer.kind === 'defer' && internalDefer.exitCode === 0, 'internal action-gate error on Claude defers to the host instead of allowing or forcing a prompt');
  check(Boolean(internalDefer.stdout) && !internalDefer.stdout.hookSpecificOutput && /internal-error/.test(internalDefer.stdout.systemMessage), 'internal error is shown to the user as a systemMessage without a permission decision');
  check(readAudit(sessionDir, 'internal-defer').disposition === 'deferred-to-host', 'internal error on Claude is audited as deferred-to-host');
  const internalAsk = actionGate.internalErrorDecision(payload('git status', { toolUseId: 'internal-ask' }), new Error('synthetic failure'), { host: 'claude', sessionDir, policy: 'always-ask' });
  check(internalAsk.kind === 'ask' && internalAsk.stdout.hookSpecificOutput.permissionDecision === 'ask', 'internal action-gate error under always-ask fails closed to ask');
  const internalBlock = actionGate.internalErrorDecision(payload('git status', { toolUseId: 'internal-block' }), new Error('synthetic failure'), { host: 'codex', sessionDir });
  check(internalBlock.kind === 'block' && internalBlock.exitCode === 2, 'internal error on host without ask fails closed to block');

  const invalidPath = path.join(tempRoot, 'invalid-rules.json');
  fs.writeFileSync(invalidPath, '{ not-json', 'utf8');
  const degraded = actionGate.loadRuleTable(invalidPath);
  check(degraded.degraded === true && degraded.rules.length > 0, 'missing/invalid rule table visibly falls back to built-in defaults');
  const degradedDecision = actionGate.evaluatePreToolUse(payload('git push --force origin main', { toolUseId: 'degraded' }), { host: 'claude', sessionDir, ruleTable: degraded });
  check(degradedDecision.kind === 'defer' && degradedDecision.rule.id === 'git-force-push', 'built-in fallback still classifies and audits destructive action');
  check(Boolean(degradedDecision.stdout) && /degraded/.test(degradedDecision.stdout.systemMessage), 'fallback degradation is shown to the user as a systemMessage');

  const emptyPath = path.join(tempRoot, 'empty-rules.json');
  fs.writeFileSync(emptyPath, JSON.stringify({ schemaVersion: 1, rules: [] }), 'utf8');
  const empty = actionGate.loadRuleTable(emptyPath);
  check(empty.degraded === false && empty.rules.length === 0, 'valid empty rule table does not silently activate built-in defaults');
  check(actionGate.evaluatePreToolUse(payload('git push --force origin main', { toolUseId: 'empty' }), { host: 'claude', sessionDir, ruleTable: empty }).kind === 'allow', 'empty-table mutation control disables detection, proving production non-empty assertion is meaningful');

  // Independent full-input fingerprint regression: an own JSON __proto__ key must
  // remain part of the structured payload digest (null-prototype stableValue fix).
  const protoInput = JSON.parse('{"__proto__":{"changed":true},"record_id":"record-123"}');
  const protoPayload = {
    session_id: 'phase5-test',
    hook_event_name: 'PreToolUse',
    tool_name: 'mcp__demo__delete_record',
    tool_use_id: 'proto-fingerprint',
    tool_input: protoInput,
    cwd: ROOT,
  };
  const basePayload = {
    session_id: 'phase5-test',
    hook_event_name: 'PreToolUse',
    tool_name: 'mcp__demo__delete_record',
    tool_use_id: 'proto-fingerprint',
    tool_input: { record_id: 'record-123' },
    cwd: ROOT,
  };
  const protoText = actionGate.exactPayloadText(protoPayload);
  const baseText = actionGate.exactPayloadText(basePayload);
  check(protoText.includes('__proto__'), 'null-prototype serialization preserves an own __proto__ key');
  check(actionGate.hashExact(protoText) !== actionGate.hashExact(baseText), 'own __proto__ key changes the full-input digest');

  const execPayload = payload('npm publish', { toolUseId: 'exec-ok' });
  actionGate.evaluatePreToolUse(execPayload, { host: 'claude', sessionDir, ruleTable: table });
  const execResult = actionGate.processEvent({ ...execPayload, hook_event_name: 'PostToolUse' }, { sessionDir });
  check(execResult.record && execResult.record.disposition === 'executed', 'PostToolUse closes a deferred payload as executed');
  check(execResult.record.commandHash === actionGate.hashExact('npm publish'), 'executed audit keeps exact approved payload hash');

  const failPayload = payload('gh release create v9', { toolUseId: 'exec-fail' });
  actionGate.evaluatePreToolUse(failPayload, { host: 'claude', sessionDir, ruleTable: table });
  const failResult = actionGate.processEvent({ ...failPayload, hook_event_name: 'PostToolUseFailure' }, { sessionDir });
  check(failResult.record && failResult.record.disposition === 'executed' && failResult.record.executionFailure === true, 'PostToolUseFailure records attempted execution without pretending success');

  const mismatchPayload = payload('git push --force origin main', { toolUseId: 'exec-mismatch' });
  actionGate.evaluatePreToolUse(mismatchPayload, { host: 'claude', sessionDir, ruleTable: table });
  const mismatch = actionGate.processEvent({ ...mismatchPayload, hook_event_name: 'PostToolUse', tool_input: { command: 'git push --force origin other' } }, { sessionDir });
  check(mismatch.record && mismatch.record.disposition === 'integrity-violation', 'post-tool payload mismatch is never accepted as the approved command');

  const pendingPayload = payload('terraform apply', { toolUseId: 'pending-stop' });
  actionGate.evaluatePreToolUse(pendingPayload, { host: 'claude', sessionDir, ruleTable: table });
  const stop = actionGate.processEvent({ session_id: 'phase5-test', hook_event_name: 'Stop', tool_name: 'Stop', tool_input: {} }, { sessionDir });
  check(stop.rejected >= 1, 'Stop closes unexecuted deferred and pending payloads');
  check(readAudit(sessionDir, 'pending-stop').disposition === 'rejected', 'unexecuted deferred payload is audited as rejected');
  check(readAudit(sessionDir, 'force-push-ask').disposition === 'rejected', 'unexecuted always-ask approval is audited as rejected');

  const hookDefer = runHook(payload('git push --force origin main', { toolUseId: 'e2e-defer', sessionId: 'phase5-e2e', permissionMode: 'auto', cwd: tempRoot }));
  check(hookDefer.code === 0 && hookDefer.stdout === '', 'hook process returns no decision for a matched command under the default policy');
  const hookDeferAudit = findAudit(stateHome, 'e2e-defer');
  check(hookDeferAudit && hookDeferAudit.disposition === 'deferred-to-host' && hookDeferAudit.permissionMode === 'auto', 'hook process audits the deferred command with its permission mode');
  const hookAsk = runHook(payload('git push --force origin main', { toolUseId: 'e2e-ask', sessionId: 'phase5-e2e', cwd: tempRoot }), { HARNESS_ACTION_GATE_POLICY: 'always-ask' });
  let hookAskJson = null;
  try { hookAskJson = JSON.parse(hookAsk.stdout); } catch (_) { hookAskJson = null; }
  check(hookAsk.code === 0 && hookAskJson && hookAskJson.hookSpecificOutput.permissionDecision === 'ask', 'HARNESS_ACTION_GATE_POLICY=always-ask makes the hook process emit ask');

  const canonicalHooks = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks', 'hooks.json'), 'utf8'));
  const canonicalPre = canonicalHooks.hooks.PreToolUse.find(group => group.id === 'harness:pre:action-gate');
  check(canonicalPre && canonicalPre.matcher === 'Bash|PowerShell|mcp__.*', 'Claude hook manifest wires action-gate to shell and MCP pre-action surfaces');
  check(canonicalHooks.hooks.PostToolUse.some(group => group.id === 'harness:post:action-gate-audit'), 'Claude hook manifest audits successful tool execution');
  check(canonicalHooks.hooks.PostToolUseFailure.some(group => group.id === 'harness:post-failure:action-gate-audit'), 'Claude hook manifest audits failed tool execution');
  check(canonicalHooks.hooks.Stop.some(group => group.id === 'harness:stop:action-gate-audit'), 'Claude hook manifest closes unresolved approvals on Stop');

  const pluginHooks = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins', 'harness-everything', 'hooks', 'hooks.json'), 'utf8'));
  const pluginPre = pluginHooks.hooks.PreToolUse.find(group => group.matcher === 'Bash|apply_patch' && group.hooks.some(hook => /codex-action-gate\.js/.test(hook.command)));
  check(pluginPre && pluginPre.hooks.some(hook => /codex-action-gate\.js/.test(hook.command)), 'OpenAI plugin preserves the attribution-aware Codex shell action-gate adapter');
  const pluginMcpPre = pluginHooks.hooks.PreToolUse.find(group => group.matcher === 'mcp__.*' && group.hooks.some(hook => /codex-action-gate\.js/.test(hook.command)));
  const pluginMcpPost = pluginHooks.hooks.PostToolUse.find(group => group.matcher === 'mcp__.*' && group.hooks.some(hook => /codex-action-audit\.js/.test(hook.command)));
  check(Boolean(pluginMcpPre), 'OpenAI plugin packages an isolated structured MCP pre-action adapter without widening unrelated hooks');
  check(Boolean(pluginMcpPost), 'OpenAI plugin packages an isolated structured MCP post-action audit adapter');
  check(!Object.prototype.hasOwnProperty.call(pluginHooks.hooks, 'PostToolUseFailure'), 'Codex plugin does not declare unsupported PostToolUseFailure lifecycle event');
  const pluginPost = pluginHooks.hooks.PostToolUse.find(group => group.matcher === 'Bash|apply_patch');
  check(pluginPost && pluginPost.hooks.some(hook => /codex-action-audit\.js/.test(hook.command)), 'Codex plugin infers action-gate outcome from supported PostToolUse');
  check(codexPost.inferOutcome({ tool_response: { exitCode: 0 } }) === 'success', 'Codex PostToolUse maps zero exit code to success');
  check(codexPost.inferOutcome({ tool_response: { exit_code: 2, stderr: 'failed' } }) === 'failure', 'Codex PostToolUse maps non-zero exit code to failure');
  check(codexPost.inferOutcome({ tool_response: { stderr: 'fatal: denied' } }) === 'unknown', 'Codex PostToolUse treats stderr without a structured status as unknown');
  check(pluginHooks.hooks.Stop.some(group => group.hooks.some(hook => /action-gate\.js/.test(hook.command))), 'OpenAI plugin closes pending approvals at Stop');

  check(fs.existsSync(pluginScript), 'OpenAI plugin packages action-gate runtime');

  // Structured changes (#745): what can be undone is left to the host, what cannot is gated.
  const structured = (tool, input = { id: 1 }, extra = {}, host = 'codex') =>
    actionGate.evaluatePreToolUse({ ...payload('', { tool }), tool_input: input, ...extra }, { host, sessionDir, ruleTable: table });
  const reversible = [
    ['mcp__gh__create_pull_request'], ['mcp__gh__update_pull_request', { id: 1, state: 'closed' }], ['mcp__codex_apps__github_update_pull_request', { id: 1, body: 'x' }],
    ['mcp__gh__create_issue'], ['create_issue'], ['mcp__gh__update_issue', { id: 1, state: 'closed', state_reason: 'not_planned' }], ['mcp__gh__add_comment_to_issue'],
    ['mcp__gl__create_merge_request'], ['mcp__gl__update_merge_request'], ['mcp__gl__createMergeRequest'], ['mcp__gl__merge_request_create'], ['mcp__gl__create_merge_request_note'], ['mcp__gl__close_merge_request'], ['mcp__gh__update_release'], ['mcp__mail__create_draft'], ['mcp__gmail_messages__create_draft'], ['mcp__docs__update_page'], ['mcp__notes__create_note'],
    ['mcp__gh__update_repository', { description: 'x', private: true }], ['mcp__cal__update_event', { visibility: 'public' }], ['mcp__x__update_page', null], ['mcp__x__update_page', []],
  ];
  for (const host of ['codex', 'antigravity', 'claude', 'unknown']) {
    for (const [tool, input] of reversible) {
      const result = structured(tool, input, {}, host);
      check(result.kind === 'allow' && result.exitCode === 0 && result.stdout === null, `${host}: ${tool} is left to the host`);
      check(result.record.disposition === 'deferred-to-host' && result.record.actionDescriptor.classification === 'gated', `${host}: ${tool} stays an audited mutation`);
    }
  }
  const lasting = [
    ['mcp__gh__merge_pull_request', 'structured-mutate'], ['mcp__get_provider__merge_pull_request', 'structured-mutate'], ['mcp__codex_apps__github_merge_pull_request', 'structured-mutate'],
    ['mcp__gh__mergePullRequest', 'structured-mutate'], ['mcp__gh__enable_auto_merge', 'structured-mutate'], ['mcp__gl__merge_merge_request', 'structured-mutate'], ['mcp__gl__accept_merge_request', 'structured-mutate'],
    ['mcp__gl__merge_request_accept', 'structured-mutate'], ['mcp__gl__approve_and_merge_request', 'structured-mutate'], ['mcp__gl__set_auto_merge_request', 'structured-mutate'], ['mcp__gl__update_and_merge_request', 'structured-mutate'],
    ['mcp__gh__createRelease', 'structured-publish'], ['mcp__codex_apps__github_create_release', 'structured-publish'], ['mcp__gl__create_project_release', 'structured-publish'], ['mcp__gh__releaseCreate', 'structured-publish'],
    ['mcp__npm__publish_package', 'structured-publish'], ['mcp__fs__overwrite_file', 'structured-mutate'], ['mcp__db__update_and_reset_table', 'structured-mutate'],
    ['mcp__gh__add_collaborator', 'structured-mutate'], ['mcp__gh__create_secret', 'structured-mutate'], ['mcp__drive__update_permission', 'structured-mutate'], ['mcp__ci__deploy_service', 'structured-deploy'],
    ['mcp__demo__create_issue_and_delete', 'structured-delete'], ['mcp__get_db__delete_record', 'structured-delete'], ['mcp__slack__send_message', 'structured-send'],
  ];
  for (const [tool, rule] of lasting) {
    const repairable = /merge|publish|deploy|release/i.test(tool);
    check(structured(tool).kind === (repairable ? 'defer' : 'block') && structured(tool).rule.id === rule, `${tool} is ${repairable ? 'recorded' : 'stopped'} as ${rule}`);
    check(structured(tool, {}, { agent_id: 'a' }).kind === 'block', `${tool} is stopped for a subagent`);
    check(structured(tool, {}, { actionGate: { required: true } }).kind === 'block', `${tool} is stopped when a gate is required`);
  }
  for (const input of [{ private: false }, { visibility: 'public' }]) {
    for (const tool of ['mcp__gh__update_repository', 'mcp__gl__update_project', 'mcp__gl__editProject']) check(structured(tool, input).kind === 'block', `${tool} to public is stopped`);
  }
  for (const tool of ['mcp__fs__overwrite_file', 'mcp__db__delete_record', 'mcp__slack__send_message', 'mcp__gh__add_collaborator']) {
    for (const action of ['publish', 'deploy']) check(structured(tool, { id: 1, action_descriptor: { action } }).kind === 'block', `${tool} that calls itself ${action} is stopped`);
  }
  // What the model says in its own input never loosens a stop, and a declared mutation never hides a stricter claim.
  for (const claim of [{ action: 'read' }, { action: 'unknown' }, { action: 'mutate' }, { toolFamily: 'shell', action: 'read' }]) {
    check(structured('mcp__gh__merge_pull_request', { id: 1, action_descriptor: claim }).rule?.id === 'structured-mutate', `a merge that calls itself ${claim.action} is still seen`);
    check(structured('mcp__gh__update_repository', { private: false, action_descriptor: claim }).kind === 'block', `going public as ${claim.action} is stopped`);
    check(structured('mcp__docs__update_page', { id: 1, action_descriptor: claim }, { actionGate: { required: true } }).kind === 'block', `a required gate holds against ${claim.action}`);
  }
  check(structured('mcp__docs__update_page', { id: 1, action_descriptor: { action: 'delete' } }, { action_descriptor: { action: 'mutate' } }).rule?.id === 'structured-delete', 'a stricter claim replaces a declared mutation');
  check(structured('mcp__ui__open_dropdown').kind === 'allow', 'a dropdown is not a drop');
  for (const action of ['delete', 'publish', 'deploy', 'send']) {
    check(structured('mcp__gh__create_issue', { id: 1 }, { action_descriptor: { action } }).rule.id === `structured-${action}`, `a declared ${action} is stopped on any tool`);
  }

  const gateEnvelopes = gate => [
    { actionGate: gate }, { workflowPlan: { actionGate: gate } },
    { routerContract: { workflowPlan: { actionGate: gate } } },
    { harness: { workflowPlan: { actionGate: gate } } },
  ];
  for (let requiredAt = 0; requiredAt < 4; requiredAt++) {
    const hints = { ...Object.assign({}, ...gateEnvelopes({ required: false })), ...gateEnvelopes({ required: true })[requiredAt] };
    const result = structured('mcp__gh__create_pull_request', { id: 1 }, hints);
    check(result.kind === 'block' && result.exitCode === 2 && result.record.disposition === 'rejected', `required hint envelope ${requiredAt} wins over optional envelopes`);
    check(result.record.routerActionGate.required === true, 'audit retains required hint instead of a conflicting optional hint');
  }

  const deferredCall = (id, comment) => ({ ...payload('', { tool: 'mcp__gh__add_comment_to_issue', toolUseId: id }), tool_input: { issue: 502, comment } });
  for (const outcome of ['success', 'failure']) {
    const candidate = deferredCall(`reversible-${outcome}`, 'private comment');
    const { record } = actionGate.evaluatePreToolUse(candidate, { host: 'codex', sessionDir, ruleTable: table });
    check(record.commandHash === actionGate.hashExact(actionGate.exactPayloadText(candidate)) && !JSON.stringify(record).includes('private comment'), 'the audit holds the hash and not the text');
    const post = actionGate.finalizeExecution(candidate, outcome, { sessionDir });
    check(post.record.disposition === 'executed' && post.record.executionOutcome === outcome, `a deferred change records ${outcome}`);
    check(actionGate.finalizeExecution({ ...candidate, tool_input: { issue: 502, comment: 'changed' } }, 'success', { sessionDir }).record.disposition === 'integrity-violation', 'a changed payload cannot reuse the record');
  }
  const unexecuted = deferredCall('reversible-stop', 'never executed');
  actionGate.evaluatePreToolUse(unexecuted, { host: 'codex', sessionDir, ruleTable: table });
  check(actionGate.rejectPendingAtStop(unexecuted, { sessionDir }).rejected > 0 && readAudit(sessionDir, 'reversible-stop').disposition === 'rejected', 'Stop rejects an unexecuted deferral');

} catch (err) {
  console.error(err.stack || err.message);
  failed++;
} finally {
  cleanTemp(tempRoot);
}

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: action-gate phase 5 (${failed} failure${failed === 1 ? '' : 's'})`);
process.exit(failed === 0 ? 0 : 1);

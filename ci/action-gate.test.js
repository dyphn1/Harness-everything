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
const pluginRules = path.join(ROOT, 'plugins', 'harness-everything', 'hooks', 'scripts', 'action-gate-rules.json');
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
  check(routerFalseDecision.kind === 'defer' && routerFalseDecision.rule.id === 'git-reset-hard', 'command classification gates destructive action even when router hint says not required');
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
  check(mcpDeleteDecision.kind === 'defer' && mcpDeleteDecision.rule.id === 'structured-delete', 'structured MCP delete is gated before execution');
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
  check(inferredMutationDecision.kind === 'defer' && inferredMutationDecision.rule.id === 'structured-mutate', 'obvious structured mutation is classified from tool identity');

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
  check(localDeleteDecision.kind === 'defer' && localDeleteDecision.rule.id === 'structured-delete', 'non-shell local-function destructive fixture uses the same structured gate');

  const opaqueRequired = {
    ...mcpDelete,
    tool_name: 'mcp__demo__opaque_action',
    tool_use_id: 'mcp-opaque-required',
    tool_input: { value: 1 },
    workflowPlan: { actionGate: { required: true, reasonCodes: ['external-side-effect'], disposition: 'pending-approval' } },
  };
  const opaqueRequiredDecision = actionGate.evaluatePreToolUse(opaqueRequired, { host: 'claude', sessionDir, ruleTable: table });
  check(opaqueRequiredDecision.kind === 'defer' && opaqueRequiredDecision.rule.id === 'structured-unknown-required', 'unknown structured action fails closed when workflow requires a gate');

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
  check(psDeleteDecision.kind === 'defer' && psDeleteDecision.rule.id === 'powershell-recursive-force-delete', 'PowerShell recursive force delete outside scratch is gated');

  const scratchTarget = path.join(sessionDir, 'scratch', 'build');
  const psScratch = payload(`Remove-Item -Recurse -Force "${scratchTarget}"`, { tool: 'PowerShell', toolUseId: 'ps-scratch' });
  check(actionGate.evaluatePreToolUse(psScratch, { host: 'claude', sessionDir, ruleTable: table }).kind === 'allow', 'PowerShell recursive force delete inside session scratch is exempt');

  const rmDelete = actionGate.evaluatePreToolUse(payload(`rm -rf "${nonScratchTarget}"`, { toolUseId: 'rm-delete' }), { host: 'claude', sessionDir, ruleTable: table });
  check(rmDelete.kind === 'defer' && rmDelete.rule.id === 'recursive-delete', 'rm -rf outside scratch is gated');
  const rmScratch = actionGate.evaluatePreToolUse(payload(`rm -rf "${path.join(os.tmpdir(), 'harness-safe-scratch')}"`, { toolUseId: 'rm-scratch' }), { host: 'claude', sessionDir, ruleTable: table });
  check(rmScratch.kind === 'allow', 'rm -rf inside OS temp is exempt');

  const ruleCases = [
    ['git reset --hard HEAD', 'git-reset-hard'],
    ['git clean -fd', 'git-clean-force-delete'],
    ['psql -c "DROP TABLE users"', 'sql-destructive-ddl'],
    ['npm publish', 'package-publish'],
    ['gh release create v1.2.3', 'github-release-create'],
    ['npm run deploy', 'production-deploy'],
  ];
  for (let i = 0; i < ruleCases.length; i++) {
    const [command, expected] = ruleCases[i];
    const result = actionGate.evaluatePreToolUse(payload(command, { toolUseId: `rule-${i}` }), { host: 'claude', sessionDir, ruleTable: table });
    check(result.kind === 'defer' && result.rule.id === expected, `${command} matches ${expected}`);
  }

  const codexDecision = actionGate.evaluatePreToolUse(payload('git push -f origin main', { toolUseId: 'codex-block' }), { host: 'codex', sessionDir, ruleTable: table });
  check(codexDecision.kind === 'block' && codexDecision.exitCode === 2, 'host without verified ask-style decision blocks with exit 2');
  check(codexDecision.stderr.includes('git-force-push'), 'non-ask host block reason names the matched rule');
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

  check(fs.readFileSync(rulesPath, 'utf8') === fs.readFileSync(pluginRules, 'utf8'), 'canonical and plugin action-gate rule tables are byte-identical');
  check(fs.existsSync(pluginScript), 'OpenAI plugin packages action-gate runtime');

  // Codex PR metadata scope: exact operation AND actual argument allowlist.
  const metadataInput = { repository_full_name: 'acme/repo', pr_number: 376, body: 'metadata fixture' };
  const metadataPayload = (input = metadataInput, tool = 'mcp__codex_apps__github__update_pull_request', extra = {}) => ({
    ...payload('', { tool }), tool_input: input, ...extra,
  });
  for (const tool of ['update_pull_request', 'mcp__github__update_pull_request', 'mcp__codex_apps__github__update_pull_request', 'mcp__codex_apps__github_update_pull_request']) {
    for (const fields of [{ body: '' }, { title: 'new title' }, { title: 'new title', body: 'new body' }]) {
      const candidate = metadataPayload({ repository_full_name: 'acme/repo', pr_number: 376, ...fields }, tool);
      const result = actionGate.evaluatePreToolUse(candidate, { host: 'codex', sessionDir, ruleTable: table });
      check(result.kind === 'allow' && result.stdout === null && result.exitCode === 0, `${tool} ${Object.keys(fields)} defers without a permission decision`);
      const descriptor = actionGate.normalizeActionDescriptor(candidate);
      check(descriptor.action === 'mutate' && descriptor.classification === 'gated', 'metadata remains a non-safe mutation');
    }
  }
  for (const selector of [{ owner: 'acme', repo: 'repo', pullNumber: 376 }, { owner: 'acme', repo: 'repo', pull_number: 376 }]) {
    check(actionGate.evaluatePreToolUse(metadataPayload({ ...selector, body: 'provider-neutral' }), { host: 'codex', sessionDir, ruleTable: table }).kind === 'allow', 'provider-neutral selectors support metadata updates');
  }
  const ownUnknown = JSON.parse('{"repository_full_name":"acme/repo","pr_number":376,"body":"fixture","__proto__":{"state":"closed"}}');
  check(actionGate.evaluatePreToolUse(metadataPayload(ownUnknown), { host: 'codex', sessionDir, ruleTable: table }).kind === 'block', 'own __proto__ field cannot escape the argument allowlist');
  const explicitDelete = metadataPayload(metadataInput, undefined, { action_descriptor: { action: 'delete' } });
  check(actionGate.evaluatePreToolUse(explicitDelete, { host: 'codex', sessionDir, ruleTable: table }).kind === 'block', 'explicit higher-risk action cannot inherit metadata deferral');
  for (const extra of [
    { state: 'closed' }, { state: 'open' }, { state: null }, { base_branch: 'other' },
    { maintainer_can_modify: false }, { maintainer_can_modify: null }, { unknown: true },
    { title: 'mixed', state: 'closed' }, { draft: true }, { base: 'other' },
    { action_descriptor: { action: 'delete' } },
  ]) {
    const result = actionGate.evaluatePreToolUse(metadataPayload({ ...metadataInput, ...extra }), { host: 'codex', sessionDir, ruleTable: table });
    check(result.kind === 'block' && result.exitCode === 2, `metadata with ${JSON.stringify(extra)} remains gated`);
  }
  for (const input of [null, [], 'body', {}, { repository_full_name: 'acme/repo', pr_number: 376 },
    { ...metadataInput, body: null }, { ...metadataInput, title: 2 }, { ...metadataInput, body: {} }]) {
    check(actionGate.evaluatePreToolUse(metadataPayload(input), { host: 'codex', sessionDir, ruleTable: table }).kind === 'block', 'missing or malformed metadata remains gated');
  }
  for (const tool of ['mcp__demo__update_pull_requests', 'mcp__demo__foo_update_pull_request', 'mcp__demo__update_pull_request_and_delete', 'mcp__codex_apps__github_update_pull_request_extra', 'mcp__demo__merge_pull_request', 'mcp__demo__close_pull_request']) {
    check(actionGate.evaluatePreToolUse(metadataPayload(metadataInput, tool), { host: 'codex', sessionDir, ruleTable: table }).kind === 'block', `${tool} receives no metadata exception`);
  }
  for (const host of ['claude', 'opencode', 'unknown']) {
    const result = actionGate.evaluatePreToolUse(metadataPayload(), { host, sessionDir, ruleTable: table });
    check(result.rule && result.rule.id === 'structured-mutate', `${host} retains existing mutation rule`);
  }
  for (const hint of [{ actionGate: { required: true } }, { workflowPlan: { actionGate: { required: true } } }, { harness: { workflowPlan: { actionGate: { required: true } } } }, { routerContract: { workflowPlan: { actionGate: { required: true } } } }]) {
    check(actionGate.evaluatePreToolUse(metadataPayload(metadataInput, undefined, hint), { host: 'codex', sessionDir, ruleTable: table }).kind === 'block', 'explicit required metadata gate cannot be bypassed');
  }
  for (const action of ['read', 'unknown']) {
    for (const descriptor of [{ action_descriptor: { action } }, { actionDescriptor: { action } }, { harness: { actionDescriptor: { action } } }]) {
      const candidate = metadataPayload({ ...metadataInput, state: 'closed' }, undefined, {
        ...descriptor, workflowPlan: { actionGate: { required: true } },
      });
      const result = actionGate.evaluatePreToolUse(candidate, { host: 'codex', sessionDir, ruleTable: table });
      check(result.kind === 'block' && result.exitCode === 2, `known Codex PR mutation cannot be downgraded to ${action}`);
      check(result.record && result.record.actionDescriptor.action === 'mutate', 'downgrade refusal remains an audited mutation');
    }
    const inputDescriptor = metadataPayload({ ...metadataInput, state: 'closed', action_descriptor: { action } }, undefined, { actionGate: { required: true } });
    check(actionGate.evaluatePreToolUse(inputDescriptor, { host: 'codex', sessionDir, ruleTable: table }).kind === 'block', `input ${action} descriptor cannot hide a required PR mutation gate`);
  }
  const misleadingProvider = metadataPayload({ ...metadataInput, state: 'closed' }, 'mcp__get_provider__update_pull_request');
  check(actionGate.evaluatePreToolUse(misleadingProvider, { host: 'codex', sessionDir, ruleTable: table }).kind === 'block', 'provider namespace read token cannot downgrade exact PR mutation');
  for (const host of ['claude', 'opencode', 'unknown']) {
    const describedRead = metadataPayload(metadataInput, undefined, { action_descriptor: { action: 'read' } });
    check(actionGate.evaluatePreToolUse(describedRead, { host, sessionDir, ruleTable: table }).kind === 'allow', `${host} explicit descriptor behavior remains unchanged`);
  }
  for (const action of ['read', 'unknown', 'mutate', 'delete', 'publish', 'deploy', 'send']) {
    const candidate = metadataPayload({ ...metadataInput, state: 'closed', action_descriptor: { toolFamily: 'shell', action } }, undefined, { actionGate: { required: true } });
    const result = actionGate.evaluatePreToolUse(candidate, { host: 'codex', sessionDir, ruleTable: table });
    check(result.kind === 'block' && result.exitCode === 2, `shell family cannot disguise exact Codex PR ${action}`);
    check(result.record && result.record.actionDescriptor.toolFamily === 'mcp', 'known MCP identity is preserved in audit');
  }
  const gateEnvelopes = gate => [
    { actionGate: gate }, { workflowPlan: { actionGate: gate } },
    { routerContract: { workflowPlan: { actionGate: gate } } },
    { harness: { workflowPlan: { actionGate: gate } } },
  ];
  for (let requiredAt = 0; requiredAt < 4; requiredAt++) {
    const optionalHints = Object.assign({}, ...gateEnvelopes({ required: false }));
    const hints = { ...optionalHints, ...gateEnvelopes({ required: true })[requiredAt] };
    const candidate = metadataPayload(metadataInput, undefined, hints);
    const result = actionGate.evaluatePreToolUse(candidate, { host: 'codex', sessionDir, ruleTable: table });
    check(result.kind === 'block' && result.exitCode === 2, `required hint envelope ${requiredAt} wins over optional envelopes`);
    check(result.record && result.record.routerActionGate.required === true, 'audit retains required hint instead of a conflicting optional hint');
    const creation = { ...candidate, tool_name: 'mcp__github__create_pull_request' };
    check(actionGate.evaluatePreToolUse(creation, { host: 'codex', sessionDir, ruleTable: table }).kind === 'block', 'PR creation still honors the documented explicit required gate');
  }

  const issueCommentTools = [
    'mcp__codex_apps__github__add_comment_to_issue',
    'mcp__codex_apps__github_add_comment_to_issue',
  ];
  const issueCompletedCloseTools = [
    'mcp__codex_apps__github__update_issue',
    'mcp__codex_apps__github_update_issue',
  ];
  const issueCommentInput = { repo_full_name: 'dyphn1/Harness-everything', pr_number: 502, comment: 'routine fixture comment' };
  const issueCloseInput = { repository_full_name: 'dyphn1/Harness-everything', issue_number: 502, state: 'closed', state_reason: 'completed' };
  const issuePayload = (tool, input, id, extra = {}) => ({
    ...payload('', { tool, toolUseId: id }),
    tool_name: tool,
    tool_input: input,
    ...extra,
  });

  for (const [tools, input, id, expectedRule, operation] of [
    [issueCommentTools, issueCommentInput, 'issue-comment-positive', 'routine-issue-comment', 'Issue comment'],
    [issueCompletedCloseTools, issueCloseInput, 'issue-close-positive', 'routine-issue-completed-close', 'Issue completed-close'],
  ]) {
    for (const tool of tools) {
      const candidate = issuePayload(tool, input, id + '-' + tools.indexOf(tool));
      const result = actionGate.evaluatePreToolUse(candidate, { host: 'codex', sessionDir, ruleTable: table });
      check(result.kind === 'allow' && result.exitCode === 0 && result.stdout === null, operation + ' exact Codex tool defers to host');
      check(result.record && result.record.disposition === 'deferred-to-host' && result.record.matchedRule === expectedRule, operation + ' records its distinct host-deferred id');
      const descriptor = result.descriptor || (result.record && result.record.actionDescriptor);
      check(descriptor && descriptor.action === 'mutate' && descriptor.classification === 'gated', operation + ' remains a gated mutation');
      check(!Object.prototype.hasOwnProperty.call(result, 'permissionDecision'), operation + ' emits no Harness permission decision');
    }
  }

  const issueInvalidInputs = [
    ['comment null arguments', issueCommentTools[0], null],
    ['comment missing repo selector', issueCommentTools[0], { pr_number: 502, comment: 'comment' }],
    ['comment empty repo selector', issueCommentTools[0], { ...issueCommentInput, repo_full_name: ' ' }],
    ['comment ownerless repo selector', issueCommentTools[0], { ...issueCommentInput, repo_full_name: 'repo-only' }],
    ['comment wrong repo selector type', issueCommentTools[0], { ...issueCommentInput, repo_full_name: 502 }],
    ['comment invalid issue selector', issueCommentTools[0], { ...issueCommentInput, pr_number: 0 }],
    ['comment fractional issue selector', issueCommentTools[0], { ...issueCommentInput, pr_number: 1.5 }],
    ['comment string issue selector', issueCommentTools[0], { ...issueCommentInput, pr_number: '502' }],
    ['comment missing text', issueCommentTools[0], { ...issueCommentInput, comment: '' }],
    ['comment whitespace text', issueCommentTools[0], { ...issueCommentInput, comment: '  ' }],
    ['comment invalid text type', issueCommentTools[0], { ...issueCommentInput, comment: null }],
    ['comment extra null key', issueCommentTools[0], { ...issueCommentInput, unknown: null }],
    ['close missing repo selector', issueCompletedCloseTools[0], { issue_number: 502, state: 'closed', state_reason: 'completed' }],
    ['close missing issue selector', issueCompletedCloseTools[0], { ...issueCloseInput, issue_number: null }],
    ['close empty repo selector', issueCompletedCloseTools[0], { ...issueCloseInput, repository_full_name: '' }],
    ['close ownerless repo selector', issueCompletedCloseTools[0], { ...issueCloseInput, repository_full_name: 'repo-only' }],
    ['close wrong repo selector type', issueCompletedCloseTools[0], { ...issueCloseInput, repository_full_name: 502 }],
    ['close string issue selector', issueCompletedCloseTools[0], { ...issueCloseInput, issue_number: '502' }],
    ['close wrong state', issueCompletedCloseTools[0], { ...issueCloseInput, state: 'open' }],
    ['close reopened state', issueCompletedCloseTools[0], { ...issueCloseInput, state: 'reopened' }],
    ['close wrong reason', issueCompletedCloseTools[0], { ...issueCloseInput, state_reason: 'not_planned' }],
    ['close duplicate reason', issueCompletedCloseTools[0], { ...issueCloseInput, state_reason: 'duplicate' }],
    ['close reopened reason', issueCompletedCloseTools[0], { ...issueCloseInput, state_reason: 'reopened' }],
    ['close null reason', issueCompletedCloseTools[0], { ...issueCloseInput, state_reason: null }],
    ['close missing state', issueCompletedCloseTools[0], { repository_full_name: issueCloseInput.repository_full_name, issue_number: 502, state_reason: 'completed' }],
    ['close missing reason', issueCompletedCloseTools[0], { repository_full_name: issueCloseInput.repository_full_name, issue_number: 502, state: 'closed' }],
    ['close null extra key', issueCompletedCloseTools[0], { ...issueCloseInput, title: null }],
  ];
  for (const [name, tool, input] of issueInvalidInputs) {
    const result = actionGate.evaluatePreToolUse(issuePayload(tool, input, 'issue-invalid-' + name.replace(/[^a-z0-9]+/gi, '-')), {
      host: 'codex', sessionDir, ruleTable: table,
    });
    check(result.kind === 'block' && result.exitCode === 2 && result.record.disposition === 'rejected'
      && result.rule && result.rule.id === 'structured-mutate', name + ' remains gated');
  }
  for (const key of ['title', 'body', 'labels', 'assignees', 'milestone']) {
    const input = { ...issueCloseInput, [key]: null };
    const result = actionGate.evaluatePreToolUse(issuePayload(issueCompletedCloseTools[0], input, 'issue-close-extra-' + key), {
      host: 'codex', sessionDir, ruleTable: table,
    });
    check(result.kind === 'block' && result.exitCode === 2, 'completed-close rejects extra ' + key + ' even when null');
  }

  for (const tool of [
    'add_comment_to_issue',
    'mcp__github__add_comment_to_issue',
    'mcp__codex_apps__github__add_comment_to_issues',
    'mcp__codex_apps__github_add_comment_to_issue_extra',
    'mcp__demo__add_comment_to_issue',
    'mcp__codex_apps__github__foo_add_comment_to_issue',
    'mcp__github__update_issue',
    'mcp__codex_apps__github_update_issues',
    'local__mcp__codex_apps__github_update_issue',
  ]) {
    const input = tool.includes('comment') ? issueCommentInput : issueCloseInput;
    const result = actionGate.evaluatePreToolUse(issuePayload(tool, input, 'issue-spoof-' + tool.replace(/[^a-z0-9]+/gi, '-')), {
      host: 'codex', sessionDir, ruleTable: table,
    });
    check(result.kind === 'block' && result.exitCode === 2, 'near-match or other provider ' + tool + ' stays gated');
  }

  for (const action of ['delete', 'publish', 'deploy', 'send']) {
    const candidate = issuePayload(issueCommentTools[0], issueCommentInput, 'issue-high-risk-' + action, {
      action_descriptor: { toolFamily: 'shell', action },
    });
    const result = actionGate.evaluatePreToolUse(candidate, { host: 'codex', sessionDir, ruleTable: table });
    check(result.kind === 'block' && result.exitCode === 2, 'explicit higher-risk ' + action + ' descriptor stays gated');
    check(result.record.actionDescriptor.toolFamily === 'mcp', 'actual Issue tool identity overrides a spoofed shell family');
  }
  for (const action of ['read', 'unknown']) {
    const candidate = issuePayload(issueCommentTools[0], issueCommentInput, 'issue-downgrade-' + action, {
      action_descriptor: { toolFamily: 'shell', action },
    });
    const result = actionGate.evaluatePreToolUse(candidate, { host: 'codex', sessionDir, ruleTable: table });
    check(result.kind === 'allow' && result.record.matchedRule === 'routine-issue-comment'
      && result.record.actionDescriptor.toolFamily === 'mcp' && result.record.actionDescriptor.action === 'mutate',
    'explicit ' + action + ' descriptor cannot downgrade the exact Issue mutation');
  }

  for (const host of ['claude', 'opencode', 'unknown']) {
    const candidate = issuePayload(issueCommentTools[0], issueCommentInput, 'issue-host-' + host);
    const result = actionGate.evaluatePreToolUse(candidate, { host, sessionDir, ruleTable: table });
    check(result.rule && result.rule.id === 'structured-mutate', host + ' issue comment keeps its existing mutation gate');
  }

  for (const operation of [
    [issueCommentTools[0], issueCommentInput, 'comment'],
    [issueCompletedCloseTools[0], issueCloseInput, 'close'],
  ]) {
    for (let requiredAt = 0; requiredAt < 4; requiredAt++) {
      const optionalHints = Object.assign({}, ...gateEnvelopes({ required: false }));
      const hints = { ...optionalHints, ...gateEnvelopes({ required: true })[requiredAt] };
      const candidate = issuePayload(operation[0], operation[1], 'issue-required-' + operation[2] + '-' + requiredAt, hints);
      const result = actionGate.evaluatePreToolUse(candidate, { host: 'codex', sessionDir, ruleTable: table });
      check(result.kind === 'block' && result.exitCode === 2 && result.record.disposition === 'rejected', 'required actionGate envelope ' + requiredAt + ' wins for issue ' + operation[2]);
    }
  }

  const issueAuditCases = [
    [issueCommentTools[0], { ...issueCommentInput, comment: 'audit comment one' }, 'issue-audit-one', 'success'],
    [issueCommentTools[0], { ...issueCommentInput, comment: 'audit comment two' }, 'issue-audit-two', 'failure'],
    [issueCompletedCloseTools[0], issueCloseInput, 'issue-audit-close-success', 'success'],
    [issueCompletedCloseTools[0], issueCloseInput, 'issue-audit-close-failure', 'failure'],
  ];
  const issueAuditPres = issueAuditCases.map(([tool, input, id]) => {
    const candidate = issuePayload(tool, input, id);
    return { candidate, result: actionGate.evaluatePreToolUse(candidate, { host: 'codex', sessionDir, ruleTable: table }) };
  });
  for (let index = 0; index < issueAuditCases.length; index++) {
    const [tool, input, id, outcome] = issueAuditCases[index];
    const { candidate, result } = issueAuditPres[index];
    check(result.record && result.record.disposition === 'deferred-to-host', id + ' has an independent pre-action audit record');
    check(result.record && result.record.commandHash === actionGate.hashExact(actionGate.exactPayloadText(candidate)), id + ' records the exact payload hash');
    check(result.record && !JSON.stringify(result.record).includes(input.comment || 'routine fixture comment'), id + ' audit does not persist comment text');
    const post = actionGate.finalizeExecution(candidate, outcome, { sessionDir });
    check(post.record && post.record.disposition === 'executed' && post.record.executionOutcome === outcome, id + ' PostToolUse outcome is accurate');
    check(post.record && Boolean(post.record.executionFailure) === (outcome === 'failure'), id + ' failure flag matches outcome');
  }
  check(issueAuditPres[0].result.record.commandHash !== issueAuditPres[1].result.record.commandHash, 'different issue comments have different audit hashes');
  const alteredIssue = {
    ...issueAuditPres[0].candidate,
    tool_input: { ...issueAuditPres[0].candidate.tool_input, comment: 'changed after PreToolUse' },
  };
  check(actionGate.finalizeExecution(alteredIssue, 'success', { sessionDir }).record.disposition === 'integrity-violation', 'changed issue payload cannot reuse a deferred audit record');
  const unexecutedIssue = issuePayload(issueCommentTools[0], { ...issueCommentInput, comment: 'never executed' }, 'issue-unexecuted-stop');
  actionGate.evaluatePreToolUse(unexecutedIssue, { host: 'codex', sessionDir, ruleTable: table });
  const issueStop = actionGate.rejectPendingAtStop(unexecutedIssue, { sessionDir });
  check(issueStop.rejected > 0 && readAudit(sessionDir, unexecutedIssue.tool_use_id).disposition === 'rejected', 'Stop rejects an unexecuted issue deferral');

  // Codex routine Issue creation (host-deferred)
  const issueCreateTools = [
    'mcp__codex_apps__github__create_issue',
    'mcp__codex_apps__github_create_issue',
    'mcp__github__create_issue',
  ];
  const issueCreateInput = {
    repository_full_name: 'dyphn1/Harness-everything',
    title: 'Private fixture issue title',
    body: 'Private fixture issue body',
  };
  for (const tool of issueCreateTools) {
    const candidate = issuePayload(tool, issueCreateInput, 'issue-create-positive-' + issueCreateTools.indexOf(tool));
    const result = actionGate.evaluatePreToolUse(candidate, { host: 'codex', sessionDir, ruleTable: table });
    check(result.kind === 'allow' && result.exitCode === 0 && result.stdout === null, 'Issue create exact Codex MCP tool ' + tool + ' defers to host');
    check(result.record && result.record.disposition === 'deferred-to-host' && result.record.matchedRule === 'routine-issue-create', 'Issue create records routine-issue-create host-deferred id');
    const descriptor = result.descriptor || (result.record && result.record.actionDescriptor);
    check(descriptor && descriptor.action === 'mutate' && descriptor.classification === 'gated', 'Issue create remains a gated mutation');
    check(!Object.prototype.hasOwnProperty.call(result, 'permissionDecision'), 'Issue create emits no Harness permission decision');
    check(!JSON.stringify(result.record).includes('Private fixture issue title') && !JSON.stringify(result.record).includes('Private fixture issue body'), 'Issue create audit does not persist raw title or body');
  }
  for (const [label, input] of [
    ['repo_full_name selector', { repo_full_name: 'dyphn1/Harness-everything', title: 'Minimal title' }],
    ['owner+repo selector', { owner: 'dyphn1', repo: 'Harness-everything', title: 'Owner repo title', body: '' }],
    ['full optional fields', {
      repository_full_name: 'dyphn1/Harness-everything',
      title: 'Full fields title',
      body: 'Issue body',
      labels: ['bug', 'p2'],
      assignees: ['dyphn1'],
      milestone: 7,
    }],
    ['empty labels and assignees arrays', {
      repository_full_name: 'dyphn1/Harness-everything',
      title: 'Empty arrays title',
      labels: [],
      assignees: [],
    }],
  ]) {
    const candidate = issuePayload(issueCreateTools[0], input, 'issue-create-shape-' + label.replace(/[^a-z0-9]+/gi, '-'));
    const result = actionGate.evaluatePreToolUse(candidate, { host: 'codex', sessionDir, ruleTable: table });
    check(result.kind === 'allow' && result.exitCode === 0 && result.record && result.record.matchedRule === 'routine-issue-create', 'Issue create accepts ' + label);
  }

  const issueCreateInvalidInputs = [
    ['create null input', null],
    ['create array input', []],
    ['create empty input', {}],
    ['create missing repo selector', { title: 'No repo' }],
    ['create ownerless repository_full_name', { repository_full_name: 'repo-only', title: 'Ownerless' }],
    ['create nested slash repository_full_name', { repository_full_name: 'a/b/c', title: 'Nested' }],
    ['create ownerless repo_full_name', { repo_full_name: 'repo-only', title: 'Ownerless' }],
    ['create owner without repo', { owner: 'dyphn1', title: 'Missing repo' }],
    ['create repo without owner', { repo: 'Harness-everything', title: 'Missing owner' }],
    ['create owner with slash', { owner: 'dyphn1/sub', repo: 'Harness-everything', title: 'Bad owner' }],
    ['create conflicting selectors full+owner', { repository_full_name: 'dyphn1/Harness-everything', owner: 'dyphn1', repo: 'Harness-everything', title: 'Conflict' }],
    ['create conflicting selectors full+repo_full_name', { repository_full_name: 'dyphn1/Harness-everything', repo_full_name: 'dyphn1/Harness-everything', title: 'Conflict' }],
    ['create missing title', { repository_full_name: 'dyphn1/Harness-everything', body: 'No title' }],
    ['create empty title', { repository_full_name: 'dyphn1/Harness-everything', title: '' }],
    ['create whitespace title', { repository_full_name: 'dyphn1/Harness-everything', title: '   ' }],
    ['create non-string title', { repository_full_name: 'dyphn1/Harness-everything', title: 123 }],
    ['create null body', { ...issueCreateInput, body: null }],
    ['create non-string body', { ...issueCreateInput, body: { text: 'obj' } }],
    ['create non-array labels', { ...issueCreateInput, labels: 'bug' }],
    ['create null labels', { ...issueCreateInput, labels: null }],
    ['create empty string label', { ...issueCreateInput, labels: ['bug', ''] }],
    ['create non-string label', { ...issueCreateInput, labels: [1] }],
    ['create null assignees', { ...issueCreateInput, assignees: null }],
    ['create whitespace assignee', { ...issueCreateInput, assignees: [' '] }],
    ['create zero milestone', { ...issueCreateInput, milestone: 0 }],
    ['create fractional milestone', { ...issueCreateInput, milestone: 1.5 }],
    ['create string milestone', { ...issueCreateInput, milestone: '3' }],
    ['create null milestone', { ...issueCreateInput, milestone: null }],
    ['create extra state key', { ...issueCreateInput, state: 'closed' }],
    ['create extra null unknown key', { ...issueCreateInput, unknown: null }],
    ['create extra draft key', { ...issueCreateInput, draft: true }],
    ['create input action_descriptor key', { ...issueCreateInput, action_descriptor: { action: 'delete' } }],
  ];
  for (const [name, input] of issueCreateInvalidInputs) {
    const result = actionGate.evaluatePreToolUse(issuePayload(issueCreateTools[0], input, 'issue-create-invalid-' + name.replace(/[^a-z0-9]+/gi, '-')), {
      host: 'codex', sessionDir, ruleTable: table,
    });
    check(result.kind === 'block' && result.exitCode === 2 && result.record.disposition === 'rejected', name + ' remains gated');
  }

  for (const tool of [
    'create_issue',
    'mcp__codex_apps__github__create_issues',
    'mcp__codex_apps__github_create_issue_extra',
    'mcp__demo__foo_create_issue',
    'mcp__demo__create_issue_and_delete',
    'mcp__demo__delete_create_issue',
    'local__mcp__codex_apps__github_create_issue',
    'mcp____create_issue',
  ]) {
    const result = actionGate.evaluatePreToolUse(issuePayload(tool, issueCreateInput, 'issue-create-spoof-' + tool.replace(/[^a-z0-9]+/gi, '-')), {
      host: 'codex', sessionDir, ruleTable: table,
    });
    check(result.kind === 'block' && result.exitCode === 2, 'near-match or non-MCP ' + tool + ' stays gated');
  }

  for (const tool of [
    'mcp__demo__create_issue',
    'mcp__get_provider__create_issue',
    'mcp__linear__create_issue',
  ]) {
    const validUnknownProvider = issuePayload(tool, issueCreateInput, 'issue-create-unknown-provider-' + tool.replace(/[^a-z0-9]+/gi, '-'));
    const result = actionGate.evaluatePreToolUse(validUnknownProvider, { host: 'codex', sessionDir, ruleTable: table });
    check(result.kind === 'block' && result.exitCode === 2 && result.record.disposition === 'rejected'
      && result.rule && result.rule.id === 'structured-mutate',
    'unknown provider ' + tool + ' with valid input stays gated');
    check(result.record.actionDescriptor.toolFamily === 'mcp'
      && result.record.actionDescriptor.action === 'mutate'
      && result.record.actionDescriptor.classification === 'gated',
    'unknown provider ' + tool + ' stays classified as a gated mcp mutation');

    for (const action of ['read', 'unknown']) {
      const downgradeAttempt = issuePayload(tool, issueCreateInput, 'issue-create-unknown-downgrade-' + tool.replace(/[^a-z0-9]+/gi, '-') + '-' + action, {
        action_descriptor: { toolFamily: 'shell', action },
      });
      const downgradeResult = actionGate.evaluatePreToolUse(downgradeAttempt, { host: 'codex', sessionDir, ruleTable: table });
      check(downgradeResult.kind === 'block' && downgradeResult.exitCode === 2
        && downgradeResult.rule && downgradeResult.rule.id === 'structured-mutate'
        && downgradeResult.record.actionDescriptor.toolFamily === 'mcp'
        && downgradeResult.record.actionDescriptor.action === 'mutate'
        && downgradeResult.record.actionDescriptor.classification === 'gated',
      'unknown provider ' + tool + ' cannot be downgraded by explicit ' + action + ' descriptor');
    }
  }

  const misleadingCreateProvider = issuePayload('mcp__get_provider__create_issue', { ...issueCreateInput, unknown: true }, 'issue-create-get-provider');
  check(actionGate.evaluatePreToolUse(misleadingCreateProvider, { host: 'codex', sessionDir, ruleTable: table }).kind === 'block', 'provider namespace read token cannot downgrade exact create_issue mutation');

  for (const action of ['delete', 'publish', 'deploy', 'send']) {
    const candidate = issuePayload(issueCreateTools[0], issueCreateInput, 'issue-create-high-risk-' + action, {
      action_descriptor: { toolFamily: 'shell', action },
    });
    const result = actionGate.evaluatePreToolUse(candidate, { host: 'codex', sessionDir, ruleTable: table });
    check(result.kind === 'block' && result.exitCode === 2, 'create_issue explicit higher-risk ' + action + ' descriptor stays gated');
    check(result.record.actionDescriptor.toolFamily === 'mcp', 'actual create_issue tool identity overrides a spoofed shell family');
  }
  for (const action of ['read', 'unknown']) {
    const candidate = issuePayload(issueCreateTools[0], issueCreateInput, 'issue-create-downgrade-' + action, {
      action_descriptor: { toolFamily: 'shell', action },
    });
    const result = actionGate.evaluatePreToolUse(candidate, { host: 'codex', sessionDir, ruleTable: table });
    check(result.kind === 'allow' && result.record.matchedRule === 'routine-issue-create'
      && result.record.actionDescriptor.toolFamily === 'mcp' && result.record.actionDescriptor.action === 'mutate',
    'create_issue explicit ' + action + ' descriptor cannot downgrade the exact Issue creation mutation');
    const blocked = issuePayload(issueCreateTools[0], { ...issueCreateInput, unknown: true }, 'issue-create-downgrade-blocked-' + action, {
      action_descriptor: { toolFamily: 'shell', action },
    });
    check(actionGate.evaluatePreToolUse(blocked, { host: 'codex', sessionDir, ruleTable: table }).kind === 'block',
      'create_issue explicit ' + action + ' descriptor cannot bypass invalid-input gate');
  }

  for (const host of ['claude', 'opencode', 'unknown']) {
    const candidate = issuePayload(issueCreateTools[0], issueCreateInput, 'issue-create-host-' + host);
    const result = actionGate.evaluatePreToolUse(candidate, { host, sessionDir, ruleTable: table });
    check(result.rule && result.rule.id === 'structured-mutate', host + ' create_issue keeps its existing mutation gate');
  }

  for (let requiredAt = 0; requiredAt < 4; requiredAt++) {
    const optionalHints = Object.assign({}, ...gateEnvelopes({ required: false }));
    const hints = { ...optionalHints, ...gateEnvelopes({ required: true })[requiredAt] };
    const candidate = issuePayload(issueCreateTools[0], issueCreateInput, 'issue-create-required-' + requiredAt, hints);
    const result = actionGate.evaluatePreToolUse(candidate, { host: 'codex', sessionDir, ruleTable: table });
    check(result.kind === 'block' && result.exitCode === 2 && result.record.disposition === 'rejected', 'required actionGate envelope ' + requiredAt + ' wins for issue create');
  }

  const issueCreateAuditOne = issuePayload(issueCreateTools[0], { ...issueCreateInput, title: 'Audit title one', body: 'Audit body one' }, 'issue-create-audit-one');
  const issueCreateAuditTwo = issuePayload(issueCreateTools[1], { ...issueCreateInput, title: 'Audit title two', body: 'Audit body two' }, 'issue-create-audit-two');
  const preCreateOne = actionGate.evaluatePreToolUse(issueCreateAuditOne, { host: 'codex', sessionDir, ruleTable: table });
  const preCreateTwo = actionGate.evaluatePreToolUse(issueCreateAuditTwo, { host: 'codex', sessionDir, ruleTable: table });
  check(preCreateOne.record.commandHash !== preCreateTwo.record.commandHash, 'different create_issue payloads have different audit hashes');
  const postCreateOne = actionGate.finalizeExecution(issueCreateAuditOne, 'success', { sessionDir });
  check(postCreateOne.record.disposition === 'executed' && postCreateOne.record.executionOutcome === 'success' && !postCreateOne.record.executionFailure, 'create_issue PostToolUse success is recorded');
  const postCreateTwo = actionGate.finalizeExecution(issueCreateAuditTwo, 'failure', { sessionDir });
  check(postCreateTwo.record.disposition === 'executed' && postCreateTwo.record.executionOutcome === 'failure' && postCreateTwo.record.executionFailure === true, 'create_issue PostToolUse failure is recorded');
  const alteredCreate = { ...issueCreateAuditOne, tool_input: { ...issueCreateAuditOne.tool_input, title: 'Tampered after PreToolUse' } };
  check(actionGate.finalizeExecution(alteredCreate, 'success', { sessionDir }).record.disposition === 'integrity-violation', 'changed create_issue payload cannot reuse a deferred audit record');
  const unexecutedCreate = issuePayload(issueCreateTools[0], { ...issueCreateInput, title: 'Never executed issue' }, 'issue-create-unexecuted-stop');
  actionGate.evaluatePreToolUse(unexecutedCreate, { host: 'codex', sessionDir, ruleTable: table });
  const createStop = actionGate.rejectPendingAtStop(unexecutedCreate, { sessionDir });
  check(createStop.rejected > 0 && readAudit(sessionDir, unexecutedCreate.tool_use_id).disposition === 'rejected', 'Stop rejects an unexecuted create_issue deferral');


} catch (err) {
  console.error(err.stack || err.message);
  failed++;
} finally {
  cleanTemp(tempRoot);
}

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: action-gate phase 5 (${failed} failure${failed === 1 ? '' : 's'})`);
process.exit(failed === 0 ? 0 : 1);

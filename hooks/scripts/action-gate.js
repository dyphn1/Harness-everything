#!/usr/bin/env node
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  getWorkspaceRoot,
  getSessionDir,
} = require('./lib/harness-state');
const RULES_PATH = process.env.HARNESS_ACTION_GATE_RULES_PATH || path.join(__dirname, 'action-gate-rules.json');
const ASK_CAPABLE_HOSTS = new Set(['claude']);
const VALID_SCOPES = new Set(['always', 'outside-scratch']);
const POLICY_ENV = 'HARNESS_ACTION_GATE_POLICY';
const DEFER_POLICY = 'defer-to-host';
const ALWAYS_ASK_POLICY = 'always-ask';
const STRUCTURED_GATED_ACTIONS = new Set(['delete', 'publish', 'deploy', 'send', 'mutate']);
const STRUCTURED_SAFE_ACTIONS = new Set(['read']);

// Fail-safe defaults are used only when the configured table is missing or
// invalid. A valid-but-empty table stays empty so CI can catch policy erasure.
const BUILTIN_RULES = [
  ['git-force-push', ['Bash', 'PowerShell'], '(?:^|[;&|\\n]\\s*)git\\s+(?:(?:-C|-c)\\s+\\S+\\s+|-\\S+\\s+)*push\\b(?=[^\\r\\n;&|]*(?:--force(?:-with-lease)?\\b|-[A-Za-z]*f[A-Za-z]*\\b|\\s\\+[^\\s;&|]+))', 'i', 'Force-pushing can rewrite remote history.', 'always'],
  ['git-reset-hard', ['Bash', 'PowerShell'], '(?:^|[;&|\\n]\\s*)git\\s+(?:(?:-C|-c)\\s+\\S+\\s+|-\\S+\\s+)*reset\\b[^\\r\\n;&|]*--hard\\b', 'i', 'git reset --hard can discard local work.', 'always'],
  ['git-clean-force-delete', ['Bash', 'PowerShell'], '(?:^|[;&|\\n]\\s*)git\\s+(?:(?:-C|-c)\\s+\\S+\\s+|-\\S+\\s+)*clean\\b(?=[^\\r\\n;&|]*\\s-(?:[^\\s]*f|f\\b))(?=[^\\r\\n;&|]*\\s-(?:[^\\s]*d|d\\b))', 'i', 'git clean with force and directory deletion can remove untracked work.', 'always'],
  ['recursive-delete', ['Bash'], '(?:^|[;&|\\n]\\s*)(?:(?:bash|sh)\\s+(?:-\\S+\\s+)*-c\\s+[\\"\']\\s*)?(?:sudo(?:\\s+-\\S+)*\\s+)?rm\\s+(?=[^\\r\\n;&|]*-(?:[^\\s]*r|r\\b))(?=[^\\r\\n;&|]*-(?:[^\\s]*f|f\\b))', 'i', 'Recursive forced deletion outside approved scratch space is destructive.', 'outside-scratch'],
  ['powershell-recursive-force-delete', ['PowerShell'], '(?:^|[;&|\\n]\\s*)(?:Remove-Item|ri|rm)\\b(?=[^\\r\\n;|]*-(?:Recurse|r)\\b)(?=[^\\r\\n;|]*-(?:Force|fo)\\b)', 'i', 'PowerShell recursive forced deletion outside approved scratch space is destructive.', 'outside-scratch'],
  ['sql-destructive-ddl', ['Bash', 'PowerShell'], '(?:^|[;&|\\n]\\s*)(?:(?:psql|mysql|sqlcmd|sqlite3)\\b[^\\r\\n;&|]*)?\\b(?:DROP\\s+(?:TABLE|DATABASE|SCHEMA)|TRUNCATE(?:\\s+TABLE)?)\\b', 'i', 'Destructive SQL DDL can irreversibly remove production data or schema state.', 'always'],
  ['package-publish', ['Bash', 'PowerShell'], '(?:^|[;&|\\n]\\s*)(?:sudo\\s+)?(?:npm|pnpm|yarn|cargo|twine)\\s+publish\\b', 'i', 'Publishing creates an external package/release side effect.', 'always'],
  ['github-release-create', ['Bash', 'PowerShell'], '(?:^|[;&|\\n]\\s*)gh\\s+release\\s+create\\b', 'i', 'Creating a GitHub release is an external irreversible publication action.', 'always'],
  ['production-deploy', ['Bash', 'PowerShell'], '(?:^|[;&|\\n]\\s*)(?:kubectl\\s+apply|helm\\s+(?:upgrade|install)|terraform\\s+apply|vercel\\s+deploy|fly\\s+deploy|gcloud\\s+run\\s+deploy|(?:npm|pnpm|yarn)\\s+(?:run\\s+)?deploy|deploy\\s+to\\s+(?:prod|production|live))\\b', 'i', 'Deployment changes an external environment and requires explicit approval.', 'always'],
].map(([id, tools, pattern, flags, reason, scope]) => ({ id, tools, pattern, flags, reason, scope }));

function hashExact(value) {
  return crypto.createHash('sha256').update(String(value || ''), 'utf8').digest('hex');
}

function toolNameOf(payload) {
  return String((payload && (payload.tool_name || payload.toolName)) || '');
}

function hookEventOf(payload) {
  return String((payload && (payload.hook_event_name || payload.hookEventName)) || 'PreToolUse');
}

function toolInputOf(payload) {
  return (payload && (payload.tool_input || payload.toolInput || payload.input)) || {};
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== 'object') return value;
  // Use a null-prototype accumulator so an own `__proto__` key is stored as data
  // instead of mutating the accumulator's prototype (which would drop it).
  return Object.keys(value).sort().reduce((acc, key) => {
    acc[key] = stableValue(value[key]);
    return acc;
  }, Object.create(null));
}

function exactPayloadText(payload) {
  const input = toolInputOf(payload);
  const tool = toolNameOf(payload);
  if (tool === 'Bash' || tool === 'PowerShell') return String(input.command || '');
  if (tool === 'apply_patch') return String(input.patch || input.command || input.content || '');
  return JSON.stringify(stableValue(input));
}

const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isGatedClaim = claim => STRUCTURED_GATED_ACTIONS.has(String(claim?.action || '').toLowerCase());

// The model writes the tool input. What it says about its own action counts only where nothing else
// already says the action is gated: it may tighten the gate, never loosen or relabel it.
function explicitActionDescriptor(payload) {
  const input = toolInputOf(payload);
  const declared = [
    payload && (payload.action_descriptor || payload.actionDescriptor),
    payload && payload.harness && (payload.harness.action_descriptor || payload.harness.actionDescriptor),
  ].find(isObject) || null;
  const claim = input && (input.action_descriptor || input.actionDescriptor);
  if (!isObject(claim) || !isGatedClaim(claim) || isGatedClaim(declared)) return declared;
  const { toolFamily, action, ...rest } = claim;
  const byName = inferStructuredAction(toolNameOf(payload), null);
  // `mutate` is the general case, so a more exact claim may replace it.
  return { ...rest, action: STRUCTURED_GATED_ACTIONS.has(byName) && byName !== 'mutate' ? byName : action };
}

function inferToolFamily(tool, explicit) {
  if (explicit && ['shell', 'mcp', 'local-function'].includes(explicit.toolFamily)) return explicit.toolFamily;
  if (tool === 'Bash' || tool === 'PowerShell') return 'shell';
  if (/^mcp(?:__|_)/i.test(tool)) return 'mcp';
  return 'local-function';
}

function inferStructuredAction(tool, explicit) {
  const requested = explicit && String(explicit.action || '').toLowerCase();
  if (['read', 'delete', 'publish', 'deploy', 'send', 'mutate', 'unknown'].includes(requested)) return requested;
  const name = String(tool || '').toLowerCase();
  if (/(?:^|[_-])(get|list|read|search|find|fetch|show|inspect)(?:$|[_-])/.test(name)) return 'read';
  if (/(?:delete|remove|destroy|drop|purge)/.test(name)) return 'delete';
  if (/(?:publish|release_create|create_release|release-publish)/.test(name)) return 'publish';
  if (/(?:deploy|apply_production|promote)/.test(name)) return 'deploy';
  if (/(?:send|email|message|notify|post_message)/.test(name)) return 'send';
  if (/(?:create|update|write|edit|mutate|set_|add_|merge|close_)/.test(name)) return 'mutate';
  return 'unknown';
}

function safeResource(input, explicit) {
  const direct = explicit && explicit.resource;
  if (typeof direct === 'string' && direct.trim()) return direct.trim().slice(0, 200);
  for (const [key, value] of Object.entries(input || {})) {
    if (/token|secret|password|credential|authorization|api[_-]?key/i.test(key)) continue;
    if (!/resource|path|target|repo|repository|channel|issue|file|name|id$/i.test(key)) continue;
    if (typeof value === 'string' || typeof value === 'number') return String(value).slice(0, 200);
  }
  return null;
}

function normalizeActionDescriptor(payload, options = {}) {
  const tool = toolNameOf(payload);
  const input = toolInputOf(payload);
  const explicit = explicitActionDescriptor(payload);
  const codex = detectHost(payload, options.host) === 'codex';
  const codexPrUpdate = codex && isPullRequestUpdateTool(tool);
  const codexIssueMutation = codex && isRoutineIssueTool(tool);
  const protectedMcpMutation = codexPrUpdate || codexIssueMutation;
  const toolFamily = inferToolFamily(tool, protectedMcpMutation ? null : explicit);
  const inferred = inferStructuredAction(tool, explicit);
  const action = protectedMcpMutation && !STRUCTURED_GATED_ACTIONS.has(inferred) ? 'mutate' : inferred;
  const classification = STRUCTURED_GATED_ACTIONS.has(action)
    ? 'gated'
    : (STRUCTURED_SAFE_ACTIONS.has(action) ? 'safe' : 'unknown');
  const reasonCodes = [];
  if (explicit) reasonCodes.push('explicit-structured-action');
  else if (action !== 'unknown') reasonCodes.push('tool-identity-inference');
  else reasonCodes.push('structured-action-unknown');
  return {
    schemaVersion: 1,
    toolFamily,
    toolName: tool,
    action,
    resource: safeResource(input, explicit),
    payloadHash: hashExact(exactPayloadText(payload)),
    classification,
    reasonCodes,
  };
}

function isRoutinePullRequestCreation(toolName) {
  const name = String(toolName || '');
  const segments = name.split('__');
  const last = segments[segments.length - 1];
  return (last === 'create_pull_request' || name === 'create_pull_request');
}

function isPullRequestUpdateTool(name) {
  return name.split('__').pop() === 'update_pull_request' || name === 'mcp__codex_apps__github_update_pull_request';
}

const ISSUE_COMMENT_TOOLS = new Set([
  'mcp__codex_apps__github__add_comment_to_issue',
  'mcp__codex_apps__github_add_comment_to_issue',
]);
const ISSUE_COMPLETED_CLOSE_TOOLS = new Set([
  'mcp__codex_apps__github__update_issue',
  'mcp__codex_apps__github_update_issue',
]);
const ISSUE_CREATE_TOOLS = new Set([
  'mcp__codex_apps__github__create_issue',
  'mcp__codex_apps__github_create_issue',
  'mcp__github__create_issue',
]);
// Issue exceptions require an owner/name repository selector; an ownerless
// name is uncertain and must keep the original gate.
const OWNER_REPO_SELECTOR = /^[^/\s]+\/[^/\s]+$/;
const SINGLE_REPO_SEGMENT = /^[^/\s]+$/;
const ISSUE_CREATE_ALLOWED_KEYS = new Set([
  'repository_full_name',
  'repo_full_name',
  'owner',
  'repo',
  'title',
  'body',
  'labels',
  'assignees',
  'milestone',
]);

function isIssueCreateTool(name) {
  const text = String(name || '');
  if (text === 'mcp__codex_apps__github_create_issue') return true;
  const segments = text.split('__');
  return segments.length >= 3
    && segments[0].toLowerCase() === 'mcp'
    && segments.slice(1, -1).every(Boolean)
    && segments[segments.length - 1] === 'create_issue';
}

function isRoutineIssueTool(name) {
  return ISSUE_COMMENT_TOOLS.has(name) || ISSUE_COMPLETED_CLOSE_TOOLS.has(name) || isIssueCreateTool(name);
}

function hasExactKeys(input, expected) {
  const keys = Object.keys(input);
  return keys.length === expected.length && expected.every(key => Object.prototype.hasOwnProperty.call(input, key));
}

function isNonEmptyStringArray(value) {
  return Array.isArray(value) && value.every(item => typeof item === 'string' && item.trim() !== '');
}

function hasValidRepoSelector(input) {
  const hasRepositoryFullName = Object.prototype.hasOwnProperty.call(input, 'repository_full_name');
  const hasRepoFullName = Object.prototype.hasOwnProperty.call(input, 'repo_full_name');
  const hasOwner = Object.prototype.hasOwnProperty.call(input, 'owner');
  const hasRepo = Object.prototype.hasOwnProperty.call(input, 'repo');

  const selectorForms = (hasRepositoryFullName ? 1 : 0)
    + (hasRepoFullName ? 1 : 0)
    + ((hasOwner || hasRepo) ? 1 : 0);
  if (selectorForms !== 1) return false;

  if (hasRepositoryFullName) {
    return typeof input.repository_full_name === 'string' && OWNER_REPO_SELECTOR.test(input.repository_full_name);
  }
  if (hasRepoFullName) {
    return typeof input.repo_full_name === 'string' && OWNER_REPO_SELECTOR.test(input.repo_full_name);
  }
  return hasOwner && hasRepo
    && typeof input.owner === 'string' && SINGLE_REPO_SEGMENT.test(input.owner)
    && typeof input.repo === 'string' && SINGLE_REPO_SEGMENT.test(input.repo);
}

function isRoutineIssueCreation(payload) {
  if (!ISSUE_CREATE_TOOLS.has(toolNameOf(payload))) return false;
  const input = toolInputOf(payload);
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const keys = Object.keys(input);
  if (!keys.every(key => ISSUE_CREATE_ALLOWED_KEYS.has(key))) return false;
  if (!hasValidRepoSelector(input)) return false;
  if (typeof input.title !== 'string' || input.title.trim() === '') return false;
  if (Object.prototype.hasOwnProperty.call(input, 'body') && typeof input.body !== 'string') return false;
  if (Object.prototype.hasOwnProperty.call(input, 'labels') && !isNonEmptyStringArray(input.labels)) return false;
  if (Object.prototype.hasOwnProperty.call(input, 'assignees') && !isNonEmptyStringArray(input.assignees)) return false;
  if (Object.prototype.hasOwnProperty.call(input, 'milestone')
      && (!Number.isSafeInteger(input.milestone) || input.milestone <= 0)) return false;
  return true;
}

function isRoutineIssueComment(payload) {
  const input = toolInputOf(payload);
  return ISSUE_COMMENT_TOOLS.has(toolNameOf(payload))
    && input && typeof input === 'object' && !Array.isArray(input)
    && hasExactKeys(input, ['repo_full_name', 'pr_number', 'comment'])
    && typeof input.repo_full_name === 'string' && input.repo_full_name.trim() !== ''
    && OWNER_REPO_SELECTOR.test(input.repo_full_name)
    && Number.isSafeInteger(input.pr_number) && input.pr_number > 0
    && typeof input.comment === 'string' && input.comment.trim() !== '';
}

function isRoutineIssueCompletedClose(payload) {
  const input = toolInputOf(payload);
  return ISSUE_COMPLETED_CLOSE_TOOLS.has(toolNameOf(payload))
    && input && typeof input === 'object' && !Array.isArray(input)
    && hasExactKeys(input, ['repository_full_name', 'issue_number', 'state', 'state_reason'])
    && typeof input.repository_full_name === 'string' && input.repository_full_name.trim() !== ''
    && OWNER_REPO_SELECTOR.test(input.repository_full_name)
    && Number.isSafeInteger(input.issue_number) && input.issue_number > 0
    && input.state === 'closed' && input.state_reason === 'completed';
}

function isPullRequestMetadataUpdate(payload) {
  if (!isPullRequestUpdateTool(toolNameOf(payload))) return false;
  const input = toolInputOf(payload);
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const keys = Object.keys(input);
  const allowed = new Set(['repository_full_name', 'pr_number', 'owner', 'repo', 'pullNumber', 'pull_number', 'title', 'body']);
  return keys.every(key => allowed.has(key))
    && keys.some(key => key === 'title' || key === 'body')
    && keys.filter(key => key === 'title' || key === 'body').every(key => typeof input[key] === 'string');
}

function structuredRule(payload, options = {}) {
  const descriptor = normalizeActionDescriptor(payload, options);
  if (descriptor.toolFamily === 'shell') return { descriptor, rule: null };
  if (descriptor.classification === 'safe') return { descriptor, rule: null };
  // Routine PR creation is a host-deferred mutation, not a Harness-gated one:
  // the generic create=>mutate heuristic must not add an extra challenge. The
  // descriptor stays a mutation (not read/safe). An explicit required
  // actionGate hint still gates it.
  const hint = routerActionGateHint(payload);
  if (isRoutinePullRequestCreation(descriptor.toolName) && descriptor.action === 'mutate' && !(hint && hint.required)) {
    return { descriptor, rule: null };
  }
  if (detectHost(payload, options.host) === 'codex' && descriptor.action === 'mutate'
      && isPullRequestMetadataUpdate(payload) && !(hint && hint.required)) {
    return { descriptor, rule: null, hostDeferred: true };
  }
  if (detectHost(payload, options.host) === 'codex' && descriptor.action === 'mutate'
      && isRoutineIssueComment(payload) && !(hint && hint.required)) {
    return {
      descriptor,
      rule: null,
      hostDeferred: true,
      hostDeferredId: 'routine-issue-comment',
      hostDeferredReason: 'Codex routine Issue comments defer to native task scope and permissions.',
    };
  }
  if (detectHost(payload, options.host) === 'codex' && descriptor.action === 'mutate'
      && isRoutineIssueCompletedClose(payload) && !(hint && hint.required)) {
    return {
      descriptor,
      rule: null,
      hostDeferred: true,
      hostDeferredId: 'routine-issue-completed-close',
      hostDeferredReason: 'Codex routine Issue completed-close operations defer to native task scope and permissions.',
    };
  }
  if (detectHost(payload, options.host) === 'codex' && descriptor.action === 'mutate'
      && isRoutineIssueCreation(payload) && !(hint && hint.required)) {
    return {
      descriptor,
      rule: null,
      hostDeferred: true,
      hostDeferredId: 'routine-issue-create',
      hostDeferredReason: 'Codex routine Issue creation defers to native task scope and permissions.',
    };
  }
  if (descriptor.classification === 'gated') {
    return {
      descriptor,
      rule: {
        id: `structured-${descriptor.action}`,
        reason: `Structured ${descriptor.action} action requires pre-action authorization.`,
      },
    };
  }
  if (hint && hint.required) {
    return {
      descriptor,
      rule: {
        id: 'structured-unknown-required',
        reason: 'The workflow requires an action gate, but this structured tool action is unknown.',
      },
    };
  }
  return { descriptor, rule: null };
}

function validateRule(rule) {
  if (!rule || typeof rule !== 'object' || Array.isArray(rule)) throw new Error('rule must be an object');
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(String(rule.id || ''))) throw new Error('rule id is invalid');
  if (!Array.isArray(rule.tools) || rule.tools.length === 0 || rule.tools.some(tool => typeof tool !== 'string' || !tool)) throw new Error(`${rule.id}: tools must be a non-empty string array`);
  if (typeof rule.pattern !== 'string' || !rule.pattern) throw new Error(`${rule.id}: pattern is required`);
  if (typeof rule.reason !== 'string' || !rule.reason.trim()) throw new Error(`${rule.id}: reason is required`);
  if (!VALID_SCOPES.has(rule.scope || 'always')) throw new Error(`${rule.id}: invalid scope`);
  // Compile during validation so malformed regexes cannot silently disappear.
  new RegExp(rule.pattern, rule.flags || '');
  return { ...rule, scope: rule.scope || 'always', flags: rule.flags || '' };
}

function validateRuleTable(table) {
  if (!table || typeof table !== 'object' || Array.isArray(table)) throw new Error('rule table must be an object');
  if (table.schemaVersion !== 1) throw new Error('unsupported action-gate rule schemaVersion');
  if (!Array.isArray(table.rules)) throw new Error('rules must be an array');
  const seen = new Set();
  const rules = table.rules.map(validateRule);
  for (const rule of rules) {
    if (seen.has(rule.id)) throw new Error(`duplicate rule id: ${rule.id}`);
    seen.add(rule.id);
  }
  return rules;
}

function loadRuleTable(filePath = RULES_PATH) {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return {
      rules: validateRuleTable(parsed),
      source: filePath,
      degraded: false,
      degradationReason: null,
    };
  } catch (err) {
    return {
      rules: BUILTIN_RULES.map(validateRule),
      source: 'builtin-fallback',
      degraded: true,
      degradationReason: `configured-rule-table-unavailable:${err.message}`,
    };
  }
}

function detectHost(payload, override) {
  if (override) return override;
  if (process.env.HARNESS_ACTION_GATE_HOST) return String(process.env.HARNESS_ACTION_GATE_HOST).toLowerCase();
  const declared = payload && (payload.host || payload.platform || (payload.harness && payload.harness.host));
  if (declared) return String(declared).toLowerCase();

  const env = process.env;
  if (env.CLAUDE_PROJECT_DIR || env.CLAUDECODE === '1' || env.CLAUDE_CODE_ENTRYPOINT || env.CLAUDE_CODE === 'true' || env.CLAUDE === '1') return 'claude';
  if (env.CODEX_HOME || env.CODEX === '1' || env.OPENAI_CODEX === '1' || env.PLUGIN_ROOT) return 'codex';

  try {
    const root = getWorkspaceRoot(payload);
    if (fs.existsSync(path.join(root, '.claude', 'settings.json'))) return 'claude';
    if (fs.existsSync(path.join(root, 'AGENTS.md'))) return 'codex';
  } catch (_) {
    // Unknown host is intentionally fail-closed for matched actions.
  }
  return 'unknown';
}

function hostSupportsAsk(host) {
  return ASK_CAPABLE_HOSTS.has(String(host || '').toLowerCase());
}

// A hook "ask" forces a prompt in every Claude Code permission mode, auto mode
// included, so by default the gate returns no decision and leaves the call to
// the session's permission flow (#107). always-ask restores the forced prompt.
function gatePolicy(options = {}) {
  const requested = options.policy || process.env[POLICY_ENV] || DEFER_POLICY;
  return String(requested).toLowerCase() === ALWAYS_ASK_POLICY ? ALWAYS_ASK_POLICY : DEFER_POLICY;
}

function warningOutput(message) {
  return { systemMessage: message };
}

function shellWords(text) {
  const matches = String(text || '').match(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s]+/g) || [];
  return matches.map(token => {
    if ((token.startsWith('"') && token.endsWith('"')) || (token.startsWith("'") && token.endsWith("'"))) return token.slice(1, -1);
    return token;
  });
}

function filterDeleteTargets(tail) {
  return shellWords(tail)
    .filter(token => token && !token.startsWith('-') && !/^(?:--|&&|\|\||[;&|])$/.test(token));
}

function deleteTargets(command, ruleId) {
  const text = String(command || '');
  const tails = [];
  let regex = null;
  if (ruleId === 'recursive-delete') {
    regex = /(?:^|[;&|\n]\s*)(?:sudo(?:\s+-\S+)*\s+)?rm\s+([^;&|\n]+)/ig;
    const wrapper = /(?:^|[;&|\n]\s*)(?:bash|sh)\s+(?:-\S+\s+)*-c\s+(["'])([\s\S]*?)\1/ig;
    let wrapped;
    while ((wrapped = wrapper.exec(text)) !== null) {
      tails.push(...deleteTargets(wrapped[2], ruleId));
      if (wrapped[0].length === 0) wrapper.lastIndex++;
    }
  } else if (ruleId === 'powershell-recursive-force-delete') {
    regex = /(?:^|[;|\n]\s*)(?:Remove-Item|ri|rm)\b([^;|\n]+)/ig;
  }
  if (!regex) return [];

  let match;
  while ((match = regex.exec(text)) !== null) {
    tails.push(match[1]);
    if (match[0].length === 0) regex.lastIndex++;
  }
  return tails.flatMap(filterDeleteTargets);
}

function pathApiFor(value) {
  return /^[A-Za-z]:[\\/]/.test(String(value || '')) ? path.win32 : path;
}

function absoluteTarget(target, cwd) {
  const text = String(target || '');
  if (!text) return null;
  const api = pathApiFor(text) === path.win32 || pathApiFor(cwd) === path.win32 ? path.win32 : path;
  return api.isAbsolute(text) ? api.normalize(text) : api.resolve(cwd || process.cwd(), text);
}

function isWithin(target, root) {
  if (!target || !root) return false;
  const api = pathApiFor(target) === path.win32 || pathApiFor(root) === path.win32 ? path.win32 : path;
  const resolvedTarget = api.resolve(target);
  const resolvedRoot = api.resolve(root);
  const relative = api.relative(resolvedRoot, resolvedTarget);
  if (!relative) return true;
  return relative !== '..' && !relative.startsWith(`..${api.sep}`) && !api.isAbsolute(relative);
}

function scratchRoots(payload, sessionDir) {
  const roots = [os.tmpdir(), path.join(sessionDir, 'scratch')];
  // Git Bash/MSYS exposes the Windows temp area as /tmp (and sometimes
  // /var/tmp). Treat those aliases as scratch on Windows instead of gating a
  // harmless temp cleanup merely because the host path syntax differs.
  if (process.platform === 'win32') roots.push('/tmp', '/var/tmp');
  const declared = payload && (payload.scratchpad_path || payload.scratchpadPath || (payload.harness && payload.harness.scratchpadPath));
  if (declared) roots.push(declared);
  if (process.env.HARNESS_SCRATCH_DIR) roots.push(process.env.HARNESS_SCRATCH_DIR);
  return roots.filter(Boolean);
}

function isStaticDeleteTarget(target) {
  // Relative paths are safe only if the shell will not expand them. When cwd
  // itself is inside scratch space, resolving "$S" as a literal path would
  // incorrectly exempt a potentially destructive operation (#283).
  // Variables, command substitution, globbing and brace/tilde expansion must
  // be treated as unknown, not as a proven scratch location.
  const raw = String(target || '');
  return !raw.startsWith('~') && !['$', '%', '`', '*', '?', '[', ']', '{', '}'].some(marker => raw.includes(marker));
}

function outsideScratchMatchApplies(rule, command, payload, sessionDir) {
  const targets = deleteTargets(command, rule.id);
  if (targets.length === 0) return true; // uncertain target => gate conservatively
  if (targets.some(target => !isStaticDeleteTarget(target))) return true;
  const cwd = (payload && payload.cwd) || process.cwd();
  const roots = scratchRoots(payload, sessionDir);
  return !targets.every(target => {
    const absolute = absoluteTarget(target, cwd);
    return roots.some(root => isWithin(absolute, root));
  });
}

function classify(payload, rules, sessionDir) {
  const tool = toolNameOf(payload);
  const exact = exactPayloadText(payload);
  if (!exact) return null;
  for (const rule of rules) {
    if (!rule.tools.includes(tool)) continue;
    const regex = new RegExp(rule.pattern, rule.flags || '');
    if (!regex.test(exact)) continue;
    if (rule.scope === 'outside-scratch' && !outsideScratchMatchApplies(rule, exact, payload, sessionDir)) continue;
    return rule;
  }
  return null;
}

function routerActionGateHint(payload) {
  const candidates = [
    payload && payload.actionGate,
    payload && payload.workflowPlan && payload.workflowPlan.actionGate,
    payload && payload.routerContract && payload.routerContract.workflowPlan && payload.routerContract.workflowPlan.actionGate,
    payload && payload.harness && payload.harness.workflowPlan && payload.harness.workflowPlan.actionGate,
  ];
  const gate = candidates.find(candidate => candidate && typeof candidate === 'object' && candidate.required)
    || candidates.find(candidate => candidate && typeof candidate === 'object');
  if (!gate) return null;
  return {
    required: Boolean(gate.required),
    reasonCodes: Array.isArray(gate.reasonCodes) ? gate.reasonCodes.map(String) : [],
    disposition: gate.disposition || null,
  };
}

function sessionContext(payload, overrideSessionDir) {
  if (overrideSessionDir) return { root: path.dirname(path.dirname(overrideSessionDir)), sessionDir: overrideSessionDir };
  const root = getWorkspaceRoot(payload);
  const sessionId = payload && (payload.session_id || payload.sessionId);
  return { root, sessionDir: getSessionDir(root, sessionId, payload) };
}

function auditDirectory(payload, options = {}) {
  const context = sessionContext(payload, options.sessionDir);
  const dir = path.join(context.sessionDir, 'action-gate');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function safeRecordId(payload, commandHash) {
  const toolUseId = String((payload && (payload.tool_use_id || payload.toolUseId)) || '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 160);
  return toolUseId || commandHash.slice(0, 32);
}

function atomicWriteJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(temp, filePath);
}

function writeAuditRecord(payload, record, options = {}) {
  const dir = auditDirectory(payload, options);
  const file = path.join(dir, `${safeRecordId(payload, record.commandHash)}.json`);
  atomicWriteJson(file, record);
  return file;
}

function readAuditRecord(payload, commandHash, options = {}) {
  const dir = auditDirectory(payload, options);
  const file = path.join(dir, `${safeRecordId(payload, commandHash)}.json`);
  if (!fs.existsSync(file)) return { file, record: null };
  try { return { file, record: JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch (_) { return { file, record: null }; }
}

function decisionReason(rule, table) {
  const degradation = table.degraded ? ` Rule table degraded; built-in defaults active (${table.degradationReason}).` : '';
  return `[Harness actionGate:${rule.id}] ${rule.reason}${degradation}`;
}

function askOutput(reason) {
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'ask',
      permissionDecisionReason: reason,
    },
  };
}

function recordDecision(payload, rule, table, host, disposition, options = {}, extra = {}) {
  const exact = exactPayloadText(payload);
  const commandHash = hashExact(exact);
  const now = new Date().toISOString();
  const descriptor = normalizeActionDescriptor(payload, { host });
  const record = {
    schemaVersion: 1,
    toolName: toolNameOf(payload),
    toolUseId: (payload && (payload.tool_use_id || payload.toolUseId)) || null,
    commandHash,
    actionDescriptor: descriptor,
    matchedRule: rule.id,
    ruleReason: rule.reason,
    disposition,
    host,
    permissionMode: (payload && (payload.permission_mode || payload.permissionMode)) || null,
    gatePolicy: gatePolicy(options),
    routerActionGate: routerActionGateHint(payload),
    ruleTableSource: table.source,
    degradedRuleTable: table.degraded,
    degradationReason: table.degradationReason,
    createdAt: now,
    updatedAt: now,
    ...extra,
  };
  try { writeAuditRecord(payload, record, options); } catch (_) { /* audit must not turn a decision into allow */ }
  return record;
}





function evaluatePreToolUse(payload, options = {}) {
  const context = sessionContext(payload, options.sessionDir);
  const table = options.ruleTable || loadRuleTable(options.rulePath || RULES_PATH);
  const structured = structuredRule(payload, options);
  const rule = structured.rule || classify(payload, table.rules, context.sessionDir);
  const host = detectHost(payload, options.host);

  if (!rule) {
    const record = structured.hostDeferred ? recordDecision(payload, {
      id: structured.hostDeferredId || 'routine-pr-metadata-update',
      reason: structured.hostDeferredReason || 'Codex PR title/body metadata update defers to native task scope and permissions.',
    }, table, host, 'deferred-to-host', { ...options, sessionDir: context.sessionDir }) : null;
    return {
      kind: 'allow',
      exitCode: 0,
      stdout: null,
      stderr: table.degraded ? `[Harness actionGate] ${table.degradationReason}; built-in defaults active.` : null,
      rule: null,
      table,
      descriptor: structured.descriptor,
      ...(record ? { record } : {}),
    };
  }

  const reason = decisionReason(rule, table);
  if (hostSupportsAsk(host) && gatePolicy(options) === ALWAYS_ASK_POLICY) {
    const record = recordDecision(payload, rule, table, host, 'pending-approval', { ...options, sessionDir: context.sessionDir });
    return { kind: 'ask', exitCode: 0, stdout: askOutput(reason), stderr: null, rule, table, record };
  }
  if (hostSupportsAsk(host)) {
    const record = recordDecision(payload, rule, table, host, 'deferred-to-host', { ...options, sessionDir: context.sessionDir });
    // No permissionDecision: the host's mode, rules and classifier decide. A
    // degraded rule table still surfaces to the user as a systemMessage.
    return { kind: 'defer', exitCode: 0, stdout: table.degraded ? warningOutput(reason) : null, stderr: null, rule, table, record };
  }

  const record = recordDecision(payload, rule, table, host, 'rejected', { ...options, sessionDir: context.sessionDir }, {
    rejectionReason: 'host-ask-decision-unverified-or-unsupported',
  });
  return {
    kind: 'block',
    exitCode: 2,
    stdout: null,
    stderr: `${reason} Host '${host}' has no Harness-verified ask-style decision path, so the action is blocked.`,
    rule,
    table,
    record,
  };
}

function finalizeExecution(payload, outcome, options = {}) {
  const exact = exactPayloadText(payload);
  const commandHash = hashExact(exact);
  const found = readAuditRecord(payload, commandHash, options);
  if (!found.record) return { kind: 'noop', exitCode: 0 };

  const record = found.record;
  if (record.commandHash !== commandHash) {
    record.disposition = 'integrity-violation';
    record.integrityViolation = 'executed-payload-hash-differs-from-approved-payload';
  } else {
    // A replay without status cannot replace an already observed outcome.
    const known = record.executionOutcome === 'success' || record.executionOutcome === 'failure';
    if (record.disposition === 'executed' && known && outcome === 'unknown') {
      return { kind: 'audit', exitCode: 0, record };
    }
    record.disposition = 'executed';
    record.executionOutcome = outcome;
  }
  record.updatedAt = new Date().toISOString();
  if (outcome === 'failure') record.executionFailure = true;
  atomicWriteJson(found.file, record);
  return { kind: 'audit', exitCode: 0, record };
}

function rejectPendingAtStop(payload, options = {}) {
  let dir;
  try { dir = auditDirectory(payload, options); } catch (_) { return { kind: 'noop', exitCode: 0, rejected: 0 }; }
  let rejected = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    const file = path.join(dir, entry.name);
    let record;
    try { record = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { continue; }
    if (record.disposition !== 'pending-approval' && record.disposition !== 'deferred-to-host') continue;
    record.rejectionReason = record.disposition === 'deferred-to-host'
      ? 'host-did-not-execute-before-stop'
      : 'approval-not-executed-before-stop';
    record.disposition = 'rejected';
    record.updatedAt = new Date().toISOString();
    atomicWriteJson(file, record);
    rejected++;
  }
  return { kind: 'audit', exitCode: 0, rejected };
}

function internalErrorDecision(payload, err, options = {}) {
  const event = hookEventOf(payload);
  const reason = `[Harness actionGate:internal-error] ${err.message}.`;

  // Only PreToolUse can make an authorization decision. Post/Stop failures are
  // audit failures after the side effect (or while closing state) and must not
  // emit a PreToolUse-shaped ask or overwrite a completed execution record.
  if (event !== 'PreToolUse') {
    return {
      kind: 'audit-error',
      exitCode: 0,
      stdout: null,
      stderr: `${reason} ${event} audit state was not modified.`,
    };
  }

  let host = 'unknown';
  try { host = detectHost(payload, options.host); } catch (_) { host = 'unknown'; }
  const askCapable = hostSupportsAsk(host);
  const forceAsk = askCapable && gatePolicy(options) === ALWAYS_ASK_POLICY;
  const disposition = !askCapable ? 'rejected' : (forceAsk ? 'pending-approval' : 'deferred-to-host');
  const exact = exactPayloadText(payload);
  const pseudoRule = { id: 'internal-error', reason: `Action-gate internal error: ${err.message}` };
  const table = { source: 'internal-error', degraded: true, degradationReason: err.message };
  try {
    recordDecision(payload, pseudoRule, table, host, disposition, options, {
      internalError: true,
      rejectionReason: askCapable ? null : 'internal-error-on-host-without-verified-ask',
      commandHash: hashExact(exact),
    });
  } catch (_) { /* the decision below does not depend on the audit write */ }

  if (askCapable && !forceAsk) {
    // Staying silent is not approval: the host's permission flow still decides.
    return { kind: 'defer', exitCode: 0, stdout: warningOutput(`${reason} The host permission flow decides this call.`), stderr: null };
  }
  const approvalReason = `${reason} Fail-closed policy requires explicit approval.`;
  if (askCapable) return { kind: 'ask', exitCode: 0, stdout: askOutput(approvalReason), stderr: null };
  return { kind: 'block', exitCode: 2, stdout: null, stderr: `${approvalReason} Host '${host}' cannot be trusted to surface ask; blocking instead.` };
}

function processEvent(payload, options = {}) {
  const event = hookEventOf(payload);
  if (event === 'PreToolUse') return evaluatePreToolUse(payload, options);
  if (event === 'PostToolUse') return finalizeExecution(payload, 'success', options);
  if (event === 'PostToolUseFailure') return finalizeExecution(payload, 'failure', options);
  if (event === 'Stop') return rejectPendingAtStop(payload, options);
  return { kind: 'noop', exitCode: 0 };
}

function emitResult(result) {
  if (result.stderr) console.error(result.stderr);
  if (result.stdout) process.stdout.write(`${JSON.stringify(result.stdout)}\n`);
  return result.exitCode || 0;
}

function runPayload(payload) {
  try {
    return emitResult(processEvent(payload));
  } catch (err) {
    return emitResult(internalErrorDecision(payload, err));
  }
}

function setExitCodeIfDefined(code) {
  if (Number.isInteger(code)) process.exitCode = code;
}

function readStdinAndRun() {
  if (process.stdin.isTTY) return runPayload(null);
  let raw = '';
  let finished = false;
  const finish = () => {
    if (finished) return undefined;
    finished = true;
    let payload = {};
    try { payload = JSON.parse(raw || '{}'); } catch (err) {
      return emitResult(internalErrorDecision({}, new Error(`invalid hook JSON: ${err.message}`)));
    }
    return runPayload(payload);
  };
  const timeoutMsRaw = Number(process.env.HARNESS_ACTION_GATE_STDIN_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(timeoutMsRaw) && timeoutMsRaw > 0 ? timeoutMsRaw : 500;
  const timer = setTimeout(() => setExitCodeIfDefined(finish()), timeoutMs);
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => { raw += chunk; });
  process.stdin.on('end', () => {
    clearTimeout(timer);
    setExitCodeIfDefined(finish());
  });
  process.stdin.on('error', err => {
    clearTimeout(timer);
    setExitCodeIfDefined(emitResult(internalErrorDecision({}, err)));
  });
  return 0;
}

if (require.main === module) {
  setExitCodeIfDefined(readStdinAndRun());
}

module.exports = {
  BUILTIN_RULES,
  RULES_PATH,
  absoluteTarget,
  classify,
  deleteTargets,
  detectHost,
  evaluatePreToolUse,
  exactPayloadText,
  finalizeExecution,
  hashExact,
  hookEventOf,
  hostSupportsAsk,
  internalErrorDecision,
  isWithin,
  loadRuleTable,
  processEvent,
  readStdinAndRun,
  rejectPendingAtStop,
  routerActionGateHint,
  scratchRoots,
  validateRuleTable,
  normalizeActionDescriptor,
  structuredRule,
  isRoutinePullRequestCreation,
  isRoutineIssueCreation,
};

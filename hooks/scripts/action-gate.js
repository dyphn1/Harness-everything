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
const { readCommand, reveal } = require('./lib/command-read');
const RULES_PATH = process.env.HARNESS_ACTION_GATE_RULES_PATH || path.join(__dirname, 'action-gate-rules.json');
const ASK_CAPABLE_HOSTS = new Set(['claude']);
const VALID_SCOPES = new Set(['always', 'outside-scratch']);
const POLICY_ENV = 'HARNESS_ACTION_GATE_POLICY';
const DEFER_POLICY = 'defer-to-host';
const ALWAYS_ASK_POLICY = 'always-ask';
const STRUCTURED_GATED_ACTIONS = new Set(['delete', 'publish', 'deploy', 'send', 'mutate']);
const STRUCTURED_SAFE_ACTIONS = new Set(['read']);

// Rules read the prepared text of lib/command-read.js: quoted text is one word there, and `env`, `sudo`,
// `bash -c` and the like are gone. Parts used by several rules:
const START = '(?:^|[;&|(\\n])\\s*';
const REST = '[^\\r\\n;&|]*'; // up to the end of this command
const PIPE = '(?:(?!&&|\\|\\|)[^\\r\\n;])*'; // up to the end of this pipeline
const END = '(?=$|[\\s;&|)])';
const GAP = '[\\s\\ue000-\\ue07f]+'; // a space, also inside quotes
// One branch for -C and -c: with the i flag two equal branches double the work for every option.
const GIT = `${START}git\\s+(?:-[Cc]\\s+\\S+\\s+|-\\S+\\s+)*`;
const REAL = `(?!${REST}\\s--(?:dry-run(?!=(?:none|false))|help\\b))`;
const SHELL = '(?:ba|z|da|k)?sh';
const FETCH = '(?:curl|wget|iwr|irm|Invoke-WebRequest|Invoke-RestMethod)';
const SECRETS_FILE = '(?<![\\w.-])(?:\\.env(?!\\.(?:example|sample|template|dist)\\b)(?:\\.[\\w-]+)?|id_(?:rsa|dsa|ecdsa|ed25519)|[\\w.-]+\\.(?:pem|key|p12|pfx|jks|keystore)|\\.(?:npmrc|netrc|pgpass|pypirc|git-credentials)|\\.aws/credentials|\\.kube/config|credentials\\.json|service[-_]?account[\\w-]*\\.json)(?![\\w.-])';
// Not sent: a file named by an option such as --key, and a file that is read from the other side (host:.env).
// The first check is cheap and rules out most places; the others look back a bounded way.
const NOT_SENT = '(?<![\\w.-])(?<![\\s\\ue020](?:-[iEo]|--(?:cert|key|cacert|output|exclude))[\\s\\ue020=]\\S{0,200})(?<!\\s[^\\s:]{2,200}:\\S{0,200})';
const SENDS = [
  `curl\\b${PIPE}\\s(?:-[A-Za-z]*[dFT]|--data|--form|--upload-file|--json)`,
  `wget\\b${PIPE}\\s--(?:post|body)-file`,
  `(?:iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\\b${PIPE}\\s-InFile`,
  `(?:scp|rsync)\\b${PIPE}\\s[^\\s:]{2,}:`,
  '(?:aws\\s+s3|gsutil|gcloud\\s+storage)\\s+cp\\b', 'rclone\\s+copy', 'gh\\s+gist\\s+create\\b',
].join('|');

// The JSON table is what runs; this copy is used when that file is missing or invalid. After a change
// here, write the JSON again from BUILTIN_RULES. A test compares the two.
// A valid-but-empty table stays empty so CI can catch policy erasure.
const SHELLS = ['Bash', 'PowerShell'];
const BUILTIN_RULES = [
  // First, because these also tell the user.
  ['secrets-file-send', SHELLS, `(?:^|[;&(\\n]|\\|\\|)\\s*(?=(?:${PIPE}\\|\\s*)?(?:${SENDS})|${PIPE}\\|\\s*(?:ssh|nc|ncat)\\s|(?:ssh|nc|ncat)\\s${PIPE}<)(?=${PIPE}${NOT_SENT}${SECRETS_FILE})`, '', 'A file that usually holds secrets would leave this machine.', 'always', true],
  ['remote-script-run', SHELLS, [
    `${START}${FETCH}\\b${PIPE}\\|\\s*(?:${SHELL}(?:\\s+-(?![A-Za-z]*c\\b)${REST})?|(?:python3?|node|ruby|perl|php)(?:\\s+-)?|iex|Invoke-Expression)\\s*(?=$|[;&|)\\n>]|\\d>)`,
    `${START}(?:eval\\s+)?(?:\\$\\(|\`)\\s*(?:curl|wget)\\b`,
    `${START}(?:source|\\.|${SHELL})\\s+<\\(\\s*(?:curl|wget)\\b`,
    `${START}(?:iex|Invoke-Expression)\\b${REST}\\b(?:${FETCH}|DownloadString)\\b`,
    `${START}(?:curl|wget)\\b${REST}(?:\\s-[A-Za-z]*o|\\s--output|>)[\\s=]*([^\\s;&|]+)[\\s\\S]*?${START}(?:(?:${SHELL}|python3?|node|source|\\.)\\s+(?:-\\S+\\s+)*(?:\\./)?|\\./|(?=[~/$.]))\\1${END}`,
    `${START}(?:curl\\b${REST}\\s-[A-Za-z]*O\\b|wget\\b)${REST}/([^\\s/;&|]+)${END}[\\s\\S]*?${START}(?:(?:${SHELL}|python3?|node|source|\\.)\\s+(?:-\\S+\\s+)*(?:\\./)?|\\./)\\2${END}`,
  ].join('|'), '', 'A downloaded script would run without anyone having read it.', 'always', true],
  ['github-make-public', SHELLS, `${START}gh\\s+repo\\s+edit\\b${REST}\\s--visibility[\\s=]+public\\b`, '', 'Making a repository public exposes its whole history.', 'always', true],
  ['git-force-push', SHELLS, `${GIT}push\\b${REAL}(?=${REST}\\s(?:--force(?:-with-lease|-if-includes)?\\b|-[A-Za-z]*f[A-Za-z]*(?=[\\s;&|)]|$)|\\+\\S))`, 'i', 'Force-pushing can rewrite remote history.', 'always'],
  ['git-remote-delete', SHELLS, `${GIT}push\\b${REAL}(?=${REST}\\s(?:--delete\\b|--mirror\\b|-d\\b|:\\S))`, 'i', 'Deleting or mirroring remote refs can lose remote work.', 'always'],
  ['git-reset-hard', SHELLS, `${GIT}reset\\b${REST}\\s--hard\\b`, 'i', 'git reset --hard can discard local work.', 'always'],
  ['git-discard-changes', SHELLS, `${GIT}(?:checkout\\s+(?:HEAD\\s+)?(?:--\\s+)?\\.${END}|checkout\\s+(?:-f|--force)${END}|restore\\b(?:(?=${REST}\\s--worktree\\b)|(?!${REST}\\s--staged\\b))${REST}\\s\\.${END}|stash\\s+clear\\b)`, 'i', 'This discards all uncommitted or stashed work.', 'always'],
  ['git-clean-force-delete', SHELLS, `${GIT}clean\\b${REAL}(?!${REST}\\s-[A-Za-z]*n)(?=${REST}\\s(?:-[A-Za-z]*f|--force\\b))`, 'i', 'git clean with force can remove untracked work.', 'always'],
  ['recursive-delete', ['Bash'], `${START}rm\\b(?=${REST}\\s(?:-[A-Za-z]*r|--recursive\\b))`, 'i', 'Recursive deletion outside approved scratch space is destructive.', 'outside-scratch'],
  ['find-delete', ['Bash'], `${START}find\\b${REST}\\s(?:-delete\\b|-exec(?:dir)?\\s+(?:/bin/)?rm\\b)`, '', 'find can delete many files outside approved scratch space.', 'outside-scratch'],
  ['powershell-recursive-force-delete', ['PowerShell'], `${START}(?:Remove-Item|ri|rm|rmdir|rd|del|erase)\\b(?!${REST}\\s-WhatIf\\b)(?=${REST}\\s-r[a-z]*\\b)`, 'i', 'PowerShell recursive deletion outside approved scratch space is destructive.', 'outside-scratch'],
  ['sql-destructive-ddl', SHELLS, `${START}(?:(?:psql|mysql|sqlcmd|sqlite3)\\b${REST})?\\b(?:DROP${GAP}(?:TABLE|DATABASE|SCHEMA)\\b|TRUNCATE${GAP}[^\\s\\ue000-\\ue07f-]|DELETE${GAP}FROM\\b(?![^\\r\\n;\\ue03b]*\\bWHERE\\b))`, 'i', 'Destructive SQL can irreversibly remove data or schema state.', 'always'],
  ['package-publish', SHELLS, `${START}(?:(?:npm|pnpm|yarn|cargo|poetry|twine)\\s+(?:-\\S+\\s+(?:(?!publish\\b)[^\\s-]\\S*\\s+)?)*publish\\b|twine\\s+upload\\b|docker\\s+push\\b)${REAL}`, 'i', 'Publishing creates an external package/release side effect.', 'always'],
  ['github-release-create', SHELLS, `${START}gh\\s+release\\s+create\\b(?!${REST}\\s(?:--draft|-d)(?=\\s|$))`, 'i', 'Creating a GitHub release is an external irreversible publication action.', 'always'],
  ['github-delete', SHELLS, `${START}gh\\s+(?:repo|release)\\s+delete\\b`, 'i', 'Deleting a repository or a release cannot be undone here.', 'always'],
  ['production-deploy', SHELLS, `${START}(?:kubectl\\s+(?:-\\S+\\s+(?:(?!apply|delete)[^\\s-]\\S*\\s+)?)*(?:apply|delete)|helm\\s+(?:upgrade|install|uninstall)|terraform\\s+(?:-\\S+\\s+)*(?:apply|destroy)|vercel\\s+deploy|fly\\s+deploy|gcloud\\s+run\\s+deploy|(?:npm|pnpm|yarn)\\s+(?:run\\s+)?deploy|deploy\\s+to\\s+(?:prod|production|live))(?![\\w:-])${REAL}`, 'i', 'This changes or removes an external environment and requires explicit approval.', 'always'],
].map(([id, tools, pattern, flags, reason, scope, tellUser]) => ({ id, tools, pattern, flags, reason, scope, ...(tellUser ? { tellUser } : {}) }));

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

const words = text => text.split(/\s+/).filter(Boolean).map(reveal);

// The targets of every delete in the prepared text, each with the folders it may be relative to.
// A `cd` is certain only along `&&`. After anything else it may have failed or ended with its subshell,
// so every folder seen so far stays possible. A null folder is one the gate could not follow.
function deleteTargets(text, ruleId, cwd) {
  const name = { 'recursive-delete': /^rm$/, 'find-delete': /^find$/, 'powershell-recursive-force-delete': /^(?:Remove-Item|ri|rm|rmdir|rd|del|erase)$/i }[ruleId];
  if (!name) return [];
  const targets = [];
  let seen = [cwd];
  let folders = [cwd];
  const commands = text.replace(/(?:\d|&)?>{1,2}\s*(?:&\d|[^\s;&|()]+)/g, ' ').split(/(&&|[;&|()\n])/);
  for (let i = 0; i < commands.length; i++) {
    if (i % 2) {
      if (commands[i] !== '&&') folders = seen;
      continue;
    }
    const [verb, ...rest] = words(commands[i]);
    if (/^(?:cd|pushd|popd|Set-Location)$/i.test(verb)) {
      const to = expandTemp(rest.find(word => word !== '--') || '~', text);
      const known = isStaticDeleteTarget(to) && to !== '-';
      folders = [...new Set(folders.map(from => (known && (from || pathApiFor(to).isAbsolute(to)) ? absoluteTarget(to, from) : null)))];
      seen = [...new Set([...seen, ...folders])];
      if (seen.length > 20) seen = folders = [null]; // too many to follow
    } else if (name.test(verb || '')) {
      const option = rest.findIndex(word => /^[-!]/.test(word));
      const named = ruleId === 'find-delete' ? rest.slice(0, option < 0 ? undefined : option) : rest.filter(word => !word.startsWith('-'));
      for (const target of named) targets.push({ target: expandTemp(target, text), folders });
    }
  }
  return targets;
}

// $TMPDIR is known when the command does not set it.
function expandTemp(target, text) {
  if (!process.env.TMPDIR || /\bTMPDIR=/.test(text)) return target;
  return target.replace(/^\$(?:TMPDIR(?=\/|$)|\{TMPDIR\})/, process.env.TMPDIR);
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

// Installed or generated folders: a package manager or the interpreter makes them again.
const REBUILT = /(?:^|[\\/])(?:node_modules|__pycache__)[\\/]?$/;

function outsideScratchMatchApplies(rule, text, payload, sessionDir) {
  const targets = deleteTargets(text, rule.id, (payload && payload.cwd) || process.cwd());
  if (targets.length === 0) return true; // uncertain target => gate conservatively
  const roots = scratchRoots(payload, sessionDir);
  return !targets.every(({ target, folders }) => {
    if (!isStaticDeleteTarget(target)) return false;
    if (REBUILT.test(target)) return true;
    return folders.every(folder => {
      if (!folder && !pathApiFor(target).isAbsolute(target)) return false;
      const absolute = absoluteTarget(target, folder);
      return roots.some(root => isWithin(absolute, root));
    });
  });
}

function classify(payload, rules, sessionDir) {
  const tool = toolNameOf(payload);
  const exact = exactPayloadText(payload);
  if (!exact) return null;
  // Read past an assignment of TMPDIR before the prefixes are removed.
  const text = SHELLS.includes(tool) ? readCommand(exact, tool) + (/\bTMPDIR=/.test(exact) ? '\n#TMPDIR=' : '') : exact;
  for (const rule of rules) {
    if (!rule.tools.includes(tool)) continue;
    if (!new RegExp(rule.pattern, rule.flags || '').test(text)) continue;
    if (rule.scope === 'outside-scratch' && !outsideScratchMatchApplies(rule, text, payload, sessionDir)) continue;
    return rule;
  }
  return null;
}

// On a host that decides by itself, the user hears about security-sensitive actions and secrets files only.
function userNotice(payload, rule) {
  if (!SHELLS.includes(toolNameOf(payload))) return null;
  const file = new RegExp(SECRETS_FILE).exec(reveal(readCommand(exactPayloadText(payload), toolNameOf(payload))));
  if (!rule.tellUser && !file) return null;
  return `[Harness actionGate:${rule.id}] ${rule.reason}${file ? ` Secrets file: ${file[0]}.` : ''} Your permission mode decides.`;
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
    // No permissionDecision: the host's mode, rules and classifier decide. A degraded rule
    // table and a security-sensitive action still surface to the user as a systemMessage.
    const message = [table.degraded && reason, userNotice(payload, rule)].filter(Boolean).join('\n');
    return { kind: 'defer', exitCode: 0, stdout: message ? warningOutput(message) : null, stderr: null, rule, table, record };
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

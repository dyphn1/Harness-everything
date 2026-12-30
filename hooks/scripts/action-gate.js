#!/usr/bin/env node
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const {
  getWorkspaceRoot,
  getSessionDir,
} = require('./lib/harness-state');
const { readCommand, reveal } = require('./lib/command-read');
const { findSecrets } = require('./lib/secret-mask');
const { lostByClean, lostByDelete, onlyCachesBelow } = require('./lib/lost-files');
const RULES_PATH = process.env.HARNESS_ACTION_GATE_RULES_PATH || path.join(__dirname, 'action-gate-rules.json');
const ASK_CAPABLE_HOSTS = new Set(['claude']);
// Hosts that cannot ask, but whose workers can be told apart: what can be repaired is only recorded there (GATE-003).
const RECORDING_HOSTS = new Set(['codex', 'agy', 'antigravity']);
const VALID_SCOPES = new Set(['always', 'outside-scratch']);
// GATE-003: the more severe class decides when a command matches several rules. 'by-loss' asks Git.
const SEVERITY = { repairable: 1, irreversible: 2, banned: 3, unclear: 4 };
const VALID_CLASSES = new Set(['repairable', 'irreversible', 'banned', 'by-loss']);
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
const SECRETS_FILE = '(?<![\\w.-])(?:\\.env(?!\\.(?:example|sample|template|dist)\\b)(?:\\.[\\w-]+)?|id_(?:rsa|dsa|ecdsa|ed25519)|[\\w.-]+\\.(?:pem|key|p12|pfx|jks|keystore)|\\.(?:npmrc|netrc|pgpass|pypirc|git-credentials|zshrc|zshenv|zprofile|bashrc|bash_profile|bash_login|profile|envrc)|\\.aws/credentials|\\.kube/config|credentials\\.json|service[-_]?account[\\w-]*\\.json)(?![\\w.-])';
// Not sent: a file named by an option such as --key, and a file that is read from the other side (host:.env).
// The first check is cheap and rules out most places; the others look back a bounded way.
const NOT_SENT = '(?<![\\w.-])(?<![\\s\\ue020](?:-[iEo]|--(?:cert|key|cacert|output|exclude))[\\s\\ue020=]\\S{0,200})(?<!\\s[^\\s:]{2,200}:\\S{0,200})';
const SENDS = [
  `curl\\b${PIPE}\\s(?:-[A-Za-z]*[dFT]|--data|--form|--upload-file|--json)`,
  `wget\\b${PIPE}\\s--(?:post|body)-file`,
  `(?:iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\\b${PIPE}\\s-InFile`,
  `(?:scp|rsync)\\b${PIPE}\\s[^\\s:]{2,}:`,
  '(?:aws\\s+s3|gsutil|gcloud\\s+storage)\\s+cp\\b', 'rclone\\s+copy', 'gh\\s+(?:gist\\s+(?:create|edit)|release\\s+upload)\\b',
].join('|');
// Text on GitHub. A plain word about a file is no content: only a file option, input or a substitution carries it.
const POSTS = 'gh\\s+(?:issue|pr|release|discussion|gist|api)\\b';
const CARRIES = '(?:\\s(?:--(?:body|notes)-file|--input|--(?:raw-)?field|-[Ff])[\\s=]+(?:[\\w.[\\]-]+=)?@?|<\\s*)(?:[^\\s;&|]*[/\\\\])?';
// `$(cat .env)` or `$(< .env)`, also inside quotes, where command-read.js hides the space and the brackets.
// Not across a line or a here-document, which is only text.
const OPEN = '(?<![\\\\\\ue07f])(?:\\$[(\\ue028]|[`\\ue060])[\\s\\ue020]*'; // \` is a character, not a command
const SUBST = `${OPEN}(?:(?:cat|head|tail|grep|sed|awk|base64|jq|type|gc|Get-Content)\\b|[<\\ue03c](?![<\\ue03c]))(?:(?!<<|\\ue03c\\ue03c)[^\\n\\ue00a)\\ue029\`\\ue060])*`;
const DUMP = '(?:(?:env|printenv)(?:[\\s\\ue020]+(?:-0|--null))?|set|export[\\s\\ue020]+-p|declare[\\s\\ue020]+-x|(?:Get-ChildItem|gci|dir|ls)\\s+env:\\S*)';
const NETWORK = `(?:${SENDS}|${POSTS}|(?:ssh|nc|ncat)\\s)`;

// The JSON table is what runs; this copy is used when that file is missing or invalid. After a change
// here, write the JSON again from BUILTIN_RULES. A test compares the two.
// A valid-but-empty table stays empty so CI can catch policy erasure.
const SHELLS = ['Bash', 'PowerShell'];
const BUILTIN_RULES = [
  // First, because these also tell the user.
  ['secrets-file-send', SHELLS, `(?:^|[;&(\\n]|\\|\\|)\\s*(?=(?:${PIPE}\\|\\s*)?(?:${SENDS})|${PIPE}\\|\\s*(?:ssh|nc|ncat)\\s|(?:ssh|nc|ncat)\\s${PIPE}<)(?=${PIPE}${NOT_SENT}${SECRETS_FILE})`
    + `|${START}${POSTS}${PIPE}(?:${CARRIES}|${SUBST})${SECRETS_FILE}|${START}(?:(?!(?:echo|printf)\\b)${REST}|${REST}${SUBST})${SECRETS_FILE}${REST}\\|${PIPE}(?<=\\|\\s*)${POSTS}`, '', 'A file that usually holds secrets would leave this machine.', 'always', 'irreversible', true],
  ['environment-send', SHELLS, `${START}${DUMP}\\s*\\|${PIPE}(?<=\\|\\s*)${NETWORK}|${START}(?=${NETWORK})${PIPE}${OPEN}${DUMP}[\\s\\ue020]*[)\\ue029|\\ue07c\`\\ue060]`, '', 'All environment variables, keys included, would leave this machine.', 'always', 'irreversible', true],
  ['remote-script-run', SHELLS, [
    `${START}${FETCH}\\b${PIPE}\\|\\s*(?:${SHELL}(?:\\s+-(?![A-Za-z]*c\\b)${REST})?|(?:python3?|node|ruby|perl|php)(?:\\s+-)?|(?:pwsh|powershell)(?!${REST}\\s-(?:[Cc](?:ommand)?|[Ff](?:ile)?)\\s+[^-\\s])${REST}|iex|Invoke-Expression)\\s*(?=$|[;&|)\\n>]|\\d>)`,
    `${START}(?:eval\\s+)?(?:\\$\\(|\`)\\s*(?:curl|wget)\\b`,
    `${START}(?:source|\\.|${SHELL})\\s+<\\(\\s*(?:curl|wget)\\b`,
    `${START}(?:iex|Invoke-Expression)\\b${REST}\\b(?:${FETCH}|DownloadString)\\b`,
    `${START}(?:curl|wget)\\b${REST}(?:\\s-[A-Za-z]*o|\\s--output|>)[\\s=]*([^\\s;&|]+)[\\s\\S]*?${START}(?:(?:${SHELL}|python3?|node|source|\\.)\\s+(?:-\\S+\\s+)*(?:\\./)?|\\./|(?=[~/$.]))\\1${END}`,
    `${START}(?:curl\\b${REST}\\s-[A-Za-z]*O\\b|wget\\b)${REST}/([^\\s/;&|]+)${END}[\\s\\S]*?${START}(?:(?:${SHELL}|python3?|node|source|\\.)\\s+(?:-\\S+\\s+)*(?:\\./)?|\\./)\\2${END}`,
  ].join('|'), '', 'A downloaded script would run without anyone having read it.', 'always', 'irreversible', true],
  ['github-make-public', SHELLS, `${START}gh\\s+repo\\s+edit\\b${REST}\\s--visibility[\\s=]+public\\b`, '', 'Making a repository public exposes its whole history.', 'always', 'irreversible', true],
  ['git-force-push', SHELLS, `${GIT}push\\b${REAL}(?=${REST}\\s(?:--force(?:-with-lease|-if-includes)?\\b|-[A-Za-z]*f[A-Za-z]*(?=[\\s;&|)]|$)|\\+\\S))`, 'i', 'Force-pushing can rewrite remote history.', 'always', 'repairable'],
  ['git-remote-delete', SHELLS, `${GIT}push\\b${REAL}(?=${REST}\\s(?:--delete\\b|--mirror\\b|-d\\b|:\\S))`, 'i', 'Deleting or mirroring remote refs can lose remote work.', 'always', 'repairable'],
  ['git-reset-hard', SHELLS, `${GIT}reset\\b${REST}\\s--hard\\b`, 'i', 'git reset --hard can discard local work. Use git reset --keep, which stops before it overwrites local changes.', 'always', 'banned'],
  ['git-discard-changes', SHELLS, `${GIT}(?:checkout\\s+(?:HEAD\\s+)?(?:--\\s+)?\\.${END}|checkout\\s+(?:-f|--force)${END}|restore\\b(?:(?=${REST}\\s--worktree\\b)|(?!${REST}\\s--staged\\b))${REST}\\s\\.${END})`, 'i', 'This discards all uncommitted work. Use git stash, or name the single file.', 'always', 'banned'],
  ['git-stash-clear', SHELLS, `${GIT}stash\\s+clear\\b`, 'i', 'This discards all stashed work.', 'always', 'irreversible'],
  ['git-clean-force-delete', SHELLS, `${GIT}clean\\b${REAL}(?!${REST}\\s-[A-Za-z]*n)(?=${REST}\\s(?:-[A-Za-z]*f|--force\\b))`, 'i', 'git clean with force can remove untracked work.', 'always', 'by-loss'],
  ['recursive-delete', ['Bash'], `${START}rm\\b(?=${REST}\\s(?:-[A-Za-z]*r|--recursive\\b))`, 'i', 'Recursive deletion outside approved scratch space is destructive.', 'outside-scratch', 'by-loss'],
  ['find-delete', ['Bash'], `${START}find\\b${REST}\\s(?:-delete\\b|-exec(?:dir)?\\s+(?:/bin/)?rm\\b)`, '', 'find can delete many files outside approved scratch space.', 'outside-scratch', 'by-loss'],
  ['powershell-recursive-force-delete', SHELLS, `${START}(?:Remove-Item|ri|rm|rmdir|rd|del|erase)\\b(?!${REST}\\s-WhatIf\\b)(?=${REST}\\s(?:-r[a-z]*\\b|/{1,2}(?:[a-z]/)*s(?:/[a-z])*${END}))`, 'i', 'Recursive deletion with PowerShell or cmd outside approved scratch space is destructive.', 'outside-scratch', 'by-loss'],
  ['sql-destructive-ddl', SHELLS, `${START}(?:(?:psql|mysql|sqlcmd|sqlite3)\\b${REST})?\\b(?:DROP${GAP}(?:TABLE|DATABASE|SCHEMA)\\b|TRUNCATE${GAP}[^\\s\\ue000-\\ue07f-]|DELETE${GAP}FROM\\b(?![^\\r\\n;\\ue03b]*\\bWHERE\\b))`, 'i', 'Destructive SQL can irreversibly remove data or schema state.', 'always', 'irreversible'],
  ['package-publish', SHELLS, `${START}(?:(?:npm|pnpm|yarn|cargo|poetry|twine)\\s+(?:-\\S+\\s+(?:(?!publish\\b)[^\\s-]\\S*\\s+)?)*publish\\b|twine\\s+upload\\b|docker\\s+push\\b)${REAL}`, 'i', 'Publishing creates an external package/release side effect.', 'always', 'repairable'],
  ['github-release-create', SHELLS, `${START}gh\\s+release\\s+create\\b(?!${REST}\\s(?:--draft|-d)(?=\\s|$))`, 'i', 'Creating a GitHub release publishes it to others.', 'always', 'repairable'],
  ['github-delete', SHELLS, `${START}gh\\s+(?:repo|release)\\s+delete\\b`, 'i', 'Deleting a repository or a release cannot be undone here.', 'always', 'irreversible'],
  ['production-deploy', SHELLS, `${START}(?:kubectl\\s+(?:-\\S+\\s+(?:(?!apply)[^\\s-]\\S*\\s+)?)*apply|helm\\s+(?:upgrade|install)|terraform\\s+(?:-\\S+\\s+)*apply|vercel\\s+deploy|fly\\s+deploy|gcloud\\s+run\\s+deploy|(?:npm|pnpm|yarn)\\s+(?:run\\s+)?deploy|deploy\\s+to\\s+(?:prod|production|live))(?![\\w:-])${REAL}`, 'i', 'This changes an external environment.', 'always', 'repairable'],
  ['external-delete', SHELLS, `${START}(?:kubectl\\s+(?:-\\S+\\s+(?:(?!delete)[^\\s-]\\S*\\s+)?)*delete|helm\\s+uninstall|terraform\\s+(?:-\\S+\\s+)*destroy)(?![\\w:-])${REAL}`, 'i', 'This removes parts of an external environment, and data with them.', 'always', 'irreversible'],
  ['access-change', SHELLS, `${START}(?:gh\\s+secret\\s+(?:set|delete|remove)|gh\\s+repo\\s+deploy-key\\s+(?:add|delete)|kubectl\\s+(?:-\\S+\\s+(?:(?!create)[^\\s-]\\S*\\s+)?)*create\\s+(?:secret|role|rolebinding|clusterrole|clusterrolebinding))(?![\\w:-])${REAL}`, 'i', 'This changes a key, a secret or who has access.', 'always', 'irreversible'],
].map(([id, tools, pattern, flags, reason, scope, group, tellUser]) => ({ id, tools, pattern, flags, reason, scope, class: group, ...(tellUser ? { tellUser } : {}) }));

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
const claimedAction = claim => String(claim?.action || '').toLowerCase();
const isGatedClaim = claim => STRUCTURED_GATED_ACTIONS.has(claimedAction(claim));

// The model writes the tool input. What it says about its own action counts only where nothing else
// already says the action is gated: it may tighten the gate, never loosen or relabel it.
function explicitActionDescriptor(payload) {
  const input = toolInputOf(payload);
  const declared = [
    payload && (payload.action_descriptor || payload.actionDescriptor),
    payload && payload.harness && (payload.harness.action_descriptor || payload.harness.actionDescriptor),
  ].find(isObject) || null;
  const claim = input && (input.action_descriptor || input.actionDescriptor);
  // `mutate` is the general case, so a more exact claim may replace it.
  if (!isObject(claim) || !isGatedClaim(claim) || (isGatedClaim(declared) && (claimedAction(declared) !== 'mutate' || claimedAction(claim) === 'mutate'))) return declared;
  const { toolFamily, action, ...rest } = claim;
  const byName = inferStructuredAction(toolNameOf(payload), null);
  return { ...rest, action: STRUCTURED_GATED_ACTIONS.has(byName) && byName !== 'mutate' ? byName : action };
}

function inferToolFamily(tool, explicit) {
  if (explicit && ['shell', 'mcp', 'local-function'].includes(explicit.toolFamily)) return explicit.toolFamily;
  if (tool === 'Bash' || tool === 'PowerShell') return 'shell';
  if (/^mcp(?:__|_)/i.test(tool)) return 'mcp';
  return 'local-function';
}

// The server name says nothing about the action: mcp__get_provider__merge_pull_request is a merge.
function operationOf(tool) {
  return String(tool || '').toLowerCase().split('__').filter(Boolean).pop() || '';
}

function inferStructuredAction(tool, explicit) {
  const requested = explicit && String(explicit.action || '').toLowerCase();
  if (['read', 'delete', 'publish', 'deploy', 'send', 'mutate', 'unknown'].includes(requested)) return requested;
  const name = operationOf(tool);
  if (/(?:^|[_-])(get|list|read|search|find|fetch|show|inspect)(?:$|[_-])/.test(name)) return 'read';
  if (/(?:delete|remove|destroy|drop(?!down)|purge)/.test(name)) return 'delete';
  if (/publish|create\w*release(?!_?note)|release[_-]?create/.test(name)) return 'publish';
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
  const toolFamily = inferToolFamily(tool, explicit);
  const action = inferStructuredAction(tool, explicit);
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

// Grants access or makes something public.
function changesAccess(payload) {
  const operation = operationOf(toolNameOf(payload));
  const { private: hidden, visibility } = toolInputOf(payload) || {};
  return /secret|permission|collaborator/.test(operation)
    || (/repo|project/.test(operation) && !/create/.test(operation) && (hidden === false || String(visibility).toLowerCase() === 'public'));
}

// A change that cannot simply be changed back. Creating or editing a merge request is not a merge.
function isHardToUndo(payload) {
  const operation = operationOf(toolNameOf(payload));
  const editsMergeRequest = /(?:create|update|edit|add|close|reopen)_?(?:\w+_)?merge_?request|merge_?request_?(?:create|update|edit|close|reopen)/.test(operation) && !/accept|auto|and_merge/.test(operation);
  return (/merge/.test(operation) && !editsMergeRequest) || /overwrite|reset/.test(operation) || changesAccess(payload);
}

// Owner, 2026-12-28 (#796): publish, deploy and merge can be repaired; delete, send and a change of access cannot.
// The name of the tool counts beside the declared action, because the model can write that one. A gate that the
// workflow requires is never loosened.
function structuredClass(payload, action, required) {
  const operation = operationOf(toolNameOf(payload));
  const strict = [action, inferStructuredAction(toolNameOf(payload), null)].some(name => ['delete', 'send'].includes(name));
  if (required || strict || changesAccess(payload) || /overwrite|reset/.test(operation)) return 'irreversible';
  return ['publish', 'deploy'].includes(action) || /merge/.test(operation) ? 'repairable' : 'irreversible';
}

function structuredRule(payload, options = {}) {
  const descriptor = normalizeActionDescriptor(payload, options);
  if (descriptor.toolFamily === 'shell' || descriptor.classification === 'safe') return { descriptor, rule: null };
  const hint = routerActionGateHint(payload);
  const required = Boolean(hint && hint.required);
  // Owner, 2026-12-25 (#745): a change that can be undone is left to the host. It stays a mutation in the audit.
  if (descriptor.action === 'mutate' && !required && !isHardToUndo(payload)) return { descriptor, rule: null, hostDeferred: true };
  if (descriptor.classification === 'gated') {
    return {
      descriptor,
      rule: {
        id: `structured-${descriptor.action}`,
        reason: `Structured ${descriptor.action} action requires pre-action authorization.`,
        class: structuredClass(payload, descriptor.action, required),
      },
    };
  }
  if (required) {
    return {
      descriptor,
      rule: {
        id: 'structured-unknown-required',
        reason: 'The workflow requires an action gate, but this structured tool action is unknown.',
        class: 'irreversible',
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
  if (rule.class !== undefined && !VALID_CLASSES.has(rule.class)) throw new Error(`${rule.id}: invalid class`);
  // Compile during validation so malformed regexes cannot silently disappear.
  new RegExp(rule.pattern, rule.flags || '');
  return { ...rule, scope: rule.scope || 'always', flags: rule.flags || '', class: rule.class || 'irreversible' };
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

// Reads `-exec`/`-execdir rm … {}` in `find` expressions.
function findExecRm(expr, start) {
  const cmd = expr[start + 1] || '';
  let end = start + 1;
  while (end < expr.length && expr[end] !== ';' && !(expr[end] === '+' && expr[end - 1] === '{}')) end++;
  if (!/^(?:\/(?:usr\/)?(?:local\/)?s?bin\/)?rm$/.test(cmd)) return { isRm: false, end };
  const body = expr.slice(start + 2, end);
  const sep = body.indexOf('--');
  const operands = body.filter((arg, idx) => (sep >= 0 ? idx > sep : !(arg.length > 1 && arg.startsWith('-'))));
  return { isRm: true, end, badOperand: operands.find(arg => arg !== '{}') || null };
}

function hasFindDelete(expr) {
  for (let i = 0; i < expr.length; i++) {
    if (expr[i] === '-delete') return true;
    if (expr[i] === '-exec' || expr[i] === '-execdir') {
      const exec = findExecRm(expr, i);
      if (exec.isRm) return true;
      i = exec.end;
    }
  }
  return false;
}

// The targets of every delete in the prepared text, each with the folders it may be relative to.
// A `cd` is certain only along `&&`. After anything else it may have failed or ended with its subshell,
// so every folder seen so far stays possible. A null folder is one the gate could not follow.
function deleteTargets(text, ruleId, cwd) {
  const name = { 'recursive-delete': /^rm$/, 'find-delete': /^find$/, 'powershell-recursive-force-delete': /^(?:Remove-Item|ri|rm|rmdir|rd|del|erase)$/i }[ruleId];
  if (!name) return [];
  const targets = [];
  walkCommands(text, cwd, (verb, rest, folders) => {
    if (!name.test(verb || '')) return;
    if (ruleId === 'find-delete') {
      const option = rest.findIndex(word => /^[-!(]/.test(word));
      const named = rest.slice(0, option < 0 ? undefined : option);
      const expr = option < 0 ? [] : rest.slice(option);
      if (!hasFindDelete(expr)) return;
      for (let i = 0; i < expr.length; i++) {
        if (expr[i] !== '-exec' && expr[i] !== '-execdir') continue;
        const exec = findExecRm(expr, i);
        if (exec.isRm && exec.badOperand) { targets.push({ target: '', folders, unclear: exec.badOperand }); return; }
        i = exec.end;
      }
      if (!named.length) { targets.push({ target: '', folders }); return; }
      // Only the plain form, where the name is the one filter: `find a b -type d -name __pycache__ -exec rm -r {} +`.
      const cache = /^(?:-type d )?-name (\S+) (?:-type d )?(?:-prune )?(?:-delete|-exec(?:dir)? rm -(?:r|R|rf|fr|Rf) \{\}(?: \+| \\?;?)?)$/.exec(expr.join(' '));
      for (const target of named) targets.push({ target: expandTemp(target, text), folders, cache: cache && cache[1] });
      return;
    }
    const end = rest.indexOf('--');
    const named = rest.filter((word, at) => {
      if (at === end) return false;
      if (end >= 0 && at > end) return true;
      if (word.length > 1 && word.startsWith('-')) return false;
      return ruleId === 'recursive-delete' || !/^\/{1,2}[a-z](?:\/[a-z])*$/i.test(word);
    });
    if (!named.length) { targets.push({ target: '', folders }); return; }
    for (const target of named) targets.push({ target: expandTemp(target, text), folders });
  });
  return targets;
}

// Calls visit(verb, words, folders) for every command in the prepared text.
function walkCommands(text, cwd, visit) {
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
    } else visit(verb, rest, folders);
  }
}

// Whether git works in this folder. A look at the folders is quicker than a start of git.
function inRepository(folder) {
  for (let at = path.resolve(folder); ; at = path.dirname(at)) {
    if (fs.existsSync(path.join(at, '.git'))) return true;
    if (at === path.dirname(at)) return false;
  }
}

// Reads `git [-C folder] [-c a=b] <command> …`.
function gitCall(rest) {
  let i = 0;
  let inside = '.';
  for (; /^-/.test(rest[i] || ''); i++) if (/^-[Cc]$/.test(rest[i])) { if (rest[i] === '-C') inside = path.isAbsolute(rest[i + 1] || '') ? rest[i + 1] : path.join(inside, rest[i + 1] || ''); i++; }
  return { inside, command: rest[i] || '', args: rest.slice(i + 1) };
}

// Files that usually hold secrets and that a push would send for the first time. Owner, 2026-12-27: adding a
// file can be undone, sending it cannot, so the question comes here. A file that a later commit deletes is
// still in the history that is sent.
function pushedSecretsFiles(text, cwd) {
  if (!/\bpush\b/.test(text)) return [];
  const secret = new RegExp(`${SECRETS_FILE}$`);
  const found = new Set();
  let commits = false;
  let moved = false;
  let sendsNew = false;
  let unclear = false;
  const waiting = [];
  const renamed = [];
  let forced = false;
  walkCommands(text, cwd, (verb, rest, folders) => {
    const call = verb === 'git' ? gitCall(rest) : { inside: '.', command: '', args: [] };
    if (call.command === 'commit') { commits = true; renamed.push(...waiting.splice(0)); }
    const end = call.args.indexOf('--');
    const options = (end < 0 ? call.args : call.args.slice(0, end)).filter(word => word.startsWith('-'));
    const to = call.command === 'mv' && !options.some(word => /^(?:--dry-run|-[a-z]*n[a-z]*)$/.test(word)) && call.args.filter((word, at) => (end >= 0 && at > end) || !word.startsWith('-')).at(-1);
    if (to && secret.test(to)) waiting.push(to); // sent only when a commit follows
    const own = [verb, ...rest].join(' ');
    const other = /^(?:npx\s+(?:-\S+\s+)*)?(?:harness|harness-everything(?:@\S+)?)\s+push\b|^node\s+\S*(?:cli|branch-push)\.js(?:\s+push\b|$)|^gh\s+repo\s+create\b.*\s--push\b/.test(own);
    // After any other step, such as a switch or a merge, nobody can tell from the text what a push sends.
    if ((verb === 'gh' && !other) || (call.command && !/^(?:add|stage|commit|push|status|diff|log|show|fetch|rm|mv|restore|rev-parse|config|stash|ls-files|grep|blame)$/.test(call.command))) moved = true;
    if (call.command !== 'push' && !other) return;
    const { args } = call;
    if (args.some(word => /^(?:--dry-run|--delete|--help|-[46fquv]*[ndh][46fquvndh]*)$/.test(word))) return;
    const named = args.filter((word, at) => !word.startsWith('-') && !/^(?:-o|--push-option|--repo|--receive-pack|--exec)$/.test(args[at - 1] || ''));
    const has = name => args.includes(name);
    for (const folder of folders.filter(one => one && inRepository(path.resolve(one, call.inside)))) {
      const git = (...more) => {
        const r = spawnSync('git', more, { cwd: path.resolve(folder, call.inside), encoding: 'utf8', windowsHide: true, timeout: 3000, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 * 1024 });
        return r.status === 0 ? r.stdout.split('\0').map(name => name.trim()).filter(Boolean) : null;
      };
      const config = key => git('config', '-z', '--get-all', key) || [];
      // Where a plain push goes, and what it sends, stands in the settings of the repository.
      const branch = git('symbolic-ref', '-q', 'HEAD')?.[0];
      const option = args.find((word, at) => word.startsWith('--repo=') || args[at - 1] === '--repo');
      const target = (other && 'origin') || named[0] || option?.replace('--repo=', '') || (branch && git('for-each-ref', '--format=%(push:remotename)', branch)?.[0]) || config('remote.pushDefault')[0] || 'origin';
      const plain = /^[\w.-]+$/.test(target);
      let specs = named.slice(1).filter((word, at, all) => !(word === 'tag' && all[at + 1])); // `git push origin tag v1`
      if (!specs.length && !has('--tags') && !other && plain) specs = config(`remote.${target}.push`);
      const mirror = has('--mirror') || (!specs.length && !other && config(`remote.${target}.mirror`)[0] === 'true');
      const every = mirror || has('--all') || has('--branches') || specs.some(ref => /^[^:]*\*/.test(ref) && !/^\+?refs\/tags\//.test(ref));
      // Matching: only a branch that the remote has as well.
      if (!every && !other && (specs.some(ref => /^\+?:$/.test(ref)) || (!specs.length && !has('--tags') && config('push.default')[0] === 'matching'))) {
        const names = kind => (git('for-each-ref', '--format=%(refname)%00', `refs/${kind}/`) || []).map(ref => ref.slice(kind.length + 6));
        const there = new Set(names(`remotes/${target}`));
        specs = [...specs.filter(ref => !/^\+?:$/.test(ref)), ...names('heads').filter(name => there.has(name)).map(name => `refs/heads/${name}`)];
        if (!specs.length && !moved) continue;
      }
      const allTags = mirror || has('--tags') || specs.some(ref => /^\+?refs\/tags\/[^:]*\*/.test(ref));
      const sources = specs.map(ref => ref.replace(/^\+/, '').split(':')[0]).filter(ref => ref && !ref.includes('*'));
      if (specs.length && !sources.length && !every && !allTags && !moved) continue; // only `:branch`, which deletes
      const refs = [...(every ? ['--branches'] : sources.length ? sources : allTags ? [] : ['HEAD']), ...(allTags ? ['--tags'] : [])];
      // What the remote has is known from its tracking branches. Without any, every remote counts.
      const remote = plain && git('for-each-ref', '--count=1', '--format=%(refname)', `refs/remotes/${target}/`)?.length ? `--remotes=${target}` : '--remotes';
      const sent = from => git('log', '-z', '--format=', '--name-only', '--no-renames', '--diff-filter=A', '-c', ...from, '--not', remote, '--');
      // A name that is not known, such as $BRANCH, can be any branch. Too slow: the files of the present commit.
      const anything = ['HEAD', '--branches', '--tags'];
      if (moved) unclear = true;
      const known = moved ? null : sent(refs);
      const files = known || sent(anything) || git('ls-files', '-z') || [];
      // An earlier part of the command commits. That stays here only when another name is sent, for certain.
      const present = !known || every || refs.some(ref => ['HEAD', '@', branch, branch?.replace('refs/heads/', '')].includes(ref));
      if (commits && present) { sendsNew = true; renamed.forEach(file => found.add(file)); }
      if (commits && present) files.push(...(git('diff', '-z', '--cached', '--name-only', '--no-renames', '--diff-filter=A') || []));
      for (const file of files) if (secret.test(file)) found.add(file);
      if (args.some(word => /^(?:--force(?:-with-lease.*)?|--mirror|-[46fquv]*f[46fquv]*|\+.+)$/.test(word))) forced = true;
    }
  });
  if (sendsNew) for (const file of newSecretsFiles(text, cwd)) found.add(file);
  return Object.assign([...found].sort(), { unclear, forced });
}

// The files that `git add` would put into the index for the first time and that usually hold secrets.
// Owner, 2026-12-26: a file that is in the index already is left alone.
function newSecretsFiles(text, cwd) {
  if (!/\bgit\b[^\n]*\s(?:add|stage)\b/.test(text)) return [];
  const secret = new RegExp(`${SECRETS_FILE}$`);
  const found = new Set();
  walkCommands(text, cwd, (verb, rest, folders) => {
    if (verb !== 'git') return;
    const { inside, command, args } = gitCall(rest);
    if (!/^(?:add|stage)$/.test(command)) return;
    const end = args.indexOf('--');
    const options = (end < 0 ? args : args.slice(0, end)).filter(word => word.startsWith('-'));
    const has = (long, short) => options.some(word => word === long || new RegExp(`^-[a-zA-Z]*${short}`).test(word));
    if (has('--dry-run', 'n') || has('--update', 'u')) return;
    const paths = args.filter((word, at) => (end >= 0 && at > end) || !word.startsWith('-'));
    if (!paths.length) { if (!has('--all', 'A')) return; paths.push(':/'); }
    for (const folder of folders.filter(one => one && inRepository(path.resolve(one, inside)))) {
      const git = (which, ...more) => {
        const r = spawnSync('git', ['ls-files', '-z', ...more, '--', ...which], { cwd: path.resolve(folder, inside), encoding: 'utf8', windowsHide: true, timeout: 3000, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024 });
        return r.status === 0 ? r.stdout.split('\0') : null; // no repository, or too slow: git and the host decide
      };
      const fresh = git(paths, '--others', ...(has('--force', 'f') ? [] : ['--exclude-standard']));
      if (!fresh) continue;
      for (const file of fresh) if (secret.test(file)) found.add(file);
      // Written by an earlier part of the same command, so not on disk yet.
      const named = paths.filter(file => secret.test(file) && text.split(file).length > 2 && !fs.existsSync(path.resolve(folder, inside, file)));
      for (const file of named) if (!(git([file]) || []).some(Boolean)) found.add(file);
    }
  });
  return [...found];
}

// $TMPDIR is known when the command does not set it.
function expandTemp(target, text) {
  if (!process.env.TMPDIR || /\bTMPDIR=/.test(text)) return target;
  return target.replace(/^\$(?:TMPDIR(?=\/|$)|\{TMPDIR\})/, process.env.TMPDIR);
}

function pathApiFor(value) {
  return /^[A-Za-z]:[\\/]/.test(String(value || '')) ? path.win32 : path;
}

// Git Bash writes D:\x as /d/x.
const windowsDrive = file => (process.platform === 'win32' ? String(file || '').replace(/^[\\/]([A-Za-z])(?=[\\/]|$)/, '$1:').replace(/^([A-Za-z]:)$/, '$1\\') : String(file || ''));

function absoluteTarget(target, cwd) {
  const text = windowsDrive(target);
  const from = windowsDrive(cwd);
  if (!text) return null;
  const api = pathApiFor(text) === path.win32 || pathApiFor(from) === path.win32 ? path.win32 : path;
  return api.isAbsolute(text) ? api.normalize(text) : api.resolve(from || process.cwd(), text);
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
  try { roots.push(fs.realpathSync.native(os.tmpdir())); } catch (_) {}
  // Git Bash/MSYS exposes the Windows temp area as /tmp (and sometimes
  // /var/tmp). Treat those aliases as scratch on Windows instead of gating a
  // harmless temp cleanup merely because the host path syntax differs.
  if (process.platform === 'win32') roots.push('/tmp', '/var/tmp');
  const declared = payload && (payload.scratchpad_path || payload.scratchpadPath || (payload.harness && payload.harness.scratchpadPath));
  if (declared) roots.push(declared);
  if (process.env.HARNESS_SCRATCH_DIR) roots.push(process.env.HARNESS_SCRATCH_DIR);
  return [...new Set(roots.filter(Boolean))];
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

// The class of a delete, or null when nothing is lost: only scratch space or caches go.
function classByLoss(rule, text, payload, sessionDir) {
  const cwd = (payload && payload.cwd) || process.cwd();
  const exact = exactPayloadText(payload);
  return rule.id === 'git-clean-force-delete' ? classOfClean(text, cwd, exact) : classOfDelete(rule, text, cwd, scratchRoots(payload, sessionDir), exact);
}

// Reads `W=/a/b; rm -rf $W/c`. Only a variable that certainly has one plain value counts: set once, as a command
// of its own behind `;` or a new line, and nothing around it that can skip or repeat it. A name that stays
// unknown keeps its `$`, so its target counts as uncertain.
function knownVariables(text, exact) {
  const values = new Map();
  const fill = word => word.replace(/^\$(?:(\w+)|\{(\w+)\})(?=[\\/]|$)/, (all, a, b) => values.get(a || b) || all);
  // Another shell has its own variables, and these commands can set any name.
  if (/\b(?:(?:ba|z|da|k)?sh|cmd|pwsh|powershell)\b[^\n;|&]*\s[-/][A-Za-z]*c|\b(?:eval|source)\b|(?:^|[;&|\n])\s*\.\s/im.test(exact)) return fill;
  // Behind the first of these a command may be skipped, repeated or run in a shell of its own.
  const plain = exact.slice(0, (/\b(?:if|for|while|until|case|select|function)\b|[({]/.exec(exact.replace(/\$\{/g, '  ')) || { index: exact.length }).index);
  const changed = name => new RegExp(`\\b(?:read|unset|for|select)\\b[^\\n;]*\\b${name}\\b`).test(exact) || !new RegExp(`(?:^|[;\\n])\\s*${name}=`).test(plain);
  const parts = text.split(/(&&|\|\||[;&|()\n])/);
  const set = name => (text.match(new RegExp(`(?:^|[\\s;&|(])${name}\\+?=`, 'g')) || []).length;
  for (let i = 0; i < parts.length; i += 2) {
    const [first = '', ...rest] = words(parts[i]);
    const match = /^(\w+)=(.+)$/.exec(first);
    if (!match || rest.length || !/^(?:;|\n|)$/.test(parts[i - 1] || '') || !/^(?:;|\n|&&|)$/.test(parts[i + 1] || '') || set(match[1]) !== 1 || changed(match[1])) continue;
    const literal = fill(match[2]);
    if (isStaticDeleteTarget(literal) && literal.length > 1) values.set(match[1], literal);
  }
  return fill;
}

// The user's own scratch folders, `"scratch": ["D:/work", "!D:/work/keep"]` in ~/.harness/config.json. What is
// inside passes, but not the folder itself, nor a folder behind "!" or one that holds it.
function userScratch() {
  let list;
  try { list = readConfig().scratch; } catch { return () => false; }
  const folders = (Array.isArray(list) ? list : []).filter(entry => typeof entry === 'string');
  const usable = entry => pathApiFor(windowsDrive(entry)).isAbsolute(windowsDrive(entry));
  const read = entry => absoluteTarget(entry);
  const open = folders.filter(entry => !entry.startsWith('!') && usable(entry)).map(read);
  const kept = folders.filter(entry => entry.startsWith('!')).map(entry => entry.slice(1).trim());
  if (!kept.every(usable)) return () => false; // an exception that cannot be read must not be lost
  const keep = kept.map(read);
  return target => open.some(root => isWithin(target, root) && !isWithin(root, target))
    && !keep.some(folder => isWithin(target, folder) || isWithin(folder, target));
}

// Sanitize target/path shown to the user/agent: reveal command-read markers, strip control/PUA chars, mask secrets, cap at 200.
function safeShown(value) {
  const clean = reveal(String(value || '')).replace(/[\u0000-\u001f\u007f-\u009f\ue000-\uf8ff]/g, '');
  return findSecrets(clean).size ? '(its name holds a key)' : clean.slice(0, 200);
}

// Leave single-quoted spans out (where $, *, ? and ` are literal) without touching single quotes inside double quotes.
const stripSingleQuotes = (exact, powershell = false) => exact.replace(
  powershell ? /"(?:[^"`]|`[\s\S])*"|'[^']*'|`[\s\S]/g : /"(?:[^"\\]|\\[\s\S])*"|'[^']*'|\\[\s\S]/g,
  match => (match[0] === "'" ? '' : match)
);
const singleDelete = (exact, powershell = false) => !/[;&|\r\n$`*?]/.test(stripSingleQuotes(exact, powershell)) && !/(?:^|[\s"'=])~/.test(exact);
const cleanSingle = exact => {
  if (/[$`%]/.test(exact) || /(?:^|[\s"'=])~/.test(exact)) return false;
  const unquoted = exact.replace(/"(?:[^"\\]|\\[\s\S])*"|'[^']*'|\\[\s\S]/g, match => (match[0] === '"' || match[0] === "'" ? '' : match));
  return !/[;&|\r\n*?[\]{}]/.test(unquoted);
};

function classOfDelete(rule, text, cwd, roots, exact) {
  const targets = deleteTargets(text, rule.id, cwd);
  if (targets.length === 0) return { class: 'unclear', target: '(no target)' };
  const badFind = targets.find(one => one.unclear);
  if (badFind) return { class: 'unclear', target: badFind.unclear };
  if (targets.some(one => !one.target)) return { class: 'unclear', target: '(no target)' };
  const value = knownVariables(text, exact);
  const isUserScratch = userScratch();
  const moves = /(?:^|[;&|(\n]\s*)(?:git\s+(?:\S+\s+)*)?(?:mv|move|Move-Item|mi)\s/i.test(text); // may put a file where none is now
  const single = singleDelete(exact, rule.id === 'powershell-recursive-force-delete');
  const special = new Set();
  const paths = new Map();
  // First what needs no Git: one target that cannot be read stops the whole command.
  for (const { target, folders, cache } of targets) {
    const whole = value(target).replace(/(?<=[^\\/])[\\/]\*$/, ''); // `dist/*` is the content of dist
    const literal = isStaticDeleteTarget(whole);
    if (!literal && (!single || whole.startsWith('~'))) return { class: 'unclear', target };
    for (const folder of folders) {
      if (!folder && !pathApiFor(whole).isAbsolute(whole)) return { class: 'unclear', target };
      const absolute = absoluteTarget(whole, folder);
      if (!literal) { special.add(absolute); continue; }
      if (roots.some(root => isWithin(absolute, root) && !isWithin(root, absolute)) || isUserScratch(absolute)) continue;
      if (moves && !fs.existsSync(absolute)) return { class: 'unclear', target };
      paths.set(absolute, paths.has(absolute) && paths.get(absolute) !== cache ? null : cache);
    }
  }
  const asks = askReason => ({ class: 'irreversible', askReason });
  if (special.size) return asks(`The path ${safeShown([...special][0])} holds special characters, so the gate cannot check what it deletes.`);
  let found = null;
  // The first loss decides: Git is slow, and a command can name hundreds of paths.
  for (const [absolute, cache] of paths) {
    if (cache && onlyCachesBelow(absolute, cache)) continue;
    // Git Bash has its temp folder at /tmp, where Node finds nothing.
    const msysTemp = process.platform === 'win32' && /^[\\/](?:var[\\/])?tmp[\\/]?$/.test(absolute.replace(/^[A-Za-z]:/, ''));
    const loss = msysTemp ? 'lost' : lostByDelete(absolute);
    if (loss === 'committed') found = 'repairable';
    if (loss !== 'lost') continue;
    const more = paths.size > 1 ? ` It is one of ${paths.size} paths that this command may delete.` : '';
    if (!fs.existsSync(pathApiFor(absolute).dirname(absolute))) return asks(`The folder of ${safeShown(absolute)} was not found, so the gate cannot check what it deletes.${more}`);
    return asks(rule.id === 'find-delete'
      ? `find would delete files below ${safeShown(absolute)}. Git cannot bring back all of them.${more}`
      : `Would delete ${safeShown(absolute)}. Git cannot bring back all of it.${more}`);
  }
  return found ? { class: found } : null;
}

function classOfClean(text, cwd, exact) {
  let calls = 0;
  let moved = false; // `git reset && git clean` also takes files that Git knows now
  let unclearTarget = null;
  const lostFolders = [];
  const single = cleanSingle(exact);
  walkCommands(text, cwd, (verb, rest, folders) => {
    if (verb !== 'git' || unclearTarget) return;
    const { inside, command, args } = gitCall(rest);
    if (command !== 'clean') {
      if (!/^(?:status|diff|log|show|fetch|ls-files|rev-parse|branch)$/.test(command)) moved = true;
      return;
    }
    calls++;
    if (moved) { unclearTarget = inside === '.' ? [verb, ...rest].join(' ') : inside; return; }
    const badArg = args.find(arg => !isStaticDeleteTarget(arg));
    if (badArg && (!single || badArg.startsWith('~'))) { unclearTarget = badArg; return; }
    if (!isStaticDeleteTarget(inside) && (!single || inside.startsWith('~'))) { unclearTarget = inside; return; }
    for (const folder of folders) {
      if (!folder) { unclearTarget = inside === '.' ? [verb, ...rest].join(' ') : inside; return; }
      const targetFolder = absoluteTarget(inside, folder);
      if (lostByClean(targetFolder, args) === 'lost') {
        if (!lostFolders.includes(targetFolder)) lostFolders.push(targetFolder);
      }
    }
  });
  if (unclearTarget) return { class: 'unclear', target: unclearTarget };
  if (!calls) return { class: 'unclear', target: '(no target)' };
  if (lostFolders.length) return { class: 'irreversible', askReason: `git clean would delete files in ${safeShown(lostFolders[0])} that Git cannot bring back.` };
  return null;
}

// Codex and Antigravity call every shell Bash. On Windows it is PowerShell unless the user chose another one,
// so the command is read both ways there. A here-document is none in PowerShell.
function classify(payload, rules, sessionDir, { host = 'claude', platform = process.platform } = {}) {
  const tool = toolNameOf(payload);
  const exact = exactPayloadText(payload);
  if (!exact) return null;
  const found = matchesAs(tool, exact, payload, rules, sessionDir);
  if (tool === 'Bash' && platform === 'win32' && host !== 'claude' && !exact.includes('<<')) found.push(...matchesAs('PowerShell', exact, payload, rules, sessionDir));
  const severity = rule => (rule.broken ? Infinity : SEVERITY[rule.class]);
  return found.reduce((worst, rule) => (worst && severity(worst) >= severity(rule) ? worst : rule), null);
}

// Every match, each with its class. The order of the rules decides between equals.
function matchesAs(tool, exact, payload, rules, sessionDir) {
  const shell = SHELLS.includes(tool);
  // Read past an assignment of TMPDIR before the prefixes are removed.
  const text = shell ? readCommand(exact, tool) + (/\bTMPDIR=/.test(exact) ? '\n#TMPDIR=' : '') : exact;
  const found = [];
  // Before the other rules: a forced push that sends a secret is about the secret.
  const sent = shell ? pushedSecretsFiles(text, (payload && payload.cwd) || process.cwd()) : [];
  const forced = sent.forced ? ' It also overwrites the history of the remote.' : '';
  if (sent.length) found.push({ id: 'secrets-file-push', reason: (sent.unclear
    ? 'This repository has a file that usually holds secrets and that the remote does not have. A step before the push can change what is sent, so run the push as a command of its own: then it is only stopped when it sends such a file.'
    : 'This push would send a file that usually holds secrets, for the first time. What was pushed cannot be taken back.') + forced, scope: 'always', class: 'irreversible', tellUser: true, file: sent.join(', ') });
  for (const rule of rules) {
    if (!rule.tools.includes(tool)) continue;
    if (!new RegExp(rule.pattern, rule.flags || '').test(text)) continue;
    const resolved = rule.class === 'by-loss' ? classByLoss(rule, text, payload, sessionDir) : { class: rule.class || 'irreversible' };
    if (!resolved) continue;
    // The content decides: what names a secrets file cannot be taken back.
    if (resolved.class === 'repairable' && new RegExp(SECRETS_FILE).test(reveal(text))) resolved.class = 'irreversible';
    found.push({ ...rule, ...resolved });
  }
  if (!shell) return found;
  if (new RegExp(`${START}${POSTS}`).test(text) && findSecrets(exact).size) found.push(KEY_SEND);
  if (waitsForItself(exact, text)) found.push(SELF_WAIT);
  return found;
}

// Owner, 2026-12-27: a wait that can go on for ever is stopped, any other wait only gets a reminder.
// `pgrep -f` reads whole command lines, and the shell that waits holds the pattern in its own. On Linux one
// wait finds itself; macOS leaves out the own shell, but two waits for the same thing find each other.
const SELF_WAIT = { id: 'wait-finds-itself', broken: true, scope: 'always',
  reason: 'This loop has no end but pgrep -f, and its own command line holds the text that it looks for. So it finds itself (Linux) or a second wait of the same kind (macOS), and waits for ever. Use: harness wait --pid <number>, or harness wait --file <path> with a file that the job writes last.' };

const PGREP_F = String.raw`\bpgrep\s+((?:-\w+\s+)*-\w*f\w*(?:\s+-\w+)*)\s+(?:--\s+)?("[^"]+"|'[^']+'|[^\s"'$\x60;|&<>()]+)(?:\s*(?:\d|&)?>\s*(?:&\d|[^\s;|&]+))*\s*`;
// A word is a command only where a command can start; `job.done` and `echo to exit` are none.
const LOOP_END = String.raw`((?:(?!(?<=[;\n&})]\s*)done\b)[\s\S])*)(?<=[;\n&})]\s*)done\b`;
// Certain is only a body of commands that never end a loop. Any other command could, so the list names the few that cannot.
const HARMLESS = /^(?:sleep|echo|printf|date|uptime|true|:)(?=\s|$)/;
const onlyWaits = (body, raw) => !/\$\(|`|\$\{[^}]*\?/.test(raw) // a substitution or ${name:?} can end the shell
  && body.replace(/&?>+\s*&?\s*[^\s;|&]+/g, '').split(/[;\n]|&&|\|\|/).map(command => command.trim()).filter(Boolean)
    .every(command => HARMLESS.test(command) && !/[&|()<>]/.test(command));
// Something around the loop that can end it or give a word another meaning.
const OUTER_END = /\b(?:kill|pkill|killall|trap|alias|function|ulimit|set|setopt|shopt|enable|source)\b|\(\)\s*\{|\bdone\s*&(?!&)|\b(?:ba|z|k|da)?sh\s+-\w*e/;
// The forms whose only end is a pgrep that finds nothing. Everything else has, or may have, another end.
const ENDLESS = [
  new RegExp(String.raw`\b(?:while\s+|until\s+!\s*)${PGREP_F}[;\n]\s*do\b${LOOP_END}`, 'dg'),
  new RegExp(String.raw`\bwhile\s+(?:true|:)\s*[;\n]\s*do\s+${PGREP_F}\|\|\s*break\b${LOOP_END}`, 'dg'),
];
const QUOTED = /"(?:[^"\\]|\\[\s\S])*"|'[^']*'/g;

// The command itself, and the script of each `bash -c "…"` that no timeout ends.
function scriptsIn(command, all = false) {
  return [command, ...[...command.matchAll(QUOTED)].filter(({ index }) => {
    const before = command.slice(0, index).split(/[;\n|&]/).at(-1);
    return /(?:\s-\w*c|\beval)\s+$/.test(before) && (all || !/\btimeout\s/.test(before));
  }).map(([quoted]) => quoted.slice(1, -1))];
}

function waitsForItself(exact, text) {
  // In the prepared text a quoted example is one word and a here-document is gone, so this says that a loop runs.
  if (!/\bpgrep\s+(?:-\w+\s+)*-\w*f\w*\s[\s\S]*\bdone\b/.test(text)) return false;
  if (OUTER_END.test(exact)) return false;
  return scriptsIn(exact).some(script => {
    // Quoted words are no commands: a message with "done" or "exit" in it changes nothing.
    const code = script.replace(QUOTED, quoted => quoted[0] + 'x'.repeat(quoted.length - 2) + quoted[0]);
    return ENDLESS.some(form => [...code.matchAll(form)].some(match => {
      const pattern = script.slice(...match.indices[2]).replace(/^(["'])([\s\S]*)\1$/, '$2');
      // Other options, such as -x, -v, -u or -P, change what is found, so nothing is certain.
      if (/[^\s\-flaiqn]/.test(match[1]) || !onlyWaits(match[3], script.slice(...match.indices[3]))) return false;
      if (script[match.indices[2][0]] === '"' && /`|\$[\w{(]/.test(pattern)) return false; // unknown here
      try { return new RegExp(pattern).test(exact); } catch { return false; }
    }));
  });
}

// A loop with such a pgrep that is not certain to hang: allowed, with a word to the model.
const WAIT_HINT = 'Harness: this loop asks pgrep -f for a text that its own command line holds, so it can take its own shell or another wait for the job. If you wait for a program, use: harness wait --pid <number>, or harness wait --file <path> with a file that the job writes last.';
function waitHint(payload, host) {
  const tool = toolNameOf(payload);
  if (!['claude', 'codex'].includes(host) || !SHELLS.includes(tool)) return null;
  const exact = exactPayloadText(payload);
  if (!exact || !exact.includes('pgrep') || !/\bpgrep\s+(?:-\w+\s+)*-\w*f\w*\s[\s\S]*\bdone\b/.test(readCommand(exact, tool))) return null;
  const found = scriptsIn(exact, true).some(script => /\b(?:while|until|for)\b/.test(script) && [...script.matchAll(new RegExp(PGREP_F, 'g'))].some(([, flags, quoted]) => {
    const pattern = quoted.replace(/^(["'])([\s\S]*)\1$/, '$2');
    if (/x/.test(flags) || (quoted[0] === '"' && /`|\$[\w{(]/.test(pattern))) return false;
    try { return new RegExp(pattern).test(exact); } catch { return false; }
  }));
  return found ? { hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: WAIT_HINT } } : null;
}

// Adding a secrets file can be undone, so it is allowed, with a word to the model.
function addHint(payload, host) {
  const tool = toolNameOf(payload);
  const exact = exactPayloadText(payload);
  if (!['claude', 'codex'].includes(host) || !SHELLS.includes(tool) || !/\bgit\b/.test(exact || '')) return null;
  const [file] = newSecretsFiles(readCommand(exact, tool), payload.cwd || process.cwd());
  return file ? { hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: `Harness: this adds ${path.basename(file)}, which usually holds secrets, to git for the first time. Nothing has left the machine. If it holds a real secret, take it out with "git rm --cached" and name it in .gitignore before a commit: a push of it is stopped, also when a later commit deletes it.` } } : null;
}

const KEY_SEND = { id: 'secret-value-send', reason: 'The text holds a key or another secret value.', scope: 'always', class: 'irreversible', tellUser: true };

// A key in the arguments of an MCP tool that does more than read.
function structuredSecret(payload, descriptor) {
  return descriptor.toolFamily === 'mcp' && descriptor.classification !== 'safe' && findSecrets(toolInputOf(payload)).size ? KEY_SEND : null;
}

// High risk: a security-sensitive rule, or any matched action that names a secrets file or changes access.
// Returns what to tell the user, or null.
function highRisk(payload, rule) {
  const tool = toolNameOf(payload);
  if (!SHELLS.includes(tool) && rule.tellUser) return `[Harness actionGate:${rule.id}] ${rule.reason}`;
  if (!SHELLS.includes(tool)) return changesAccess(payload) ? `[Harness actionGate:${rule.id}] This changes who has access, or a secret.` : null;
  const file = rule.file ? [rule.file] : new RegExp(SECRETS_FILE).exec(reveal(readCommand(exactPayloadText(payload), tool)));
  if (!rule.tellUser && !file) return null;
  return `[Harness actionGate:${rule.id}] ${rule.reason}${file ? ` Secrets file: ${findSecrets(file[0]).size ? '(its name holds a key)' : file[0]}.` : ''}`;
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

// Owner, 2026-12-26: the user decides in ~/.harness/config.json what happens when secrets would leave the
// machine: "ask" (default) or "deny". There is no "allow", so an agent that edits the file gains nothing
// beyond the question. A value that cannot be read counts as "ask" and is named in the question.
const configFile = () => path.join(process.env.HARNESS_HOME || path.join(os.homedir(), '.harness'), 'config.json');
const readConfig = () => JSON.parse(fs.readFileSync(configFile(), 'utf8').replace(/^\uFEFF/, ''));
const LEAVING = new Set(['secrets-file-send', 'secrets-file-push', 'environment-send', 'secret-value-send']);
function leavingSetting() {
  const file = configFile();
  let value;
  try { value = readConfig().secretsLeaving; } catch (err) {
    return err.code === 'ENOENT' ? { value: 'ask' } : { value: 'ask', problem: `${file} cannot be read, so this asks.` };
  }
  if (value === undefined || value === 'ask' || value === 'deny') return { value: value || 'ask' };
  return { value: 'ask', problem: `secretsLeaving in ${file} must be "ask" or "deny", so this asks.` };
}

function denyOutput(reason) {
  const output = askOutput(reason);
  output.hookSpecificOutput.permissionDecision = 'deny';
  return output;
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

// Who runs the call (#796). A launcher marks its workers with
// HARNESS_ROLE=worker, Claude Code and Codex name a subagent in agent_id, and on Antigravity a subagent has a
// conversation that is not the root one. No signal means the coordinator or a person.
// `input` is what the host sent, when an adapter changed it. Only the names of its fields are kept.
function roleOf(payload, options = {}) {
  const input = options.input || payload || {};
  const { conversationId, rootConversationId } = input;
  const child = Boolean(conversationId && rootConversationId && conversationId !== rootConversationId);
  const signal = process.env.HARNESS_ROLE === 'worker' ? 'HARNESS_ROLE' : input.agent_id ? 'agent_id' : child ? 'rootConversationId' : null;
  return {
    role: signal ? 'worker' : null,
    roleSignal: signal,
    inputKeys: Object.keys(input).sort(),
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
    ruleClass: rule.class || null,
    disposition,
    host,
    ...roleOf(payload, options),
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
  const host = detectHost(payload, options.host);
  const rule = structuredSecret(payload, structured.descriptor) || structured.rule || classify(payload, table.rules, context.sessionDir, { host });

  if (!rule) {
    const record = structured.hostDeferred ? recordDecision(payload, {
      id: 'reversible-mutation',
      reason: 'A structured change that can be undone is left to the host.',
    }, table, host, 'deferred-to-host', { ...options, sessionDir: context.sessionDir }) : null;
    return {
      kind: 'allow',
      exitCode: 0,
      stdout: waitHint(payload, host) || addHint(payload, host),
      stderr: table.degraded ? `[Harness actionGate] ${table.degradationReason}; built-in defaults active.` : null,
      rule: null,
      table,
      descriptor: structured.descriptor,
      ...(record ? { record } : {}),
    };
  }

  const reason = decisionReason(rule, table);
  if (rule.broken) {
    const record = recordDecision(payload, rule, table, host, 'rejected', { ...options, sessionDir: context.sessionDir }, { rejectionReason: 'command-cannot-work' });
    return hostSupportsAsk(host)
      ? { kind: 'deny', exitCode: 0, stdout: denyOutput(reason), stderr: null, rule, table, record }
      : { kind: 'block', exitCode: 2, stdout: null, stderr: reason, rule, table, record };
  }
  const asks = hostSupportsAsk(host);
  const decided = { ...options, sessionDir: context.sessionDir };
  const stop = (why, rejectionReason) => {
    const record = recordDecision(payload, rule, table, host, 'rejected', decided, { rejectionReason });
    return asks
      ? { kind: 'deny', exitCode: 0, stdout: denyOutput(why), stderr: null, rule, table, record }
      : { kind: 'block', exitCode: 2, stdout: null, stderr: why, rule, table, record };
  };
  if (rule.class === 'unclear') {
    const how = rule.id === 'git-clean-force-delete'
      ? 'Run git clean as a command of its own, in the form git -C <full path> clean …, without variables or unquoted wildcards.'
      : 'Run the delete as a command of its own, with the full path and without variables or wildcards.';
    return stop(`[Harness actionGate:${rule.id}] The gate cannot tell what this deletes: ${safeShown(rule.target)}. Nothing was run. ${how}`, 'unclear-delete');
  }
  // GATE-003: first who runs it, then what can be repaired.
  if (roleOf(payload, options).role === 'worker') return stop(`${reason} A worker does not run this. Leave it undone and name it in your report, so that the coordinator can decide.`, 'worker');
  if (rule.class === 'banned') return stop(reason, 'banned');
  const leaving = LEAVING.has(rule.id) ? leavingSetting() : { value: 'ask' };
  const askBase = rule.askReason ? decisionReason({ ...rule, reason: rule.askReason }, table) : null;
  const risk = [askBase || highRisk(payload, rule) || reason, table.degraded && !askBase && highRisk(payload, rule) && reason, leaving.problem].filter(Boolean).join(' ');
  if (asks && leaving.value === 'deny') return stop(`${risk} The user's Harness config refuses this. Do not send it another way.`, 'user-config-secrets-leaving-deny');
  if (asks && (rule.class !== 'repairable' || gatePolicy(options) === ALWAYS_ASK_POLICY)) {
    const record = recordDecision(payload, rule, table, host, 'pending-approval', decided);
    return { kind: 'ask', exitCode: 0, stdout: askOutput(risk), stderr: null, rule, table, record };
  }
  if (asks || (rule.class === 'repairable' && RECORDING_HOSTS.has(String(host).toLowerCase()) && gatePolicy(options) !== ALWAYS_ASK_POLICY)) {
    const record = recordDecision(payload, rule, table, host, 'deferred-to-host', decided);
    // No permissionDecision: the host's mode, rules and classifier decide. A degraded rule table still
    // surfaces to the user as a systemMessage.
    return { kind: 'defer', exitCode: 0, stdout: asks && table.degraded ? warningOutput(reason) : null, stderr: null, rule, table, record };
  }
  return stop(`${reason} Host '${host}' has no Harness-verified ask-style decision path, so the action is blocked.`, 'host-ask-decision-unverified-or-unsupported');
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
};

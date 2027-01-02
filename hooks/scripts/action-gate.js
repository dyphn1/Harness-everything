#!/usr/bin/env node
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const spawnSync = (...args) => require('child_process').spawnSync(...args); // loading it takes 8 ms, and most events start no program
const {
  getWorkspaceRoot,
  getSessionDir,
} = require('./lib/harness-state');
const { sha256 } = require('./lib/hash');
const { readInput } = require('./lib/hook-input');
// After an action and at Stop only the audit record is read, so what judges a command is loaded when one is judged.
const from = (file, name) => (...args) => require(file)[name](...args);
const [readCommand, reveal] = ['readCommand', 'reveal'].map(name => from('./lib/command-read', name));
const findSecrets = from('./lib/secret-mask', 'findSecrets');
const cleanTargets = from('./lib/lost-files', 'cleanTargets');
const [absolute, apiFor, containsProtected, inScratch, insideSafeRoot, isDirectory, isSecret, placeOf, rootsFor, within] = ['absolute', 'apiFor',
  'containsProtected', 'inScratch', 'insideSafeRoot', 'isDirectory', 'isSecret', 'placeOf', 'rootsFor', 'within'].map(name => from('./lib/place', name));
const secretsFile = () => require('./lib/place').SECRETS_FILE;
const RULES_PATH = process.env.HARNESS_ACTION_GATE_RULES_PATH || path.join(__dirname, 'action-gate-rules.json');
const ASK_CAPABLE_HOSTS = new Set(['claude']);
// Hosts that cannot ask, but whose workers can be told apart: what can be repaired is only recorded there (GATE-003).
const RECORDING_HOSTS = new Set(['codex', 'agy', 'antigravity']);
const VALID_SCOPES = new Set(['always', 'place']);
// GATE-003: the more severe class decides when a command matches several rules. 'by-place' reads the action's location.
const SEVERITY = { repairable: 1, irreversible: 2, banned: 3, unclear: 4 };
const VALID_CLASSES = new Set(['repairable', 'irreversible', 'banned', 'by-place']);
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
// here, write the JSON again from the exported BUILTIN_RULES. A test compares the two.
// A valid-but-empty table stays empty so CI can catch policy erasure.
const SHELLS = ['Bash', 'PowerShell'];
const builtinRules = (SECRETS_FILE = secretsFile()) => [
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
  ['git-stash-clear', SHELLS, `${START}git\\b${REST}\\sstash\\s+clear\\b`, 'i', 'This discards all stashed work.', 'always', 'repairable'],
  ['git-clean-force-delete', SHELLS, `${GIT}clean\\b${REAL}(?!${REST}\\s-[A-Za-z]*n)(?=${REST}\\s(?:-[A-Za-z]*f|--force\\b))`, 'i', 'git clean with force can remove untracked work.', 'always', 'by-place'],
  ['recursive-delete', ['Bash'], `${START}(?:rm|rmdir)\\b`, 'i', 'A delete outside the working folders can remove work.', 'place', 'by-place'],
  ['find-delete', ['Bash'], `${START}find\\b${REST}\\s(?:-delete\\b|-exec(?:dir)?\\s+(?:/bin/)?rm\\b)`, '', 'find can delete many files outside the working folders.', 'place', 'by-place'],
  ['powershell-recursive-force-delete', SHELLS, `${START}(?:(?:Remove-Item|ri|rm|rmdir|rd|del|erase)\\b|cmd\\s+/{1,2}[ck]\\s+(?:rmdir|rd|del|erase)\\b)(?!${REST}\\s-WhatIf\\b)`, 'i', 'A delete outside the working folders can remove work.', 'place', 'by-place'],
  ['sql-destructive-ddl', SHELLS, `${START}(?:(?:psql|mysql|sqlcmd|sqlite3)\\b${REST})?\\b(?:DROP${GAP}(?:TABLE|DATABASE|SCHEMA)\\b|TRUNCATE${GAP}[^\\s\\ue000-\\ue07f-]|DELETE${GAP}FROM\\b(?![^\\r\\n;\\ue03b]*\\bWHERE\\b))`, 'i', 'Destructive SQL can irreversibly remove data or schema state.', 'always', 'irreversible'],
  ['package-publish', SHELLS, `${START}(?:(?:npm|pnpm|yarn|cargo|poetry|twine)\\s+(?:-\\S+\\s+(?:(?!publish\\b)[^\\s-]\\S*\\s+)?)*publish\\b|twine\\s+upload\\b|docker\\s+push\\b)${REAL}`, 'i', 'Publishing creates an external package/release side effect.', 'always', 'repairable'],
  ['github-release-create', SHELLS, `${START}gh\\s+release\\s+create\\b(?!${REST}\\s(?:--draft|-d)(?=\\s|$))`, 'i', 'Creating a GitHub release publishes it to others.', 'always', 'repairable'],
  ['github-delete', SHELLS, `${START}gh\\s+(?:repo|release)\\s+delete\\b`, 'i', 'Deleting a repository or a release cannot be undone here.', 'always', 'irreversible'],
  ['production-deploy', SHELLS, `${START}(?:kubectl\\s+(?:-\\S+\\s+(?:(?!apply)[^\\s-]\\S*\\s+)?)*apply|helm\\s+(?:upgrade|install)|terraform\\s+(?:-\\S+\\s+)*apply|vercel\\s+deploy|fly\\s+deploy|gcloud\\s+run\\s+deploy|(?:npm|pnpm|yarn)\\s+(?:run\\s+)?deploy|deploy\\s+to\\s+(?:prod|production|live))(?![\\w:-])${REAL}`, 'i', 'This changes an external environment.', 'always', 'repairable'],
  ['external-delete', SHELLS, `${START}(?:kubectl\\s+(?:-\\S+\\s+(?:(?!delete)[^\\s-]\\S*\\s+)?)*delete|helm\\s+uninstall|terraform\\s+(?:-\\S+\\s+)*destroy)(?![\\w:-])${REAL}`, 'i', 'This removes parts of an external environment, and data with them.', 'always', 'irreversible'],
  ['access-change', SHELLS, `${START}(?:gh\\s+secret\\s+(?:set|delete|remove)|gh\\s+repo\\s+deploy-key\\s+(?:add|delete)|kubectl\\s+(?:-\\S+\\s+(?:(?!create)[^\\s-]\\S*\\s+)?)*create\\s+(?:secret|role|rolebinding|clusterrole|clusterrolebinding))(?![\\w:-])${REAL}`, 'i', 'This changes a key, a secret or who has access.', 'always', 'irreversible'],
].map(([id, tools, pattern, flags, reason, scope, group, tellUser]) => ({ id, tools, pattern, flags, reason, scope, class: group, ...(tellUser ? { tellUser } : {}) }));

function hashExact(value) {
  return sha256(value || '');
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
      rules: builtinRules().map(validateRule),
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

const REDIRECT = /(?:\d|&)?>{1,2}\s*(?:&\d|[^\s;&|()]+)/g;
const FOLDER_CHANGE = /(?:^|[\s;&|({])(?:cd|pushd|popd|Set-Location)(?![\w.-])/i;
const FUNCTION = /(?:^|[\s;&|({])(?:function\s+[\w-]+(?:\s*\(\s*\))?|[\w-]+\s*\(\s*\))\s*[({]/g;
// Where the first function starts whose body changes the folder, or Infinity.
function functionWithFolderChange(text) {
  for (const { index, 0: head } of text.matchAll(FUNCTION)) {
    let end = index + head.length;
    for (let depth = 1; depth && end < text.length; end++) depth += /[({]/.test(text[end]) ? 1 : /[)}]/.test(text[end]) ? -1 : 0;
    if (FOLDER_CHANGE.test(text.slice(index + head.length - 1, end))) return index;
  }
  return Infinity;
}
// Whether `eval` or `source` can leave the shell in another folder. Text that cannot be read can.
function hidesFolderChange(verb, rest, folders, homeDir) {
  if (verb === 'eval') return /[$`]/.test(rest.join(' ')) || FOLDER_CHANGE.test(rest.join(' '));
  if (verb !== '.' && verb !== 'source') return false;
  return folders.some(folder => {
    try {
      const file = path.resolve(folder, homePath(rest[0], { homeDir }));
      const stat = fs.statSync(file); // a pipe would block, and a device has no end
      return !stat.isFile() || stat.size > 1024 * 1024 || FOLDER_CHANGE.test(fs.readFileSync(file, 'utf8'));
    } catch (_) { return true; }
  });
}
// Calls visit(verb, words, folders, raw) for every command in the prepared text. `placeMode` is the context of the place rules.
function walkCommands(text, cwd, visit, placeMode = false, homeDir = os.homedir(), platform = process.platform) {
  let seen = [cwd];
  let folders = [cwd];
  const commands = (placeMode ? text : text.replace(REDIRECT, ' ')).split(/(&&|[;&|()\n])/);
  // The shell is not simulated (#859): a function that changes the folder can run anywhere after this place.
  const unknownFrom = placeMode ? functionWithFolderChange(text) : Infinity;
  for (let i = 0, at = 0; i < commands.length; at += commands[i++].length) {
    if (at <= unknownFrom && unknownFrom < at + commands[i].length) seen = folders = [...folders, null];
    if (i % 2) {
      if (commands[i] !== '&&') folders = seen;
      continue;
    }
    const [verb = '', ...rest] = words(placeMode ? commands[i].replace(REDIRECT, ' ') : commands[i]);
    if (/^(?:cd|pushd|popd|Set-Location)$/i.test(verb)) {
      const to = rest.find(word => word !== '--') || '~';
      const known = !/[\$%`*?{}]/.test(to) && to !== '-';
      const expanded = placeMode ? homePath(to, { homeDir }) : to;
      const absTo = known && isAbsTarget(expanded, platform);
      const next = folders.map(from => (known && (from || absTo) ? absoluteTarget(expanded, from || cwd, platform) : null));
      if (placeMode) {
        const exists = next.length && next.every(folder => isDirectory(folder, placeMode));
        folders = [...new Set(exists ? next : [...folders, ...next])];
      } else folders = [...new Set(next)];
      seen = [...new Set([...seen, ...folders])];
      if (seen.length > 20) seen = folders = [null]; // too many to follow
    } else if (verb || (placeMode && commands[i].includes('>'))) visit(verb, rest, folders, commands[i]);
    if (placeMode && hidesFolderChange(verb, rest, folders, homeDir)) seen = folders = [...folders, null]; // a write to a protected file still asks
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

// What a command does to the stashes: where it clears them, whether it makes new ones, and whether it also removes for
// good what no name holds any more. The words are read as Git reads them, since a folder can be called `remote` or `prune`.
function stashCommands(text, cwd) {
  const found = { clears: [], adds: false, forGood: false };
  walkCommands(text, cwd, (verb, rest, folders) => {
    if (!/^git$/i.test(verb)) return;
    let at = 0;
    for (; /^-/.test(rest[at] || ''); at++) if (/^(?:-[Cc]|--(?:git-dir|work-tree|namespace|super-prefix|config-env|attr-source))$/.test(rest[at])) at++;
    const options = rest.slice(0, at), [command, ...args] = rest.slice(at);
    if (command === 'prune' || (command === 'gc' && (args.some(word => word.startsWith('--prune=')) || options.some((word, i) => /^(?:-c|--config-env)$/.test(options[i - 1]) ? /^gc\.(?:.*\.)?pruneExpire=/i.test(word) : /^--config-env=gc\.(?:.*\.)?pruneExpire=/i.test(word))))) found.forGood = true;
    if (command !== 'stash') return;
    // Another option than these can name another repository.
    if (args[0] === 'clear') found.clears.push({ folders, inside: gitCall(rest).inside, elsewhere: options.some((word, i) => /^--(?!no-pager$|paginate$|literal-pathspecs$|no-optional-locks$)/.test(word) && !/^-[Cc]$/.test(options[i - 1] || '')) });
    else if (!args[0] || /^(?:push|save|store|-.*)$/.test(args[0])) found.adds = true;
  });
  return found;
}

// Files that usually hold secrets and that a push would send for the first time. Owner, 2026-12-27: adding a
// file can be undone, sending it cannot, so the question comes here. A file that a later commit deletes is
// still in the history that is sent.
function pushedSecretsFiles(text, cwd) {
  if (!/\bpush\b/.test(text)) return [];
  const secret = new RegExp(`${secretsFile()}$`);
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
  const secret = new RegExp(`${secretsFile()}$`);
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

const isAbsTarget = (target, platform = process.platform) => {
  const text = platform === 'win32' ? String(target || '').replace(/^[\\/]([A-Za-z])(?=[\\/]|$)/, '$1:').replace(/^([A-Za-z]:)$/, '$1\\') : String(target || '');
  return Boolean(text) && apiFor(text, platform).isAbsolute(text);
};
const absoluteTarget = (target, cwd, platform = process.platform) => (target ? absolute(target, { cwd, platform }) : null);
const isWithin = (target, root, platform = process.platform) => Boolean(target && root && within(absolute(target, { platform }), absolute(root, { platform }), platform));
const safeShown = value => {
  const clean = reveal(String(value || '').replace('.wildcard-child', '*')).replace(/[\u0000-\u001f\u007f-\u009f\ue000-\uf8ff]/g, '');
  return findSecrets(clean).size ? '(its name holds a key)' : clean.slice(0, 200);
};
const ENV_VARS = ['TMPDIR', 'TEMP', 'TMP', 'HOME', 'USERPROFILE'];
const RUNS_HEREDOC_PLACE = /(?:^|[;&|(\s])(?:\/(?:usr\/)?(?:local\/)?bin\/)?(?:(?:ba|z|da|k)?sh)(?:\.exe)?(?![\w.-])/i;

function cleanPlaceSource(command, tool) {
  const escape = tool === 'PowerShell' ? '`' : '\\';
  let out = '', heredocs = [], inQuote = '';
  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (ch === escape && inQuote !== "'") { out += ch + (command[++i] ?? ''); continue; }
    if (inQuote) { out += ch === inQuote ? (inQuote = '', ch) : inQuote === "'" && ch === '$' ? '\ue07f$' : ch; continue; }
    if (ch === '"' || ch === "'") { inQuote = ch; out += ch; continue; }
    if (ch === ',' && tool === 'PowerShell') { out += ' '; continue; }
    if (ch === '#' && /(?:^|[\s;&|(])$/.test(out.slice(-1))) { while (i + 1 < command.length && command[i + 1] !== '\n') i++; continue; }
    if (ch === '<' && tool === 'Bash' && command[i + 1] === '<' && command[i + 2] !== '<' && command[i - 1] !== '<') {
      const word = /^<<(-?)[^\S\n]*(["']?)([\w.-]+)\2/.exec(command.slice(i, i + 200));
      if (word) { heredocs.push({ end: word[3], tabs: Boolean(word[1]) }); i += word[0].length - 1; continue; }
    }
    if (ch === '\n' && heredocs.length) {
      const runs = RUNS_HEREDOC_PLACE.test(out.slice(out.lastIndexOf('\n') + 1));
      for (const { end, tabs } of heredocs) for (let done = false; !done && i < command.length;) {
        const next = command.indexOf('\n', i + 1), line = command.slice(i + 1, next < 0 ? command.length : next);
        done = (tabs ? line.replace(/^\t+/, '') : line).trimEnd() === end;
        if (runs && !done) out += `\n${line}`;
        i = next < 0 ? command.length : next;
      }
      heredocs = []; out += '\n'; continue;
    }
    out += ch;
  }
  return out;
}

function placeText(exact, tool, context) {
  const source = cleanPlaceSource(exact, tool), env = context.env || process.env;
  const assignments = [...source.matchAll(/(?:^|[;&|\n])\s*([A-Za-z_]\w*)=(?:"([^"]*)"|'([^']*)'|(\$\(mktemp\s+-d\))|([^\s;&|]+))/g)];
  const counts = new Map(), values = new Map();
  for (const match of assignments) counts.set(match[1], (counts.get(match[1]) || 0) + 1);
  const expand = text => (tool === 'PowerShell'
    ? text.replace(/(?<![`\ue07f])\$(?:\{(?:(env):)?([A-Za-z_]\w*)(?::\?[^}]*)?\}|(?:(env):)?([A-Za-z_]\w*))/gi, (all, e1, n1, e2, n2) => {
      const name = n1 || n2, up = name.toUpperCase();
      return (e1 || e2 ? ENV_VARS.includes(up) && (env[up] ?? env[name]) : values.get(name) ?? (up === 'HOME' && (env.HOME ?? env.home))) || all;
    })
    : text.replace(/(?<![\\\ue07f])(?:\$\{([A-Za-z_]\w*)(?::\?[^}]*)?\}|\$([A-Za-z_]\w*)(?!:))/g, (all, b, bare) => (values.get(b || bare) ?? (ENV_VARS.includes(b || bare) && env[b || bare])) || all));
  for (const match of assignments) {
    const name = match[1], raw = match[2] ?? match[3] ?? match[4] ?? match[5];
    if (counts.get(name) !== 1) continue;
    const value = match[3] === undefined && raw === '$(mktemp -d)' ? path.join(context.tempDir || os.tmpdir(), 'harness-gate-mktemp') : expand(raw);
    if (value && !/[$`*?{}]/.test(value)) values.set(name, value);
  }
  return readCommand(expand(source), tool);
}

const operands = (args, slashOptions = false) => {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const word = args[i];
    if (word === '--') { out.push(...args.slice(i + 1)); break; }
    if (/^(?:-Path|-LiteralPath)$/i.test(word)) { if (args[i + 1]) out.push(args[++i]); continue; }
    if (!word.startsWith('-') && !(slashOptions && /^\/[sqf]$/i.test(word))) out.push(word);
  }
  return out;
};

const placeContext = (payload, sessionDir, platform, host) => ({ cwd: payload?.cwd || process.cwd(), payload, sessionDir, platform, host, homeDir: os.homedir(), tempDir: os.tmpdir(), env: process.env });
const homePath = (target, context) => String(target || '').replace(/^~(?=$|[\\/])/, context.homeDir);
const worstOf = (a, b) => (!a ? b : !b ? a : SEVERITY[b.class] > SEVERITY[a.class] ? b : a);
const WILDCARD_PART = /[*?]|\[[^\]]+\]|\{[^}]+\}/;

function globBody(pattern) {
  let out = '';
  for (let i = 0, end; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '*') { while (pattern[i + 1] === '*') i++; out += '.*'; }
    else if (ch === '?') out += '.';
    else if (ch === '[' && (end = pattern.indexOf(']', i + 1)) > i + 1) { const b = pattern.slice(i + 1, end).replace(/\\/g, '\\\\'); out += `[${b[0] === '!' ? `^${b.slice(1)}` : b}]`; i = end; }
    else if (ch === '{' && (end = pattern.indexOf('}', i + 1)) > i + 1) { out += `(?:${pattern.slice(i + 1, end).split(',').map(globBody).join('|')})`; i = end; }
    else out += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return out;
}

function resolvePlaceTarget(target) {
  if (!target || /[$%`]/.test(target)) return { unclear: target || '(no target)' };
  if (/^(?:\/dev\/null|(?:\\\\\.\\)?nul)$/i.test(target)) return { skip: true };
  if (/\{[^}]*(?:[\\/]|\.\.)[^}]*\}/.test(target)) return { unclear: target };
  const trimmed = target.replace(/[\\/]+$/, '') || target, parts = trimmed.split(/[\\/]/);
  const idx = parts.findIndex(p => WILDCARD_PART.test(p));
  if (idx < 0) return { location: target };
  const tail = parts.slice(idx + 1), prefix = parts.slice(0, idx).join('/') || (/^[\\/]/.test(trimmed) ? '/' : '.');
  if (tail.includes('..')) return { unclear: target };
  if (!tail.length && /^(?:\*|\*\.\*|\.\*)$/.test(parts[idx])) return { location: prefix, dir: true, wildcard: parts[idx] };
  return { location: [prefix === '/' ? '' : prefix, '.wildcard-child', ...tail].join('/') || '/.wildcard-child', ...(!tail.length && { wildcard: parts[idx] }) };
}

// Only the agent knows which folder it means, so this is no question for the user.
const severalFolders = (verb, shown, target) => ({ class: 'unclear', target, askReason: `This ${verb} ${shown}, and not all of these are safe places.` });

function actionAt(target, folders, action, context, { filteredFind = false, recursive = false } = {}) {
  const verb = action === 'delete' ? 'deletes' : action, resolved = resolvePlaceTarget(target);
  if (resolved.skip) return null;
  if (resolved.unclear) return { class: 'unclear', target: resolved.unclear };
  const expanded = homePath(resolved.location, context), bases = isAbsTarget(expanded, context.platform) ? [context.cwd] : folders;
  const possible = bases.filter(Boolean).map(folder => absoluteTarget(expanded, folder, context.platform));
  const shown = possible.length > 1 ? possible.map(safeShown).join(' or ') : null;
  let worst = null, safe = 0;
  for (const folder of bases) {
    if (!folder) return { class: 'unclear', target };
    const abs = absoluteTarget(expanded, folder, context.platform);
    let place = placeOf(abs, context), directory = false;
    if (filteredFind && rootsFor(context).roots.some(root => isWithin(abs, root, context.platform) && isWithin(root, abs, context.platform))) place = 'safe';
    if (place !== 'safe') { worst = worstOf(worst, { class: 'irreversible', askReason: `This ${verb} ${shown || safeShown(abs)}, which is ${place === 'protected' ? 'a protected place' : 'outside the working folders'}.` }); continue; }
    let inside = null; // what the safe place holds
    if (resolved.wildcard) {
      const api = apiFor(abs, context.platform), dir = resolved.dir ? abs : api.dirname(abs), re = new RegExp(`^${globBody(resolved.wildcard)}$`, context.platform === 'win32' ? 'i' : '');
      let entries = []; try { entries = fs.readdirSync(dir); } catch (_) { /* missing */ }
      const hit = entries.find(n => re.test(n) && placeOf(api.join(dir, n), context) === 'protected');
      if (hit) inside = { class: 'irreversible', askReason: `This ${verb} ${safeShown(api.join(dir, hit))}, which is a protected place.` };
    }
    if (recursive) directory = isDirectory(abs, context);
    if (directory && !inScratch(abs, context) && containsProtected(abs, context)) inside ||= { class: 'irreversible', askReason: `This ${verb} ${safeShown(abs)}, which contains a protected place.` };
    if (!inside) safe++;
    worst = worstOf(worst, inside);
  }
  if (safe && safe < bases.length) return severalFolders(verb, shown, target);
  return worst;
}

const gitFolders = (inside, folders, context) => (/[$%`*?{}]/.test(inside) ? [null] : (isAbsTarget(inside, context.platform) ? [context.cwd] : folders).map(f => f && absoluteTarget(inside, f, context.platform)));

function classifyDeletePlaces(rule, text, context) {
  let result = null, fromCmd = false;
  walkCommands(text, context.cwd, (verb, rest, folders) => {
    if (result?.class === 'unclear') return;
    if (rule.id === 'git-clean-force-delete' && /^git$/i.test(verb)) {
      const call = gitCall(rest);
      if (call.command !== 'clean') return;
      if (call.args.some(arg => /[$%`]/.test(arg))) return result = { class: 'unclear', target: call.inside };
      const places = gitFolders(call.inside, folders, context);
      let safe = 0, asks = null;
      for (const folder of places) {
        if (!folder) return result = { class: 'unclear', target: call.inside };
        if (!insideSafeRoot(folder, context)) { asks ||= { class: 'irreversible', askReason: `This cleans ${safeShown(folder)}, which is ${placeOf(folder, context) === 'protected' ? 'a protected place' : 'outside the working folders'}.` }; continue; }
        const files = cleanTargets(folder, call.args);
        if (files === null) return result = { class: 'unclear', target: folder };
        let inside = null;
        for (const file of files) {
          const absFile = absoluteTarget(file, folder, context.platform);
          if (placeOf(absFile, context) === 'protected' || (isDirectory(absFile, context) && containsProtected(absFile, context))) { inside = { class: 'irreversible', askReason: `This cleans ${safeShown(absFile)}, which is a protected place.` }; break; }
        }
        if (inside) asks ||= inside; else safe++;
      }
      if (asks && safe) return result = severalFolders('cleans', places.map(safeShown).join(' or '), call.inside);
      result = worstOf(result, asks);
      return;
    }
    if (rule.id === 'find-delete' && /^find$/i.test(verb)) {
      const end = rest.findIndex(word => /^[-!(]/.test(word)), named = rest.slice(0, end < 0 ? undefined : end), filters = rest.some(word => /^-(?:name|iname|path)$/.test(word));
      for (const folder of named.length ? named : ['.']) if ((result = worstOf(result, actionAt(folder, folders, 'delete', context, { filteredFind: filters })))?.class === 'unclear') return;
      return;
    }
    if (/^cmd$/i.test(verb) && rest.some(w => /^\/{1,2}[ck]$/i.test(w))) { fromCmd = true; return; }
    if (!(rule.id === 'recursive-delete' ? /^(?:rm|rmdir)$/i.test(verb) : /^(?:Remove-Item|ri|rm|rmdir|rd|del|erase)$/i.test(verb))) return;
    // In Bash the rule for `rm` has judged these already.
    if (rule.id === 'powershell-recursive-force-delete' && context.tool === 'Bash' && !fromCmd && /^(?:rm|rmdir)$/i.test(verb)) return;
    const names = operands(rest, (fromCmd && /^(?:rmdir|rd|del|erase)$/i.test(verb)) || /^(?:rd|del|erase)$/i.test(verb));
    if (!names.length) return result = worstOf(result, { class: 'unclear', target: '(no target)' });
    const recursive = /(?:^|\s)(?:-[a-z]*r[a-z]*|--recursive|\/s)(?:\s|$)/i.test([verb, ...rest].join(' '));
    for (const target of names) if ((result = worstOf(result, actionAt(target, folders, 'delete', context, { recursive })))?.class === 'unclear') return;
  }, context, context.homeDir, context.platform);
  return result;
}

function moveWriteTarget(rule, target, folders, context, writeOnly = false) {
  if (!target) return null;
  if (writeOnly) {
    if (/[$%`*?{}]/.test(target)) return null;
    const expanded = homePath(target, context);
    const bases = isAbsTarget(expanded, context.platform) ? [context.cwd] : folders.filter(Boolean);
    const paths = bases.map(folder => absoluteTarget(expanded, folder, context.platform));
    for (let i = 0; i < bases.length; i++) {
      const abs = paths[i];
      const writable = abs.replace(/[\\/]\.git[\\/]info[\\/]exclude$/i, ''); // the local ignore list runs nothing and is easy to undo
      if (isSecret(abs) || writable.split(/[\\/]/).some(part => part.toLowerCase() === '.git')) return { id: rule, class: 'irreversible', reason: 'A write would change a protected place.', askReason: `This writes to ${paths.length > 1 ? paths.map(safeShown).join(' or ') : safeShown(abs)}, which is a protected place.`, scope: 'always' };
    }
    return null;
  }
  const hit = actionAt(target, folders, 'moves', context);
  return !hit ? null : hit.class === 'unclear' ? { id: rule, class: 'unclear', target: hit.target, askReason: hit.askReason } : { id: rule, class: 'irreversible', reason: 'A move would affect a place outside the working folders.', askReason: hit.askReason, scope: 'always' };
}

function placeMutation(text, context) {
  let found = null;
  walkCommands(text, context.cwd, (verb, rest, folders, raw) => {
    if (found?.class === 'unclear') return;
    const name = verb.toLowerCase();
    const call = name === 'git' ? gitCall(rest) : null;
    if (name === 'mv' || name === 'move-item' || name === 'mi' || call?.command === 'mv') {
      const useFolders = call ? gitFolders(call.inside, folders, context) : folders;
      if (call && useFolders.some(f => !f)) return found = { id: 'place-move', class: 'unclear', target: call.inside };
      const names = operands(call ? call.args : rest);
      for (const source of names.slice(0, -1)) found = worstOf(found, moveWriteTarget('place-move', source, useFolders, context));
      found = worstOf(found, moveWriteTarget('place-write', names.at(-1), useFolders, context, true));
    }
    if (['cp', 'copy-item', 'copy', 'tee'].includes(name)) {
      const target = name === 'tee' ? rest.find(word => !word.startsWith('-')) : operands(rest).at(-1);
      found = worstOf(found, moveWriteTarget('place-write', target, folders, context, true));
    }
    const rawWords = raw.trim().split(/\s+/).filter(Boolean);
    for (let i = 0; i < rawWords.length; i++) {
      const m = />>?([^\s&]\S*)?$/.exec(rawWords[i]);
      const target = m && (m[1] ? reveal(m[1]) : rawWords[i + 1] && reveal(rawWords[++i]));
      if (target && !target.startsWith('&')) found = worstOf(found, moveWriteTarget('place-write', target, folders, context, true));
    }
  }, context, context.homeDir, context.platform);
  return found;
}

// Codex and Antigravity call every shell Bash. On Windows it is PowerShell unless the user chose another one,
// so the command is read both ways there. A here-document is none in PowerShell.
function classify(payload, rules, sessionDir, { host = 'claude', platform = process.platform } = {}) {
  const tool = toolNameOf(payload);
  const exact = exactPayloadText(payload);
  if (!exact) return null;
  let found = matchesAs(tool, exact, payload, rules, sessionDir, { host, platform });
  const severity = rule => (rule.broken ? Infinity : SEVERITY[rule.class]);
  if (tool === 'Bash' && platform === 'win32' && host !== 'claude' && !exact.includes('<<')) {
    const ps = matchesAs('PowerShell', exact, payload, rules, sessionDir, { host, platform });
    if (/\$env:|\b[a-z]+-item\b/i.test(exact)) found = found.filter(r => r.class !== 'unclear');
    found.push(...ps);
  }
  return found.reduce((worst, rule) => (worst && severity(worst) >= severity(rule) ? worst : rule), null);
}

// Every match, each with its class. The order of the rules decides between equals.
function matchesAs(tool, exact, payload, rules, sessionDir, { host = 'claude', platform = process.platform } = {}) {
  const shell = SHELLS.includes(tool);
  const text = shell ? readCommand(exact, tool) : exact;
  const found = [];
  let context, preparedPlace;
  const getContext = () => (context ||= { ...placeContext(payload, sessionDir, platform, host), tool });
  const getPlaceText = () => (preparedPlace ||= placeText(exact, tool, getContext()));
  // Before the other rules: a forced push that sends a secret is about the secret.
  const sent = shell ? pushedSecretsFiles(text, (payload && payload.cwd) || process.cwd()) : [];
  const forced = sent.forced ? ' It also overwrites the history of the remote.' : '';
  if (sent.length) found.push({ id: 'secrets-file-push', reason: (sent.unclear
    ? 'This repository has a file that usually holds secrets and that the remote does not have. A step before the push can change what is sent, so run the push as a command of its own: then it is only stopped when it sends such a file.'
    : 'This push would send a file that usually holds secrets, for the first time. What was pushed cannot be taken back.') + forced, scope: 'always', class: 'irreversible', tellUser: true, file: sent.join(', ') });
  for (const rule of rules) {
    if (!rule.tools.includes(tool)) continue;
    if (!new RegExp(rule.pattern, rule.flags || '').test(text)) continue;
    const resolved = rule.class === 'by-place' ? classifyDeletePlaces(rule, getPlaceText(), getContext()) : { class: rule.class || 'irreversible' };
    if (!resolved) continue;
    // The content decides: what names a secrets file cannot be taken back.
    if (resolved.class === 'repairable' && new RegExp(secretsFile()).test(reveal(text))) resolved.class = 'irreversible';
    if (rule.id === 'git-stash-clear') {
      const { clears, forGood } = stashCommands(text, (payload && payload.cwd) || process.cwd());
      if (!clears.length) continue;
      if (forGood) resolved.class = 'irreversible';
    }
    found.push({ ...rule, ...resolved });
  }
  if (shell && (/(?:^|[;&|(\s])(?:mv|move-item|mi|cp|copy-item|copy|tee)\b/i.test(text) || text.includes('>'))) {
    const mutation = placeMutation(getPlaceText(), getContext());
    if (mutation) found.push(mutation);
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

// Clearing the stashes is not asked about: the agent gets the ids, and with an id the work can be brought back.
// Only ids and dates: the text of a stash is not ours, and the agent would read it as a message of Harness.
const SHOWN_STASHES = 50;
function stashHint(payload, host) {
  const tool = toolNameOf(payload), exact = exactPayloadText(payload) || '';
  if (!['claude', 'codex'].includes(host) || !SHELLS.includes(tool) || !exact.includes('stash')) return null;
  const text = readCommand(exact, tool);
  const { clears, adds } = stashCommands(text, payload.cwd || process.cwd());
  if (!clears.length) return null;
  const ids = new Set();
  // Silent only when every clear was read and its repository has no stash.
  let unknown = adds || /\bGIT_(?:COMMON_)?DIR\b|(?:^|[\s;&|(])(?:eval|source|\.)\s/.test(exact) || functionWithFolderChange(text) !== Infinity;
  for (const { folders, inside, elsewhere } of clears) for (const folder of elsewhere ? [null] : folders) {
    const r = folder && spawnSync('git', ['stash', 'list', '--format=%H %cs'], { cwd: path.resolve(folder, inside), encoding: 'utf8', windowsHide: true, timeout: 3000, killSignal: 'SIGKILL' });
    if (!r || r.status !== 0) unknown = true;
    else for (const line of r.stdout.split('\n').filter(Boolean)) ids.add(line);
  }
  const more = ids.size - SHOWN_STASHES;
  return [
    ids.size && `Harness: this clears ${ids.size} stash${ids.size === 1 ? '' : 'es'}. "git stash apply <id>" brings one back until git cleans up, by default after about two weeks. Name the ids to the user if the work may still be needed:\n${[...ids].slice(0, SHOWN_STASHES).join('\n')}${more > 0 ? `\nand ${more} more` : ''}`,
    (unknown || more > 0) && 'Harness: this clears a stash that may not be listed here. "git fsck --no-reflogs --unreachable" still finds its commit.',
  ].filter(Boolean).join('\n') || null;
}
// Adds a word to the model to what the gate answers.
const withContext = (answer, text) => (text ? { ...answer, hookSpecificOutput: { hookEventName: 'PreToolUse', ...answer?.hookSpecificOutput, additionalContext: text } } : answer);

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
  const file = rule.file ? [rule.file] : new RegExp(secretsFile()).exec(reveal(readCommand(exactPayloadText(payload), tool)));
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
    return stop(`[Harness actionGate:${rule.id}] ${rule.askReason ? `${rule.askReason} Write the full path.` : 'The place where this acts cannot be read. Write the full path, or use cd <full path> && before it.'}`, 'unclear-delete');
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
    return { kind: 'ask', exitCode: 0, stdout: withContext(askOutput(risk), stashHint(payload, host)), stderr: null, rule, table, record };
  }
  if (asks || (rule.class === 'repairable' && RECORDING_HOSTS.has(String(host).toLowerCase()) && gatePolicy(options) !== ALWAYS_ASK_POLICY)) {
    const record = recordDecision(payload, rule, table, host, 'deferred-to-host', decided);
    // No permissionDecision: the host's mode, rules and classifier decide. A degraded rule table still
    // surfaces to the user as a systemMessage.
    return { kind: 'defer', exitCode: 0, stdout: withContext(asks && table.degraded ? warningOutput(reason) : null, stashHint(payload, host)), stderr: null, rule, table, record };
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
  if (isTerminal()) return runPayload(null);
  const timeoutMsRaw = Number(process.env.HARNESS_ACTION_GATE_STDIN_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(timeoutMsRaw) && timeoutMsRaw > 0 ? timeoutMsRaw : 500;
  readInput((failed, input) => {
    if (failed) return setExitCodeIfDefined(emitResult(internalErrorDecision({}, failed)));
    let payload = {};
    try { payload = JSON.parse(input.toString('utf8') || '{}'); } catch (err) {
      return setExitCodeIfDefined(emitResult(internalErrorDecision({}, new Error(`invalid hook JSON: ${err.message}`))));
    }
    return setExitCodeIfDefined(runPayload(payload));
  }, timeoutMs);
  return 0;
}

// process.stdin knows it, and is slow to open: only a character device can be a terminal.
function isTerminal() {
  try { if (!fs.fstatSync(0).isCharacterDevice()) return false; } catch (_) { /* ask the stream */ }
  return Boolean(process.stdin.isTTY);
}

if (require.main === module) {
  setExitCodeIfDefined(readStdinAndRun());
}

module.exports = {
  get BUILTIN_RULES() { return builtinRules(); },
  RULES_PATH,
  absoluteTarget,
  classify,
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
  validateRuleTable,
  normalizeActionDescriptor,
  structuredRule,
};

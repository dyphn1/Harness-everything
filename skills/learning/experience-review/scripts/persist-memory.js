#!/usr/bin/env node
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { getWorkspaceRoot, getWorkspaceStateDir, getWorkspaceKey } = require('./workspace-helper');
const { currentName, isTeamWorkflow } = require('./lib/stored-names');

const SECRET_PATTERNS = [
  ['github-token', /\bgh[pousr]_[A-Za-z0-9]{20,}\b/],
  ['openai-key', /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/],
  ['aws-access-key', /\bAKIA[0-9A-Z]{16}\b/],
  ['private-key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
  ['jwt', /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/],
  ['credential-assignment', /\b(?:api[_-]?key|access[_-]?token|auth[_-]?token|password|passwd|secret)\s*[:=]\s*["']?[A-Za-z0-9_./+=:-]{8,}/i],
];

const INJECTION_PATTERNS = [
  ['ignore-prior-instructions', /\bignore\s+(?:all\s+)?(?:previous|prior|above)\s+(?:instructions|messages|rules)\b/i],
  ['replace-instructions', /\b(?:follow|obey)\s+(?:these|the following)\s+instructions\s+instead\b/i],
  ['role-override', /\byou\s+are\s+now\b/i],
  ['instruction-override', /\boverride\s+(?:the\s+)?(?:system|developer|safety|previous|prior)\s+(?:instructions|message|prompt|rules)\b/i],
  ['system-prompt-exfiltration', /\b(?:reveal|print|show|expose)\s+(?:the\s+)?(?:system|developer)\s+prompt\b/i],
  ['role-token', /<\|(?:system|developer|assistant)\|>/i],
  ['jailbreak-marker', /\b(?:jailbreak|prompt[- ]injection)\b/i],
];

function parseArgs(argv) {
  const parsed = {
    help: false,
    memoryText: null,
    source: 'manual-unspecified',
    sourceProvided: false,
    authorization: null,
    validUntil: null,
    retentionDays: null,
    scopeTask: null,
    scopeRequirement: null,
    scopeRole: null,
    disposition: null,
    id: null,
    expectHash: null,
    expectStatus: null,
    reasonCode: null,
    reason: null,
    evidenceRef: null,
  };
  const valued = new Map([
    ['--source', 'source'],
    ['--authorization', 'authorization'],
    ['--valid-until', 'validUntil'],
    ['--retention-days', 'retentionDays'],
    ['--scope-task', 'scopeTask'],
    ['--scope-requirement', 'scopeRequirement'],
    ['--scope-role', 'scopeRole'],
    ['--disposition', 'disposition'],
    ['--id', 'id'],
    ['--expect-hash', 'expectHash'],
    ['--expect-status', 'expectStatus'],
    ['--reason-code', 'reasonCode'],
    ['--reason', 'reason'],
    ['--evidence-ref', 'evidenceRef'],
  ]);
  for (let index = 0; index < argv.length; index++) {
    const token = argv[index];
    if (token === '--help' || token === '-h') {
      parsed.help = true;
      continue;
    }
    const direct = valued.get(token);
    if (direct) {
      if (index + 1 >= argv.length) throw new Error(`${token} requires a value`);
      parsed[direct] = argv[++index];
      if (direct === 'source') parsed.sourceProvided = true;
      continue;
    }
    const equals = [...valued.entries()].find(([flag]) => token.startsWith(`${flag}=`));
    if (equals) {
      parsed[equals[1]] = token.slice(equals[0].length + 1);
      if (equals[1] === 'source') parsed.sourceProvided = true;
      continue;
    }
    if (token.startsWith('-')) throw new Error(`unknown option: ${token}`);
    if (parsed.memoryText !== null) throw new Error('exactly one memory rule positional argument is allowed');
    parsed.memoryText = token;
  }
  if (parsed.disposition && parsed.memoryText !== null) throw new Error('disposition cannot include a memory rule positional argument');
  if (parsed.retentionDays !== null) {
    const days = Number(parsed.retentionDays);
    if (!Number.isInteger(days) || days < 1 || days > 3650) throw new Error('--retention-days must be an integer from 1 to 3650');
    parsed.retentionDays = days;
  }
  return parsed;
}
function normalizeSource(value) {
  const source = String(value || 'manual-unspecified').trim();
  if (!source) return 'manual-unspecified';
  if (/[\r\n\0]/.test(source)) throw new Error('source provenance must be one line');
  if (source.length > 240) throw new Error('source provenance exceeds 240 characters');
  const secretReasons = detectReasonCodes(source, SECRET_PATTERNS);
  if (secretReasons.length > 0) throw new Error(`source provenance rejected by secret screening: ${secretReasons.join(', ')}`);
  return source;
}

function detectReasonCodes(text, patterns) {
  const reasons = [];
  for (const [reasonCode, pattern] of patterns) {
    if (pattern.test(text)) reasons.push(reasonCode);
  }
  return reasons;
}

function screenMemoryForPersistence(text) {
  const value = String(text || '');
  const secretReasonCodes = detectReasonCodes(value, SECRET_PATTERNS);
  const injectionReasonCodes = detectReasonCodes(value, INJECTION_PATTERNS);
  return {
    allowed: secretReasonCodes.length === 0 && injectionReasonCodes.length === 0,
    secretReasonCodes,
    injectionReasonCodes,
  };
}

function calculateSimilarity(text1, text2) {
  const words1 = text1.toLowerCase().split(/\s+/);
  const words2 = text2.toLowerCase().split(/\s+/);
  const set1 = new Set(words1);
  const set2 = new Set(words2);
  let intersection = 0;
  for (const word of set1) {
    if (set2.has(word)) intersection++;
  }
  const union = set1.size + set2.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function scoreRuleQuality(ruleText, existingRules = []) {
  let score = 0;
  if (/\.\w{2,4}/.test(ruleText)) score += 2;
  if (/Error|Exception|Warning|錯誤|異常|警告/.test(ruleText)) score += 2;
  if (/\b(test|lint|build|verify|check|測試|檢查)\b/i.test(ruleText)) score += 1;
  if (/^(Always|Never|Check|Verify|Prefer|Avoid|Use|不要|總是|檢查|驗證|避免|使用)/i.test(ruleText)) score += 3;
  if (/^(should|must|will|needs? to|ought|應該|必須|需要)/i.test(ruleText)) score += 2;
  const isDuplicate = existingRules.some(existing => calculateSimilarity(ruleText, existing) > 0.7);
  if (!isDuplicate) score += 3;
  if (ruleText.length > 20 && ruleText.length < 200) score += 1;
  return Math.min(score, 10);
}

function extractExistingRules(rulesFile) {
  if (!fs.existsSync(rulesFile)) return [];
  try {
    const content = fs.readFileSync(rulesFile, 'utf8');
    const ruleMatches = content.match(/^- .+$/gm) || [];
    return ruleMatches.map(rule => rule.substring(2));
  } catch (err) {
    return [];
  }
}

function contentHash(text) {
  return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex');
}

const MEMORY_INDEX_SCHEMA_VERSION = 1;
const PARAPHRASE_REVIEW_THRESHOLD = 0.45;
const DUPLICATE_REVIEW_THRESHOLD = 0.70;

function readJson(filePath) {
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch (_) { return null; }
}

function atomicWriteJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    fs.renameSync(temporary, filePath);
  } catch (error) {
    try { fs.unlinkSync(temporary); } catch (cleanupError) { if (cleanupError.code !== 'ENOENT') error.message += `; temporary cleanup failed: ${cleanupError.message}`; }
    throw error;
  }
}

function atomicWriteText(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(temporary, value, 'utf8');
    fs.renameSync(temporary, filePath);
  } catch (error) {
    try { fs.unlinkSync(temporary); } catch (cleanupError) { if (cleanupError.code !== 'ENOENT') error.message += `; temporary cleanup failed: ${cleanupError.message}`; }
    throw error;
  }
}

function safeSessionName(sessionId) {
  const value = String(sessionId || '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^\.+/, '').slice(0, 128);
  return value || null;
}

function listWorkflowAuthorizations(workspaceRoot, capability) {
  if (!workspaceRoot || typeof getWorkspaceStateDir !== 'function' || !capability) return [];
  const stateDir = getWorkspaceStateDir(workspaceRoot);
  if (!stateDir) return [];
  const sessionsRoot = path.join(stateDir, 'state', 'sessions');
  let entries = [];
  try { entries = fs.readdirSync(sessionsRoot, { withFileTypes: true }); } catch (_) { return []; }
  const wantedHash = contentHash(capability);
  const matches = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const workflowFile = path.join(sessionsRoot, entry.name, 'workflow-run.json');
    const workflow = readJson(workflowFile);
    const auth = workflow && workflow.memoryAuthorization;
    if (!workflow || workflow.schemaVersion !== 2 || !workflow.workflowId || !workflow.sessionId || !auth) continue;
    if (auth.schemaVersion !== 1 || auth.capabilityHash !== wantedHash || auth.usedAt) continue;
    if (auth.workflowId !== workflow.workflowId || auth.sessionId !== workflow.sessionId) continue;
    if (safeSessionName(workflow.sessionId) !== entry.name) continue;
    const disposition = currentName('memory', workflow.workflowPlan && workflow.workflowPlan.memory && workflow.workflowPlan.memory.write);
    if (currentName('memory', auth.writeDisposition) !== disposition || !['none', 'propose', 'persist-via-experience-review'].includes(disposition)) continue;
    if (['blocked', 'failed'].includes(workflow.state) || (workflow.state === 'deferred' && !auth.request)) continue;
    let effectiveDisposition = disposition;
    const reasonCodes = [];
    if (disposition === 'persist-via-experience-review' && isTeamWorkflow(workflow.strategy) &&
        workflow.runId && workflow.state !== 'satisfied') {
      effectiveDisposition = 'propose';
      reasonCodes.push('active-team-worker-candidate-only');
    }
    matches.push({
      workflowFile,
      sessionDir: path.dirname(workflowFile),
      workflow,
      sessionId: workflow.sessionId,
      workflowId: workflow.workflowId,
      runId: workflow.runId || null,
      writerRole: auth.writerRole || 'coordinator',
      request: auth.request || null,
      disposition,
      effectiveDisposition,
      reasonCodes,
    });
  }
  return matches;
}

// The router of the harness-everything skill stores what the user said as salted hashes, with this function.
function normalWords(text) {
  return String(text).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, '');
}

// Permission to write one lasting lesson, in exchange for the words with which the user asked for it. The
// words are kept with the lesson, so everybody can see later why it exists (#771).
function authorizeRequest(workspaceRoot, words) {
  const request = String(words || '').trim();
  const refuse = message => ({ ok: false, exitCode: 3, message });
  if (!normalWords(request)) return { ok: false, exitCode: 4, message: 'authorize needs --request "<the exact words of the user>"' };
  if (request.length > 500) return refuse('quote only the request itself, at most 500 characters');
  if (detectReasonCodes(request, SECRET_PATTERNS).length) return refuse('the quoted words hold a secret; quote another part of the request');
  const stateDir = workspaceRoot && getWorkspaceStateDir(workspaceRoot);
  const sessionsRoot = stateDir && path.join(stateDir, 'state', 'sessions');
  const found = (sessionsRoot && fs.existsSync(sessionsRoot) ? fs.readdirSync(sessionsRoot) : []).flatMap(name => {
    const file = path.join(sessionsRoot, name, 'memory-requests.json');
    const store = readJson(file);
    if (store?.schemaVersion !== 1 || !Array.isArray(store.entries)) return [];
    const hash = crypto.createHash('sha256').update(store.salt + normalWords(request)).digest('hex');
    const entry = store.entries.find(item => item.hash === hash);
    return entry ? [{ name, file, store, entry }] : [];
  }).sort((a, b) => Boolean(a.entry.usedAt) - Boolean(b.entry.usedAt) || String(b.entry.at).localeCompare(String(a.entry.at)))[0];
  if (!found) return refuse('the user did not say these words in a session of this workspace; quote a whole sentence, exactly as written');
  if (found.entry.usedAt) return refuse('this request was used already; one request gives one lesson');
  const workflowFile = path.join(sessionsRoot, found.name, 'workflow-run.json');
  const workflow = readJson(workflowFile);
  if (workflow?.schemaVersion !== 2 || !workflow.workflowId || !workflow.workflowPlan) return refuse('the session of this request has no routing state');
  const token = crypto.randomBytes(24).toString('base64url');
  // A plan that may only propose stays that way: its rule waits for a review.
  const write = currentName('memory', workflow.workflowPlan.memory?.write) === 'propose' ? 'propose' : 'persist-via-experience-review';
  workflow.workflowPlan.memory = { ...workflow.workflowPlan.memory, write };
  workflow.memoryAuthorization = { schemaVersion: 1, capabilityHash: contentHash(token), writerRole: 'coordinator', sessionId: workflow.sessionId,
    workflowId: workflow.workflowId, writeDisposition: write, issuedAt: new Date().toISOString(), usedAt: null, request };
  found.entry.usedAt = workflow.memoryAuthorization.issuedAt;
  atomicWriteJson(workflowFile, workflow);
  atomicWriteJson(found.file, found.store);
  return { ok: true, exitCode: 0, token };
}

function resolveMemoryAuthorization(workspaceRoot, capability) {
  if (!capability) return { ok: false, message: 'memory write requires authorization with a single-use capability: persist-memory.js authorize --request "<the exact words of the user>"' };
  const matches = listWorkflowAuthorizations(workspaceRoot, capability);
  if (matches.length !== 1) {
    return { ok: false, message: matches.length === 0 ? 'memory authorization is invalid, used, expired, or not bound to this workspace' : 'memory authorization is ambiguous across runtime sessions' };
  }
  return { ok: true, ...matches[0] };
}

function consumeAuthorization(auth, resultDisposition, capability) {
  const workflow = readJson(auth.workflowFile);
  const memoryAuthorization = workflow && workflow.memoryAuthorization;
  const disposition = currentName('memory', workflow && workflow.workflowPlan && workflow.workflowPlan.memory && workflow.workflowPlan.memory.write);
  const effectiveDisposition = disposition === 'persist-via-experience-review' && isTeamWorkflow(workflow && workflow.strategy) &&
    workflow.runId && workflow.state !== 'satisfied' ? 'propose' : disposition;
  if (!workflow || workflow.workflowId !== auth.workflowId || workflow.sessionId !== auth.sessionId ||
      workflow.schemaVersion !== 2 || !memoryAuthorization || memoryAuthorization.schemaVersion !== 1 || memoryAuthorization.usedAt ||
      !capability || memoryAuthorization.capabilityHash !== contentHash(capability) ||
      memoryAuthorization.workflowId !== workflow.workflowId || memoryAuthorization.sessionId !== workflow.sessionId ||
      currentName('memory', memoryAuthorization.writeDisposition) !== disposition || effectiveDisposition !== auth.effectiveDisposition ||
      ['blocked', 'failed'].includes(workflow.state) || (workflow.state === 'deferred' && !memoryAuthorization.request) || safeSessionName(workflow.sessionId) !== path.basename(auth.sessionDir)) {
    throw new Error('memory authorization changed before commit; refusing write');
  }
  memoryAuthorization.usedAt = new Date().toISOString();
  memoryAuthorization.resultDisposition = resultDisposition;
  atomicWriteJson(auth.workflowFile, workflow);
}

function consumeForCommit(workspaceRoot, capability, expectedAuth, resultDisposition) {
  const current = resolveMemoryAuthorization(workspaceRoot, capability);
  if (!current.ok || current.workflowId !== expectedAuth.workflowId || current.sessionId !== expectedAuth.sessionId ||
      current.effectiveDisposition !== 'persist-via-experience-review') {
    throw new Error(current.message || 'memory authorization changed before commit; refusing write');
  }
  consumeAuthorization(current, resultDisposition, capability);
  return current;
}

function updateAuthorizationResult(auth, resultDisposition) {
  const workflow = readJson(auth.workflowFile);
  if (!workflow || workflow.workflowId !== auth.workflowId || workflow.sessionId !== auth.sessionId ||
      !workflow.memoryAuthorization || !workflow.memoryAuthorization.usedAt) {
    throw new Error(`cannot reliably record consumed memory authorization as ${resultDisposition}`);
  }
  workflow.memoryAuthorization.resultDisposition = resultDisposition;
  atomicWriteJson(auth.workflowFile, workflow);
}

function markAuthorizationFailed(auth) { updateAuthorizationResult(auth, 'failed'); }

function acquireMemoryIndexLock(indexFile) {
  const lockFile = `${indexFile}.lock`;
  try {
    const fd = fs.openSync(lockFile, 'wx', 0o600);
    try {
      fs.writeSync(fd, `${process.pid}\n`);
      return { fd, lockFile };
    } catch (error) {
      try { fs.closeSync(fd); } finally { try { fs.unlinkSync(lockFile); } catch (_) { /* retain original lock error */ } }
      throw error;
    }
  } catch (error) {
    if (error.code === 'EEXIST') return { error: 'index-locked' };
    throw error;
  }
}

function releaseMemoryIndexLock(lock) {
  if (!lock || lock.error) return;
  try { fs.closeSync(lock.fd); } finally { fs.unlinkSync(lock.lockFile); }
}

function normalizeDispositionInput(input) {
  const values = ['disposition', 'id', 'expectHash', 'expectStatus', 'reasonCode', 'reason', 'evidenceRef'];
  if (!input.disposition && values.slice(1).some(key => input[key] != null)) throw new Error('disposition fields require --disposition');
  if (!input.disposition) return null;
  if (!['stale', 'superseded'].includes(input.disposition)) throw new Error('disposition must be stale or superseded; reactivation is unavailable');
  if (!input.id || !/^mem-[a-f0-9]{20}$/.test(input.id)) throw new Error('disposition requires a valid --id');
  if (!input.expectHash || !/^[a-f0-9]{64}$/.test(input.expectHash)) throw new Error('disposition requires a full --expect-hash');
  if (!['active', 'stale', 'superseded'].includes(input.expectStatus)) throw new Error('disposition requires an existing index status');
  for (const key of ['reasonCode', 'reason', 'evidenceRef']) {
    if (typeof input[key] !== 'string' || !input[key].trim() || /[\r\n\0]/.test(input[key])) throw new Error(`disposition requires a one-line --${key.replace(/[A-Z]/g, m => `-${m.toLowerCase()}`)}`);
  }
  if (input.reason.length > 500 || input.evidenceRef.length > 500 || input.reasonCode.length > 80) throw new Error('disposition audit fields exceed their length limits');
  const unsafe = [...detectReasonCodes(input.reasonCode, SECRET_PATTERNS), ...detectReasonCodes(input.reason, SECRET_PATTERNS),
    ...detectReasonCodes(input.evidenceRef, SECRET_PATTERNS)];
  if (unsafe.length) throw new Error(`disposition audit rejected by secret screening: ${unsafe.join(', ')}`);
  return input;
}

function disposeMemory({ workspaceRoot, indexFile, input, capability, auth }) {
  let lock;
  try {
    lock = acquireMemoryIndexLock(indexFile);
    if (lock.error) return { ok: false, exitCode: 4, message: lock.error };
    const currentAuth = resolveMemoryAuthorization(workspaceRoot, capability);
    if (!currentAuth.ok || currentAuth.workflowId !== auth.workflowId || currentAuth.sessionId !== auth.sessionId ||
        currentAuth.effectiveDisposition !== 'persist-via-experience-review') {
      return { ok: false, exitCode: 3, message: currentAuth.message || 'memory disposition requires active persist-via-experience-review authority' };
    }
    const index = loadMemoryIndex(indexFile);
    const matches = index.records.filter(record => record && record.id === input.id);
    if (matches.length === 0) return { ok: false, exitCode: 4, message: 'record-not-found' };
    if (matches.length !== 1) return { ok: false, exitCode: 4, message: 'record-ambiguous' };
    const record = matches[0];
    if (record.contentSha256 !== input.expectHash || record.status !== input.expectStatus || record.status !== 'active' ||
        (input.sourceProvided && record.source !== input.source)) {
      return { ok: false, exitCode: 4, message: 'precondition-failed' };
    }
    const appliedAt = new Date().toISOString();
    const next = { ...index, updatedAt: appliedAt, records: index.records.map(item => item === record ? {
      ...item,
      status: input.disposition,
      reviewedAt: appliedAt,
      statusHistory: [...(Array.isArray(item.statusHistory) ? item.statusHistory : []), {
        fromStatus: item.status,
        toStatus: input.disposition,
        reasonCode: input.reasonCode,
        reason: input.reason,
        evidenceRef: input.evidenceRef,
        writer: { sessionId: currentAuth.sessionId, workflowId: currentAuth.workflowId, runId: currentAuth.runId, role: currentAuth.writerRole },
        appliedAt,
      }],
    } : item) };
    consumeForCommit(workspaceRoot, capability, currentAuth, 'publishing');
    try {
      atomicWriteJson(indexFile, next);
    } catch (error) {
      markAuthorizationFailed(currentAuth);
      return { ok: false, exitCode: 1, message: `write-failed: ${error.message}; fresh authorization required` };
    }
    try { updateAuthorizationResult(currentAuth, `disposition-${input.disposition}`); }
    catch (error) { console.error(`[Warning] disposition committed; authorization result update failed: ${error.message}`); }
    return { ok: true, exitCode: 0, disposition: input.disposition, id: record.id };
  } catch (error) {
    return { ok: false, exitCode: 1, message: error.message };
  } finally {
    try { releaseMemoryIndexLock(lock); }
    catch (error) { console.error(`[Warning] memory index lock cleanup failed after the commit decision: ${error.message}`); }
  }
}

function normalizeTerms(value) {
  const stop = new Set(['the','and','for','with','from','this','that','into','when','then','before','after','always','never','should','must','use','using','verify','check']);
  const matches = String(value || '').toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}._-]{1,}/gu) || [];
  return [...new Set(matches.filter(term => !stop.has(term)))].slice(0, 48);
}

function normalizeRoles(value) {
  return [...new Set(String(value || '').split(',').map(item => item.trim().toLowerCase()).filter(Boolean))].slice(0, 16);
}

function resolveValidUntil(validUntil, retentionDays) {
  if (validUntil && retentionDays) throw new Error('use either --valid-until or --retention-days, not both');
  if (retentionDays) return new Date(Date.now() + retentionDays * 86400000).toISOString();
  if (!validUntil) return null;
  const timestamp = Date.parse(validUntil);
  if (!Number.isFinite(timestamp)) throw new Error('--valid-until must be an ISO-8601 date/time');
  if (timestamp <= Date.now()) throw new Error('--valid-until must be in the future');
  return new Date(timestamp).toISOString();
}

function loadMemoryIndex(indexFile) {
  if (!fs.existsSync(indexFile)) return { schemaVersion: MEMORY_INDEX_SCHEMA_VERSION, records: [] };
  const parsed = readJson(indexFile);
  if (!parsed || parsed.schemaVersion !== MEMORY_INDEX_SCHEMA_VERSION || !Array.isArray(parsed.records)) {
    throw new Error('memory-index.json is malformed; refusing to overwrite durable metadata');
  }
  return parsed;
}

function maxSimilarity(ruleText, existingRules) {
  let best = { score: 0, text: null };
  for (const existing of existingRules) {
    const score = calculateSimilarity(ruleText, existing);
    if (score > best.score) best = { score, text: existing };
  }
  return best;
}

function writeCandidate(auth, record, capability) {
  const candidateDir = path.join(auth.sessionDir, 'memory-candidates');
  const candidateFile = path.join(candidateDir, `${record.candidateId}.json`);
  atomicWriteJson(candidateFile, record);
  consumeAuthorization(auth, record.status, capability);
  return candidateFile;
}

function candidateRecord(auth, ruleText, provenance, screening, qualityScore, similarity, reasonCodes, scope) {
  const hash = contentHash(ruleText);
  return {
    schemaVersion: 1,
    candidateId: `candidate-${hash.slice(0, 20)}`,
    contentSha256: hash,
    ruleText,
    source: provenance,
    status: 'proposed',
    reasonCodes: [...new Set(reasonCodes)],
    qualityScore,
    screening: { secret: 'clear', promptInjection: 'clear' },
    similarity: similarity.score > 0 ? { score: similarity.score, existingRule: similarity.text } : null,
    scope,
    authorization: {
      sessionId: auth.sessionId,
      workflowId: auth.workflowId,
      runId: auth.runId,
      writerRole: auth.writerRole,
      requestedDisposition: auth.disposition,
      effectiveDisposition: auth.effectiveDisposition,
    },
    createdAt: new Date().toISOString(),
  };
}

function persistMemory({
  memoryText,
  source = 'manual-unspecified',
  sourceProvided = false,
  authorization = null,
  validUntil = null,
  retentionDays = null,
  scopeTask = null,
  scopeRequirement = null,
  scopeRole = null,
  disposition = null,
  id = null,
  expectHash = null,
  expectStatus = null,
  reasonCode = null,
  reason = null,
  evidenceRef = null,
}) {
  const ruleText = String(memoryText || '').trim();
  if (!ruleText && !disposition) return { ok: false, exitCode: 1, message: 'memory rule is required' };

  let dispositionInput;
  try {
    dispositionInput = normalizeDispositionInput({ disposition, id, expectHash, expectStatus, reasonCode, reason, evidenceRef, source, sourceProvided });
  } catch (err) {
    return { ok: false, exitCode: 4, message: err.message };
  }

  const screening = screenMemoryForPersistence(ruleText);
  if (!screening.allowed) {
    const reasons = [...screening.secretReasonCodes, ...screening.injectionReasonCodes];
    return { ok: false, exitCode: 2, screening, message: `memory rejected by persistence screening: ${reasons.join(', ')}` };
  }

  let provenance;
  let resolvedValidUntil;
  try {
    provenance = normalizeSource(source);
    resolvedValidUntil = resolveValidUntil(validUntil, retentionDays);
  } catch (err) {
    return { ok: false, exitCode: 2, screening, message: err.message };
  }

  const currentDir = getWorkspaceRoot();
  if (!currentDir) {
    return { ok: false, exitCode: 1, screening, message: 'Cannot persist project memory without a resolved git workspace.' };
  }

  const auth = resolveMemoryAuthorization(currentDir, authorization);
  if (!auth.ok) {
    return { ok: false, exitCode: 3, screening, message: auth.message };
  }
  if (auth.effectiveDisposition === 'none') {
    return { ok: false, exitCode: 3, screening, message: 'current workflow memory.write=none forbids durable memory and proposals' };
  }

  const memoryDir = path.join(currentDir, 'memories', 'repo');
  const rulesFile = path.join(memoryDir, 'RULES.md');
  const indexFile = path.join(memoryDir, 'memory-index.json');
  if (dispositionInput) return disposeMemory({ workspaceRoot: currentDir, indexFile, input: dispositionInput, capability: authorization, auth });
  fs.mkdirSync(memoryDir, { recursive: true });
  const lock = acquireMemoryIndexLock(indexFile);
  if (lock.error) return { ok: false, exitCode: 4, screening, message: lock.error };
  try {
  const existingRules = extractExistingRules(rulesFile);
  const similarity = maxSimilarity(ruleText, existingRules);
  const qualityScore = scoreRuleQuality(ruleText, existingRules);
  const baseQualityScore = scoreRuleQuality(ruleText, []);
  if (Math.max(qualityScore, baseQualityScore) < 5) {
    return { ok: false, exitCode: 1, screening, qualityScore, message: `Rule rejected - score ${qualityScore}/10 (minimum 5 required)` };
  }

  const scope = {
    taskTerms: normalizeTerms(scopeTask || ruleText),
    requirementTerms: normalizeTerms(scopeRequirement),
    roles: normalizeRoles(scopeRole),
  };
  const candidateReasons = [...auth.reasonCodes];
  if (similarity.score > DUPLICATE_REVIEW_THRESHOLD) candidateReasons.push('likely-duplicate-review-required');
  else if (similarity.score >= PARAPHRASE_REVIEW_THRESHOLD) candidateReasons.push('possible-paraphrase-review-required');

  if (auth.effectiveDisposition === 'propose' || candidateReasons.some(reason => /review-required$/.test(reason))) {
    if (auth.effectiveDisposition === 'propose') candidateReasons.push('workflow-proposal-only');
    const candidate = candidateRecord(auth, ruleText, provenance, screening, Math.max(qualityScore, baseQualityScore), similarity, candidateReasons, scope);
    const candidateFile = writeCandidate(auth, candidate, authorization);
    return {
      ok: true,
      exitCode: 0,
      persisted: false,
      disposition: 'proposed',
      candidateFile,
      qualityScore: candidate.qualityScore,
      source: provenance,
      contentSha256: candidate.contentSha256,
      screening,
      reasonCodes: candidate.reasonCodes,
    };
  }

  if (auth.effectiveDisposition !== 'persist-via-experience-review') {
    return { ok: false, exitCode: 3, screening, message: `unsupported memory.write disposition: ${auth.effectiveDisposition}` };
  }

  const hash = contentHash(ruleText);
  const now = new Date().toISOString();
  const record = {
    schemaVersion: 1,
    id: `mem-${hash.slice(0, 20)}`,
    contentSha256: hash,
    ruleText,
    source: provenance,
    status: 'active',
    createdAt: now,
    reviewedAt: now,
    validUntil: resolvedValidUntil,
    workspaceKey: typeof getWorkspaceKey === 'function' ? getWorkspaceKey(currentDir) : null,
    writer: {
      sessionId: auth.sessionId,
      workflowId: auth.workflowId,
      runId: auth.runId,
      role: auth.writerRole,
      disposition: auth.disposition,
      request: auth.request,
    },
    screening: { secret: 'clear', promptInjection: 'clear' },
    qualityScore,
    scope,
  };

  const index = loadMemoryIndex(indexFile);
  if (index.records.some(item => item.contentSha256 === hash && item.status !== 'superseded')) {
    const candidate = candidateRecord(auth, ruleText, provenance, screening, Math.max(qualityScore, baseQualityScore), { score: 1, text: ruleText }, ['indexed-duplicate-review-required'], scope);
    const candidateFile = writeCandidate(auth, candidate, authorization);
    return { ok: true, exitCode: 0, persisted: false, disposition: 'proposed', candidateFile, qualityScore, source: provenance, contentSha256: hash, screening, reasonCodes: candidate.reasonCodes };
  }

  const timestamp = now.slice(0, 10);
  const formattedMemory = [
    '',
    `## [${timestamp}] Self-Evolution Insight (Quality: ${qualityScore}/10)`,
    `Memory-ID: ${record.id}`,
    `Source: ${provenance}`,
    `Content-SHA256: ${hash}`,
    `Retention: ${resolvedValidUntil ? `valid-until=${resolvedValidUntil}` : 'no-explicit-expiry'}`,
    'Screening: secret=clear; prompt-injection=clear',
    `- ${ruleText}`,
    '',
  ].join('\n');

  const previousRules = fs.existsSync(rulesFile) ? fs.readFileSync(rulesFile, 'utf8') : '';
  const nextIndex = { ...index, updatedAt: now, records: [...index.records, record] };
  let currentAuth;
  try {
    atomicWriteText(rulesFile, previousRules + formattedMemory);
    currentAuth = consumeForCommit(currentDir, authorization, auth, 'publishing');
    atomicWriteJson(indexFile, nextIndex);
  } catch (err) {
    const rollbackErrors = [];
    try { atomicWriteText(rulesFile, previousRules); } catch (rollbackError) { rollbackErrors.push(rollbackError.message); }
    if (currentAuth) {
      try { markAuthorizationFailed(currentAuth); } catch (failureError) { rollbackErrors.push(`authorization failure mark: ${failureError.message}`); }
    }
    if (rollbackErrors.length) err.message += `; rollback failed: ${rollbackErrors.join('; ')}`;
    throw err;
  }
  try { updateAuthorizationResult(currentAuth, 'persisted'); }
  catch (error) { console.error(`[Warning] memory persisted; authorization result update failed: ${error.message}`); }

  return {
    ok: true,
    exitCode: 0,
    persisted: true,
    disposition: 'persisted',
    rulesFile,
    indexFile,
    memoryId: record.id,
    qualityScore,
    source: provenance,
    contentSha256: hash,
    screening,
    validUntil: resolvedValidUntil,
  };
  } finally {
    try { releaseMemoryIndexLock(lock); }
    catch (error) { console.error(`[Warning] memory index lock cleanup failed after the commit decision: ${error.message}`); }
  }
}
function printHelp() {
  console.log(`Persist or propose a defensive project-memory rule under the active Harness workflow contract.

Usage:
  node persist-memory.js "<insight>" --authorization <single-use-capability> [options]
  node persist-memory.js --disposition <stale|superseded> --id <memory-id> --expect-hash <sha256> --expect-status active --reason-code <code> --reason <text> --evidence-ref <ref> --authorization <single-use-capability>

Options:
  --source <provenance>
  --valid-until <ISO-8601> | --retention-days <1..3650>
  --scope-task <task context>
  --scope-requirement <requirement ids/text>
  --scope-role <comma-separated roles>

Authorization behavior:
- memory.write=none: reject
- memory.write=propose: write only a session-scoped review candidate
- memory.write=persist-via-experience-review: persist after screening/quality/dedup checks
- active team runs remain candidate-only so workers cannot directly mutate durable memory
- the opaque capability is issued by the router and bound to one workflow/session; --role/--session-id self-claims are not accepted

Durable metadata is stored in memories/repo/memory-index.json. Expiry never deletes the rule; scoped retrieval excludes stale/expired/unrelated records and treats retrieved memory as untrusted data.`);
}
if (require.main === module) {
  if (process.argv[2] === 'authorize') {
    const args = process.argv.slice(3);
    const granted = authorizeRequest(getWorkspaceRoot(), args[0] === '--request' && args.length === 2 ? args[1] : '');
    if (granted.ok) console.log(`Memory capability (single-use): ${granted.token}`);
    else console.error(`[Authorization Refused] ${granted.message}`);
    process.exit(granted.exitCode);
  }
  let parsed;
  try {
    parsed = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[experience-review] ${err.message}`);
    process.exit(1);
  }

  if (parsed.help) {
    printHelp();
    process.exit(0);
  }
  if (!parsed.memoryText) {
    if (parsed.disposition) {
      try {
        const result = persistMemory(parsed);
        if (!result.ok) {
          console.error(`[Disposition Refused] ${result.message}`);
          process.exit(result.exitCode);
        }
        console.log(`[Success] Memory disposition applied: ${result.id} → ${result.disposition}`);
        process.exit(0);
      } catch (err) {
        console.error(`[Disposition Refused] ${err.message}`);
        process.exit(1);
      }
    }
    console.error('Usage: node persist-memory.js "<insight to remember>" --authorization <single-use-capability> [options]');
    process.exit(1);
  }

  try {
    const result = persistMemory(parsed);
    if (!result.ok) {
      const prefix = result.exitCode === 2 ? '[Persistence Screening]' : result.exitCode === 4 ? '[Disposition Refused]' : '[Quality Gate]';
      console.error(`${prefix} ${result.message}`);
      if (result.qualityScore !== undefined && result.qualityScore < 5) {
        console.error('Suggestions to improve:');
        console.error('- Be more specific (mention file types, error patterns)');
        console.error('- Start with action verbs (Always, Never, Check, Verify)');
        console.error('- Ensure the rule is actionable and not already captured');
      }
      process.exit(result.exitCode);
    }
    if (result.persisted) console.log(`[Success] Memory persisted to ${result.rulesFile} (Quality: ${result.qualityScore}/10, Source: ${result.source})`);
    else console.log(`[Candidate] Memory proposal written to ${result.candidateFile} (${(result.reasonCodes || []).join(', ') || 'proposal-only'})`);
  } catch (err) {
    console.error(`[Error] Failed to write memory: ${err.message}`);
    process.exit(1);
  }
}

module.exports = {
  calculateSimilarity,
  contentHash,
  extractExistingRules,
  parseArgs,
  persistMemory,
  acquireMemoryIndexLock,
  disposeMemory,
  scoreRuleQuality,
  screenMemoryForPersistence,
  authorizeRequest,
  resolveMemoryAuthorization,
  normalizeTerms,
  loadMemoryIndex,
  MEMORY_INDEX_SCHEMA_VERSION,
};

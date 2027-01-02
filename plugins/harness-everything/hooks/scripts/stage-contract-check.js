#!/usr/bin/env node
/**
 * Contract Test (PostToolUse: Bash|PowerShell)
 *
 * Phase 3 resolves team stage checks against run-scoped contracts under the
 * workspace-keyed global state root:
 *   state/fable-runs/<runId>/contracts/<stageId>.json
 *
 * A check is updated only when the command can be correlated to exactly one
 * run/stage (session/worker metadata narrows the match when the host exposes
 * it). Ambiguous matches are surfaced instead of mutating multiple runs.
 * Verification evidence is written beside the run so planId/runId/stageId
 * remain auditable without moving the team workflow's audit/model-selection ownership.
 */
const fs = require('fs');
const path = require('path');
const { reachesModel, remind } = require('./lib/claude-reminder');
const { getSessionId, getWorkspaceRoot, getStateRoot } = require('./lib/harness-state');
const {
  atomicWriteJson,
  chooseCorrelatedContract,
  commandMatches,
  listRunContracts,
  getWorkerId,
} = require('./lib/team-contracts');
const { readCodexToolOutcome } = require('./lib/codex-tool-outcome');
const codex = process.argv.includes('--codex');

function resultState(payload) {
  if (codex) {
    const { outcome, exitCode, stdout, stderr } = readCodexToolOutcome(payload);
    return { outcome, exitCode, evidence: (stderr.trim() || stdout).slice(-1000).trim() };
  }
  const toolResponse = payload.tool_response || payload.tool_result || {};
  const stdout = toolResponse.stdout ?? payload.stdout ?? '';
  const stderr = toolResponse.stderr ?? payload.stderr ?? '';
  const rawExitCode = toolResponse.exitCode ?? toolResponse.exit_code ?? toolResponse.code ?? payload.exitCode;
  const exitCode = typeof rawExitCode === 'number' ? rawExitCode : undefined;
  const stderrSignal = typeof stderr === 'string' && stderr.trim().length > 0;
  const failed = toolResponse.is_error === true || Boolean(toolResponse.error) ||
    (exitCode !== undefined && exitCode !== 0) ||
    (exitCode === undefined && stderrSignal);
  const evidence = ((stderrSignal ? stderr : stdout) || '').slice(-1000).trim();
  return { outcome: failed ? 'failure' : 'success', exitCode, evidence };
}

function unresolvedBindings(contract) {
  const bindings = [...(contract.requiredBindings || []), ...(contract.optionalBindings || [])];
  return bindings.filter(binding => binding.required !== false
    ? binding.status !== 'loaded'
    : !['loaded', 'not-needed'].includes(binding.status));
}

function updateRunContract(entry, payload, command, sessionId, result) {
  const { outcome, exitCode, evidence } = result;
  const failed = outcome === 'failure';
  const unresolved = unresolvedBindings(entry.contract);
  const status = failed ? 'fail' : unresolved.length ? 'binding-unresolved' : 'pass';
  const observedAt = new Date().toISOString();
  const contract = {
    ...entry.contract,
    workerId: entry.contract.workerId || getWorkerId(payload),
    status,
    lastObservedCommand: command,
    lastObservedExitCode: exitCode ?? null,
    evidence,
    unresolvedBindings: unresolved.map(binding => binding.id),
    verifiedAt: observedAt,
    updatedAt: observedAt,
  };
  const evidenceRelative = path.posix.join('evidence', `${contract.stageId}.json`);
  contract.verificationEvidence = evidenceRelative;

  atomicWriteJson(path.join(entry.runRoot, evidenceRelative), {
    schemaVersion: 1,
    planId: contract.planId,
    runId: contract.runId,
    stageId: contract.stageId,
    sessionId: sessionId || contract.sessionId || null,
    workerId: contract.workerId || null,
    checkCommand: command,
    status,
    checkStatus: failed ? 'fail' : 'pass',
    unresolvedBindings: unresolved.map(binding => binding.id),
    exitCode: exitCode ?? null,
    evidence,
    observedAt,
  });
  atomicWriteJson(entry.filePath, contract);
  return contract;
}

function activeFableStages(runRoot) {
  // The skills are sorted by family in the source and lie side by side in a host package.
  const file = ['workflow/team-run', 'team-run'].map(dir => path.resolve(__dirname, '../../skills', dir, 'scripts/workflow-plan-consumer.js')).find(name => fs.existsSync(name));
  if (!file) throw new Error('Team workflow consumer unavailable');
  return require(file).activeStageBindings(runRoot);
}

function resolveLegacyContract(stateRoot, command, result) {
  const contractsDir = path.join(stateRoot, 'contracts');
  let files = [];
  try { files = fs.readdirSync(contractsDir).filter(file => file.endsWith('.json')); } catch (_) { return null; }
  const matches = [];
  for (const file of files) {
    const filePath = path.join(contractsDir, file);
    let manifest;
    try { manifest = JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch (_) { continue; }
    if (manifest.status !== 'pending' || !manifest.checkCommand || manifest.checkCommand.trim() !== command) continue;
    matches.push({ manifest, filePath });
  }
  if (matches.length !== 1) return matches.length > 1 ? { ambiguous: true } : null;
  const { outcome, evidence } = result;
  const failed = outcome === 'failure';
  const match = matches[0];
  match.manifest.status = failed ? 'fail' : 'pass';
  match.manifest.evidence = evidence;
  match.manifest.verifiedAt = new Date().toISOString();
  atomicWriteJson(match.filePath, match.manifest);
  return { legacy: true, failed, contract: match.manifest };
}

// Evidence that was not accepted looks like a pass to the model, so it hears why, once for each run, stage and reason.
function reject(payload, id, lines) {
  lines.forEach(line => console.error(line));
  if (reachesModel) remind(payload.hook_event_name, `Harness: ${lines.join(' ')}`, { sessionDir: require('./lib/workflow-runtime').loadWorkflow(payload).sessionDir, key: `stage:${id}` });
}

function handle(payload) {
  try {
    if (payload.tool_name !== 'Bash' && payload.tool_name !== 'PowerShell') return;

    const command = ((payload.tool_input && payload.tool_input.command) || '').trim();
    if (!command) return;
    const result = resultState(payload);
    if (result.outcome === 'unknown') return;

    const root = getWorkspaceRoot(payload);
    const stateRoot = getStateRoot(root, payload);
    // Without a stage there is nothing to check, and most sessions have none.
    if (!['fable-runs', 'contracts'].some(name => fs.existsSync(path.join(stateRoot, name)))) return;
    const sessionId = getSessionId(payload);
    const { loadWorkflow, matchingRun } = require('./lib/workflow-runtime');
    const workflowContext = loadWorkflow(payload);
    const activeRun = workflowContext.workflow?.workflowId ? matchingRun(workflowContext) : null;
    const runMatches = listRunContracts(stateRoot).filter(({ contract }) =>
      (contract.workflowId ? ['pending', 'planned', 'running', 'fail', 'pass', 'binding-unresolved'] : ['pending', 'planned', 'running', 'fail', 'binding-unresolved']).includes(contract.status) && commandMatches(contract, command) &&
      (!workflowContext.workflow?.workflowId || (activeRun && contract.runId === activeRun.run.runId && contract.sessionId === sessionId))
    );

    if (runMatches.length > 0) {
      const resolution = chooseCorrelatedContract(runMatches, payload, sessionId);
      if (resolution.ambiguous || !resolution.match) {
        reject(payload, `ambiguous:${command}`, [
          `[Contract Test] Ambiguous team check command matched ${runMatches.length} active run contract(s): ${command}`,
          'No contract was mutated. Correlate the worker/session to one run before accepting this check.',
        ]);
        return;
      }

      const entry = resolution.match;
      const stage = `${entry.contract.runId}:${entry.contract.stageId}`;
      if (entry.contract.workflowId) {
        const worker = getWorkerId(payload);
        if (!worker || (entry.contract.workerId && worker !== entry.contract.workerId)) {
          reject(payload, `${stage}:worker`, ['[Contract Test] Active workflow check lacks a matching observed worker identity.', 'The result was not recorded.']);
          return;
        }
        for (const id of entry.contract.dependsOn || []) {
          const dependency = JSON.parse(fs.readFileSync(path.join(entry.runRoot, 'contracts', `${id}.json`), 'utf8'));
          const escaped = workflowContext.workflow.escapes?.some(item => item.stageId === id && item.runId === entry.contract.runId);
          if (dependency.status !== 'pass' && !escaped) {
            reject(payload, `${stage}:depends:${id}`, ['[Contract Test] Dependency has not passed: ' + id, 'The result was not recorded.']);
            return;
          }
        }
      }
      const previousStatus = entry.contract.status;
      const previousVerifiedAt = entry.contract.verifiedAt || entry.contract.updatedAt || null;
      const contract = updateRunContract(entry, payload, command, sessionId, result);
      if (previousStatus === 'fail' && contract.status === 'pass') {
        try {
          require('./lib/learning-opportunity').createLearningOpportunity(payload, {
            triggerType: 'verifier-fail-pass',
            sourceEventIds: [
              `verifier-fail:${contract.runId}:${contract.stageId}:${previousVerifiedAt || 'unknown'}`,
              `verifier-pass:${contract.runId}:${contract.stageId}:${contract.verifiedAt}`,
            ],
            evidence: {
              planId: contract.planId,
              runId: contract.runId,
              stageId: contract.stageId,
              previousStatus: 'fail',
              currentStatus: 'pass',
              verificationEvidenceRef: contract.verificationEvidence,
            },
          });
        } catch (_) {
          // Learning capture is additive; verification disposition stays authoritative.
        }
      }
      console.log(`[Contract Test] ${contract.planId}/${contract.runId}/${contract.stageId}: ${contract.status.toUpperCase()} ${contract.checkCommand}`);
      if (contract.status === 'binding-unresolved') {
        reject(payload, `${stage}:bindings:${contract.unresolvedBindings.join()}`, [`Resolve declared stage bindings before this stage can pass: ${contract.unresolvedBindings.join(', ')}`]);
      }
      const activeStages = activeFableStages(entry.runRoot);
      if (activeStages.length) console.log('[Contract Test] Active stage bindings: ' + JSON.stringify(activeStages));
      if (contract.status === 'fail') {
        console.error(`Evidence: ${contract.evidence || '(no output captured)'}`);
        console.error(`Review this failed stage before relying on its output. Artifact: ${contract.outputPath || '(no path recorded)'}`);
        return;
      }
      return;
    }

    // Temporary compatibility with pre-Phase-3 manifests. New orchestration
    // must use run-scoped contracts; legacy manifests have no plan/run link.
    const legacy = resolveLegacyContract(stateRoot, command, result);
    if (legacy && legacy.ambiguous) {
      console.error(`[Contract Test] Ambiguous legacy stage contracts matched: ${command}`);
      return;
    }
    if (legacy && legacy.failed) {
      console.error(`[Contract Test] Legacy stage "${legacy.contract.stageId}" FAILED its named check: ${legacy.contract.checkCommand}`);
      console.error(`Evidence: ${legacy.contract.evidence || '(no output captured)'}`);
      return;
    }
  } catch (_) {
    // Hook lookup and parsing remain best-effort; a resolved failed check returns before this.
  }
}

module.exports = { handle };

if (require.main === module) {
  let inputData = '';
  process.stdin.on('data', chunk => { inputData += chunk; });
  process.stdin.on('end', () => {
    try { handle(JSON.parse(inputData)); } catch (_) { /* malformed payloads are silent */ }
    process.exit(0);
  });
}

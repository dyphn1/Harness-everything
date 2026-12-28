#!/usr/bin/env node
'use strict';
const path = require('path');
const { readJson } = require('./lib/team-contracts');
const { loadWorkflow, saveWorkflow, matchingRun, unresolvedStages, readHookInput } = require('./lib/workflow-runtime');
const { isTeamWorkflow } = require('./lib/stored-names');

const REGISTRY_UNAVAILABLE = 'step-type-registry-unavailable';
const STEP_TYPE_REGISTRY_UNAVAILABLE = 'STEP_TYPE_REGISTRY_UNAVAILABLE';

function warn(message) { console.error('[Workflow Reminder] ' + message); }

function lastGenericVerificationAt(handoff) {
  if (!Number.isFinite(handoff?.lastDocVerifyAt)) return handoff?.lastVerifyAt || 0;
  const genericAt = Number.isFinite(handoff.lastGenericVerifyAt) ? handoff.lastGenericVerifyAt : 0;
  const newerAggregateAt = Number.isFinite(handoff.lastVerifyAt) && handoff.lastVerifyAt > handoff.lastDocVerifyAt
    ? handoff.lastVerifyAt : 0;
  return Math.max(genericAt, newerAggregateAt);
}

function decide(payload, codex = false) {
  if (!payload) return;
  try {
    const context = loadWorkflow(payload);
    context.activeHost = payload && typeof payload.host_id === 'string' ? payload.host_id : undefined;
    const { workflow, sessionDir } = context;
    const handoffFile = path.join(sessionDir, 'handoff-state.json');
    const handoff = readJson(handoffFile);
    if (codex && (!workflow || ['deferred', 'satisfied'].includes(workflow.state))) {
      const { compactTurn, transcriptVerified, unchangedWorkspace } = require('./lib/codex-compact');
      const compact = compactTurn(context, payload);
      if (compact) {
        if (lastGenericVerificationAt(handoff) < Math.max(compact.startedAt, handoff?.lastEditAt || 0) &&
            !transcriptVerified(context, payload, compact)) {
          return 'Harness compact: objective verification of the requested work is missing. Complete the authorized task and run its relevant check, or report the concrete blocker.';
        }
        if (unchangedWorkspace(context, compact)) {
          return 'Harness compact: no workspace content change was observed for the requested implementation. Complete the authorized edit and verify it, or explain evidence that no change is needed or a concrete blocker.';
        }
        return;
      }
    }
    if (!workflow || workflow.state === 'deferred') return;
    const { planningUnresolved, unresolvedObligations } = require('./lib/workflow-obligations');
    const unresolved = [];
    const diagnostics = [];
    let requiredFault = false;

    // Only a validation that actually reads the registry can fail here. It records the
    // semantic diagnostic and the unresolved token itself; other checks keep running.
    const required = check => {
      try {
        unresolved.push(...check());
      } catch (error) {
        if (error.code !== STEP_TYPE_REGISTRY_UNAVAILABLE) throw error;
        diagnostics.push(error.message);
        unresolved.push(REGISTRY_UNAVAILABLE);
        requiredFault = true;
      }
    };

    required(() => planningUnresolved(context));
    if (isTeamWorkflow(workflow.strategy)) {
      const match = matchingRun(context);
      unresolved.push(...(match ? unresolvedStages(match, workflow, handoff?.lastEditAt || 0) : ['correlated-run-missing']));
    } else {
      required(() => unresolvedObligations(context));
      const lastEdit = Math.max(workflow.lastMutationAt || 0, handoff?.lastEditAt || 0);
      if (lastEdit && lastGenericVerificationAt(handoff) < lastEdit) {
        unresolved.push('verification-after-edit-missing');
        if (Number.isFinite(handoff?.lastDocVerifyAt) && workflow.state === 'satisfied') {
          workflow.state = 'running';
          delete workflow.resolvedAt;
        }
      }
    }

    const pending = [...new Set(unresolved)];
    const wasBlocked = workflow.state === 'blocked';
    if (wasBlocked) warn('Workflow is marked BLOCKED; report or revisit the recorded blocker, but Harness will not trap the session.');
    [...new Set(diagnostics)].forEach(message => warn(message));
    if (pending.length) {
      // A failed required validation leaves the workflow file as recorded; it is never marked satisfied.
      if (!requiredFault) {
        workflow.unresolved = pending;
        saveWorkflow(context);
      }
      warn('Unresolved workflow evidence: ' + pending.join(', ') + '. Resolve/verify before claiming completion.');
      if (codex) return { systemMessage: 'Harness: unresolved workflow evidence (' + pending.join(', ') + ').' };
      return;
    }
    if (wasBlocked) return;
    workflow.state = 'satisfied';
    workflow.resolvedAt = new Date().toISOString();
    workflow.unresolved = [];
    saveWorkflow(context);
  } catch (error) { warn(error && error.message ? error.message : String(error)); }
}

if (require.main === module) {
  const codex = process.argv.includes('--codex');
  readHookInput(payload => {
    const reason = decide(payload, codex);
    if (codex) {
      const continueOnce = typeof reason === 'string' && payload?.session_id && payload?.turn_id && payload.stop_hook_active === false &&
        !require('./lib/codex-compact').endsWithReport(payload);
      console.log(JSON.stringify(continueOnce ? { decision: 'block', reason } : (typeof reason === 'object' ? reason : {})));
    }
  });
}

module.exports = { decide };

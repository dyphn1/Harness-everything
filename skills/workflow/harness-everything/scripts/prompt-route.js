#!/usr/bin/env node
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const core = require('./prompt-route-core');
const { resolveSkillRoot } = require('./lib/skill-root');
const { isTeamWorkflow } = require('./lib/stored-names');

function coreArtifact() {
  const location = resolveSkillRoot(__filename);
  if (location.kind !== 'source' && location.kind !== 'flat') {
    throw new Error(`Core runtime unavailable from skill installation (${location.reason || location.kind})`);
  }
  const source = location.kind === 'source';
  return {
    root: location.root,
    fableScripts: path.join(location.root, 'skills', ...(source ? ['workflow'] : []), 'team-run', 'scripts'),
  };
}

function loadRuntime() {
  const { root } = coreArtifact();
  const candidate = path.join(root, 'hooks', 'scripts', 'lib', 'workflow-runtime.js');
  if (fs.existsSync(candidate)) return { runtime: require(candidate), hooksRoot: path.dirname(path.dirname(candidate)) };
  throw new Error(`workflow runtime unavailable from Core artifact root ${root}`);
}

// What the user said: one line for each message, with the salted hashes of the whole, its sentences and
// their parts. Who writes a lasting lesson quotes the request, and persist-memory.js looks the quotation
// up here (#771). Lines are only added; the writer keeps the used ones elsewhere, so neither undoes the other.
function rememberWords(payload, prompt) {
  if (!prompt || !(payload?.session_id || payload?.sessionId)) return;
  const { sessionDir, sessionId } = loadRuntime().runtime.loadWorkflow(payload);
  const salt = crypto.randomBytes(16).toString('hex');
  // A mark between two letters or digits ends nothing (checkout.test.js), but somebody may leave out the space
  // behind it. So both readings count.
  const marks = [/(?<!\w)[.;!?]|[.;!?](?!\w)|[\n。．；！？]/, /(?<!\w)[.,;:!?]|[.,;:!?](?!\w)|[\n，。．；：！？、]/, /[.;!?\n。．；！？]/, /[.,;:!?\n，。．；：！？、]/];
  const parts = new Set([prompt, ...marks.flatMap(mark => prompt.split(mark))].map(normalWords).filter(Boolean));
  const hashes = [...parts].map(words => crypto.createHash('sha256').update(salt + words).digest('hex').slice(0, 32));
  // A hook that is installed twice sends the same message twice; the number of the turn shows it.
  const turn = payload.turn_id || payload.prompt_id;
  const id = turn ? crypto.createHash('sha256').update(JSON.stringify([sessionId, turn, normalWords(prompt)])).digest('hex').slice(0, 32) : crypto.randomUUID();
  fs.mkdirSync(sessionDir, { recursive: true });
  fs.appendFileSync(path.join(sessionDir, 'memory-requests.jsonl'), `${JSON.stringify({ id, at: new Date().toISOString(), sessionId, salt, hashes })}\n`, { mode: 0o600 });
}

// The same words with other spaces, case or marks around them. persist-memory.js has the same function.
function normalWords(text) {
  return String(text).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, '');
}

function needsStepTypeRegistry(plan) {
  return Boolean(
    plan && plan.strategySelection === 'selected' &&
    ['tier2', 'tier3'].includes(plan.tier) && plan.strategy &&
    !isTeamWorkflow(plan.strategy)
  );
}

function workflowToolEnabled(payload) {
  return payload?.host === 'opencode' && process.env.HARNESS_OPENCODE_WORKFLOW_TOOL === '1';
}

// Host-generated background-task notifications arrive as UserPromptSubmit
// hook payloads but are not user input (#168). Routing them like prompts
// replaces the workflow contract mid-turn (e.g. deferred -> a new Tier-2).
// A prompt that is entirely a notification envelope must never create or
// replace a workflow; the current contract is kept unchanged.
function isHostNotificationPrompt(prompt) {
  const text = String(prompt || '').trim();
  if (!text) return false;
  return /^<task-notification[\s>][\s\S]*<\/task-notification>\s*$/i.test(text);
}

function stepTypeIdsFor(hooksRoot) {
  try {
    return require(path.join(hooksRoot, 'lib/workflow-obligations')).stepTypeIds();
  } catch {
    return null;
  }
}

// A large stage of the work is a card on the work board. No board, no card or no v2 runtime: null.
function currentStage(payload) {
  try {
    if (typeof payload?.cwd !== 'string' || !(payload.session_id || payload.sessionId)) return null;
    const board = require(path.join(coreArtifact().root, 'v2', 'lib', 'board'));
    const dir = board.findBoard(payload.cwd);
    const id = dir && board.resolveItem(dir, payload.cwd);
    const { status } = id ? board.deriveStatus(dir, id, payload.cwd) : {};
    const card = id && !['done', 'confirmed'].includes(status) ? board.loadCard(dir, id) : null;
    return card?.id === id && id ? { id, title: String(card.title || '') } : null;
  } catch { return null; }
}

// Nothing was planned, started or escaped: only the router's first guess would be lost.
function isUntouched(context, hooksRoot) {
  const workflow = context.workflow;
  if (workflow.state !== 'pending' || workflow.runId || workflow.revision || workflow.escapes?.length) return false;
  try {
    const { obligationPath } = require(path.join(hooksRoot, 'lib/workflow-obligations'));
    const file = obligationPath(context.sessionDir);
    if (!fs.existsSync(file)) return true;
    const set = JSON.parse(fs.readFileSync(file, 'utf8'));
    return !set.requirements.length && set.obligations.every(item => item.status === 'pending');
  } catch { return false; }
}

// One decision per stage: a new card, or without cards a request that the router can place by itself.
function isNewStage(workflow, stage, plan) {
  if (stage) return stage.id !== workflow.stage;
  return plan?.strategySelection === 'selected' && plan.strategy !== workflow.strategy;
}

function persistWorkflow(contract, payload, prompt, stage = null) {
  const plan = contract && contract.workflowPlan;
  if (!payload || !(payload.session_id || payload.sessionId)) return null;
  const { runtime, hooksRoot } = loadRuntime();
  const context = runtime.loadWorkflow(payload);
  const hasRetainedWorkflow = Boolean(context.workflow && runtime.OPEN_STATES.has(context.workflow.state));
  const activePlan = hasRetainedWorkflow ? context.workflow.workflowPlan : plan;
  // An action that needs approval stays visible, whatever stage it was asked in.
  const gates = [context.workflow?.state !== 'satisfied' && context.workflow?.pendingGate, context.workflow?.state !== 'satisfied' && context.workflow?.workflowPlan?.actionGate, plan?.actionGate].filter(gate => gate?.required);
  const pendingGate = gates.length ? { ...gates.at(-1), reasonCodes: [...new Set(gates.flatMap(gate => gate.reasonCodes || []))] } : null;
  if (needsStepTypeRegistry(activePlan)) {
    try { require(path.join(hooksRoot, 'lib/workflow-obligations')).loadStepTypeRegistry(); }
    catch (error) {
      if (hasRetainedWorkflow) return { ...context, hooksRoot, retained: true, registryError: error };
      throw error;
    }
  }
  const { writeCurrentSession } = require(path.join(hooksRoot, 'lib/harness-state'));
  writeCurrentSession(context.root, context.sessionId);
  if (isHostNotificationPrompt(prompt)) {
    return { ...context, hooksRoot, retained: true, hostNotification: true };
  }
  const replaced = hasRetainedWorkflow && context.workflow.workflowPlan && plan
    && isNewStage(context.workflow, stage, plan) && isUntouched(context, hooksRoot);
  if (hasRetainedWorkflow && !replaced) {
    if (!context.workflow.workflowPlan) throw new Error('legacy unresolved workflow needs explicit migration; refusing to replace its obligations');
    // Steering/status prompts cannot drop an unresolved execution contract.
    // Stronger new work is retained as a pending route until explicit replan.
    if (runtime.isMajorWorkflow(plan) && !runtime.isMajorWorkflow(context.workflow)) {
      // The controller checks recorded steps against a pending plan, so it would refuse work that is under way.
      if (isUntouched(context, hooksRoot)) context.workflow.pendingPlan = plan;
      context.workflow.planningWarning = 'stronger-route-suggested';
    }
    if (pendingGate) context.workflow.pendingGate = pendingGate;
    context.workflow.lastPromptHash = crypto.createHash('sha256').update(prompt).digest('hex').slice(0, 24);
    runtime.saveWorkflow(context);
    return { ...context, hooksRoot, retained: true };
  }
  if (replaced) fs.rmSync(require(path.join(hooksRoot, 'lib/workflow-obligations')).obligationPath(context.sessionDir), { force: true });
  const selected = plan.strategySelection === 'selected' && Boolean(plan.strategy);
  const undecided = context.workflow?.state === 'deferred';
  const repeated = !selected && undecided && (context.workflow.stage || null) === (stage?.id || null);
  const now = Date.now();
  context.workflow = {
    schemaVersion: 2,
    workflowId: crypto.randomUUID(),
    createdAt: new Date(now).toISOString(),
    createdAtMs: now,
    sessionId: context.sessionId,
    ...(stage ? { stage: stage.id } : {}),
    ...(pendingGate ? { pendingGate } : {}),
    promptHash: crypto.createHash('sha256').update(prompt).digest('hex').slice(0, 24),
    tier: plan.tier,
    strategy: plan.strategy,
    strategySelection: plan.strategySelection,
    requiredInvariants: plan.requiredInvariants || [],
    suggestedSkills: plan.suggestedSkills || [],
    verification: plan.verification,
    mutationIsolation: plan.mutationIsolation || { required: false },
    workflowPlan: plan,
    taskShape: contract.taskShape || null,
    state: selected ? 'pending' : 'deferred',
    planningWarnings: plan.fallback?.disposition === 'none' ? [] : [...(plan.fallback?.reasonCodes || [])],
    runId: null,
    revision: 0,
    escapes: [],
    guidance: {
      mode: 'semantic-contract',
      reasoningPolicy: 'model-controls-how',
      hardBoundaries: ['user-host-permission'],
    },
  };
  if (selected && ['tier2', 'tier3'].includes(plan.tier)) {
    const { initializePlanningContract } = require(path.join(hooksRoot, 'lib/workflow-obligations'));
    initializePlanningContract(context, plan);
  }
  runtime.saveWorkflow(context);
  return { ...context, hooksRoot, retained: false, repeated };
}

function activeExecutionFor(persisted, plan) {
  if (!persisted?.workflow || !persisted.hooksRoot) return null;
  try {
    if (isTeamWorkflow(persisted.workflow.strategy)) {
      const runtime = require(path.join(persisted.hooksRoot, 'lib/workflow-runtime'));
      const match = runtime.matchingRun(persisted);
      if (!match) return { activeStages: [] };
      const file = path.join(coreArtifact().fableScripts, 'workflow-plan-consumer.js');
      if (!fs.existsSync(file)) throw new Error(`Team workflow consumer unavailable: ${file}`);
      return { activeStages: require(file).activeStageBindings(match.runRoot, persisted.workflow.escapes) };
    }
    const obligations = require(path.join(persisted.hooksRoot, 'lib/workflow-obligations'));
    const loaded = obligations.loadObligationSet(persisted, plan);
    return { activeStep: loaded.set ? obligations.activeStepSnapshot(loaded.set, persisted.root) : null };
  } catch (error) {
    return { error: error && error.message ? error.message : String(error) };
  }
}

// Printed last so it is the nearest instruction when the turn ends (docs/predictor/observations.md#label-line).
// `shown` is the gate that the text above already names.
function printPendingGate(workflow, shown = null) {
  const gate = workflow?.pendingGate || workflow?.workflowPlan?.actionGate;
  if (shown?.required && (gate?.reasonCodes || []).every(code => shown.reasonCodes.includes(code))) return;
  if (gate?.required) console.log(`=> ACTION GATE REQUIRED: ${(gate.reasonCodes || []).join(', ')}; disposition=${gate.disposition}. Asked for in this session; if it was cancelled or is done, say so and go on.`);
}

function printLabelContract(short = false) {
  // The full rules came with the decision of this stage; repeating them at every prompt cost more than it helped.
  if (short) {
    console.log('\n=> TURN LABEL LINE (MUST, EVERY TURN): end the final message with one hidden line, your own judgement after the work; workflow is null unless one was started:');
    console.log('   <!-- harness-label {"v":1,"validity":"actionable|invalid","tier":"tier1|tier2|tier3|null","intents":["up to 3 of explain,discuss,git,fix,edit,feature,refactor,review,test,docs,plan,investigate"],"workflow":null,"skills":["skills used"]} -->');
    return;
  }
  console.log('\n=> TURN LABEL LINE (MUST, EVERY TURN — short answers, lookups and trivial edits included):');
  console.log('   - The last line of your final message MUST be one hidden label line with your own post-work judgement, not a copy of the router tier above:');
  console.log('   - Use JSON null for workflow unless you started one with the controller; then use its strategy id.');
  console.log('     <!-- harness-label {"v":1,"validity":"actionable|invalid","tier":"tier1|tier2|tier3|null","intents":["up to 3 of explain,discuss,git,fix,edit,feature,refactor,review,test,docs,plan,investigate"],"workflow":null,"skills":["skills used"]} -->');
  console.log('   - invalid means the prompt cannot be understood from its own text and needs conversation context; agent-written dispatches and worker instructions are ordinary prompts.');
  console.log('   - tier1: answer, lookup, status or git operation with no code change; tier2: bounded change; tier3: new feature, refactor, redefinition or cross-component work. Use a null tier only when validity is invalid.');
  console.log('   - It is invisible in rendered Markdown and records local training data; it never gates routing.');
}

async function run(raw) {
  const promptArg = process.argv.slice(2).join(' ');
  let payload = null;
  if (raw.trim()) {
    try { payload = JSON.parse(raw); } catch (_) { console.error('[Workflow Router] Invalid hook payload; lifecycle persistence unavailable.'); }
  }
  const prompt = promptArg || (typeof payload?.prompt === 'string' ? payload.prompt : '');
  const hostNotification = isHostNotificationPrompt(prompt);
  // Host-generated notifications are lifecycle events, not user-authored task
  // input. Never feed their text into the router: when there is an active
  // contract we retain it below; when there is none, the event is a no-op.
  if (!hostNotification) {
    try { rememberWords(payload, prompt); } catch { /* without it, a lesson cannot be written; the work goes on */ }
  }
  // The weight belongs to the stage, so its card title is read together with the request.
  const stage = hostNotification ? null : currentStage(payload);
  const routed = stage && !promptArg ? JSON.stringify({ ...payload, prompt: `${stage.title}\n${prompt}` }) : raw;
  const result = hostNotification ? null : await core.route(promptArg, routed || null);
  let plan = result?.contract?.workflowPlan || null;
  let persisted = null;
  let failure = null;
  // `harness dispatch` sets the role. The prompt is scored like every other one, but the plan belongs to the
  // coordinator, and the sandbox of a worker often cannot write workflow state.
  if (process.env.HARNESS_ROLE === 'worker') {
    console.log('You are a worker of harness dispatch. The card decides the scope, the checks and the form of the report. Record no Harness workflow and show no Harness Status: the coordinator does both.');
    printLabelContract(true);
    return;
  }
  if (!hostNotification && process.env.HARNESS_CODEX_COMPACT_ROUTER === '1' && plan) {
    try {
      const { runtime, hooksRoot } = loadRuntime();
      const { workflow: waiting } = runtime.loadWorkflow(payload);
      const { beginCompactTurn } = require(path.join(hooksRoot, 'lib/codex-compact'));
      if (beginCompactTurn(payload, plan, result.contract.taskShape)) {
        console.log('Harness compact execution (bounded Tier 2, full topology deferred).');
        console.log('Establish relevant environment facts, stay in scope, and start the requested work promptly. Use relevant skills as needed. Verify the actual deliverable with a standalone objective check after changes (e.g. npm test, without chaining other commands); if evidence is missing, complete the work or report the concrete blocker. Reassess failures. Native permissions and Harness action gates remain active.');
        console.log('For non-trivial work show ### 🚦 Harness Status with Current, Read / Evidence, and Next. ' + core.STATUS_SKIP);
        if (waiting?.state !== 'satisfied') printPendingGate(waiting);
        console.log('End with one hidden harness-label JSON line (workflow null; classify actual work):');
        console.log('<!-- harness-label {"v":1,"validity":"actionable","tier":"tier2","intents":["fix","test"],"workflow":null,"skills":[]} -->');
        return;
      }
    } catch (error) { console.error('[Workflow Reminder] compact profile unavailable: ' + error.message); }
  }
  try {
    persisted = persistWorkflow(result?.contract || null, payload, prompt, stage);
    if (persisted?.retained && persisted.workflow) plan = persisted.workflow.workflowPlan;
  } catch (error) { failure = error; }
  if (hostNotification && !persisted?.workflow) {
    console.log('\n=> Host notification: no active execution contract; ignored for routing.');
    if (failure) console.error('[Workflow Reminder] routing state was not persisted: ' + failure.message);
    printLabelContract();
    return;
  }
  if (persisted?.retained && persisted.workflow) {
    if (!persisted.registryError && isUntouched(persisted, persisted.hooksRoot)) {
      const { stage: card, tier, strategy } = persisted.workflow;
      console.log(`\n=> Same stage${card ? ` (card ${card})` : ''}: ${tier} / ${strategy}, suggested and not started.${persisted.hostNotification ? ' Host notification: routing unchanged.' : ''} Non-trivial work shows ### 🚦 Harness Status at phase boundaries.`);
      printPendingGate(persisted.workflow);
      printLabelContract(true);
      if (failure) console.error('[Workflow Reminder] routing state was not persisted: ' + failure.message);
      return;
    }
    if (persisted.hostNotification) console.log('\n=> Host notification: routing unchanged; keeping the active execution contract.');
    else console.log('\n=> Retaining unresolved workflow; showing its compact active contract.');
    const activeExecution = persisted.registryError
      ? { error: persisted.registryError.message || String(persisted.registryError) }
      : activeExecutionFor(persisted, plan) || {};
    const activeStep = activeExecution.activeStep || null;
    const activeStages = activeExecution.activeStages || [];
    core.printRetainedWorkflow(plan, persisted.workflow, activeStep, activeStages);
    printPendingGate(persisted.workflow, plan.actionGate);
    if (activeExecution.error) {
      console.log('   - [Workflow Reminder] Active-step context unavailable: ' + activeExecution.error);
    }
    if (activeStep) {
      const controller = path.join(persisted.hooksRoot, 'workflow-control.js');
      console.log('   - Resolve only bindings for this active step, then pass this step with evidence.');
      if (workflowToolEnabled(payload)) {
        console.log('   - Use harness_workflow command binding with stepId "' + activeStep.id + '", bindingId, disposition and evidence; then command step with stepId "' + activeStep.id + '", disposition pass and completion evidence. The host supplies the session.');
      } else {
        if (payload?.host === 'opencode' && process.env.HARNESS_OPENCODE_WORKFLOW_TOOL === '0') console.log('   - OpenCode workflow tool registration is unavailable; use these controller commands as a capability fallback.');
        console.log('   - Controller: ' + controller + '; session: ' + persisted.sessionId + '; step: ' + activeStep.id + '.');
        console.log('   - Resolve binding: node "' + controller + '" binding --session-id "' + persisted.sessionId + '" --step-id "' + activeStep.id + '" --binding-id "<active-binding-id>" --disposition <loaded|not-needed|unavailable> --evidence "<binding evidence>"');
        console.log('   - Pass step: node "' + controller + '" step --session-id "' + persisted.sessionId + '" --step-id "' + activeStep.id + '" --disposition pass --evidence "<completion evidence>"');
      }
    } else if (activeStages.length) {
      const controller = path.join(persisted.hooksRoot, 'workflow-control.js');
      if (workflowToolEnabled(payload)) console.log('   - Resolve only declared bindings with harness_workflow command stage-binding, using each active stageId, bindingId, disposition and evidence. The host supplies the session.');
      else {
        if (payload?.host === 'opencode' && process.env.HARNESS_OPENCODE_WORKFLOW_TOOL === '0') console.log('   - OpenCode workflow tool registration is unavailable; use these controller commands as a capability fallback.');
        console.log('   - Resolve only declared bindings with stage-binding --stage-id <active-stage> --binding-id <binding> --disposition <loaded|not-needed|unavailable> --evidence <evidence>.');
        console.log('   - Controller: ' + controller + '; session: ' + persisted.sessionId + '.');
      }
    }
    printLabelContract(true);
    if (failure) console.error('[Workflow Reminder] routing state was not persisted: ' + failure.message);
    return;
  }
  if (persisted?.repeated) {
    console.log(`\n=> Same stage${persisted.workflow.stage ? ` (card ${persisted.workflow.stage})` : ''}: still no workflow suggested. Non-trivial work shows ### 🚦 Harness Status at phase boundaries.`);
    printPendingGate(persisted.workflow);
    printLabelContract(true);
    return;
  }
  if (result?.sanitized) console.log(result.sanitized);
  if (result?.stderr) process.stderr.write(result.stderr);
  core.printWorkflowPlan(plan);
  core.printRoutingCheckpoint(plan);
  core.printKernelContract(plan);
  console.log('\n=> WORKFLOW SEMANTIC CONTRACT (NON-BLOCKING OBSERVATION):');
  console.log('   - State: ' + (persisted?.workflow.state || (plan.strategy ? 'unpersisted' : 'deferred')));
  console.log('   - Selected workflow: ' + (plan.strategy || 'deferred'));
  if (plan.strategySelection === 'selected') {
    console.log('   - Selected-topology required obligations are semantic MUSTs; implementation technique and local tactics MAY adapt.');
    console.log('   - Before claiming completion, MUST resolve required workflow evidence and objective verification, or report an explicit blocked/degraded disposition.');
    console.log('   - Tier 3 / team broad mutation MUST resolve isolation: verified linked worktree or explicit degraded fallback. Missing isolation is not a Harness lock.');
    console.log('   - Escape is only for genuinely uncovered declared scope with evidence; it does not erase covered MUST obligations.');
  }
  if (persisted?.workflow) {
    const controller = path.join(persisted.hooksRoot, 'workflow-control.js');
    const useWorkflowTool = workflowToolEnabled(payload);
    if (!useWorkflowTool && payload?.host === 'opencode' && process.env.HARNESS_OPENCODE_WORKFLOW_TOOL === '0') {
      console.log('   - OpenCode workflow tool registration is unavailable; use the existing controller commands as a capability fallback.');
    }
    console.log('   - Workflow id: ' + persisted.workflow.workflowId);
    console.log('   - Memory write disposition: ' + (persisted.workflow.workflowPlan.memory?.write || 'none'));
    if (plan.memory?.write && plan.memory.write !== 'none') console.log('   - A lasting lesson needs the words of the user: persist-memory.js "<rule>" --authorization "<their exact words>" (skill experience-review).');
    console.log('   - Stage specification: ' + path.join(persisted.sessionDir, 'workflow-stages.json'));
    if (plan.strategySelection === 'selected' && ['tier2', 'tier3'].includes(plan.tier)) {
      console.log('   - Planning contract: ' + path.join(persisted.sessionDir, 'workflow-obligations.json'));
      console.log('   - Requirements first: decompose intent into requirement fragments, then confirm the smallest sufficient workflow.');
      const stepTypeIds = stepTypeIdsFor(persisted.hooksRoot);
      console.log('   - Record ordered step types' + (stepTypeIds ? ' (' + stepTypeIds.join(', ') + ')' : '') + ' and their bindings before execution.');
      console.log('   - Replace <step-type-id> with a registered type you choose explicitly; mixed docs+code work uses separate doc-change and behavior-change steps; keep the verification step.');
      if (useWorkflowTool) console.log('   - Record plan: call harness_workflow with command plan, ordered requirement strings in the form id :: type :: summary :: acceptance, strategy "' + plan.strategy + '" and evidence. Then call command start' + (isTeamWorkflow(plan.strategy) ? ' with stages, the list of the stage specification' : '') + '. The host supplies the session. If the tool is not offered or refused, say so once and go on without it.');
      else console.log('   - Record plan: node "' + controller + '" plan --session-id "' + persisted.sessionId + '" --requirement "req-1 :: <step-type-id> :: <summary> :: <acceptance>" --requirement "req-verify :: verification :: <summary> :: <acceptance>" --strategy "' + plan.strategy + '" --evidence "<why this workflow fits>"');
    }
    if (!isTeamWorkflow(plan.strategy)) {
      if (useWorkflowTool) {
        console.log('   - With harness_workflow, use IDs returned by plan/start and pass completed work with command step or obligation, the matching ID, disposition and evidence.');
      } else {
        console.log('   - With the controller above, use IDs from plan/start and pass completed work with evidence:');
        console.log('   - node "<controller>" step --session-id "<session-id>" --step-id "<step-id>" --disposition pass --evidence "<completion evidence>"');
        console.log('   - node "<controller>" obligation --session-id "<session-id>" --obligation-id "<obligation-id>" --disposition pass --evidence "<completion evidence>"');
        console.log('   - Command flags and examples: node "<controller>" <cmd> --help');
      }
    }
    if (useWorkflowTool) {
      console.log('   - Enter selected workflow after planning with harness_workflow command start.');
      console.log('   - Escape only a declared stage with command escape, stageId, reasonCode, scope and evidence.');
    } else {
      console.log('   - Enter selected workflow after planning: node "' + controller + '" start --session-id "' + persisted.sessionId + '"');
      console.log('   - Escape one declared stage: node "' + controller + '" escape --session-id "' + persisted.sessionId + '" --stage-id "<id>" --reason-code workflow-uncovered-scope --scope "<uncovered scope>" --evidence "<evidence>"');
    }
  } else {
    console.log('   - Runtime state was not persisted; reminders may be less precise, but execution remains available.');
  }
  printPendingGate(persisted?.workflow, plan.actionGate);
  printLabelContract();
  if (failure) console.error('[Workflow Reminder] routing state was not persisted: ' + failure.message);
}

if (typeof module !== 'undefined') module.exports = { isHostNotificationPrompt, activeExecutionFor };

if (process.argv.length > 2 || process.stdin.isTTY) run('');
else {  let input = '';
  let finished = false;
  const finish = () => { if (finished) return; finished = true; clearTimeout(timeout); run(input); };
  const timeout = setTimeout(finish, 500);
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => { input += chunk; });
  process.stdin.on('end', finish);
  process.stdin.on('error', finish);
}

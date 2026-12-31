#!/usr/bin/env node
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const { createV2Driver } = require(path.join(ROOT, 'ci/lib/opencode-v2-driver'));
const telemetry = require(path.join(ROOT, 'hooks/scripts/lib/telemetry.js'));
const { buildReport } = require(path.join(ROOT, 'telemetry/scripts/report.js'));
const { runBenchmark } = require(path.join(ROOT, 'telemetry/scripts/benchmark.js'));

let failed = 0;
function check(condition, message, detail = '') {
  if (condition) console.log(`  PASS ${message}`);
  else { console.error(`  FAIL ${message}${detail ? ` (${detail})` : ''}`); failed++; }
}
function run(script, payload, cwd, env = {}) {
  return spawnSync(process.execPath, [path.join(ROOT, script)], {
    cwd,
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, HARNESS_TELEMETRY: 'local', ...env },
  });
}

async function main() {
  console.log('=== Cross-Agent Telemetry (#83) ===');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-telemetry-test-'));
  const workspace = path.join(temp, 'workspace');
  const stateHome = path.join(temp, 'state-home');
  fs.mkdirSync(workspace, { recursive: true });
  const git = spawnSync('git', ['init'], { cwd: workspace, encoding: 'utf8' });
  check(git.status === 0, 'telemetry fixture initializes git workspace', git.stderr);

  const priorHome = process.env.HARNESS_STATE_HOME;
  const priorTelemetry = process.env.HARNESS_TELEMETRY;
  process.env.HARNESS_STATE_HOME = stateHome;
  process.env.HARNESS_TELEMETRY = 'local';

  try {
    const session = 'raw-session-id-must-be-hashed';
    const secret = 'SECRET_TOOL_ARGUMENT_MUST_NOT_APPEAR';
    const base = {
      session_id: session,
      cwd: workspace,
      tool_name: 'Skill',
      tool_use_id: 'skill-call-1',
      tool_input: { name: 'tdd', hidden: secret },
    };

    const pre = run('hooks/scripts/skill-telemetry-record.js', { ...base, hook_event_name: 'PreToolUse' }, workspace, {
      HARNESS_STATE_HOME: stateHome,
    });
    check(pre.status === 0, 'Claude-compatible skill pre hook is fail-open', pre.stderr);

    const post = run('hooks/scripts/skill-telemetry-record.js', {
      ...base,
      hook_event_name: 'PostToolUse',
      tool_response: { exitCode: 0, stdout: secret },
    }, workspace, { HARNESS_STATE_HOME: stateHome });
    check(post.status === 0, 'Claude-compatible skill post hook is fail-open', post.stderr);

    const tool = run('hooks/scripts/session-state-save.js', {
      session_id: session,
      cwd: workspace,
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
      tool_use_id: 'tool-call-1',
      tool_input: { command: `echo ${secret}` },
      tool_response: { exitCode: 0, duration_ms: 12.5, stdout: secret },
    }, workspace, { HARNESS_STATE_HOME: stateHome });
    check(tool.status === 0, 'existing session-state-save hook remains successful with telemetry observer', tool.stderr);

    const stop = run('hooks/scripts/skill-telemetry-record.js', {
      session_id: session,
      cwd: workspace,
      hook_event_name: 'Stop',
    }, workspace, { HARNESS_STATE_HOME: stateHome });
    check(stop.status === 0, 'Stop closes active telemetry window without gating task', stop.stderr);

    const file = telemetry.telemetryFile(workspace, { cwd: workspace });
    const events = telemetry.readEvents(file);
    check(events.length === 4, 'skill invoke/load, tool observation, and completion are retained as four normalized events');
    check(events.every(event => !event.invalid), 'all retained JSONL events satisfy the normalized event contract');
    check(events.every(event => event.sessionId !== session && /^session-[a-f0-9]{16}$/.test(event.sessionId)), 'raw host session identity is replaced by local hash');
    const serialized = fs.readFileSync(file, 'utf8');
    check(!serialized.includes(secret), 'telemetry never stores prompt/tool argument/output secret fixture');
    check(!serialized.includes(workspace), 'telemetry never stores absolute workspace paths');
    check(!serialized.includes('command'), 'telemetry event payload has no raw command field');

    const toolEvent = events.find(event => event.event === 'tool.observed');
    check(toolEvent?.timing?.attributedToolDurationMs === 12.5, 'host-provided tool duration is attributed separately while skill is active');
    const complete = events.find(event => event.event === 'skill.complete');
    check(Number.isFinite(complete?.timing?.activeWindowMs), 'active window is recorded independently from skill load/tool time');
    check(Number.isFinite(events.find(event => event.event === 'skill.loaded')?.timing?.skillLoadDurationMs), 'skill load duration has its own metric');

    const report = buildReport(events);
    check(report.skills.length === 1 && report.skills[0].skillName === 'tdd', 'aggregation groups events by host/skill');
    check(report.skills[0].invocationCount === 1 && report.skills[0].toolEventCount === 1, 'aggregation retains invocation and attributed-tool counts');
    check(report.semantics.activeWindowMs.includes('not CPU'), 'report documents active-window semantics instead of calling it runtime');

    const pluginSkill = { ...base, session_id: session + '-plugin-skill', tool_use_id: 'plugin-skill-call', tool_input: { skill: 'harness-everything:tdd' } };
    run('hooks/scripts/skill-telemetry-record.js', { ...pluginSkill, hook_event_name: 'PreToolUse' }, workspace, { HARNESS_STATE_HOME: stateHome });
    run('hooks/scripts/skill-telemetry-record.js', { ...pluginSkill, hook_event_name: 'PostToolUse', tool_response: { exitCode: 0 } }, workspace, { HARNESS_STATE_HOME: stateHome });
    run('hooks/scripts/skill-telemetry-record.js', { ...pluginSkill, hook_event_name: 'Stop' }, workspace, { HARNESS_STATE_HOME: stateHome });
    const skillEvents = telemetry.readEvents(file).filter(event => event.sessionId === telemetry.localId('session', pluginSkill.session_id));
    check(['skill.invoke', 'skill.loaded', 'skill.complete'].every(type => skillEvents.some(event => event.event === type && event.skillName === 'tdd')),
      'plugin-prefixed skill hook records invoke, loaded and complete under the canonical skill name');
    check(telemetry.safeSkillName('harness-everything:tdd') === 'tdd' && telemetry.safeSkillName('tdd!') === null,
      'skill plugin prefix is stripped while other invalid characters remain rejected');

    const lessonId = 'lesson-0123456789abcdef01234567';
    for (const event of ['learning_opportunity', 'lesson_proposed', 'lesson_screened', 'lesson_evaluated', 'lesson_accepted', 'lesson_persisted', 'lesson_retrieved']) {
      const emitted = telemetry.emitLessonTelemetry({
        event,
        root: workspace,
        sessionId: session,
        candidateId: lessonId,
        status: 'success',
        reasonCodes: ['fixture-lifecycle'],
      });
      check(emitted.ok === true, 'lesson lifecycle telemetry accepts privacy-safe event: ' + event);
    }
    const lifecycleEvents = telemetry.readEvents(file);
    const lifecycleReport = buildReport(lifecycleEvents);
    check(lifecycleReport.skills.length === 1 && lifecycleReport.skills[0].skillName === 'tdd',
      'lesson lifecycle events do not contaminate skill execution aggregates');
    check(lifecycleReport.selfEvolve.candidateCount === 1 &&
      lifecycleReport.selfEvolve.funnel.opportunities === 1 &&
      lifecycleReport.selfEvolve.funnel.accepted === 1 &&
      lifecycleReport.selfEvolve.funnel.persisted === 1 &&
      lifecycleReport.selfEvolve.funnel.retrieved === 1,
      'report projects one correlated experience-review opportunity -> accepted -> persisted -> retrieved funnel');
    const lifecycleSerialized = fs.readFileSync(file, 'utf8');
    check(!lifecycleSerialized.includes(lessonId) && !lifecycleSerialized.includes(session),
      'lesson telemetry hashes candidate/session identities instead of retaining raw IDs');

    const forbidden = telemetry.emitTelemetry({
      event: 'skill.invoke',
      host: 'claude',
      prompt: 'must never be accepted',
    }, { file: path.join(temp, 'forbidden.jsonl') });
    check(forbidden.ok === false && /forbidden/.test(forbidden.error), 'privacy contract rejects forbidden content-bearing fields');

    const impossibleParent = path.join(temp, 'parent-is-file');
    fs.writeFileSync(impossibleParent, 'x', 'utf8');
    const storageFailure = telemetry.emitTelemetry({
      event: 'skill.invoke',
      host: 'claude',
      sessionId: 'session-test',
      invocationId: 'invocation-test',
      skillName: 'tdd',
    }, { file: path.join(impossibleParent, 'events.jsonl') });
    check(storageFailure.ok === false, 'telemetry storage failure is returned as observability failure rather than throwing');

    process.env.HARNESS_TELEMETRY = 'off';
    const beforeDisabled = fs.statSync(file).size;
    const disabled = telemetry.emitTelemetry({
      event: 'skill.invoke', host: 'claude', skillName: 'tdd',
    }, { file });
    check(disabled.ok === true && disabled.disabled === true && fs.statSync(file).size === beforeDisabled, 'telemetry can be locally disabled without task failure');
    process.env.HARNESS_TELEMETRY = 'local';

    // OpenCode: use the real V2 plugin hooks. No extra process is spawned for
    // per-tool timing; before/after timestamps live inside the plugin process.
    const d = await createV2Driver();
    try {
      const skillDir = path.join(d.workspace, '.claude', 'skills', 'tdd');
      fs.mkdirSync(skillDir, { recursive: true });
      fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '---\nname: tdd\nmetadata:\n  version: 9.9.9\n---\n', 'utf8');

      const ocFile = telemetry.telemetryFile(d.workspace, { cwd: d.workspace });
      const beforeHook = d.toolHook('execute.before');
      const afterHook = d.toolHook('execute.after');
      await beforeHook({ tool: 'skill', sessionID: 'oc-session', agent: 'main', messageID: 'oc-msg-1', id: 'oc-skill-1', input: { name: 'tdd', secret } });
      await afterHook({ tool: 'skill', sessionID: 'oc-session', agent: 'main', messageID: 'oc-msg-1', id: 'oc-skill-1', input: { name: 'tdd' }, status: 'completed', result: {} });
      await beforeHook({ tool: 'bash', sessionID: 'oc-session', agent: 'main', messageID: 'oc-msg-2', id: 'oc-tool-1', input: { command: secret } });
      await afterHook({ tool: 'bash', sessionID: 'oc-session', agent: 'main', messageID: 'oc-msg-2', id: 'oc-tool-1', input: { command: secret }, status: 'completed', result: { output: secret } });
      d.emit('session.execution.succeeded', 'oc-session');

      await d.waitFor(
        () => telemetry.readEvents(ocFile).some(event => event.host === 'opencode' && event.event === 'skill.complete'),
        { label: 'OpenCode skill.complete telemetry event' }
      );

      const allEvents = telemetry.readEvents(ocFile);
      const ocEvents = allEvents.filter(event => event.host === 'opencode');
      check(ocEvents.some(event => event.event === 'skill.invoke') && ocEvents.some(event => event.event === 'skill.complete'), 'real OpenCode plugin emits skill invocation and turn-boundary completion events');
      check(ocEvents.some(event => event.event === 'tool.observed' && Number.isFinite(event.timing.attributedToolDurationMs)), 'OpenCode adapter measures in-process tool duration while skill is active');
      check(ocEvents.some(event => event.skillVersion === '9.9.9'), 'OpenCode adapter records locally resolved skill version without storing skill-file path');
      check(!fs.readFileSync(ocFile, 'utf8').includes(secret), 'OpenCode telemetry also excludes raw tool arguments');
    } finally {
      await d.teardown();
    }

    const benchmark = runBenchmark(120);
    check(Number.isFinite(benchmark.p50Ms) && Number.isFinite(benchmark.p95Ms) && benchmark.count === 120, 'instrumentation benchmark measures local append overhead');
    console.log(`  INFO telemetry local sink overhead: p50=${benchmark.p50Ms.toFixed(3)}ms p95=${benchmark.p95Ms.toFixed(3)}ms max=${benchmark.maxMs.toFixed(3)}ms`);

    const sourceHooks = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks/hooks.json'), 'utf8'));
    const pluginHooks = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins/harness-everything/hooks/hooks.json'), 'utf8'));
    check(sourceHooks.hooks.PreToolUse.some(group => group.matcher === 'Skill' && group.id === 'harness:pre:skill-telemetry'), 'Claude manifest wires narrow Skill pre telemetry hook');
    check(sourceHooks.hooks.Stop.some(group => group.id === 'harness:stop:skill-telemetry'), 'Claude manifest closes active windows at Stop');
    check(pluginHooks.hooks.PreToolUse.some(group => group.matcher === 'Skill' && group.hooks.some(h => /skill-telemetry-record/.test(h.command))), 'OpenAI package contains mechanism-level Skill telemetry adapter');
    check(!pluginHooks.hooks.PostToolUseFailure, 'Codex package does not invent unsupported PostToolUseFailure telemetry');

    const schema = JSON.parse(fs.readFileSync(path.join(ROOT, 'telemetry/schemas/event.schema.json'), 'utf8'));
    check(schema.properties?.timing?.properties?.activeWindowMs &&
      schema.properties?.event?.enum?.includes('tool.observed') &&
      schema.properties?.event?.enum?.includes('learning_opportunity') &&
      schema.properties?.event?.enum?.includes('lesson_retrieved'),
      'versioned telemetry schema preserves timing plus experience-review lifecycle vocabulary');

  } finally {
    if (priorHome === undefined) delete process.env.HARNESS_STATE_HOME;
    else process.env.HARNESS_STATE_HOME = priorHome;
    if (priorTelemetry === undefined) delete process.env.HARNESS_TELEMETRY;
    else process.env.HARNESS_TELEMETRY = priorTelemetry;
    fs.rmSync(temp, { recursive: true, force: true });
  }

  console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: #83 cross-agent telemetry (${failed} failure${failed === 1 ? '' : 's'})`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});

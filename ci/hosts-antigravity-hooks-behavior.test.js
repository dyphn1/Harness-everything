'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SCRIPTS_DIR = path.join(ROOT, 'hooks', 'scripts');
const HOOKS_JSON = path.join(ROOT, 'plugins', 'harness-everything', 'hooks.json');

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-agy-hooks-test-'));
const tempStateHome = path.join(tempRoot, 'state-home');
fs.mkdirSync(tempStateHome, { recursive: true });

const originalStateHome = process.env.HARNESS_STATE_HOME;
process.env.HARNESS_STATE_HOME = tempStateHome;

const { getSessionDir, getWorkspaceRoot } = require(path.join(SCRIPTS_DIR, 'lib', 'harness-state'));
const { resolveKernelRouter } = require(path.join(SCRIPTS_DIR, 'lib', 'antigravity-adapter-core'));

function makeCoreFixture(layout, name, withRouter = true) {
  const root = layout === 'flat'
    ? path.join(tempRoot, 'plugins', 'harness-everything')
    : path.join(tempRoot, name);
  const skillDir = layout === 'flat'
    ? path.join(root, 'skills', 'harness-everything')
    : path.join(root, 'skills', 'workflow', 'harness-everything');
  fs.mkdirSync(skillDir, { recursive: true });
  const markerDir = path.join(root, layout === 'flat' ? '.codex-plugin' : '.claude-plugin');
  fs.mkdirSync(markerDir, { recursive: true });
  fs.writeFileSync(path.join(markerDir, 'plugin.json'), '{}');
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '---\nname: harness-everything\n---\nCore fixture.\n');
  const canonicalRoot = fs.realpathSync.native(root);
  const canonicalSkillDir = path.join(canonicalRoot, path.relative(root, skillDir));
  const router = path.join(canonicalSkillDir, 'scripts', 'prompt-route.js');
  if (withRouter) {
    fs.mkdirSync(path.dirname(router), { recursive: true });
    fs.writeFileSync(router, 'process.stdout.write("fixture router");\n');
  }
  return { root, router };
}

function runHook(scriptName, inputPayload, env = {}) {
  const scriptPath = path.join(SCRIPTS_DIR, scriptName);
  assert.ok(fs.existsSync(scriptPath), `Hook script ${scriptName} must exist`);

  const childEnv = { ...process.env, HARNESS_STATE_HOME: tempStateHome };
  delete childEnv.HARNESS_REQUIRE_VERIFICATION;
  Object.assign(childEnv, env);

  const run = spawnSync(process.execPath, [scriptPath], {
    input: JSON.stringify(inputPayload),
    encoding: 'utf8',
    env: childEnv,
    timeout: 20000
  });

  assert.strictEqual(run.status, 0, `Script ${scriptName} exited non-zero: ${run.stderr}`);
  let parsed;
  try {
    parsed = JSON.parse(run.stdout.trim());
  } catch (err) {
    assert.fail(`Script ${scriptName} stdout is not valid JSON: "${run.stdout}"`);
  }
  return parsed;
}

try {
  // Core lookup follows the selected artifact's registered topic/flat path.
  {
    const source = makeCoreFixture('source', 'source-core');
    const flat = makeCoreFixture('flat', 'flat-core');
    const previousClaudeRoot = process.env.CLAUDE_PLUGIN_ROOT;
    const previousPluginRoot = process.env.PLUGIN_ROOT;
    process.env.CLAUDE_PLUGIN_ROOT = source.root;
    delete process.env.PLUGIN_ROOT;
    assert.strictEqual(resolveKernelRouter(), source.router, 'AGY resolves Core from the selected topic-source artifact');
    delete process.env.CLAUDE_PLUGIN_ROOT;
    process.env.PLUGIN_ROOT = flat.root;
    assert.strictEqual(resolveKernelRouter(), flat.router, 'AGY resolves Core from the selected flat artifact');
    if (previousClaudeRoot === undefined) delete process.env.CLAUDE_PLUGIN_ROOT;
    else process.env.CLAUDE_PLUGIN_ROOT = previousClaudeRoot;
    if (previousPluginRoot === undefined) delete process.env.PLUGIN_ROOT;
    else process.env.PLUGIN_ROOT = previousPluginRoot;

    const missing = makeCoreFixture('source', 'missing-core', false);
    const noRouter = runHook('antigravity-prompt-route.js', {
      conversationId: 'missing-core-router',
      initialNumSteps: 1,
      lastUserInput: 'Please route this request',
      cwd: tempRoot
    }, { CLAUDE_PLUGIN_ROOT: missing.root, PLUGIN_ROOT: flat.root });
    assert.deepStrictEqual(noRouter, { injectSteps: [] }, 'A missing selected router preserves AGY no-op output instead of borrowing the flat neighbor');
  }

  // 1. Verify plugins/harness-everything/hooks.json structure & matcher regexes
  assert.ok(fs.existsSync(HOOKS_JSON), 'plugins/harness-everything/hooks.json must exist at plugin root');
  const hooksConfig = JSON.parse(fs.readFileSync(HOOKS_JSON, 'utf8'));
  assert.ok(hooksConfig['harness-everything'], 'Top-level hook name must be harness-everything');

  const agyHooks = hooksConfig['harness-everything'];
  assert.ok(Array.isArray(agyHooks.SessionStart), 'SessionStart hook must be defined');
  assert.ok(Array.isArray(agyHooks.PreInvocation), 'PreInvocation hook must be defined');
  assert.ok(Array.isArray(agyHooks.PreToolUse), 'PreToolUse hook must be defined');
  assert.ok(Array.isArray(agyHooks.PostToolUse), 'PostToolUse hook must be defined');
  assert.ok(Array.isArray(agyHooks.Stop), 'Stop hook must be defined');

  const expectedTools = [
    'run_command',
    'write_file',
    'edit_file',
    'write_to_file',
    'replace_file_content',
    'multi_replace_file_content'
  ];
  const expectedMatcher = expectedTools.join('|');
  for (const eventName of ['PreToolUse', 'PostToolUse']) {
    const matcher = agyHooks[eventName][0].matcher;
    assert.strictEqual(
      matcher,
      expectedMatcher,
      `${eventName} matcher must cover all documented AGY command and file-modification tools`
    );
    const regex = new RegExp(`^(?:${matcher})$`);
    for (const toolName of expectedTools) {
      assert.ok(regex.test(toolName), `${eventName} matcher regex must match ${toolName}`);
    }
    for (const nonMatched of ['view_file', 'grep_search', 'read_file']) {
      assert.ok(!regex.test(nonMatched), `${eventName} matcher regex must not match read-only tool ${nonMatched}`);
    }
  }

  // 2. SessionStart Hook: bootstrap message + workspace binding on workspacePaths-only payload
  {
    const sessionWs = path.join(tempRoot, 'session-start-ws');
    fs.mkdirSync(sessionWs, { recursive: true });
    const convId = 'test-session-start-001';
    const start = runHook('antigravity-session-start.js', {
      conversationId: convId,
      workspacePaths: [sessionWs]
    });
    assert.ok(Array.isArray(start.injectSteps), 'SessionStart must emit injectSteps');
    assert.ok(
      start.injectSteps.some(s => s.systemMessage && s.systemMessage.systemMessage.includes('Harness is active')),
      'Must include Harness bootstrap message'
    );
    const boundRoot = getWorkspaceRoot({ session_id: convId });
    assert.strictEqual(
      fs.realpathSync(boundRoot),
      fs.realpathSync(sessionWs),
      'SessionStart must bind workspace identity from workspacePaths'
    );
  }

  // 3. PreInvocation Hook: router context, workflow persistence, and per-turn deduplication
  {
    const preWs = path.join(tempRoot, 'pre-inv-ws');
    fs.mkdirSync(preWs, { recursive: true });

    // 3a. 0-based host (AGY 2.34.0 protojson omits invocationNum=0 on first call)
    const convZeroBased = 'test-conv-dedup-0based-' + Date.now();
    const turn1Call0 = runHook('antigravity-prompt-route.js', {
      hookEventName: 'PreInvocation',
      conversationId: convZeroBased,
      initialNumSteps: 1,
      lastUserInput: 'Please implement new auth feature and write tests',
      workspacePaths: [preWs]
    });
    assert.ok(Array.isArray(turn1Call0.injectSteps) && turn1Call0.injectSteps.length === 1, 'First call of turn 1 must inject routing');

    const sessionDir = getSessionDir(preWs, convZeroBased);
    const workflowFile = path.join(sessionDir, 'workflow-run.json');
    assert.ok(fs.existsSync(workflowFile), 'Workflow must be persisted in session dir for conversationId');
    const workflow = JSON.parse(fs.readFileSync(workflowFile, 'utf8'));
    assert.strictEqual(workflow.sessionId, convZeroBased, 'Persisted workflow must match conversationId');

    // Second model call within the same turn -> must skip injection
    const turn1Call1 = runHook('antigravity-prompt-route.js', {
      hookEventName: 'PreInvocation',
      conversationId: convZeroBased,
      initialNumSteps: 1,
      invocationNum: 1,
      lastUserInput: 'Please implement new auth feature and write tests',
      workspacePaths: [preWs]
    });
    assert.deepStrictEqual(turn1Call1.injectSteps, [], 'Second call in same turn must not double-inject');

    // Third model call within the same turn -> must skip injection
    const turn1Call2 = runHook('antigravity-prompt-route.js', {
      hookEventName: 'PreInvocation',
      conversationId: convZeroBased,
      initialNumSteps: 1,
      invocationNum: 2,
      lastUserInput: 'Please implement new auth feature and write tests',
      workspacePaths: [preWs]
    });
    assert.deepStrictEqual(turn1Call2.injectSteps, [], 'Third call in same turn must not double-inject');

    // New user turn (initialNumSteps advanced) -> must inject fresh routing
    const turn2Call0 = runHook('antigravity-prompt-route.js', {
      hookEventName: 'PreInvocation',
      conversationId: convZeroBased,
      initialNumSteps: 9,
      lastUserInput: 'Now review the security edge cases',
      workspacePaths: [preWs]
    });
    assert.strictEqual(turn2Call0.injectSteps.length, 1, 'New user turn must inject fresh routing');

    // New user turn with identical prompt text but higher initialNumSteps -> must inject fresh routing
    const turn3Call0 = runHook('antigravity-prompt-route.js', {
      hookEventName: 'PreInvocation',
      conversationId: convZeroBased,
      initialNumSteps: 15,
      lastUserInput: 'Now review the security edge cases',
      workspacePaths: [preWs]
    });
    assert.strictEqual(turn3Call0.injectSteps.length, 1, 'Repeated prompt on a new turn (new initialNumSteps) must inject fresh routing');

    // 3b. 1-based invocationNum host -> injects on call 1, skips call 2, injects on new turn call 1
    const convOneBased = 'test-conv-dedup-1based-' + Date.now();
    const oneBasedCall1 = runHook('antigravity-prompt-route.js', {
      hookEventName: 'PreInvocation',
      conversationId: convOneBased,
      initialNumSteps: 1,
      invocationNum: 1,
      lastUserInput: 'Add pagination to list API',
      workspacePaths: [preWs]
    });
    assert.strictEqual(oneBasedCall1.injectSteps.length, 1, '1-based host first call must inject');

    const oneBasedCall2 = runHook('antigravity-prompt-route.js', {
      hookEventName: 'PreInvocation',
      conversationId: convOneBased,
      initialNumSteps: 1,
      invocationNum: 2,
      lastUserInput: 'Add pagination to list API',
      workspacePaths: [preWs]
    });
    assert.deepStrictEqual(oneBasedCall2.injectSteps, [], '1-based host second call in same turn must skip');

    const oneBasedTurn2 = runHook('antigravity-prompt-route.js', {
      hookEventName: 'PreInvocation',
      conversationId: convOneBased,
      initialNumSteps: 7,
      invocationNum: 1,
      lastUserInput: 'Add tests for pagination',
      workspacePaths: [preWs]
    });
    assert.strictEqual(oneBasedTurn2.injectSteps.length, 1, '1-based host new turn first call must inject');

    // 3c. Stateless invocationNum > 0 guard without initialNumSteps
    const statelessMidTurn = runHook('antigravity-prompt-route.js', {
      hookEventName: 'PreInvocation',
      conversationId: 'test-conv-stateless-' + Date.now(),
      invocationNum: 1,
      lastUserInput: 'Fix failing test',
      workspacePaths: [preWs]
    });
    assert.deepStrictEqual(statelessMidTurn.injectSteps, [], 'Mid-turn invocationNum > 0 without initialNumSteps must skip');

    // 3d. Without initialNumSteps: single-call turn followed by explicit invocationNum: 0 with identical prompt must inject fresh
    const convExplicitZero = 'test-conv-explicit-zero-' + Date.now();
    const zeroTurn1 = runHook('antigravity-prompt-route.js', {
      hookEventName: 'PreInvocation',
      conversationId: convExplicitZero,
      invocationNum: 0,
      lastUserInput: 'continue',
      workspacePaths: [preWs]
    });
    assert.strictEqual(zeroTurn1.injectSteps.length, 1, 'First turn with explicit invocationNum: 0 must inject');

    const zeroTurn2 = runHook('antigravity-prompt-route.js', {
      hookEventName: 'PreInvocation',
      conversationId: convExplicitZero,
      invocationNum: 0,
      lastUserInput: 'continue',
      workspacePaths: [preWs]
    });
    assert.strictEqual(zeroTurn2.injectSteps.length, 1, 'New turn with explicit invocationNum: 0 and identical prompt must inject fresh');
  }

  // 4. PreToolUse Hook (Canonical Action Gate, Cwd parity, Filesystem Boundary, Artifacts, Symlinks)
  {
    const wsA = path.join(tempRoot, 'ws-a');
    const wsB = path.join(tempRoot, 'ws-b');
    const artifactDir = path.join(tempRoot, 'brain', 'conv-123');
    const outsideDir = path.join(tempRoot, 'outside-dir');
    fs.mkdirSync(wsA, { recursive: true });
    fs.mkdirSync(wsB, { recursive: true });
    fs.mkdirSync(artifactDir, { recursive: true });
    fs.mkdirSync(outsideDir, { recursive: true });

    // Happy path command
    const allowCmd = runHook('antigravity-tool-guard.js', {
      toolCall: { id: 'toolu_safe_1', name: 'run_command', args: { CommandLine: 'npm test', Cwd: wsA } },
      workspacePaths: [wsA]
    });
    assert.strictEqual(allowCmd.decision, 'allow', 'npm test should be allowed');

    // Canonical Action Gate: Destructive rm -rf outside scratch
    const denyRm = runHook('antigravity-tool-guard.js', {
      toolCall: { id: 'toolu_rm_1', name: 'run_command', args: { CommandLine: 'rm -rf /' } },
      cwd: wsA
    });
    assert.strictEqual(denyRm.decision, 'deny', 'rm -rf / must be denied');
    assert.ok(denyRm.reason.includes('destructive') || denyRm.reason.includes('actionGate:recursive-delete'), 'Must provide actionable reason');

    // Canonical Action Gate: Unclear delete is denied with the unclear-delete message on coordinator, worker, and always-ask
    const expectedUnclearMsg = '[Harness actionGate:recursive-delete] The gate cannot tell what this deletes: $X. Nothing was run. Run the delete as a command of its own, with the full path and without variables or wildcards.';
    for (const extra of [
      { label: 'coordinator', payload: { conversationId: 'conv-unclear', rootConversationId: 'conv-unclear' }, env: {} },
      { label: 'worker', payload: { conversationId: 'conv-unclear-sub', rootConversationId: 'conv-unclear' }, env: {} },
      { label: 'always-ask', payload: { conversationId: 'conv-unclear-ask', rootConversationId: 'conv-unclear-ask' }, env: { HARNESS_ACTION_GATE_POLICY: 'always-ask' } }
    ]) {
      const denyUnclear = runHook('antigravity-tool-guard.js', {
        toolCall: { id: `toolu_unclear_${extra.label}`, name: 'run_command', args: { CommandLine: 'rm -rf "$X"', Cwd: wsA } },
        workspacePaths: [wsA],
        ...extra.payload
      }, extra.env);
      assert.strictEqual(denyUnclear.decision, 'deny', `unclear delete must be denied for ${extra.label}`);
      assert.strictEqual(denyUnclear.reason, expectedUnclearMsg, `unclear delete message for ${extra.label}`);
    }
    const agyGateDirect = spawnSync(process.execPath, [path.join(SCRIPTS_DIR, 'action-gate.js')], {
      input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'toolu_agy_cli_unclear', tool_input: { command: 'rm -rf "$X"' }, cwd: wsA }),
      encoding: 'utf8',
      env: { ...process.env, HARNESS_STATE_HOME: tempStateHome, HARNESS_ACTION_GATE_HOST: 'antigravity', HARNESS_ACTION_GATE_POLICY: '' }
    });
    assert.strictEqual(agyGateDirect.status, 2, 'antigravity host must exit 2 on unclear delete');
    assert.ok(agyGateDirect.stderr.includes(expectedUnclearMsg), agyGateDirect.stderr);

    // Canonical Action Gate: args.Cwd parity for outside-scratch relative delete
    const scratchSubdir = path.join(tempRoot, 'scratch-run');
    fs.mkdirSync(scratchSubdir, { recursive: true });
    const allowScratchRm = runHook('antigravity-tool-guard.js', {
      conversationId: 'conv-cwd-parity',
      toolCall: { id: 'toolu_scratch_rm', name: 'run_command', args: { CommandLine: 'rm -rf build-cache', Cwd: scratchSubdir } },
      cwd: ROOT
    });
    assert.strictEqual(allowScratchRm.decision, 'allow', 'rm -rf relative inside args.Cwd scratch dir must be allowed');

    const denyNonScratchRm = runHook('antigravity-tool-guard.js', {
      conversationId: 'conv-cwd-parity',
      toolCall: { id: 'toolu_repo_rm', name: 'run_command', args: { CommandLine: 'rm -rf .git', Cwd: ROOT } },
      cwd: scratchSubdir
    });
    assert.strictEqual(denyNonScratchRm.decision, 'deny', 'rm -rf relative inside args.Cwd repo root must be denied even if top-level cwd is tmp');
    assert.ok(denyNonScratchRm.reason.includes('actionGate:recursive-delete'), 'Must report recursive-delete rule');

    // Audit record should be keyed by toolCall.id
    const paritySessionDir = getSessionDir(ROOT, 'conv-cwd-parity');
    assert.ok(
      fs.existsSync(path.join(paritySessionDir, 'action-gate', 'toolu_repo_rm.json')),
      'Action Gate audit record must use forwarded toolCall.id'
    );

    // Canonical Action Gate: Force-push variants
    for (const pushCmd of [
      'git push --force origin main',
      'git push -f origin main',
      'git -C . push -f origin main'
    ]) {
      const push = {
        toolCall: { name: 'run_command', args: { CommandLine: pushCmd, Cwd: wsA } },
        workspacePaths: [wsA], conversationId: 'conv-push', rootConversationId: 'conv-push'
      };
      assert.strictEqual(runHook('antigravity-tool-guard.js', push).decision, 'allow', `${pushCmd} can be repaired, so it is only recorded`);
      const denyPush = runHook('antigravity-tool-guard.js', { ...push, rootConversationId: 'conv-root' });
      assert.strictEqual(denyPush.decision, 'deny', `${pushCmd} must be denied for a subagent`);
      assert.ok(denyPush.reason.includes('Force-pushing') || denyPush.reason.includes('actionGate:git-force-push'), 'Action gate reason required');
    }

    // Canonical Action Gate: git reset --hard
    const denyReset = runHook('antigravity-tool-guard.js', {
      toolCall: { name: 'run_command', args: { CommandLine: 'git reset --hard HEAD~1' } },
      cwd: wsA
    });
    assert.strictEqual(denyReset.decision, 'deny', 'git reset --hard must be denied');
    assert.ok(denyReset.reason.includes('reset') || denyReset.reason.includes('actionGate:git-reset-hard'), 'Action gate reason required');

    // Canonical Action Gate: terraform destroy
    const denyDestroy = runHook('antigravity-tool-guard.js', {
      toolCall: { name: 'run_command', args: { CommandLine: 'terraform destroy' } },
      cwd: wsA
    });
    assert.strictEqual(denyDestroy.decision, 'deny', 'terraform destroy must be denied');

    // Fallback payload shape: tool_name + tool_input
    const denyFallbackCmd = runHook('antigravity-tool-guard.js', {
      tool_name: 'run_command',
      tool_input: { command: 'git reset --hard' },
      cwd: wsA
    });
    assert.strictEqual(denyFallbackCmd.decision, 'deny', 'tool_name/tool_input fallback must enforce Action Gate');

    // Filesystem boundary checks across all documented AGY file mutation tools
    const fileTools = [
      { name: 'write_file', argKey: 'Path' },
      { name: 'edit_file', argKey: 'path' },
      { name: 'write_to_file', argKey: 'TargetFile' },
      { name: 'replace_file_content', argKey: 'TargetFile' },
      { name: 'multi_replace_file_content', argKey: 'TargetFile' }
    ];

    for (const { name, argKey } of fileTools) {
      // Missing/empty target file path -> must deny (no silent allow)
      const denyMissing = runHook('antigravity-tool-guard.js', {
        toolCall: { name, args: { Content: 'bad' } },
        workspacePaths: [wsA],
        artifactDirectoryPath: artifactDir
      });
      assert.strictEqual(denyMissing.decision, 'deny', `${name} with missing path must be denied`);
      assert.ok(denyMissing.reason.includes('missing target file path'), 'Missing path reason required');

      const denyEmpty = runHook('antigravity-tool-guard.js', {
        toolCall: { name, args: { [argKey]: '   ' } },
        workspacePaths: [wsA],
        artifactDirectoryPath: artifactDir
      });
      assert.strictEqual(denyEmpty.decision, 'deny', `${name} with empty path must be denied`);

      // Outside all allowed roots -> must deny
      for (const badPath of ['/etc/shadow', path.join(outsideDir, 'outside.txt')]) {
        const denyOob = runHook('antigravity-tool-guard.js', {
          toolCall: { name, args: { [argKey]: badPath, Content: 'bad' } },
          workspacePaths: [wsA, wsB],
          artifactDirectoryPath: artifactDir
        });
        assert.strictEqual(denyOob.decision, 'deny', `${name} to ${badPath} must be denied`);
        assert.ok(denyOob.reason.includes('outside workspace root'), 'Boundary violation reason required');
      }

      // Inside primary workspacePaths[0] -> must allow
      const allowWsA = runHook('antigravity-tool-guard.js', {
        toolCall: { name, args: { [argKey]: path.join(wsA, 'src', 'file.js'), Content: '{}' } },
        workspacePaths: [wsA, wsB],
        artifactDirectoryPath: artifactDir
      });
      assert.strictEqual(allowWsA.decision, 'allow', `${name} inside workspacePaths[0] must be allowed`);

      // Inside secondary multi-root workspacePaths[1] -> must allow
      const allowWsB = runHook('antigravity-tool-guard.js', {
        toolCall: { name, args: { [argKey]: path.join(wsB, 'nested', 'new.js'), Content: '{}' } },
        workspacePaths: [wsA, wsB],
        artifactDirectoryPath: artifactDir
      });
      assert.strictEqual(allowWsB.decision, 'allow', `${name} inside workspacePaths[1] must be allowed`);

      // Inside artifactDirectoryPath (outside workspace) -> must allow
      const allowArtifact = runHook('antigravity-tool-guard.js', {
        toolCall: { name, args: { [argKey]: path.join(artifactDir, 'implementation_plan.md'), Content: '# Plan' } },
        workspacePaths: [wsA],
        artifactDirectoryPath: artifactDir
      });
      assert.strictEqual(allowArtifact.decision, 'allow', `${name} inside artifactDirectoryPath must be allowed`);
    }

    // Fallback payload shape for write tool
    const denyFallbackWrite = runHook('antigravity-tool-guard.js', {
      tool_name: 'write_file',
      tool_input: { Path: '/etc/shadow' },
      cwd: wsA
    });
    assert.strictEqual(denyFallbackWrite.decision, 'deny', 'tool_name/tool_input fallback must enforce write boundary');

    // Symlinked workspace & symlink escape checks (including dangling file/dir symlinks and symlink loops)
    const symlinkWs = path.join(tempRoot, 'ws-a-link');
    const escapeLink = path.join(wsA, 'escape-link');
    const danglingFileLink = path.join(wsA, 'dangling-file.txt');
    const danglingDirLink = path.join(wsA, 'dangling-dir');
    const loopA = path.join(wsA, 'loop-a');
    const loopB = path.join(wsA, 'loop-b');
    let symlinksSupported = true;
    try {
      fs.symlinkSync(wsA, symlinkWs, 'dir');
      fs.symlinkSync(outsideDir, escapeLink, 'dir');
      fs.symlinkSync(path.join(outsideDir, 'nonexistent-secret.txt'), danglingFileLink);
      fs.symlinkSync(path.join(outsideDir, 'nonexistent-dir'), danglingDirLink, 'dir');
      fs.symlinkSync(loopB, loopA);
      fs.symlinkSync(loopA, loopB);
    } catch (_) {
      symlinksSupported = false;
    }
    if (symlinksSupported) {
      const allowSymlinkNewFile = runHook('antigravity-tool-guard.js', {
        toolCall: { name: 'write_file', args: { Path: path.join(symlinkWs, 'new-subdir', 'hello.js') } },
        cwd: fs.realpathSync(wsA)
      });
      assert.strictEqual(allowSymlinkNewFile.decision, 'allow', 'Write via symlinked alias of workspace root must be allowed');

      const denySymlinkEscape = runHook('antigravity-tool-guard.js', {
        toolCall: { name: 'write_file', args: { Path: path.join(escapeLink, 'pwn.txt') } },
        cwd: wsA
      });
      assert.strictEqual(denySymlinkEscape.decision, 'deny', 'Write through symlink escaping outside workspace must be denied');

      const denyDanglingFile = runHook('antigravity-tool-guard.js', {
        toolCall: { name: 'write_file', args: { Path: danglingFileLink } },
        cwd: wsA
      });
      assert.strictEqual(denyDanglingFile.decision, 'deny', 'Write through dangling file symlink pointing outside workspace must be denied');

      const denyDanglingDir = runHook('antigravity-tool-guard.js', {
        toolCall: { name: 'write_file', args: { Path: path.join(danglingDirLink, 'pwn.txt') } },
        cwd: wsA
      });
      assert.strictEqual(denyDanglingDir.decision, 'deny', 'Write through dangling directory symlink pointing outside workspace must be denied');

      const denySymlinkLoop = runHook('antigravity-tool-guard.js', {
        toolCall: { name: 'write_file', args: { Path: loopA } },
        cwd: wsA
      });
      assert.strictEqual(denySymlinkLoop.decision, 'deny', 'Write to cyclic symlink loop must fail closed (deny)');
    }
  }

  // 5. End-to-end PostToolUse -> Stop with workspacePaths-only (NO cwd) & session isolation
  {
    const e2eWs = path.join(tempRoot, 'e2e-workspace');
    fs.mkdirSync(e2eWs, { recursive: true });
    const convA = 'test-conv-e2e-a-' + Date.now();
    const convB = 'test-conv-e2e-b-' + Date.now();

    // Step 1: PostToolUse records a write_to_file inside workspacePaths[0] (NO cwd field!)
    const editRes = runHook('antigravity-tool-record.js', {
      conversationId: convA,
      workspacePaths: [e2eWs],
      toolCall: { name: 'write_to_file', args: { TargetFile: path.join(e2eWs, 'feature.js') } },
      stepIdx: 2
    });
    assert.deepStrictEqual(editRes, {}, 'PostToolUse must output empty object');

    // Step 2: Stop on unverified edit with workspacePaths-only (NO cwd!) -> MUST continue across normal reasons
    for (const [idx, normalCase] of [
      { terminationReason: 'NO_TOOL_CALL', fullyIdle: true, executionNum: 0 },
      { terminationReason: 'TERMINAL_STEP_TYPE' },
      { terminationReason: 'INJECTED_RESPONSE' },
      { terminationReason: 'model_stop', fullyIdle: false, executionNum: 1 },
      { terminationReason: 'MODEL_STOP', fullyIdle: true, executionNum: 2 },
      { terminationReason: '' },
      {},
      { terminationReason: 'normal_completion' }
    ].entries()) {
      const caseConv = `${convA}-normal-${idx}`;
      runHook('antigravity-tool-record.js', {
        conversationId: caseConv,
        workspacePaths: [e2eWs],
        toolCall: { name: 'write_to_file', args: { TargetFile: path.join(e2eWs, 'feature.js') } },
        stepIdx: 2
      });
      const stopUnverified = runHook('antigravity-stop-gate.js', {
        conversationId: caseConv,
        workspacePaths: [e2eWs],
        continuationActive: false,
        ...normalCase
      });
      assert.strictEqual(
        stopUnverified.decision,
        'continue',
        `Stop must continue when unverified edits exist (${JSON.stringify(normalCase)})`
      );
      assert.ok(stopUnverified.reason.includes('Verify-Before-Claim'), 'Reason must mention Verify-Before-Claim');
    }

    // Session isolation: convB on the same workspace has no edits -> Stop allows ({"decision": "allow"})
    const stopConvB = runHook('antigravity-stop-gate.js', {
      conversationId: convB,
      workspacePaths: [e2eWs],
      continuationActive: false,
      fullyIdle: true,
      executionNum: 0,
      terminationReason: 'NO_TOOL_CALL'
    });
    assert.deepStrictEqual(stopConvB, { decision: 'allow' }, 'Independent conversationId must not inherit convA unverified state');

    // Step 3: Explicit abnormal terminationReason values allow stop even with unverified edits (case-insensitive / trimmed)
    for (const reason of [
      'USER_CANCELED',
      'CANCELED',
      'CANCELLED',
      'ERROR',
      'MAX_INVOCATIONS',
      'MAX_FORCED_INVOCATIONS',
      'MAX_STEPS_EXCEEDED',
      'MAX_TOKEN_BUDGET_EXCEEDED',
      'TERMINAL_CUSTOM_HOOK',
      'INTERRUPTED',
      'ABORTED',
      ' error ',
      'max_steps_exceeded'
    ]) {
      const stopTerminated = runHook('antigravity-stop-gate.js', {
        conversationId: convA,
        workspacePaths: [e2eWs],
        continuationActive: false,
        terminationReason: reason
      });
      assert.deepStrictEqual(stopTerminated, { decision: 'allow' }, `Stop must allow stop on abnormal terminationReason=${reason}`);
    }

    // Step 4: Compatibility recursion guards (continuationActive / stop_hook_active) allow stop to prevent loops
    assert.deepStrictEqual(
      runHook('antigravity-stop-gate.js', { conversationId: convA, workspacePaths: [e2eWs], continuationActive: true }),
      { decision: 'allow' },
      'Must allow stop when continuationActive is true'
    );
    assert.deepStrictEqual(
      runHook('antigravity-stop-gate.js', { conversationId: convA, workspacePaths: [e2eWs], stop_hook_active: true }),
      { decision: 'allow' },
      'Must allow stop when stop_hook_active is true'
    );

    const snakeGuardConv = `${convA}-snake-guard`;
    runHook('antigravity-tool-record.js', {
      conversationId: snakeGuardConv,
      workspacePaths: [e2eWs],
      toolCall: { name: 'write_to_file', args: { TargetFile: path.join(e2eWs, 'snake-guard.js') } },
      stepIdx: 2
    });
    assert.deepStrictEqual(
      runHook('antigravity-stop-gate.js', {
        conversationId: snakeGuardConv,
        workspacePaths: [e2eWs],
        continuationActive: false,
        continuation_active: true,
        terminationReason: 'NO_TOOL_CALL'
      }),
      { decision: 'allow' },
      'A true snake-case continuation_active guard must allow stop even when camel-case is false'
    );

    for (const [idx, guard] of [false, 'true'].entries()) {
      const guardConv = `${convA}-invalid-snake-guard-${idx}`;
      runHook('antigravity-tool-record.js', {
        conversationId: guardConv,
        workspacePaths: [e2eWs],
        toolCall: { name: 'write_to_file', args: { TargetFile: path.join(e2eWs, `invalid-snake-${idx}.js`) } },
        stepIdx: 2
      });
      assert.strictEqual(
        runHook('antigravity-stop-gate.js', {
          conversationId: guardConv,
          workspacePaths: [e2eWs],
          continuation_active: guard,
          terminationReason: 'NO_TOOL_CALL'
        }).decision,
        'continue',
        `A false or non-boolean continuation_active value must still evaluate pending state (${JSON.stringify(guard)})`
      );
    }

    const forcedLimitConv = `${convA}-forced-limit`;
    runHook('antigravity-tool-record.js', {
      conversationId: forcedLimitConv,
      workspacePaths: [e2eWs],
      toolCall: { name: 'write_to_file', args: { TargetFile: path.join(e2eWs, 'forced-limit.js') } },
      stepIdx: 2
    });
    assert.deepStrictEqual(
      runHook('antigravity-stop-gate.js', {
        conversationId: forcedLimitConv,
        workspacePaths: [e2eWs],
        terminationReason: 'MAX_FORCED_INVOCATIONS'
      }),
      { decision: 'allow' },
      'MAX_FORCED_INVOCATIONS must allow stop with pending verification'
    );
    const forcedLimitHandoff = JSON.parse(fs.readFileSync(
      path.join(getSessionDir(e2eWs, forcedLimitConv), 'handoff-state.json'),
      'utf8'
    ));
    assert.ok(!forcedLimitHandoff.lastVerifyAt, 'An early allow must preserve pending handoff state');

    // Step 5: P1-B Unknown outcome (missing error and exitCode) after unverified edit grants NO verification credit
    const unknownVerifyRes = runHook('antigravity-tool-record.js', {
      conversationId: convA,
      workspacePaths: [e2eWs],
      toolCall: { name: 'run_command', args: { CommandLine: 'npm test', Cwd: e2eWs } },
      error: '',
      stepIdx: 3
    });
    assert.deepStrictEqual(unknownVerifyRes, {}, 'PostToolUse must output empty object on unknown shell outcome');

    const handoffFile = path.join(getSessionDir(e2eWs, convA), 'handoff-state.json');
    assert.ok(fs.existsSync(handoffFile), 'handoff-state.json must be written in e2eWs session dir');
    const unknownHandoff = JSON.parse(fs.readFileSync(handoffFile, 'utf8'));
    assert.ok(unknownHandoff.lastEditAt > 0, 'lastEditAt must remain recorded');
    assert.ok(!unknownHandoff.lastVerifyAt, 'Unknown shell outcome (missing exitCode/error) must NOT grant lastVerifyAt');

    const stopAfterUnknownVerify = runHook('antigravity-stop-gate.js', {
      conversationId: convA,
      workspacePaths: [e2eWs],
      continuationActive: false,
      fullyIdle: true,
      executionNum: 0,
      terminationReason: 'NO_TOOL_CALL'
    });
    assert.strictEqual(stopAfterUnknownVerify.decision, 'continue', 'Stop attempt 1 must continue after unverified edit + unknown shell outcome');

    const stopAfterUnknownVerifyRetry = runHook('antigravity-stop-gate.js', {
      conversationId: convA,
      workspacePaths: [e2eWs],
      continuationActive: false,
      fullyIdle: true,
      executionNum: 1,
      terminationReason: 'NO_TOOL_CALL'
    });
    assert.deepStrictEqual(stopAfterUnknownVerifyRetry, { decision: 'allow' }, 'Stop attempt 2 on same unverified edit must allow (bounded retry, no infinite loop)');
    const handoffAfterBoundedStop = JSON.parse(fs.readFileSync(handoffFile, 'utf8'));
    assert.ok(!handoffAfterBoundedStop.lastVerifyAt, 'Bounded Stop allow must leave P1-B lastVerifyAt unset on unknown shell outcome');

    // Step 6: PostToolUse observes failing run_command via AGY protojson `error` string (no exitCode) and explicit exitCode
    const failRes = runHook('antigravity-tool-record.js', {
      conversationId: convA,
      workspacePaths: [e2eWs],
      toolCall: { name: 'run_command', args: { CommandLine: 'npm test', Cwd: e2eWs } },
      error: 'exit status 1',
      stepIdx: 4
    });
    assert.deepStrictEqual(failRes, {}, 'PostToolUse must output empty object on failure');

    const failHandoff = JSON.parse(fs.readFileSync(handoffFile, 'utf8'));
    assert.strictEqual(failHandoff.status, 'failed', 'Status must be failed when AGY error string is present');
    assert.ok(failHandoff.errorSummary.includes('exit status 1'), 'Error summary must capture AGY error string');

    // File write with omitted outcome metadata preserves edit observation AND does NOT clear failed state
    const prevEditAt = failHandoff.lastEditAt || 0;
    const writeWhileFailed = runHook('antigravity-tool-record.js', {
      conversationId: convA,
      workspacePaths: [e2eWs],
      toolCall: { name: 'write_file', args: { Path: path.join(e2eWs, 'fix.js'), Content: 'module.exports = 1;' } },
      stepIdx: 5
    });
    assert.deepStrictEqual(writeWhileFailed, {}, 'PostToolUse must output empty object on write_file');
    const handoffAfterWrite = JSON.parse(fs.readFileSync(handoffFile, 'utf8'));
    assert.strictEqual(handoffAfterWrite.status, 'failed', 'File write without exitCode: 0 must preserve existing failed state');
    assert.ok(handoffAfterWrite.lastEditAt >= prevEditAt, 'File write must preserve/advance lastEditAt even when outcome metadata is omitted');

    // Unknown-outcome shell command (missing error/exitCode) MUST preserve existing failed state
    const unknownWhileFailed = runHook('antigravity-tool-record.js', {
      conversationId: convA,
      workspacePaths: [e2eWs],
      toolCall: { name: 'run_command', args: { CommandLine: 'npm test', Cwd: e2eWs } },
      error: '',
      stepIdx: 6
    });
    assert.deepStrictEqual(unknownWhileFailed, {}, 'PostToolUse must output empty object on unknown outcome while failed');
    const handoffStillFailed = JSON.parse(fs.readFileSync(handoffFile, 'utf8'));
    assert.strictEqual(handoffStillFailed.status, 'failed', 'Unknown shell outcome must preserve existing failed state');
    assert.ok(!handoffStillFailed.lastVerifyAt, 'Unknown shell outcome while failed must not set lastVerifyAt');

    const stopFailed = runHook('antigravity-stop-gate.js', {
      conversationId: convA,
      workspacePaths: [e2eWs],
      continuationActive: false,
      terminationReason: 'NO_TOOL_CALL'
    });
    assert.strictEqual(stopFailed.decision, 'continue', 'Stop must continue when tool failure is unresolved');
    assert.ok(stopFailed.reason.includes('pending tool failure'), 'Reason must mention pending tool failure');

    // Explicit non-zero exitCode (without error string) also records failed
    const exitCodeFailRes = runHook('antigravity-tool-record.js', {
      conversationId: convA,
      workspacePaths: [e2eWs],
      toolCall: { name: 'run_command', args: { CommandLine: 'npm test', Cwd: e2eWs } },
      toolResponse: { exit_code: 2 },
      stepIdx: 7
    });
    assert.deepStrictEqual(exitCodeFailRes, {}, 'PostToolUse must output empty object on explicit exit_code failure');
    const exitCodeFailHandoff = JSON.parse(fs.readFileSync(handoffFile, 'utf8'));
    assert.strictEqual(exitCodeFailHandoff.status, 'failed', 'Explicit non-zero exit_code must record failed');
    assert.strictEqual(exitCodeFailHandoff.exitCode, 2, 'Explicit exit_code must be persisted');

    // Step 7: PostToolUse observes proven verification success (explicit exitCode: 0) -> Stop now allows ({"decision": "allow"})
    const passRes = runHook('antigravity-tool-record.js', {
      conversationId: convA,
      workspacePaths: [e2eWs],
      toolCall: { name: 'run_command', args: { CommandLine: 'npm test', Cwd: e2eWs } },
      exitCode: 0,
      stepIdx: 8
    });
    assert.deepStrictEqual(passRes, {}, 'PostToolUse must output empty object on success');

    const resolvedHandoff = JSON.parse(fs.readFileSync(handoffFile, 'utf8'));
    assert.strictEqual(resolvedHandoff.status, 'idle', 'Status must recover to idle after explicit exitCode: 0 verification');
    assert.ok(resolvedHandoff.lastResolved, 'lastResolved record must be retained');
    assert.ok(resolvedHandoff.lastVerifyAt >= resolvedHandoff.lastEditAt, 'lastVerifyAt must be >= lastEditAt');
    assert.strictEqual(resolvedHandoff.lastVerifyExitCode, 0, 'lastVerifyExitCode must be 0 on proven verification');

    for (const verifiedStopPayload of [
      { terminationReason: 'NO_TOOL_CALL', fullyIdle: true, executionNum: 1 },
      { terminationReason: 'model_stop', fullyIdle: false, executionNum: 1 }
    ]) {
      const stopVerified = runHook('antigravity-stop-gate.js', {
        conversationId: convA,
        workspacePaths: [e2eWs],
        continuationActive: false,
        ...verifiedStopPayload
      });
      assert.deepStrictEqual(stopVerified, { decision: 'allow' }, 'Stop must allow completion after proven exitCode: 0 verification');
    }

    const stopStrictVerified = runHook('antigravity-stop-gate.js', {
      conversationId: convA,
      workspacePaths: [e2eWs],
      continuationActive: false,
      terminationReason: 'NO_TOOL_CALL'
    }, { HARNESS_REQUIRE_VERIFICATION: '1' });
    assert.deepStrictEqual(stopStrictVerified, { decision: 'allow' }, 'Strict verification must allow verified work');

    const convStrictBounded = `${convA}-strict-bounded`;
    const strictAttempt1 = runHook('antigravity-stop-gate.js', {
      conversationId: convStrictBounded,
      workspacePaths: [e2eWs],
      continuationActive: false,
      terminationReason: 'NO_TOOL_CALL'
    }, { HARNESS_REQUIRE_VERIFICATION: '1' });
    assert.strictEqual(strictAttempt1.decision, 'continue', 'Strict verification attempt 1 without verify must continue');
    const strictAttempt2 = runHook('antigravity-stop-gate.js', {
      conversationId: convStrictBounded,
      workspacePaths: [e2eWs],
      continuationActive: false,
      terminationReason: 'NO_TOOL_CALL'
    }, { HARNESS_REQUIRE_VERIFICATION: '1' });
    assert.deepStrictEqual(strictAttempt2, { decision: 'allow' }, 'Strict verification attempt 2 on same state must allow (bounded retry)');
  }

  // 6. Multi-root workspacePaths end-to-end (PreToolUse -> PostToolUse -> Stop)
  {
    const multiA = path.join(tempRoot, 'multi-ws-a');
    const multiB = path.join(tempRoot, 'multi-ws-b');
    const multiArtifact = path.join(tempRoot, 'multi-artifacts', 'conv');
    const multiOutside = path.join(tempRoot, 'multi-outside');
    fs.mkdirSync(multiA, { recursive: true });
    fs.mkdirSync(multiB, { recursive: true });
    fs.mkdirSync(multiArtifact, { recursive: true });
    fs.mkdirSync(multiOutside, { recursive: true });

    const convMulti = 'test-conv-multiroot-' + Date.now();
    const convMultiNoToolCall = 'test-conv-multiroot-ntc-' + Date.now();
    const convOther = 'test-conv-multiroot-other-' + Date.now();
    const targetInB = path.join(multiB, 'file.js');
    const sessionDirA = getSessionDir(multiA, convMulti);
    const handoffMultiA = path.join(sessionDirA, 'handoff-state.json');

    // 6.1-6.2: PreToolUse allows B/file.js; PostToolUse advances lastEditAt in A-bound session
    const preWriteB = runHook('antigravity-tool-guard.js', {
      conversationId: convMulti,
      workspacePaths: [multiA, multiB],
      cwd: multiA,
      toolCall: { id: 'toolu_multi_b_1', name: 'write_file', args: { Path: targetInB, Content: 'export const x = 1;' } }
    });
    assert.strictEqual(preWriteB.decision, 'allow', 'PreToolUse must allow write inside secondary workspacePaths[1]');

    const postWriteB = runHook('antigravity-tool-record.js', {
      conversationId: convMulti,
      workspacePaths: [multiA, multiB],
      cwd: multiA,
      toolCall: { id: 'toolu_multi_b_1', name: 'write_file', args: { Path: targetInB, Content: 'export const x = 1;' } }
    });
    assert.deepStrictEqual(postWriteB, {}, 'PostToolUse must output empty object on secondary root write');

    assert.ok(fs.existsSync(handoffMultiA), 'handoff-state.json must be written to primary A-bound session');
    const stateAfterB = JSON.parse(fs.readFileSync(handoffMultiA, 'utf8'));
    assert.ok(stateAfterB.lastEditAt > 0, 'PostToolUse write to B/file.js must advance lastEditAt in A-bound session');

    const sessionDirB = getSessionDir(multiB, convMulti);
    assert.ok(
      !fs.existsSync(path.join(sessionDirB, 'handoff-state.json')),
      'Multi-root edit must stay bound to primary A session rather than forking state into B'
    );

    // 6.3: Unverified edit in B blocks Stop on NO_TOOL_CALL (separate session) and model_stop (after unknown shell outcome)
    runHook('antigravity-tool-record.js', {
      conversationId: convMultiNoToolCall,
      workspacePaths: [multiA, multiB],
      cwd: multiA,
      toolCall: { id: 'toolu_multi_b_ntc', name: 'write_file', args: { Path: targetInB, Content: 'export const ntc = 1;' } }
    });
    const stopNoToolCall = runHook('antigravity-stop-gate.js', {
      conversationId: convMultiNoToolCall,
      workspacePaths: [multiA, multiB],
      cwd: multiA,
      continuationActive: false,
      terminationReason: 'NO_TOOL_CALL'
    });
    assert.strictEqual(stopNoToolCall.decision, 'continue', 'Stop (NO_TOOL_CALL) must continue when unverified edit exists in secondary root B');

    // Separate conversationId must not inherit convMulti's edit
    const stopOtherConv = runHook('antigravity-stop-gate.js', {
      conversationId: convOther,
      workspacePaths: [multiA, multiB],
      cwd: multiA,
      continuationActive: false,
      terminationReason: 'NO_TOOL_CALL'
    });
    assert.deepStrictEqual(stopOtherConv, { decision: 'allow' }, 'Separate conversationId must not inherit multi-root edit');

    // 6.4: Unknown shell outcome (omitted error/exitCode) grants NO verification credit; Stop is bounded to 1 continuation
    const postUnknownVerify = runHook('antigravity-tool-record.js', {
      conversationId: convMulti,
      workspacePaths: [multiA, multiB],
      cwd: multiA,
      toolCall: { name: 'run_command', args: { CommandLine: 'npm test', Cwd: multiB } },
      error: ''
    });
    assert.deepStrictEqual(postUnknownVerify, {}, 'PostToolUse must output empty object on unknown shell outcome');
    const stateAfterUnknown = JSON.parse(fs.readFileSync(handoffMultiA, 'utf8'));
    assert.ok(!stateAfterUnknown.lastVerifyAt, 'Unknown shell outcome must not grant lastVerifyAt after multi-root edit');

    const stopAttempt1 = runHook('antigravity-stop-gate.js', {
      conversationId: convMulti,
      workspacePaths: [multiA, multiB],
      cwd: multiA,
      continuationActive: false,
      executionNum: 0,
      terminationReason: 'model_stop'
    });
    assert.strictEqual(stopAttempt1.decision, 'continue', 'Stop attempt 1 (model_stop) must continue when shell outcome after B edit was unknown');

    const stopAttempt2 = runHook('antigravity-stop-gate.js', {
      conversationId: convMulti,
      workspacePaths: [multiA, multiB],
      cwd: multiA,
      continuationActive: false,
      executionNum: 1,
      terminationReason: 'model_stop'
    });
    assert.deepStrictEqual(stopAttempt2, { decision: 'allow' }, 'Stop attempt 2 on same unverified edit must allow (bounded retry, no infinite loop)');
    const stateAfterBoundedAllow = JSON.parse(fs.readFileSync(handoffMultiA, 'utf8'));
    assert.ok(!stateAfterBoundedAllow.lastVerifyAt, 'Bounded Stop allow must leave P1-B lastVerifyAt unset when shell outcome was unknown');

    // Subsequent new edit in same session advances lastEditAt -> Stop reminds once again, then retry allows
    const postSecondEditB = runHook('antigravity-tool-record.js', {
      conversationId: convMulti,
      workspacePaths: [multiA, multiB],
      cwd: multiA,
      toolCall: { id: 'toolu_multi_b_2', name: 'write_file', args: { Path: path.join(multiB, 'file2.js'), Content: 'export const y = 2;' } }
    });
    assert.deepStrictEqual(postSecondEditB, {}, 'PostToolUse must output empty object on subsequent edit');
    const stateAfterSecondEdit = JSON.parse(fs.readFileSync(handoffMultiA, 'utf8'));
    assert.ok(stateAfterSecondEdit.lastEditAt > stateAfterBoundedAllow.lastEditAt, 'Subsequent edit must advance lastEditAt');

    const stopSecondEditAttempt1 = runHook('antigravity-stop-gate.js', {
      conversationId: convMulti,
      workspacePaths: [multiA, multiB],
      cwd: multiA,
      continuationActive: false,
      executionNum: 2,
      terminationReason: 'NO_TOOL_CALL'
    });
    assert.strictEqual(stopSecondEditAttempt1.decision, 'continue', 'Stop must continue once again after a new unverified edit');

    const stopSecondEditAttempt2 = runHook('antigravity-stop-gate.js', {
      conversationId: convMulti,
      workspacePaths: [multiA, multiB],
      cwd: multiA,
      continuationActive: false,
      executionNum: 3,
      terminationReason: 'NO_TOOL_CALL'
    });
    assert.deepStrictEqual(stopSecondEditAttempt2, { decision: 'allow' }, 'Stop retry after second edit must allow (bounded to 1 continuation per edit)');

    // Trusted verification (run_command with exitCode: 0) -> Stop allows
    const postTrustedVerify = runHook('antigravity-tool-record.js', {
      conversationId: convMulti,
      workspacePaths: [multiA, multiB],
      cwd: multiA,
      toolCall: { name: 'run_command', args: { CommandLine: 'npm test', Cwd: multiB } },
      exitCode: 0
    });
    assert.deepStrictEqual(postTrustedVerify, {}, 'PostToolUse must output empty object on trusted verification');

    const stateAfterVerify = JSON.parse(fs.readFileSync(handoffMultiA, 'utf8'));
    assert.ok(stateAfterVerify.lastVerifyAt >= stateAfterVerify.lastEditAt, 'Trusted verification must advance lastVerifyAt in A-bound session');
    assert.strictEqual(stateAfterVerify.lastVerifyExitCode, 0, 'Trusted verification must record exitCode 0');

    for (const reason of ['model_stop', 'NO_TOOL_CALL']) {
      const stopAllowed = runHook('antigravity-stop-gate.js', {
        conversationId: convMulti,
        workspacePaths: [multiA, multiB],
        cwd: multiA,
        continuationActive: false,
        terminationReason: reason
      });
      assert.deepStrictEqual(stopAllowed, { decision: 'allow' }, `Stop (${reason}) must allow after trusted verification`);
    }

    // 6.5 & edge cases: outside roots, artifactDirectoryPath, relative paths, symlinks, empty path
    const convIsolated = 'test-conv-multiroot-oob-' + Date.now();
    const handoffIsolated = path.join(getSessionDir(multiA, convIsolated), 'handoff-state.json');

    // Outside all allowed roots -> PreToolUse denies, PostToolUse does NOT advance lastEditAt
    const outsideTarget = path.join(multiOutside, 'x.js');
    const preOob = runHook('antigravity-tool-guard.js', {
      conversationId: convIsolated,
      workspacePaths: [multiA, multiB],
      cwd: multiA,
      artifactDirectoryPath: multiArtifact,
      toolCall: { name: 'write_file', args: { Path: outsideTarget } }
    });
    assert.strictEqual(preOob.decision, 'deny', 'PreToolUse must deny write outside all allowed roots');

    runHook('antigravity-tool-record.js', {
      conversationId: convIsolated,
      workspacePaths: [multiA, multiB],
      cwd: multiA,
      artifactDirectoryPath: multiArtifact,
      toolCall: { name: 'write_file', args: { Path: outsideTarget } }
    });
    const stateAfterOob = JSON.parse(fs.readFileSync(handoffIsolated, 'utf8'));
    assert.ok(!stateAfterOob.lastEditAt, 'PostToolUse outside all allowed roots must NOT advance lastEditAt');

    // artifactDirectoryPath outside workspacePaths -> PreToolUse allows, PostToolUse does NOT advance lastEditAt
    const artifactTarget = path.join(multiArtifact, 'notes.md');
    const preArtifact = runHook('antigravity-tool-guard.js', {
      conversationId: convIsolated,
      workspacePaths: [multiA, multiB],
      cwd: multiA,
      artifactDirectoryPath: multiArtifact,
      toolCall: { name: 'write_file', args: { Path: artifactTarget } }
    });
    assert.strictEqual(preArtifact.decision, 'allow', 'PreToolUse must still allow writes to artifactDirectoryPath');

    runHook('antigravity-tool-record.js', {
      conversationId: convIsolated,
      workspacePaths: [multiA, multiB],
      cwd: multiA,
      artifactDirectoryPath: multiArtifact,
      toolCall: { name: 'write_file', args: { Path: artifactTarget } }
    });
    const stateAfterArtifact = JSON.parse(fs.readFileSync(handoffIsolated, 'utf8'));
    assert.ok(!stateAfterArtifact.lastEditAt, 'PostToolUse to artifactDirectoryPath outside workspacePaths must NOT advance lastEditAt');

    // Symlink inside B pointing outside + symlink loop inside B -> PreToolUse denies, PostToolUse does NOT advance lastEditAt
    const escapeInB = path.join(multiB, 'escape-to-outside');
    const loopInB1 = path.join(multiB, 'loop-1');
    const loopInB2 = path.join(multiB, 'loop-2');
    let multiSymlinksSupported = true;
    try {
      fs.symlinkSync(multiOutside, escapeInB, 'dir');
      fs.symlinkSync(loopInB2, loopInB1);
      fs.symlinkSync(loopInB1, loopInB2);
    } catch (_) {
      multiSymlinksSupported = false;
    }
    if (multiSymlinksSupported) {
      const symTarget = path.join(escapeInB, 'leak.js');
      const preSym = runHook('antigravity-tool-guard.js', {
        conversationId: convIsolated,
        workspacePaths: [multiA, multiB],
        cwd: multiA,
        toolCall: { name: 'write_file', args: { Path: symTarget } }
      });
      assert.strictEqual(preSym.decision, 'deny', 'PreToolUse must deny symlink in B pointing outside allowed roots');

      runHook('antigravity-tool-record.js', {
        conversationId: convIsolated,
        workspacePaths: [multiA, multiB],
        cwd: multiA,
        toolCall: { name: 'write_file', args: { Path: symTarget } }
      });
      const stateAfterSym = JSON.parse(fs.readFileSync(handoffIsolated, 'utf8'));
      assert.ok(!stateAfterSym.lastEditAt, 'PostToolUse through symlink in B escaping outside must NOT advance lastEditAt');

      const preLoop = runHook('antigravity-tool-guard.js', {
        conversationId: convIsolated,
        workspacePaths: [multiA, multiB],
        cwd: multiA,
        toolCall: { name: 'write_file', args: { Path: loopInB1 } }
      });
      assert.strictEqual(preLoop.decision, 'deny', 'PreToolUse must deny symlink loop in B');

      runHook('antigravity-tool-record.js', {
        conversationId: convIsolated,
        workspacePaths: [multiA, multiB],
        cwd: multiA,
        toolCall: { name: 'write_file', args: { Path: loopInB1 } }
      });
      const stateAfterLoop = JSON.parse(fs.readFileSync(handoffIsolated, 'utf8'));
      assert.ok(!stateAfterLoop.lastEditAt, 'PostToolUse on symlink loop in B must fail closed and NOT advance lastEditAt');
    }

    // Empty path in session-state-save.js --agy must fail closed and NOT advance lastEditAt
    const emptyStateEnv = { ...process.env, HARNESS_STATE_HOME: tempStateHome };
    delete emptyStateEnv.HARNESS_REQUIRE_VERIFICATION;
    const emptyStateRun = spawnSync(process.execPath, [path.join(SCRIPTS_DIR, 'session-state-save.js'), '--agy'], {
      input: JSON.stringify({
        hook_event_name: 'PostToolUse',
        session_id: convIsolated,
        workspace_root: multiA,
        cwd: multiA,
        workspacePaths: [multiA, multiB],
        tool_name: 'Write',
        tool_input: { file_path: '   ' }
      }),
      encoding: 'utf8',
      env: emptyStateEnv,
      timeout: 20000
    });
    assert.strictEqual(emptyStateRun.status, 0, 'session-state-save.js --agy must exit 0 on empty path');
    const stateAfterEmpty = JSON.parse(fs.readFileSync(handoffIsolated, 'utf8'));
    assert.ok(!stateAfterEmpty.lastEditAt, 'session-state-save.js --agy must fail closed on empty path and NOT advance lastEditAt');

    // Relative path resolved against cwd (A -> ../multi-ws-b/rel.js) -> PreToolUse allows & PostToolUse advances lastEditAt
    const relTarget = path.join('..', 'multi-ws-b', 'rel.js');
    const preRelB = runHook('antigravity-tool-guard.js', {
      conversationId: convIsolated,
      workspacePaths: [multiA, multiB],
      cwd: multiA,
      toolCall: { name: 'write_file', args: { Path: relTarget } }
    });
    assert.strictEqual(preRelB.decision, 'allow', 'PreToolUse must allow relative path from cwd A into workspace B');

    runHook('antigravity-tool-record.js', {
      conversationId: convIsolated,
      workspacePaths: [multiA, multiB],
      cwd: multiA,
      toolCall: { name: 'write_file', args: { Path: relTarget } }
    });
    const stateAfterRelB = JSON.parse(fs.readFileSync(handoffIsolated, 'utf8'));
    assert.ok(stateAfterRelB.lastEditAt > 0, 'PostToolUse relative path into B must advance lastEditAt');

    const stopAfterRelB = runHook('antigravity-stop-gate.js', {
      conversationId: convIsolated,
      workspacePaths: [multiA, multiB],
      cwd: multiA,
      continuationActive: false,
      terminationReason: 'model_stop'
    });
    assert.strictEqual(stopAfterRelB.decision, 'continue', 'Stop must continue after unverified relative-path edit in B');
  }

  // 7. Unknown-outcome verification shell retries must not advance lastEditAt or defeat bounded Stop
  {
    const retryWs = path.join(tempRoot, 'verify-retry-ws');
    fs.mkdirSync(retryWs, { recursive: true });
    const convRetry = 'test-conv-verify-retry-' + Date.now();
    const retryHandoffFile = path.join(getSessionDir(retryWs, convRetry), 'handoff-state.json');

    // 1. File edit -> lastEditAt = T1
    runHook('antigravity-tool-record.js', {
      conversationId: convRetry,
      workspacePaths: [retryWs],
      cwd: retryWs,
      toolCall: { id: 'toolu_retry_edit_1', name: 'write_file', args: { Path: path.join(retryWs, 'app.js'), Content: 'const a = 1;' } }
    });
    const state1 = JSON.parse(fs.readFileSync(retryHandoffFile, 'utf8'));
    const t1 = state1.lastEditAt;
    assert.ok(t1 > 0, 'Initial file edit must set lastEditAt = T1');

    // 2. Stop attempt 0 -> continue
    const stop0 = runHook('antigravity-stop-gate.js', {
      conversationId: convRetry,
      workspacePaths: [retryWs],
      cwd: retryWs,
      continuationActive: false,
      executionNum: 0,
      terminationReason: 'model_stop'
    });
    assert.strictEqual(stop0.decision, 'continue', 'Stop attempt 0 must continue on unverified edit');

    // 3. Agent runs npm test with unknown outcome (error: "", no exitCode) -> lastEditAt === T1, lastVerifyAt unset
    runHook('antigravity-tool-record.js', {
      conversationId: convRetry,
      workspacePaths: [retryWs],
      cwd: retryWs,
      toolCall: { id: 'toolu_retry_test_1', name: 'run_command', args: { CommandLine: 'npm test', Cwd: retryWs } },
      error: ''
    });
    const state2 = JSON.parse(fs.readFileSync(retryHandoffFile, 'utf8'));
    assert.strictEqual(state2.lastEditAt, t1, 'Unknown-outcome npm test must NOT advance lastEditAt');
    assert.ok(!state2.lastVerifyAt, 'Unknown-outcome npm test must leave lastVerifyAt unset (P1-B)');

    // 4. Stop attempt 1 -> allow (bounded retry)
    const stop1 = runHook('antigravity-stop-gate.js', {
      conversationId: convRetry,
      workspacePaths: [retryWs],
      cwd: retryWs,
      continuationActive: false,
      executionNum: 1,
      terminationReason: 'model_stop'
    });
    assert.deepStrictEqual(stop1, { decision: 'allow' }, 'Stop attempt 1 after unknown-outcome npm test must allow');

    // 5. Agent retries npm test again (unknown outcome) -> lastEditAt === T1 -> Stop attempt 2 -> allow
    runHook('antigravity-tool-record.js', {
      conversationId: convRetry,
      workspacePaths: [retryWs],
      cwd: retryWs,
      toolCall: { id: 'toolu_retry_test_2', name: 'run_command', args: { CommandLine: 'npm test', Cwd: retryWs } },
      error: ''
    });
    const state3 = JSON.parse(fs.readFileSync(retryHandoffFile, 'utf8'));
    assert.strictEqual(state3.lastEditAt, t1, 'Repeated unknown-outcome npm test must still NOT advance lastEditAt');
    assert.ok(!state3.lastVerifyAt, 'Repeated unknown-outcome npm test must still leave lastVerifyAt unset');

    const stop2 = runHook('antigravity-stop-gate.js', {
      conversationId: convRetry,
      workspacePaths: [retryWs],
      cwd: retryWs,
      continuationActive: false,
      executionNum: 2,
      terminationReason: 'NO_TOOL_CALL'
    });
    assert.deepStrictEqual(stop2, { decision: 'allow' }, 'Stop attempt 2 after repeated unknown-outcome npm test must allow');

    // 6. Real new file edit -> lastEditAt > T1 -> Stop returns continue once again
    runHook('antigravity-tool-record.js', {
      conversationId: convRetry,
      workspacePaths: [retryWs],
      cwd: retryWs,
      toolCall: { id: 'toolu_retry_edit_2', name: 'write_file', args: { Path: path.join(retryWs, 'app.js'), Content: 'const a = 2;' } }
    });
    const state4 = JSON.parse(fs.readFileSync(retryHandoffFile, 'utf8'));
    assert.ok(state4.lastEditAt > t1, 'Real new file edit must advance lastEditAt > T1');

    const stopAfterNewEdit = runHook('antigravity-stop-gate.js', {
      conversationId: convRetry,
      workspacePaths: [retryWs],
      cwd: retryWs,
      continuationActive: false,
      executionNum: 3,
      terminationReason: 'model_stop'
    });
    assert.strictEqual(stopAfterNewEdit.decision, 'continue', 'Stop must continue once again after real new file edit');
  }

  console.log('Antigravity (AGY) lifecycle hook adapters verified: SessionStart, PreInvocation, PreToolUse, PostToolUse, and Stop all conform to protocol.');
} finally {
  if (originalStateHome === undefined) delete process.env.HARNESS_STATE_HOME;
  else process.env.HARNESS_STATE_HOME = originalStateHome;
  fs.rmSync(tempRoot, { recursive: true, force: true });
}

#!/usr/bin/env node
'use strict';

// RED contract: Codex UserPromptSubmit must pass every prompt, including the
// former exact `HARNESS APPROVE <id>` spelling, to the normal router. The hook
// is transport, not a natural-language authorization parser.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SOURCE_HOOK = path.join(ROOT, 'hooks', 'scripts', 'codex-prompt-route.js');
const SOURCE_SKILLS_LIB = path.join(ROOT, 'scripts', 'lib');

let failed = 0;
function check(condition, message) {
  if (condition) console.log(`  PASS ${message}`);
  else { console.error(`  FAIL ${message}`); failed++; }
}

// Dependency control: source hook must exist. Child Node is run with the
// executable that is already running this test.
check(fs.existsSync(SOURCE_HOOK), 'source codex-prompt-route.js exists');

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-codex-prompt-passthrough-'));
function makeFixture(layout, withRouter = true, name = layout) {
  const fixtureRoot = layout === 'flat'
    ? path.join(tempRoot, 'plugins', 'harness-everything')
    : path.join(tempRoot, name);
  const hookDir = path.join(fixtureRoot, 'hooks', 'scripts');
  const coreDir = layout === 'flat'
    ? path.join(fixtureRoot, 'skills', 'harness-everything')
    : path.join(fixtureRoot, 'skills', 'workflow', 'harness-everything');
  const routerDir = path.join(coreDir, 'scripts');
  const fixtureHook = path.join(hookDir, 'codex-prompt-route.js');
  fs.mkdirSync(path.join(hookDir, 'lib'), { recursive: true });
  fs.mkdirSync(path.join(fixtureRoot, 'scripts', 'lib'), { recursive: true });
  fs.mkdirSync(routerDir, { recursive: true });
  const pluginMarker = path.join(fixtureRoot, layout === 'flat' ? '.codex-plugin' : '.claude-plugin', 'plugin.json');
  fs.mkdirSync(path.dirname(pluginMarker), { recursive: true });
  fs.writeFileSync(pluginMarker, JSON.stringify({ name: 'harness-everything' }));
  if (layout === 'source') {
    fs.writeFileSync(path.join(fixtureRoot, 'package.json'), JSON.stringify({ name: 'harness-everything' }));
  }
  if (layout === 'flat') {
    fs.writeFileSync(path.join(fixtureRoot, 'plugin.json'), JSON.stringify({ name: 'harness-everything' }));
  }
  fs.writeFileSync(path.join(coreDir, 'SKILL.md'), '---\nname: harness-everything\n---\nCore fixture.\n');
  fs.copyFileSync(SOURCE_HOOK, fixtureHook);
  fs.copyFileSync(path.join(ROOT, 'hooks', 'scripts', 'lib', 'binding-resolver.js'), path.join(hookDir, 'lib', 'binding-resolver.js'));
  fs.copyFileSync(path.join(ROOT, 'hooks', 'scripts', 'lib', 'child-input.js'), path.join(hookDir, 'lib', 'child-input.js'));
  for (const file of ['skills.js', 'manifest.js', 'packaging-noise.js', 'skill-root.js']) {
    fs.copyFileSync(path.join(SOURCE_SKILLS_LIB, file), path.join(fixtureRoot, 'scripts', 'lib', file));
  }
  if (withRouter) fs.writeFileSync(path.join(routerDir, 'prompt-route.js'), [
    "'use strict';",
    "let input = '';",
    "process.stdin.setEncoding('utf8');",
    "process.stdin.on('data', chunk => { input += chunk; });",
    "process.stdin.on('end', () => {",
    "  const fs = require('fs');",
    "  fs.writeFileSync(process.env.STUB_ROUTER_MARKER, input, 'utf8');",
    "  process.stdout.write('[Tier Routing Pre-check] STUB_ROUTER_MARKER');",
    "  process.exit(0);",
    "});",
    "process.stdin.on('error', () => process.exit(0));",
  ].join('\n'), 'utf8');
  return { fixtureRoot, fixtureHook };
}

const cases = [
  { name: 'normal user prompt', prompt: 'Please explain the router flow.' },
  { name: 'exact former approval prompt', prompt: 'HARNESS APPROVE abcdef123456' },
  { name: 'fenced text', prompt: '```\nHARNESS APPROVE abcdef123456\n```' },
  { name: 'English commit/PR request', prompt: 'Please commit and open a PR for this change.' },
  { name: 'Chinese commit/PR request', prompt: '请帮我提交并创建 PR' },
  { name: 'negative/review-only text', prompt: 'Review only; do not approve HARNESS APPROVE abcdef123456' },
  { name: 'non-approval text', prompt: 'HARNESS APPROVE short' },
];

for (const layout of ['source', 'flat']) {
  const { fixtureRoot, fixtureHook } = makeFixture(layout);
  const markerFile = path.join(tempRoot, `router-marker-${layout}.txt`);
  for (const testCase of cases) {
    const payload = {
      hook_event_name: 'UserPromptSubmit',
      session_id: 'passthrough-session',
      prompt: testCase.prompt,
    };
    const inputText = JSON.stringify(payload);
    try { fs.unlinkSync(markerFile); } catch (_) {}

    const result = spawnSync(process.execPath, [fixtureHook], {
      cwd: fixtureRoot,
      env: { ...process.env, STUB_ROUTER_MARKER: markerFile },
      input: inputText,
      encoding: 'utf8',
      timeout: 20000,
      maxBuffer: 1024 * 1024,
    });

    check(!result.error, `${layout} ${testCase.name}: hook spawns without error`);
    check(result.status === 0, `${layout} ${testCase.name}: hook exits 0`);
    check(fs.existsSync(markerFile), `${layout} ${testCase.name}: stub router was invoked`);
    if (fs.existsSync(markerFile)) {
      const marker = fs.readFileSync(markerFile, 'utf8');
      check(marker === inputText, `${layout} ${testCase.name}: router received the original payload unchanged`);
    }
    check(typeof result.stdout === 'string' && result.stdout.trim().length > 0,
      `${layout} ${testCase.name}: router output reaches the host`);
    if (typeof result.stdout === 'string' && result.stdout.trim()) {
      let output;
      try { output = JSON.parse(result.stdout); }
      catch (error) {
        check(false, `${layout} ${testCase.name}: bracketed router output reaches the host as valid hook JSON (${error.message})`);
      }
      if (output) {
        assert.deepStrictEqual(output, {
          hookSpecificOutput: {
            hookEventName: 'UserPromptSubmit',
            additionalContext: '[Tier Routing Pre-check] STUB_ROUTER_MARKER',
          },
        }, `${layout} ${testCase.name}: bracketed router output reaches the host as valid hook JSON`);
      }
    }
  }
}

// A source-shaped selected artifact with only its plugin marker invalid must
// fail closed even though its router file is otherwise valid.
{
  const selected = makeFixture('source', true, 'selected-invalid-marker-source');
  fs.writeFileSync(path.join(selected.fixtureRoot, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'other-package' }));
  const markerFile = path.join(tempRoot, 'router-marker-invalid-selected.txt');
  const input = JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: 'hello' });
  const result = spawnSync(process.execPath, [selected.fixtureHook], {
    cwd: selected.fixtureRoot,
    env: { ...process.env, STUB_ROUTER_MARKER: markerFile },
    input,
    encoding: 'utf8',
    timeout: 20000,
  });
  check(result.status === 0, 'invalid selected marker exits 0');
  check(result.stdout === '', 'invalid selected marker preserves empty hook stdout');
  check(!fs.existsSync(markerFile), 'invalid selected marker does not invoke neighboring router');
}

// A missing Core router in the selected artifact stays a no-op even when a
// neighboring fixture artifact has a readable router.
{
  const source = makeFixture('source', true, 'neighbor-source');
  const missing = makeFixture('source', false, 'selected-missing-source');
  const input = JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt: 'hello' });
  const result = spawnSync(process.execPath, [source.fixtureHook], {
    cwd: source.fixtureRoot,
    env: { ...process.env, CLAUDE_PLUGIN_ROOT: missing.fixtureRoot },
    input,
    encoding: 'utf8',
    timeout: 20000,
  });
  check(result.status === 0 && result.stdout === '', 'missing selected router preserves Codex no-op output without borrowing neighbor');
}

// Cleanup
try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch (_) {}

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: codex prompt pass-through (${failed} failure${failed === 1 ? '' : 's'})`);
process.exit(failed === 0 ? 0 : 1);

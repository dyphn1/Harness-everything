'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const ROOT = fs.realpathSync.native(path.resolve(__dirname, '..'));
const CLAUDE_HOOKS = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks', 'hooks.json'), 'utf8')).hooks;
const CODEX_HOOKS = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins', 'harness-everything', 'hooks', 'hooks.json'), 'utf8')).hooks;

const HOST_ENV_KEYS = [
  'CLAUDE_PLUGIN_ROOT', 'PLUGIN_ROOT',
  'CLAUDE', 'CLAUDECODE', 'CLAUDE_CODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_PROJECT_DIR',
  'CODEX', 'CODEX_HOME', 'CODEX_THREAD_ID', 'CODEX_PROJECT_DIR', 'OPENAI_CODEX',
  'CURSOR', 'CURSOR_AGENT', 'COPILOT', 'GITHUB_COPILOT_CHAT', 'CONTINUE', 'TERM_PROGRAM',
];

function cleanBaseEnv(tempRoot, extra = {}) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      !/^(?:HARNESS_(?:PREDICTOR|SYSTEM_ONE)_)/i.test(key) && !HOST_ENV_KEYS.includes(key)
    )
  );
  Object.assign(env, {
    HOME: tempRoot,
    USERPROFILE: tempRoot,
    CLAUDE_CONFIG_DIR: path.join(tempRoot, '.claude'),
    XDG_CONFIG_HOME: path.join(tempRoot, '.config'),
    HARNESS_HOME: path.join(tempRoot, '.harness'),
    HARNESS_STATE_HOME: path.join(tempRoot, 'state'),
    HARNESS_OBSERVATIONS_DIR: path.join(tempRoot, 'observations'),
    HARNESS_OBSERVATIONS: 'on',
    HARNESS_TELEMETRY: 'local',
  });
  return { ...env, ...extra };
}

function registeredScript(hooksMap, event, placeholder, suffix) {
  for (const group of hooksMap[event] || []) {
    for (const hook of group.hooks || []) {
      const prefix = `node "\${${placeholder}}/`;
      if (hook.command.startsWith(prefix) && hook.command.endsWith(`${suffix}"`)) {
        const rel = hook.command.slice(prefix.length, -1);
        return path.join(ROOT, rel);
      }
    }
  }
  return null;
}

function makeFixtureRepo(t) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-nested-host-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const repo = path.join(base, 'repo');
  fs.mkdirSync(repo, { recursive: true });
  const git = spawnSync('git', ['init', '-q'], { cwd: repo, encoding: 'utf8' });
  assert.equal(git.status, 0, git.stderr);
  fs.mkdirSync(path.join(repo, '.claude'));
  fs.writeFileSync(path.join(repo, '.claude', 'settings.json'), '{}');
  fs.writeFileSync(path.join(repo, 'AGENTS.md'), '# Agents\n');
  return { base, repo };
}

function runHook(script, payload, cwd, env) {
  const res = spawnSync(process.execPath, [script], {
    cwd,
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env,
    timeout: 10000,
  });
  assert.equal(res.status, 0, `${path.basename(script)} failed (${res.status}): ${res.stderr}`);
  return res;
}

test('registered hooks name the right host across standalone, nested, and unset environments (#751)', async t => {
  const claudeObs = registeredScript(CLAUDE_HOOKS, 'Stop', 'CLAUDE_PLUGIN_ROOT', 'hooks/scripts/observation-record.js');
  const codexObs = registeredScript(CODEX_HOOKS, 'Stop', 'PLUGIN_ROOT', 'hooks/scripts/observation-record.js');
  const claudeTel = registeredScript(CLAUDE_HOOKS, 'Stop', 'CLAUDE_PLUGIN_ROOT', 'hooks/scripts/skill-telemetry-record.js');
  const codexTel = registeredScript(CODEX_HOOKS, 'Stop', 'PLUGIN_ROOT', 'hooks/scripts/skill-telemetry-record.js');
  assert.ok(claudeObs && codexObs && claudeObs === codexObs, 'both hosts register observation-record.js');
  assert.ok(claudeTel && codexTel && claudeTel === codexTel, 'both hosts register skill-telemetry-record.js');
  assert.ok(fs.existsSync(claudeObs), 'observation-record.js exists');
  assert.ok(fs.existsSync(claudeTel), 'skill-telemetry-record.js exists');

  const matrix = [
    {
      name: 'Claude Code alone',
      expectedHost: 'claude',
      expectedPlatform: 'claude',
      envFor: (base, repo) => ({
        CLAUDE_PLUGIN_ROOT: ROOT,
        CLAUDECODE: '1',
        CLAUDE_CODE_ENTRYPOINT: 'cli',
        CLAUDE_PROJECT_DIR: repo,
      }),
    },
    {
      name: 'Codex alone',
      expectedHost: 'codex',
      expectedPlatform: 'codex',
      envFor: (base, repo) => ({
        PLUGIN_ROOT: path.join(ROOT, 'plugins', 'harness-everything'),
        CODEX_HOME: path.join(base, '.codex'),
        CODEX_THREAD_ID: 'thread-alone',
        CODEX_PROJECT_DIR: repo,
      }),
    },
    {
      name: 'Codex inside Claude Code',
      expectedHost: 'codex',
      expectedPlatform: 'codex',
      envFor: (base, repo) => ({
        PLUGIN_ROOT: path.join(ROOT, 'plugins', 'harness-everything'),
        CODEX_HOME: path.join(base, '.codex'),
        CODEX_THREAD_ID: 'thread-nested',
        CODEX_PROJECT_DIR: repo,
        CLAUDECODE: '1',
        CLAUDE_CODE_ENTRYPOINT: 'cli',
        CLAUDE_PROJECT_DIR: repo,
        CLAUDE: '1',
      }),
    },
    {
      name: 'Claude Code inside Codex',
      expectedHost: 'claude',
      expectedPlatform: 'claude',
      envFor: (base, repo) => ({
        CLAUDE_PLUGIN_ROOT: ROOT,
        CLAUDECODE: '1',
        CLAUDE_CODE_ENTRYPOINT: 'cli',
        CLAUDE_PROJECT_DIR: repo,
        CODEX_HOME: path.join(base, '.codex'),
        CODEX_THREAD_ID: 'thread-parent',
        CODEX: '1',
        OPENAI_CODEX: '1',
      }),
    },
    {
      name: 'neither host',
      expectedHost: 'unknown',
      expectedPlatform: 'claude',
      envFor: () => ({}),
    },
  ];

  for (const row of matrix) {
    await t.test(row.name, async st => {
      const { base, repo } = makeFixtureRepo(st);
      const env = cleanBaseEnv(base, row.envFor(base, repo));
      const sessionId = `sess-${row.expectedHost}-${Date.now()}`;

      await st.test('observation-record.js', () => {
        runHook(claudeObs, {
          session_id: sessionId,
          cwd: repo,
          hook_event_name: 'UserPromptSubmit',
          prompt: 'check host attribution',
        }, repo, env);
        runHook(claudeObs, {
          session_id: sessionId,
          cwd: repo,
          hook_event_name: 'Stop',
          last_assistant_message: 'Done.\n<!-- harness-label {"v":1,"validity":"actionable","tier":"tier1","intents":["test"],"workflow":null,"skills":[]} -->',
        }, repo, env);

        const obsIndex = JSON.parse(fs.readFileSync(path.join(env.HARNESS_OBSERVATIONS_DIR, 'observations-index.json'), 'utf8'));
        assert.equal(obsIndex.records.length, 1);
        assert.equal(obsIndex.records[0].host, row.expectedHost, `${row.name}: observation-record host`);
      });

      await st.test('skill-telemetry-record.js', () => {
        const skillBase = {
          session_id: sessionId,
          cwd: repo,
          tool_name: 'Skill',
          tool_use_id: 'call-1',
          tool_input: { name: 'tdd' },
        };
        runHook(claudeTel, { ...skillBase, hook_event_name: 'PreToolUse' }, repo, env);
        runHook(claudeTel, { ...skillBase, hook_event_name: 'PostToolUse', tool_response: { exitCode: 0 } }, repo, env);
        runHook(claudeTel, { session_id: sessionId, cwd: repo, hook_event_name: 'Stop' }, repo, env);

        const telemetryProbe = spawnSync(process.execPath, [
          '-e',
          "const t = require('./hooks/scripts/lib/telemetry'); console.log(JSON.stringify(t.readEvents(t.telemetryFile(process.argv[1], { cwd: process.argv[1] }))));",
          repo,
        ], { cwd: ROOT, env, encoding: 'utf8' });
        assert.equal(telemetryProbe.status, 0, telemetryProbe.stderr);
        const events = JSON.parse(telemetryProbe.stdout);
        assert.equal(events.length, 3, `${row.name}: expected 3 telemetry events`);
        for (const ev of events) {
          assert.equal(ev.host, row.expectedHost, `${row.name}: telemetry ${ev.event} host`);
        }
      });

      await st.test('detectActivePlatform', () => {
        const platformProbe = spawnSync(process.execPath, [
          '-e',
          "const s = require('./hooks/scripts/lib/harness-state'); console.log(s.detectActivePlatform(process.argv[1]));",
          repo,
        ], { cwd: ROOT, env, encoding: 'utf8' });
        assert.equal(platformProbe.status, 0, platformProbe.stderr);
        assert.equal(platformProbe.stdout.trim(), row.expectedPlatform, `${row.name}: detectActivePlatform`);
      });
    });
  }
});

test('the user hooks of Codex, which get no PLUGIN_ROOT, are known by their place (#751)', t => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-user-hooks-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const codex = path.join(base, '.codex');
  const host = (folder, env) => {
    for (const dir of ['hooks/scripts', 'scripts/lib']) fs.cpSync(path.join(ROOT, dir), path.join(folder, dir), { recursive: true });
    const probe = spawnSync(process.execPath, ['-e', "console.log(require(process.argv[1]).detectHost({ session_id: 's' }))", path.join(folder, 'hooks/scripts/lib/harness-state.js')],
      { cwd: base, encoding: 'utf8', env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot || '', HOME: base, USERPROFILE: base, CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'cli', CODEX_THREAD_ID: 't', ...env } });
    assert.equal(probe.status, 0, probe.stderr);
    return probe.stdout.trim();
  };
  assert.equal(host(path.join(codex, 'harness-everything', 'runtime'), { CODEX_HOME: codex }), 'codex');
  assert.equal(host(path.join(codex, 'harness-everything', 'runtime'), {}), 'codex', 'the usual folder');
  assert.equal(host(path.join(base, 'project-hooks'), { CODEX_HOME: codex }), 'claude', 'project hooks of Claude Code inside Codex');
});

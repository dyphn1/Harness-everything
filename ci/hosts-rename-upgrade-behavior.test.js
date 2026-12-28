'use strict';

// Rename batch 1: `harness doctor` reports old names without changing a file, and an upgrade
// replaces hooks and agents that were installed under an old name.

const assert = require('assert');
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const { mergeHarnessHooks } = require('../scripts/lib/claude-hooks');
const skills = require('../scripts/lib/skills');
const manifest = require('../scripts/lib/manifest');
const { loadRenameMap, renamedHookId } = require('../scripts/lib/rename-map');
const { nameProbes, problemLines } = require('../v2/lib/probes');
const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'rename-upgrade-')));
test.after(() => fs.rmSync(temp, { recursive: true, force: true }));

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  return file;
}
function snapshot(dir) {
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())
    .map(entry => path.join(entry.parentPath || entry.path, entry.name)).sort()
    .map(file => [file, fs.readFileSync(file, 'utf8')]);
}
// Stands for a later release in which these four things are renamed.
const map = {
  ...loadRenameMap(),
  skills: { 'zoom-out': 'approach-reassess' },
  hooks: { 'boundary-guard': 'context-read-remind' },
  coreScripts: { 'kernel-router': 'prompt-route' },
  agents: { 'fable-verifier': 'reviewer' }
};

test('the map loads from the source and the packaged layout', () => {
  assert.strictEqual(loadRenameMap().skills['zoom-out'], 'approach-reassess');
  assert.deepStrictEqual(loadRenameMap(path.join(root, 'plugins/harness-everything')), loadRenameMap());
  assert.deepStrictEqual(loadRenameMap(temp).skills, {});
  assert.strictEqual(renamedHookId('harness:pre:boundary-guard', map), 'harness:pre:context-read-remind');
  for (const id of ['other:pre:boundary-guard', 'harness:pre:action-gate', 'boundary-guard', undefined]) assert.strictEqual(renamedHookId(id, map), null);
});

test('an upgrade replaces renamed hooks and leaves foreign entries alone', () => {
  const foreign = { id: 'other:pre:boundary-guard', hooks: [{ type: 'command', command: 'node mine.js' }] };
  const plain = { matcher: 'Bash', hooks: [{ type: 'command', command: 'echo hi' }] };
  const config = { hooks: {
    PreToolUse: [foreign, { id: 'harness:pre:boundary-guard', hooks: [] }, plain],
    UserPromptSubmit: [{ id: 'harness:pre:kernel-router', hooks: [] }],
    Stop: [{ id: 'harness:stop:boundary-guard', hooks: [] }]
  } };
  // The renamed hook also moves to another event here, so cleaning only its new event is not enough.
  const next = { PreToolUse: [{ id: 'harness:pre:context-read-remind', hooks: [] }], SessionStart: [{ id: 'harness:pre:prompt-route', hooks: [] }] };
  mergeHarnessHooks(config, next, map);
  mergeHarnessHooks(config, next, map);
  assert.deepStrictEqual(config.hooks, {
    PreToolUse: [foreign, plain, next.PreToolUse[0]],
    Stop: [{ id: 'harness:stop:boundary-guard', hooks: [] }],
    SessionStart: next.SessionStart
  }, 'an old id stays while its replacement is not shipped');
});

test('an upgrade sets aside only agents the installer recorded', () => {
  const source = path.join(temp, 'package');
  write(path.join(source, '.claude-plugin/plugin.json'), { name: 'harness-everything' });
  write(path.join(source, 'skills/workflow/team-run/SKILL.md'), '---\nname: team-run\ndescription: x\n---\n');
  write(path.join(source, 'skills/workflow/team-run/agents/reviewer.md'), '---\nname: reviewer\n---\nnew\n');
  const install = (name, tracked) => {
    const target = { path: path.join(temp, name, 'agents'), manifestPath: path.join(temp, name, 'manifest.json'), label: '' };
    const old = write(path.join(target.path, 'fable-verifier.md'), 'old, edited by the user\n');
    if (tracked) manifest.recordAgentInstall(target.manifestPath, '1.0.0', 'fable-verifier', old);
    skills.installAgentsToTarget({ target, harnessSourceDir: source, packageVersion: '2.0.0', renameMap: map });
    return { files: fs.readdirSync(target.path).sort(), recorded: manifest.readManifest(target.manifestPath).agents.map(agent => agent.id), old };
  };
  const ours = install('ours', true);
  assert.deepStrictEqual(ours.files, ['fable-verifier.md.replaced', 'reviewer.md']);
  assert.deepStrictEqual(ours.recorded, ['reviewer']);
  assert.strictEqual(fs.readFileSync(`${ours.old}.replaced`, 'utf8'), 'old, edited by the user\n');
  assert.deepStrictEqual(install('foreign', false).files, ['fable-verifier.md', 'reviewer.md']);
});

test('only agents the installer recorded are added to .gitignore', () => {
  const workspace = path.join(temp, 'ignore');
  const recorded = write(path.join(workspace, '.claude/agents/reviewer.md'), 'ours\n');
  write(path.join(workspace, '.claude/agents/coordinator.md'), '---\nname: coordinator\n---\nwritten by the user\n');
  const claude = require('../hooks/scripts/lib/platforms/claude');
  assert.deepStrictEqual(claude.getIgnorePatterns(workspace), ['.claude/harness-everything/']);
  manifest.recordAgentInstall(manifest.getManifestPath(path.join(workspace, '.claude')), '1.0.0', 'reviewer', recorded);
  assert.deepStrictEqual(claude.getIgnorePatterns(workspace), ['.claude/harness-everything/', '.claude/agents/reviewer.md']);
});

test('a skill requested by its old name installs under the new one', () => {
  const source = path.join(temp, 'package');
  write(path.join(source, 'skills/learning/approach-reassess/SKILL.md'), '---\nname: approach-reassess\ndescription: x\nmetadata:\n  alias: zoom-out\n---\n');
  assert.strictEqual(skills.currentSkillId(source, 'zoom-out'), 'approach-reassess');
  assert.strictEqual(skills.currentSkillId(source, 'team-run'), 'team-run');
  assert.strictEqual(skills.currentSkillId(source, 'nothing'), null);
});

test('doctor reports each kind of old name once the new one ships, and changes nothing', () => {
  const home = path.join(temp, 'home');
  const cwd = path.join(temp, 'project');
  const packageRoot = path.join(temp, 'package');
  fs.mkdirSync(cwd, { recursive: true });
  const present = write(path.join(home, 'harness', 'present.js'), '');
  const gone = path.join(home, 'harness', 'gone.js');
  write(path.join(home, '.claude/settings.json'), {
    env: { HARNESS_SYSTEM_ONE_MODE: 'live', HARNESS_STATE_HOME: 'x' },
    permissions: { allow: ['Skill(harness-everything:zoom-out)', 'Skill(zoom-out-of-map)', 'Bash(npm test)'] },
    hooks: { PreToolUse: [{ id: 'harness:pre:boundary-guard', hooks: [{ type: 'command', command: `node "${present}"` }, { type: 'command', command: `node "${gone}"` }] }] }
  });
  write(path.join(home, '.claude/agents/fable-verifier.md'), 'old\n');
  const run = env => Object.fromEntries(nameProbes({ home, cwd, env, packageRoot, map }).map(probe => [probe.id, probe]));

  const before = snapshot(home);
  let result = run({ FABLE_HOST_ID: 'h' });
  assert.match(result['old-variable-names'].message, /FABLE_HOST_ID -> HARNESS_HOST_ID \(the environment\); HARNESS_SYSTEM_ONE_MODE -> HARNESS_PREDICTOR_MODE/);
  assert.match(result['old-skill-names'].message, /^zoom-out -> approach-reassess \([^;]*\)\. /);
  assert.ok(result['missing-hook-files'].message.startsWith(gone), result['missing-hook-files'].message);
  assert.ok(!result['missing-hook-files'].message.includes('present.js'));
  assert.strictEqual(result['old-agent-files'].ok, false);
  assert.strictEqual(result['old-hook-ids'].ok, true, 'the new hook is not shipped yet');
  write(path.join(packageRoot, 'hooks/scripts/context-read-remind.js'), '');
  result = run({});
  assert.strictEqual(result['old-hook-ids'].ok, false);
  for (const probe of Object.values(result)) assert.match(probe.message, /\. (?:Run harness|Rename|Update Harness)/, 'each probe names a fix');
  assert.deepStrictEqual(snapshot(home), before);
  assert.ok(!problemLines({ home }).some(line => /->/.test(line)), 'a session start does not repeat old names');
});

test('harness doctor is clean on an empty machine and fails on an old variable', () => {
  const home = path.join(temp, 'empty');
  fs.mkdirSync(home);
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(?:HARNESS_|FABLE_|CODEX_)/.test(name)));
  Object.assign(env, { HOME: home, USERPROFILE: home });
  const doctor = extra => spawnSync(process.execPath, [path.join(root, 'bin/cli.js'), 'doctor'], { cwd: home, env: { ...env, ...extra }, encoding: 'utf8' });
  const clean = doctor({});
  assert.strictEqual(clean.status, 0, clean.stdout + clean.stderr);
  assert.match(clean.stdout, /^ok {3}codex-hook-runtime$/m);
  const old = doctor({ HARNESS_SYSTEM_ONE_MODE: 'live' });
  assert.strictEqual(old.status, 1);
  assert.match(old.stdout, /^WARN old-variable-names: HARNESS_SYSTEM_ONE_MODE -> HARNESS_PREDICTOR_MODE/m);
  assert.deepStrictEqual(fs.readdirSync(home), []);
});

test('doctor reports Claude _npx hooks whether present or gone, skips foreign _npx commands, and changes nothing', () => {
  const home = path.join(temp, 'npx-home');
  const cwd = path.join(temp, 'npx-project');
  const packageRoot = path.join(temp, 'package');
  fs.mkdirSync(cwd, { recursive: true });

  const npxPresent = write(path.join(home, '_npx', 'abc', 'node_modules', 'harness-everything', 'hooks', 'scripts', 'action-gate.js'), '');
  const npxGone = path.join(home, '_npx', 'def', 'node_modules', 'harness-everything', 'hooks', 'scripts', 'stop-gate.js');
  const normalGone = path.join(home, 'harness', 'gone.js');
  const foreignNpx = write(path.join(home, '_npx', 'other', 'node_modules', 'some-tool', 'hook.js'), '');

  write(path.join(home, '.claude', 'settings.json'), {
    hooks: {
      PreToolUse: [
        { id: 'harness:pre:action-gate', hooks: [{ type: 'command', command: `node "${npxPresent}"` }] },
        { matcher: 'Bash', hooks: [{ type: 'command', command: `node "${foreignNpx}"` }] },
      ],
    },
  });
  write(path.join(cwd, '.claude', 'settings.local.json'), {
    hooks: {
      Stop: [{ id: 'harness:stop:stop-gate', hooks: [{ type: 'command', command: `node "${npxGone}"` }] }],
      PreToolUse: [{ id: 'harness:pre:gone', hooks: [{ type: 'command', command: `node "${normalGone}"` }] }],
    },
  });

  const beforeHome = snapshot(home);
  const beforeCwd = snapshot(cwd);
  const result = Object.fromEntries(nameProbes({ home, cwd, env: {}, packageRoot, map }).map(probe => [probe.id, probe]));

  assert.ok(result['npx-cache-hooks'], 'npx-cache-hooks probe must exist');
  assert.strictEqual(result['npx-cache-hooks'].ok, false);
  assert.ok(result['npx-cache-hooks'].message.includes(npxPresent), result['npx-cache-hooks'].message);
  assert.ok(result['npx-cache-hooks'].message.includes(npxGone), result['npx-cache-hooks'].message);
  assert.ok(!result['npx-cache-hooks'].message.includes(normalGone), 'non-_npx gone hook must not be in npx-cache-hooks');
  assert.ok(!result['npx-cache-hooks'].message.includes(foreignNpx), 'foreign _npx hook without Harness must not be reported');
  assert.match(result['npx-cache-hooks'].message, /\. Run harness plugin-sync --host claude.*remove/i);

  assert.strictEqual(result['missing-hook-files'].ok, false);
  assert.ok(result['missing-hook-files'].message.includes(normalGone), result['missing-hook-files'].message);
  assert.ok(!result['missing-hook-files'].message.includes(npxGone), 'gone Claude _npx hook must not be duplicated in missing-hook-files');
  assert.ok(!result['missing-hook-files'].message.includes(foreignNpx));

  const doctorRes = spawnSync(process.execPath, [path.join(root, 'bin/cli.js'), 'doctor'], {
    cwd,
    env: { ...process.env, HOME: home, USERPROFILE: home },
    encoding: 'utf8',
  });
  assert.strictEqual(doctorRes.status, 1);
  assert.match(doctorRes.stdout, /^WARN npx-cache-hooks:/m);
  assert.deepStrictEqual(snapshot(home), beforeHome);
  assert.deepStrictEqual(snapshot(cwd), beforeCwd);
});

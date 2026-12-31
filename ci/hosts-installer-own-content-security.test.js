#!/usr/bin/env node
'use strict';
// Install and uninstall change only what Harness wrote. Each case is content of a user that was lost before.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const CLI = path.resolve(__dirname, '..', 'bin', 'cli.js');
const AUTHOR = '---\nname: mine\ndescription: x\nmetadata:\n  author: Miya Daniel\n---\n';

function setup(t) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-own-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const repo = path.join(dir, 'repo');
  fs.mkdirSync(repo);
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: repo }).status, 0);
  const env = { ...process.env, HOME: dir, USERPROFILE: dir, CODEX_HOME: path.join(dir, '.codex'), APPDATA: path.join(dir, 'appdata'), HARNESS_STATE_HOME: path.join(dir, 'state'), HARNESS_WORKSPACE_ROOT: repo };
  for (const key of ['CLAUDE_CONFIG_DIR', 'CLAUDE_PLUGIN_ROOT']) delete env[key];
  return {
    dir,
    repo,
    put: (file, text) => { const full = path.join(repo, file); fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, text); },
    read: (file) => fs.readFileSync(path.join(repo, file), 'utf8'),
    has: (file) => fs.existsSync(path.join(repo, file)),
    run: (...args) => spawnSync(process.execPath, [CLI, ...args], { cwd: repo, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }),
  };
}
const ok = (r) => assert.equal(r.status, 0, r.stdout + r.stderr);

test('text before and after the guidance stays byte for byte', (t) => {
  for (const [host, file] of [['--codex', 'AGENTS.md'], ['--cursor', '.cursorrules']]) {
    for (const [before, after] of [['own\r\n', 'later\r\n'], ['own\n\n', '- own bullet\n'], ['own', '# Own title\ntext']]) {
      const s = setup(t);
      s.put(file, before);
      ok(s.run('install', host, '--no-skills', '-y'));
      assert.match(s.read(file), /Harness OS Guidance/);
      fs.appendFileSync(path.join(s.repo, file), after);
      ok(s.run('uninstall', '--local'));
      const text = s.read(file);
      assert.ok(text.startsWith(before) && text.endsWith(after), JSON.stringify(text));
      assert.ok(text.length <= before.length + after.length + 1, JSON.stringify(text));
    }
  }
});

test('guidance with an unknown end is left alone and named', (t) => {
  const s = setup(t);
  const text = 'own\n# Harness OS Guidance (Advisory)\nsomething else\nmine\n';
  s.put('AGENTS.md', text);
  const r = s.run('uninstall', '--local');
  ok(r);
  assert.equal(s.read('AGENTS.md'), text);
  assert.match(r.stdout + r.stderr, /by hand/);
});

test('own files in .harness/ stay, also behind a link', (t) => {
  const s = setup(t);
  s.put('.harness/skills/me/SKILL.md', 'mine');
  s.put('.harness/manifest.json', '{"package":"other"}');
  ok(s.run('uninstall', '--local', '--skills', '-y'));
  assert.ok(s.has('.harness/skills/me/SKILL.md') && s.has('.harness/manifest.json'));

  const linked = setup(t);
  const outside = path.join(linked.dir, 'outside');
  fs.mkdirSync(path.join(outside, 'skills', 'tdd'), { recursive: true });
  fs.writeFileSync(path.join(outside, 'skills', 'tdd', 'SKILL.md'), AUTHOR);
  fs.symlinkSync(outside, path.join(linked.repo, '.harness'), process.platform === 'win32' ? 'junction' : 'dir');
  ok(linked.run('uninstall', '--local', '--skills', '-y'));
  assert.ok(fs.existsSync(path.join(outside, 'skills', 'tdd', 'SKILL.md')));
});

test('own hooks stay, also beside an old hook of ours without an id', (t) => {
  const s = setup(t);
  const own = { type: 'command', command: 'echo /tmp/harness-everything/hooks/own.js' };
  s.put('.claude/settings.json', JSON.stringify({ hooks: {
    Stop: [{ hooks: [own] }],
    PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'node "/x/harness-everything/hooks/scripts/stop-gate.js"' }, own] }],
  } }));
  ok(s.run('uninstall', '--local'));
  assert.deepEqual(JSON.parse(s.read('.claude/settings.json')).hooks, { Stop: [{ hooks: [own] }], PreToolUse: [{ matcher: 'Bash', hooks: [own] }] });
});

test('other skills of the same author stay', (t) => {
  const s = setup(t);
  s.put('.agents/skills/my-own/SKILL.md', AUTHOR);
  s.put('.agents/skills/tdd/SKILL.md', AUTHOR);
  ok(s.run('uninstall', '--local', '--skills', '-y'));
  assert.ok(s.has('.agents/skills/my-own/SKILL.md'));
  assert.ok(!s.has('.agents/skills/tdd/SKILL.md'), 'an old copy of a shipped skill still goes');
});

test('install keeps an own skill with the name of ours', (t) => {
  const s = setup(t);
  s.put('.claude/skills/tdd/SKILL.md', 'my own tdd');
  const r = s.run('install', '--claude', '--local', '-y');
  ok(r);
  assert.equal(s.read('.claude/skills/tdd/SKILL.md'), 'my own tdd');
  assert.match(r.stdout + r.stderr, /Kept your own skill/);
  assert.ok(s.has('.claude/skills/code-review/SKILL.md'));
});

test('verify-install looks at the hooks and not at the text of the file', (t) => {
  const s = setup(t);
  ok(s.run('install', '--claude', '--no-skills', '-y'));
  ok(s.run('verify-install'));
  s.put('.claude/settings.json', '{"hooks":{},"note":"harness-everything"}');
  assert.equal(s.run('verify-install').status, 1);
  for (const option of ['--root', '--manifest']) assert.match(s.run('verify-install', option).stderr, /needs a path/);
});

test('the lists of shipped names and texts hold everything that ships now', () => {
  const { isShippedCommand, isShippedGuidance, isShippedAgent } = require('../scripts/lib/shipped');
  const { advisoryInstructions } = require('../scripts/lib/advisory-text');
  assert.ok(isShippedGuidance(advisoryInstructions.trim()), 'add the SHA-256 of the new guidance to scripts/lib/shipped.js');
  for (const file of fs.readdirSync(path.join(__dirname, '..', 'skills/workflow/team-run/agents'))) {
    if (file.endsWith('.md')) assert.ok(isShippedAgent(fs.readFileSync(path.join(__dirname, '..', 'skills/workflow/team-run/agents', file), 'utf8')), `add the SHA-256 of ${file} and its prior release versions to scripts/lib/shipped.js`);
  }
  for (const group of Object.values(require('../hooks/hooks.json').hooks).flat()) {
    for (const hook of group.hooks) assert.ok(isShippedCommand(hook, group), `add the script of ${group.id} to scripts/lib/shipped.js: ${hook.command}`);
  }
});

test('install updates a recorded older agent and verify-install names an edited agent', (t) => {
  const s = setup(t);
  ok(s.run('install', '--claude', '--local', '-y'));
  const file = '.claude/agents/coordinator.md';
  const full = path.join(s.repo, file);
  const current = fs.readFileSync(full, 'utf8');
  const old = current.replace('\n## Router-plan boundary\n', '\n## Previous shipped boundary\n');
  const hash = require('node:crypto').createHash('sha256').update(old.replace(/\r\n/g, '\n')).digest('hex');
  const manifest = require('../scripts/lib/manifest');
  const manifestPath = manifest.getManifestPath(path.join(s.repo, '.claude'));
  const data = manifest.readManifest(manifestPath);
  data.agents.find(agent => agent.filePath === full).sha256 = hash;
  fs.writeFileSync(full, old);
  manifest.writeManifest(manifestPath, data);
  const staleAgent = s.run('verify-install');
  assert.notEqual(staleAgent.status, 0);
  assert.match(staleAgent.stdout + staleAgent.stderr, /STALE agent: coordinator\.md is from an older version/);
  ok(s.run('install', '--claude', '--local', '-y'));
  assert.equal(fs.readFileSync(full, 'utf8'), fs.readFileSync(path.join(__dirname, '..', 'skills/workflow/team-run/agents/coordinator.md'), 'utf8'));

  fs.appendFileSync(full, '\nMy rule\n');
  const edited = fs.readFileSync(full, 'utf8');
  const verified = s.run('verify-install');
  assert.equal(verified.status, 0, 'the own text of the user is no broken installation');
  assert.match(verified.stderr, /NOTE agent coordinator\.md was changed by hand/);
  ok(s.run('install', '--claude', '--local', '-y'));
  assert.equal(fs.readFileSync(full, 'utf8'), edited);
});

test('project and global guidance give a local route and an offline fallback', () => {
  const { advisoryInstructions, buildCodexGlobalContent } = require('../scripts/lib/advisory-text');
  for (const text of [advisoryInstructions, buildCodexGlobalContent()]) {
    assert.match(text, /MUST .*rout.*before broad mutation/);
    assert.match(text, /harness next "<summary>".*npx --offline harness-everything next "<summary>"/);
    assert.match(text, /report .*unavailable.*prompt-route\.js/);
  }
});

test('current and previous guidance go, and changed guidance stays with a warning', (t) => {
  const { advisoryInstructions } = require('../scripts/lib/advisory-text');
  const s = setup(t);
  const previous = advisoryInstructions.replace(/^1\. MUST route .*$/m,
    `1. MUST route before broad mutation; run \`npx harness-everything next "<Brief summary of user's prompt>"\` when terminal execution is available and no equivalent routing state was injected.`);
  s.put('AGENTS.md', `own\n${previous}between\n${advisoryInstructions}end\n`);
  ok(s.run('uninstall', '--local'));
  assert.equal(s.read('AGENTS.md'), 'own\nbetween\nend\n');

  const changed = `own\n${advisoryInstructions.replace('## 📣', 'my line\n## 📣')}end\n`;
  s.put('AGENTS.md', changed);
  const r = s.run('uninstall', '--local');
  assert.equal(s.read('AGENTS.md'), changed);
  assert.match(r.stdout + r.stderr, /by hand/);
});

test('a hook that the user added to our group survives update and uninstall, with the format of the file', (t) => {
  const s = setup(t);
  s.put('.claude/settings.json', '{\r\n    "own": true\r\n}\r\n');
  ok(s.run('install', '--claude', '--no-skills', '-y'));
  const config = JSON.parse(s.read('.claude/settings.json'));
  config.hooks.Stop[0].hooks.push({ type: 'command', command: 'echo own' });
  s.put('.claude/settings.json', JSON.stringify(config));
  ok(s.run('install', '--claude', '--no-skills', '-y'));
  assert.match(s.read('.claude/settings.json'), /echo own/);
  ok(s.run('uninstall', '--local'));
  assert.deepEqual(JSON.parse(s.read('.claude/settings.json')), { own: true, hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo own' }] }] } });

  s.put('.claude/settings.json', '{\r\n    "own": true\r\n}\r\n');
  ok(s.run('install', '--claude', '--no-skills', '-y'));
  ok(s.run('uninstall', '--local'));
  assert.equal(s.read('.claude/settings.json'), '{\r\n    "own": true\r\n}\r\n');
});

test('a changed global agent is set aside by an update and kept by an uninstall', (t) => {
  const s = setup(t);
  ok(s.run('install', '--codex', '--global', '--no-skills', '-y'));
  ok(s.run('verify-install', '--global'));
  const file = fs.readdirSync(s.dir, { recursive: true }).find((name) => name.endsWith('harness.agent.md'));
  const full = path.join(s.dir, file);
  fs.appendFileSync(full, 'mine\n');
  ok(s.run('install', '--codex', '--global', '--no-skills', '-y'));
  assert.match(fs.readFileSync(`${full}.replaced`, 'utf8'), /mine\n$/);
  fs.appendFileSync(full, 'mine\n');
  ok(s.run('uninstall', '--global'));
  assert.match(fs.readFileSync(full, 'utf8'), /mine\n$/);
});

test('an own skill behind a link of ours, and an own link, stay', (t) => {
  const s = setup(t);
  ok(s.run('install', '--claude', '--symlink', '-y'));
  const canonical = fs.realpathSync.native(path.join(s.repo, '.claude/skills/tdd'));
  fs.rmSync(canonical, { recursive: true });
  fs.mkdirSync(canonical);
  fs.writeFileSync(path.join(canonical, 'SKILL.md'), 'my own tdd');
  ok(s.run('install', '--claude', '--symlink', '-y'));
  ok(s.run('uninstall', '--local', '--skills', '-y'));
  assert.equal(fs.readFileSync(path.join(canonical, 'SKILL.md'), 'utf8'), 'my own tdd');

  const other = setup(t);
  const outside = path.join(other.dir, 'outside');
  fs.mkdirSync(outside);
  fs.mkdirSync(path.join(other.repo, '.claude/skills'), { recursive: true });
  fs.symlinkSync(outside, path.join(other.repo, '.claude/skills/tdd'), process.platform === 'win32' ? 'junction' : 'dir');
  ok(other.run('install', '--claude', '--local', '-y'));
  assert.equal(fs.realpathSync.native(path.join(other.repo, '.claude/skills/tdd')), outside);
});

test('old folders and the old block in .gitignore give up only what is ours', (t) => {
  const s = setup(t);
  s.put('.claude/harness-everything/skills/mine/SKILL.md', 'mine');
  s.put('.harness/manifest.json', '{"notes":["harness-everything"]}');
  s.put('.gitignore', 'own\r\n# Harness OS Auto-generated Ignore Rules\r\n.claude/harness-everything/\r\nprivate.txt\r\n');
  ok(s.run('install', '--claude', '--no-skills', '-y'));
  assert.equal(s.read('.gitignore'), 'own\r\nprivate.txt\r\n');
  ok(s.run('uninstall', '--local'));
  assert.ok(s.has('.claude/harness-everything/skills/mine/SKILL.md') && s.has('.harness/manifest.json'));
});

test('verify-install does not believe a label', (t) => {
  for (const [file, text] of [
    ['.claude/settings.json', '{"hooks":{"Stop":[{"id":"harness:pre:bootstrap","hooks":[]}]}}'],
    ['.claude/settings.json', '{"hooks":{"Stop":[{"hooks":[{"command":"node \\"/nowhere/harness-everything/hooks/scripts/stop-gate.js\\""}]}]}}'],
    ['AGENTS.md', 'Harness OS Guidance (Advisory) is missing.\n'],
  ]) {
    const s = setup(t);
    s.put(file, text);
    assert.equal(s.run('verify-install').status, 1, text);
  }
  const s = setup(t);
  ok(s.run('install', '--claude', '--local', '-y'));
  assert.doesNotMatch(s.run('verify-install').stderr, /no hooks of Harness/);
  s.put('.claude/settings.json', '{}');
  assert.match(s.run('verify-install').stderr, /no hooks of Harness/);
});

test('a command that only names our script is not ours', (t) => {
  const { isShippedCommand } = require('../scripts/lib/shipped');
  const script = '/x/harness-everything/hooks/scripts/stop-gate.js';
  for (const command of [`echo ${script}`, `node "${script}.bak"`, `node "${script}" && echo own`, `cat "${script}"`]) assert.equal(isShippedCommand({ command }, { id: 'harness:x' }), false, command);
  for (const command of [`node "${script}"`, `node ${script}`, `node "${script}" --claude`, 'node d:/GitHub/harness-skills/hooks/scripts/stop-gate.js', 'node "C:\\x\\harness-everything\\hooks\\scripts\\stop-gate.js"']) assert.equal(isShippedCommand({ command }, {}), true, command);
  const s = setup(t);
  s.put('.claude/settings.json', JSON.stringify({ hooks: { Stop: [{ id: 'harness:x', hooks: [{ command: `echo "${path.join(__dirname, '..', 'hooks', 'scripts', 'action-gate.js')}"` }] }] } }));
  assert.equal(s.run('verify-install').status, 1);
});

test('an update takes out a hook of ours that does not ship any more', (t) => {
  const s = setup(t);
  const own = { type: 'command', command: 'echo own' };
  s.put('.claude/settings.json', JSON.stringify({ hooks: { UserPromptSubmit: [
    { id: 'harness:pre:tier-router', hooks: [{ type: 'command', command: 'node "/old/harness-everything/scripts/tier-router.js"' }, own] },
    { id: 'mine', hooks: [own] },
  ] } }));
  ok(s.run('install', '--claude', '--no-skills', '-y'));
  const groups = JSON.parse(s.read('.claude/settings.json')).hooks.UserPromptSubmit;
  assert.doesNotMatch(JSON.stringify(groups), /tier-router/);
  assert.equal(JSON.stringify(groups).match(/prompt-route\.js/g).length, 1);
  assert.equal(JSON.stringify(groups).match(/echo own/g).length, 2);
});

test('reinstall removes only legacy Harness commands from groups without an id', (t) => {
  const s = setup(t);
  const file = '.claude/settings.json';
  const legacy = { type: 'command', command: 'node "/legacy/skills/harness-everything/scripts/tier-router.js"' };
  const own = { type: 'command', command: legacy.command + ' && echo own' };
  const foreign = { id: 'mine', hooks: [legacy] };
  s.put(file, JSON.stringify({ hooks: { UserPromptSubmit: [
    { hooks: [legacy] },
    { matcher: 'mine', hooks: [legacy, own] },
    foreign,
  ] } }));
  ok(s.run('install', '--claude', '--no-skills', '-y'));
  const groups = JSON.parse(s.read(file)).hooks.UserPromptSubmit;
  assert.deepEqual(groups.filter(group => !group.id), [{ matcher: 'mine', hooks: [own] }]);
  assert.deepEqual(groups.find(group => group.id === 'mine'), foreign);
  assert.equal(JSON.stringify(groups).match(/prompt-route\.js/g).length, 1);
  ok(s.run('install', '--claude', '--no-skills', '-y'));
  assert.deepEqual(JSON.parse(s.read(file)).hooks.UserPromptSubmit, groups);
});

test('a redirected link, a changed agent and a changed rule file stay', (t) => {
  const s = setup(t);
  ok(s.run('install', '--claude', '--continue', '--symlink', '-y'));
  const outside = path.join(s.dir, 'outside');
  fs.mkdirSync(outside);
  const link = path.join(s.repo, '.claude/skills/tdd');
  fs.rmSync(link, { recursive: true });
  fs.symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir');
  const agent = `.claude/agents/${fs.readdirSync(path.join(s.repo, '.claude/agents'))[0]}`;
  fs.appendFileSync(path.join(s.repo, agent), 'mine\n');
  const rule = '.continue/rules/harness.md';
  s.put(rule, s.read(rule).replace('alwaysApply: true', 'alwaysApply: false'));
  ok(s.run('install', '--claude', '--symlink', '-y'));
  assert.equal(fs.realpathSync.native(link), outside);
  ok(s.run('uninstall', '--local', '--skills', '-y'));
  assert.equal(fs.realpathSync.native(link), outside);
  assert.match(s.read(`${agent}.replaced`), /mine\n$/);
  ok(s.run('install', '--claude', '--local', '-y'));
  fs.appendFileSync(path.join(s.repo, agent), 'second\n');
  ok(s.run('uninstall', '--local', '--skills', '-y'));
  assert.match(s.read(`${agent}.replaced`), /mine\n$/);
  assert.match(s.read(`${agent}.replaced-2`), /second\n$/);
  assert.match(s.read(rule), /alwaysApply: false/);
});

test('an unchanged rule file and agents go', (t) => {
  const s = setup(t);
  ok(s.run('install', '--claude', '--continue', '--local', '-y'));
  ok(s.run('uninstall', '--local', '--skills', '-y'));
  assert.ok(!s.has('.continue/rules/harness.md') && !s.has('.claude/agents'));
});

test('our author alone does not make an old folder ours, and an empty manifest is no install', (t) => {
  const s = setup(t);
  s.put('.claude/harness-everything/skills/mine/SKILL.md', AUTHOR);
  s.put('.gitignore', '# Harness OS Auto-generated Ignore Rules\n.harness/\nmy-harness.log\n');
  ok(s.run('install', '--claude', '--no-skills', '-y'));
  ok(s.run('uninstall', '--local'));
  assert.ok(s.has('.claude/harness-everything/skills/mine/SKILL.md'));
  assert.equal(s.read('.gitignore'), 'my-harness.log\n');
  s.put('.claude/harness-everything/manifest.json', '{"package":"harness-everything","skills":[],"agents":[]}');
  assert.equal(s.run('verify-install').status, 1);
});

test('the options alone say where uninstall works, whatever is installed', (t) => {
  // options: [project hooks, project skills, home hooks, home skills] that are removed
  const cases = {
    '-y': [1, 1, 0, 0], '--local -y': [1, 1, 0, 0], '--global -y': [0, 0, 1, 1], '--local --global -y': [1, 1, 1, 1],
    '--skills': [0, 1, 0, 0], '--local': [1, 0, 0, 0], '--global': [0, 0, 1, 0], '--local --skills': [1, 1, 0, 0],
    '--global --skills': [0, 0, 1, 1], '--global --skills -y': [0, 0, 1, 1], '--local --global --skills': [1, 1, 1, 1],
  };
  const places = { project: [1, 0], home: [0, 1], both: [1, 1] };
  for (const [place, [inProject, inHome]] of Object.entries(places)) {
    const s = setup(t);
    const install = () => {
      if (inProject) ok(s.run('install', '--claude', '--copy', '-y'));
      if (inHome) ok(s.run('install', '--claude', '--copy', '--global', '-y'));
    };
    const hooks = (dir) => { try { return /action-gate/.test(fs.readFileSync(path.join(dir, '.claude/settings.json'), 'utf8')); } catch { return false; } };
    const state = () => [s.repo, s.dir].flatMap((dir) => [hooks(dir), fs.existsSync(path.join(dir, '.claude/skills/tdd/SKILL.md'))]);
    for (const [options, removed] of Object.entries(cases)) {
      install();
      const before = state();
      assert.deepEqual(before.map(Number), [inProject, inProject, inHome, inHome]);
      ok(s.run('uninstall', ...options.split(' ')));
      assert.deepEqual(state(), before.map((there, i) => there && !removed[i]), `${place}: ${options}`);
    }
  }
});

test('verify-install sees missing skills', (t) => {
  const s = setup(t);
  ok(s.run('install', '--claude', '--copy', '-y'));
  ok(s.run('verify-install'));
  fs.rmSync(path.join(s.repo, '.claude/skills'), { recursive: true });
  assert.equal(s.run('verify-install').status, 1);
});

test('a global install of every host passes its own check', (t) => {
  for (const host of ['--claude', '--continue', '--hermes', '--codex']) {
    const s = setup(t);
    ok(s.run('install', host, '--global', '-y'));
    const r = s.run('verify-install', '--global');
    assert.equal(r.status, 0, `${host}: ${r.stdout}${r.stderr}`);
  }
});

test('Hermes installation record matches the documented project path', (t) => {
  const s = setup(t);
  ok(s.run('install', '--hermes', '--local', '-y'));
  assert.ok(s.has('.hermes/harness-everything/manifest.json'));
  const docs = fs.readFileSync(path.join(__dirname, '../docs/hosts/advisory-hosts.md'), 'utf8');
  assert.match(docs, /\| Hermes \| `\.hermes\.md` \| `\.agents\/skills\/` \| `\.hermes\/harness-everything\/` \|/);
});

test('a file that was there before stays byte for byte, and a file that the installer made goes', (t) => {
  for (const text of ['', '\n', '# AGENTS.md', '# AGENTS.md\n', '# AGENTS.md\n\n', '# AGENTS.md\n\n\n', '# AGENTS.md\r\n\r\n', '# AGENTS.md\nTeam rules\n']) {
    const s = setup(t);
    s.put('AGENTS.md', text);
    ok(s.run('install', '--codex', '--cursor', '--no-skills', '-y'));
    ok(s.run('uninstall', '--local'));
    assert.equal(s.read('AGENTS.md'), text, JSON.stringify(text));
    assert.ok(!s.has('.cursorrules'));
  }
  const s = setup(t);
  ok(s.run('install', '--codex', '--no-skills', '-y'));
  s.put('AGENTS.md', `${s.read('AGENTS.md')}Our rules\n`);
  ok(s.run('uninstall', '--local'));
  assert.equal(s.read('AGENTS.md'), '# AGENTS.md\nOur rules\n');
});

test('a hook that the user added to our group keeps its matcher after an update', (t) => {
  const s = setup(t);
  ok(s.run('install', '--claude', '--no-skills', '-y'));
  const config = JSON.parse(s.read('.claude/settings.json'));
  const group = config.hooks.PreToolUse.find((one) => /action-gate/.test(one.id));
  group.matcher = 'Bash';
  group.hooks.push({ type: 'command', command: 'node my-check.js' });
  s.put('.claude/settings.json', JSON.stringify(config));
  ok(s.run('install', '--claude', '--no-skills', '-y'));
  const groups = JSON.parse(s.read('.claude/settings.json')).hooks.PreToolUse;
  assert.deepEqual(groups.filter((one) => JSON.stringify(one).includes('my-check')), [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'node my-check.js' }] }]);
  assert.match(groups.find((one) => one.id === group.id).matcher, /PowerShell/);
});

// Checklist of 2026-12-27.
test('add without a name installs nothing and shows the names', (t) => {
  const s = setup(t);
  const r = s.run('add');
  ok(r);
  assert.match(r.stdout, /^tdd: /m);
  assert.match(r.stdout, /Nothing was installed/);
  assert.ok(!s.has('.claude') && !s.has('.agents'));
});

test('git sees no skill of a default install, linked or copied', (t) => {
  for (const mode of [[], ['--copy']]) {
    const s = setup(t);
    ok(s.run('install', '--claude', '--local', '-y', ...mode));
    const seen = spawnSync('git', ['status', '--porcelain', '-uall'], { cwd: s.repo, encoding: 'utf8' }).stdout;
    assert.equal(seen.trim(), '?? .claude/settings.json', `${mode}`);
    ok(s.run('uninstall', '--local', '--skills'));
    assert.ok(!/claude\/skills/.test(s.read('.git/info/exclude')));
  }
});

test('uninstall fails when the hooks could not be taken out', (t) => {
  const s = setup(t);
  ok(s.run('install', '--claude', '--no-skills', '-y'));
  s.put('.claude/settings.json', '{ broken');
  const r = s.run('uninstall', '--local');
  assert.equal(r.status, 1);
  assert.doesNotMatch(r.stdout, /\nDone\./);
  assert.match(r.stdout + r.stderr, /settings\.json/);
  assert.equal(s.read('.claude/settings.json'), '{ broken');
});

test('own files beside our references survive an update and an uninstall', (t) => {
  const s = setup(t);
  const refs = '.claude/harness-everything/references';
  ok(s.run('install', '--claude', '--local', '-y'));
  assert.ok(s.has(`${refs}/security-checklist.md`));
  s.put(`${refs}/my-notes.md`, 'mine');
  s.put(`${refs}/team/deep.md`, 'mine too');
  ok(s.run('install', '--claude', '--local', '-y'));
  assert.equal(s.read(`${refs}/my-notes.md`), 'mine');
  ok(s.run('uninstall', '--local', '--skills', '-y'));
  assert.equal(s.read(`${refs}/my-notes.md`), 'mine');
  assert.equal(s.read(`${refs}/team/deep.md`), 'mine too');
  assert.ok(!s.has(`${refs}/security-checklist.md`), 'ours go');
  const { REFERENCE_FILES, isShippedReference } = require('../scripts/lib/manifest');
  const shipped = path.join(__dirname, '..', 'references');
  for (const file of fs.readdirSync(shipped)) assert.ok(REFERENCE_FILES.includes(file) && isShippedReference(fs.readFileSync(path.join(shipped, file), 'utf8')), `${file} would stay after an uninstall; add it and its hash to manifest.js`);
});

test('verify-install fails for a broken record and for missing hooks', (t) => {
  const s = setup(t);
  ok(s.run('install', '--claude', '--local', '-y'));
  ok(s.run('verify-install'));
  const settings = s.read('.claude/settings.json');
  fs.rmSync(path.join(s.repo, '.claude/settings.json'));
  const noHooks = s.run('verify-install');
  assert.equal(noHooks.status, 1, noHooks.stdout);
  assert.match(noHooks.stderr, /no hooks of Harness.*harness(?:\.cmd|-everything@latest)? update/);
  s.put('.claude/settings.json', settings);
  ok(s.run('verify-install'));
  for (const text of ['{broken', 'null', '[]', '{}', '{"skills":"oops"}']) {
    s.put('.claude/harness-everything/manifest.json', text);
    const broken = s.run('verify-install');
    assert.equal(broken.status, 1, `${text}: ${broken.stdout}`);
    assert.match(broken.stderr, /cannot be read/, text);
  }
  for (const mode of [['--copy'], []]) {
    const lost = setup(t);
    ok(lost.run('install', '--claude', '--local', '-y', ...mode));
    lost.put('.claude/harness-everything/manifest.json', '{"package":"harness-everything","skills":[]}');
    assert.equal(lost.run('verify-install').status, 1, `skills that the record does not know ${mode}`);
  }
});

test('one skill for the home folder is there, passes the check and can be removed', (t) => {
  for (const mode of [['--copy'], []]) {
    const s = setup(t);
    const skill = path.join(s.dir, '.agents/skills/tdd/SKILL.md');
    ok(s.run('add', 'tdd', '--global', ...mode));
    assert.ok(fs.existsSync(skill));
    ok(s.run('verify-install', '--global'));
    ok(s.run('uninstall', '--global', '--skills', '-y'));
    assert.ok(!fs.existsSync(skill));
  }
});

test('verify-install ignores Python caches of the source, and sees linked skills without a record', (t) => {
  const { fileTreeHash } = require('../scripts/install-verify');
  const s = setup(t);
  s.put('a/x.py', '1'); s.put('b/x.py', '1'); s.put('b/__pycache__/x.pyc', '2');
  assert.equal(fileTreeHash(path.join(s.repo, 'a')), fileTreeHash(path.join(s.repo, 'b')));
  s.put('b/y.py', '1');
  assert.notEqual(fileTreeHash(path.join(s.repo, 'a')), fileTreeHash(path.join(s.repo, 'b')), 'control');
  ok(s.run('install', '--claude', '--local', '-y'));
  fs.rmSync(path.join(s.repo, '.claude/harness-everything/manifest.json'));
  const lost = s.run('verify-install');
  assert.equal(lost.status, 1, lost.stdout);
  assert.match(lost.stderr, /no manifest/);
});

test('a link that leads nowhere is not overwritten by a kept file', (t) => {
  const { setAside } = require('../scripts/lib/workspace');
  const s = setup(t);
  s.put('note', 'mine');
  const note = path.join(s.repo, 'note');
  try { fs.symlinkSync(path.join(s.repo, 'nowhere'), `${note}.replaced`); } catch (error) { if (error.code === 'EPERM') return; throw error; }
  assert.equal(setAside(note), `${note}.replaced-2`);
  assert.ok(fs.lstatSync(`${note}.replaced`).isSymbolicLink());
});

test('a file of the user with the name of one of ours is kept, whatever leads to it', (t) => {
  const name = 'security-checklist.md';
  for (const kind of ['changed file', 'linked installation folder', 'file in place of the folder']) {
    const s = setup(t);
    const home = path.join(s.repo, '.claude/harness-everything');
    ok(s.run('install', '--claude', '--local', '-y'));
    if (kind === 'linked installation folder') {
      fs.renameSync(home, path.join(s.dir, 'elsewhere'));
      fs.symlinkSync(path.join(s.dir, 'elsewhere'), home, process.platform === 'win32' ? 'junction' : 'dir');
    }
    const mine = path.join(home, 'references', ...(kind === 'file in place of the folder' ? [] : [name]));
    const write = () => { fs.rmSync(mine, { recursive: true, force: true }); fs.writeFileSync(mine, 'mine'); };
    write();
    const update = s.run('install', '--claude', '--local', '-y');
    ok(update);
    assert.match(update.stdout, /Kept your own file under another name/, kind);
    assert.equal(fs.readFileSync(`${mine}.replaced`, 'utf8'), 'mine', `${kind}: update`);
    assert.match(fs.readFileSync(path.join(home, 'references', name), 'utf8'), /Security/, `${kind}: ours is there again`);
    write();
    ok(s.run('uninstall', '--local', '--skills', '-y'));
    assert.equal(fs.readFileSync(mine, 'utf8'), 'mine', `${kind}: uninstall`);
  }
});

test('an update and an uninstall never write or delete through a link', (t) => {
  for (const kind of ['file', 'folder']) {
    const s = setup(t);
    const refs = path.join(s.repo, '.claude/harness-everything/references');
    const mine = path.join(s.dir, 'mine');
    const file = path.join(mine, 'security-checklist.md');
    fs.mkdirSync(mine);
    fs.writeFileSync(file, 'mine');
    const link = () => {
      if (kind === 'file') { fs.rmSync(path.join(refs, 'security-checklist.md'), { force: true }); fs.symlinkSync(file, path.join(refs, 'security-checklist.md')); }
      else { fs.rmSync(refs, { recursive: true }); fs.symlinkSync(mine, refs, process.platform === 'win32' ? 'junction' : 'dir'); }
    };
    ok(s.run('install', '--claude', '--local', '-y'));
    try { link(); } catch (error) { if (error.code === 'EPERM') continue; throw error; } // Windows without the right to link files
    ok(s.run('install', '--claude', '--local', '-y'));
    assert.equal(fs.readFileSync(file, 'utf8'), 'mine', `${kind}: update`);
    assert.match(fs.readFileSync(path.join(refs, 'security-checklist.md'), 'utf8'), /Security/, `${kind}: ours is there again`);
    const own = kind === 'file' ? path.join(refs, 'security-checklist.md') : refs;
    assert.ok(fs.lstatSync(`${own}.replaced`).isSymbolicLink(), `${kind}: the link has another name`);
    link();
    ok(s.run('uninstall', '--local', '--skills', '-y'));
    assert.equal(fs.readFileSync(file, 'utf8'), 'mine', `${kind}: uninstall`);
    assert.ok(fs.lstatSync(own).isSymbolicLink(), `${kind}: the link stays`);
  }
});

test('git sees none of our skills after an install, for every host', (t) => {
  for (const host of ['--claude', '--cursor', '--copilot', '--codex', '--continue', '--hermes']) {
    const s = setup(t);
    ok(s.run('install', host, '--local', '-y'));
    const seen = spawnSync('git', ['status', '--short', '-uall'], { cwd: s.repo, encoding: 'utf8' }).stdout;
    assert.doesNotMatch(seen, /skills/, `${host}: ${seen.slice(0, 300)}`);
  }
});

test('where links are not possible the skills are copied, and --symlink says why it cannot', (t) => {
  const preload = path.join(os.tmpdir(), `no-links-${process.pid}.js`);
  fs.writeFileSync(preload, "require('fs').symlinkSync = () => { throw Object.assign(new Error('EPERM: links are off'), { code: 'EPERM' }); };");
  t.after(() => fs.rmSync(preload, { force: true }));
  const before = process.env.NODE_OPTIONS;
  process.env.NODE_OPTIONS = `--require "${preload.replace(/\\/g, '/')}"`;
  try {
    const s = setup(t);
    ok(s.run('install', '--claude', '--local', '-y'));
    assert.ok(!fs.lstatSync(path.join(s.repo, '.claude/skills/tdd')).isSymbolicLink());
    ok(s.run('verify-install', '--root', s.repo));
    ok(s.run('verify-install', '--manifest', path.join(s.repo, '.claude/harness-everything/manifest.json')));
    assert.equal(s.run('verify-install', '--root', s.dir).status, 1);
    const strict = setup(t).run('install', '--claude', '--symlink', '-y');
    assert.equal(strict.status, 1);
    assert.match(strict.stderr, /links are off/);
  } finally {
    if (before === undefined) delete process.env.NODE_OPTIONS; else process.env.NODE_OPTIONS = before;
  }
});

test('global auto fallback keeps only canonical skills still used by a host', (t) => {
  const preload = path.join(os.tmpdir(), `global-no-links-${process.pid}.js`);
  t.after(() => fs.rmSync(preload, { force: true }));
  const before = process.env.NODE_OPTIONS;
  process.env.NODE_OPTIONS = `--require "${preload.replace(/\\/g, '/')}"`;
  try {
    const fail = "throw Object.assign(new Error('links are off'), { code: 'EPERM' });";
    fs.writeFileSync(preload, `require('fs').symlinkSync = () => { ${fail} };`);
    for (const host of ['--claude', '--continue', '--hermes']) {
      const s = setup(t);
      const user = path.join(s.dir, '.agents/skills/mine/SKILL.md');
      fs.mkdirSync(path.dirname(user), { recursive: true });
      fs.writeFileSync(user, 'mine');
      for (let run = 0; run < 2; run++) {
        ok(s.run('install', host, '--global', '-y'));
        ok(s.run('verify-install', '--global'));
        assert.deepEqual(fs.readdirSync(path.dirname(path.dirname(user))), ['mine']);
      }
      ok(s.run('uninstall', '--global', '--skills', '-y'));
      assert.equal(fs.readFileSync(user, 'utf8'), 'mine');
    }
    const shared = setup(t);
    ok(shared.run('install', '--codex', '--claude', '--global', '-y'));
    ok(shared.run('verify-install', '--global'));
    assert.ok(fs.existsSync(path.join(shared.dir, '.agents/skills/tdd/SKILL.md')));

    const s = setup(t);
    fs.writeFileSync(preload, `
      const fs = require('fs');
      const link = fs.symlinkSync;
      fs.symlinkSync = (...args) => {
        if (require('path').basename(args[1]) !== 'tdd') { ${fail} }
        return link(...args);
      };
    `);
    ok(s.run('install', '--claude', '--global', '-y'));
    ok(s.run('verify-install', '--global'));
    const canonical = path.join(s.dir, '.agents/skills/tdd');
    if (fs.lstatSync(path.join(s.dir, '.claude/skills/tdd')).isSymbolicLink()) {
      assert.ok(fs.existsSync(canonical));
      fs.writeFileSync(preload, `require('fs').symlinkSync = () => { ${fail} };`);
      ok(s.run('install', '--continue', '--global', '-y'));
      ok(s.run('verify-install', '--global'));
      assert.ok(fs.existsSync(canonical));
      ok(s.run('install', '--claude', '--global', '-y'));
      ok(s.run('verify-install', '--global'));
      assert.ok(!fs.existsSync(canonical));
    }
  } finally {
    if (before === undefined) delete process.env.NODE_OPTIONS; else process.env.NODE_OPTIONS = before;
  }
});

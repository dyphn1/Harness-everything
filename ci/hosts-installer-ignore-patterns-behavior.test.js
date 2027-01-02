const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const helper = require('./test-helper');
const gitignore = require('../scripts/lib/gitignore');

console.log('\n[2g] Platform ignore patterns / Gitignore matching...');

const mockWs = helper.tempDir('.mechanism-test-mock-ws');
fs.mkdirSync(mockWs, { recursive: true });

const platforms = require('../hooks/scripts/lib/platforms');
const claudePlatform = platforms.find(p => p.name === 'claude');
const cursorPlatform = platforms.find(p => p.name === 'cursor');

// 1. Claude platform ignore pattern with mixed skills
const claudeSkillsDir = path.join(mockWs, '.claude', 'skills');
fs.mkdirSync(path.join(claudeSkillsDir, 'harness-skill'), { recursive: true });
fs.mkdirSync(path.join(claudeSkillsDir, 'custom-skill'), { recursive: true });

fs.writeFileSync(
  path.join(claudeSkillsDir, 'harness-skill', 'SKILL.md'),
  '---\nauthor: Miya Daniel\n---\n',
  'utf8'
);
fs.writeFileSync(
  path.join(claudeSkillsDir, 'custom-skill', 'SKILL.md'),
  '---\nauthor: Someone Else\n---\n',
  'utf8'
);

const claudePatterns = claudePlatform.getIgnorePatterns(mockWs);
helper.check(
  '2g. getIgnorePatterns returns ONLY Harness skills',
  claudePatterns.includes('.claude/harness-everything/') &&
    claudePatterns.includes('.claude/skills/harness-skill/') &&
    !claudePatterns.includes('.claude/skills/custom-skill/'),
  `Got patterns: ${JSON.stringify(claudePatterns)}`
);

// 2. test isMatch for claude parent matching to avoid double appending
helper.check(
  '2g. isMatch returns true for parent folder match (Claude)',
  claudePlatform.isMatch('.claude/harness-everything/', '.claude') === true &&
    claudePlatform.isMatch('.claude/harness-everything/', '.claude/') === true,
  `isMatch for .claude failed`
);

helper.check(
  '2g. isMatch returns true for exact match of harness skill (Claude)',
  claudePlatform.isMatch('.claude/skills/harness-skill/', '.claude/skills/harness-skill/') === true &&
    claudePlatform.isMatch('.claude/skills/harness-skill/', '.claude/skills/harness-skill') === true,
  `isMatch for exact skill path failed`
);

// 3. Cursor platform ignore pattern with mixed skills
const cursorSkillsDir = path.join(mockWs, '.cursor', 'skills');
fs.mkdirSync(path.join(cursorSkillsDir, 'harness-skill'), { recursive: true });
fs.mkdirSync(path.join(cursorSkillsDir, 'custom-skill'), { recursive: true });

fs.writeFileSync(
  path.join(cursorSkillsDir, 'harness-skill', 'SKILL.md'),
  '---\nauthor: Miya Daniel\n---\n',
  'utf8'
);
fs.writeFileSync(
  path.join(cursorSkillsDir, 'custom-skill', 'SKILL.md'),
  '---\nauthor: Someone Else\n---\n',
  'utf8'
);

const cursorPatterns = cursorPlatform.getIgnorePatterns(mockWs);
helper.check(
  '2g. getIgnorePatterns returns ONLY Harness skills (Cursor)',
  cursorPatterns.includes('.cursor/harness-everything/') &&
    cursorPatterns.includes('.cursor/skills/harness-skill/') &&
    !cursorPatterns.includes('.cursor/skills/custom-skill/'),
  `Got patterns: ${JSON.stringify(cursorPatterns)}`
);

helper.check(
  '2g. isMatch returns true for parent folder match (Cursor)',
  cursorPlatform.isMatch('.cursor/harness-everything/', '.cursor') === true &&
    cursorPlatform.isMatch('.cursor/harness-everything/', '.cursor/') === true,
  `isMatch for .cursor failed`
);

// Git reads info/exclude from the common git directory, including in linked
// worktrees. Keep the fixture in one temp tree so Git can create the link.
{
  for (const order of [['cursor', 'claude'], ['claude', 'cursor']]) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-exclude-worktree-'));
    const main = path.join(root, 'main');
    const linked = path.join(root, 'linked');
    const git = (cwd, ...args) => execFileSync('git', args, {
      cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...process.env, GIT_AUTHOR_NAME: 'Harness test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Harness test', GIT_COMMITTER_EMAIL: 'test@example.invalid' }
    }).trim();
    const install = (host, cwd) => execFileSync(process.execPath, [path.resolve(__dirname, '../scripts/harness-install.js'), 'install', `--${host}`, '--local', '--no-skills', '-y'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const uninstall = cwd => execFileSync(process.execPath, [path.resolve(__dirname, '../scripts/harness-install.js'), 'uninstall', '--local', '-y'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const patterns = { cursor: '.cursor/harness-everything/', claude: '.claude/harness-everything/' };
    try {
      fs.mkdirSync(main);
      git(main, 'init');
      fs.writeFileSync(path.join(main, 'tracked'), 'base');
      git(main, 'add', 'tracked');
      git(main, 'commit', '-m', 'init');
      git(main, 'worktree', 'add', '-b', 'linked', linked);

      install(order[0], main);
      const exclude = git(linked, 'rev-parse', '--git-path', 'info/exclude');
      const excludePath = path.isAbsolute(exclude) ? exclude : path.resolve(linked, exclude);
      install(order[1], linked);
      fs.mkdirSync(path.join(linked, '.claude', 'harness-everything'), { recursive: true });
      fs.writeFileSync(path.join(linked, '.claude', 'harness-everything', 'state'), 'harness');
      helper.check(`linked worktree install keeps both worktrees excluded (${order.join(' then ')})`,
        fs.readFileSync(excludePath, 'utf8').includes(patterns[order[0]]) && fs.readFileSync(excludePath, 'utf8').includes(patterns[order[1]]));
      helper.check(`linked worktree Harness files are absent from git status (${order[0]} first)`,
        !/\.claude\/harness-everything|\.cursor\/|\.cursorrules/.test(git(linked, 'status', '--short', '--untracked-files=all')));
      uninstall(linked);
      const afterUninstall = fs.readFileSync(excludePath, 'utf8');
      helper.check(`uninstall keeps the other worktree’s host (${order[0]})`,
        afterUninstall.includes(patterns[order[0]]) && !afterUninstall.includes(patterns[order[1]]));
    } catch (err) {
      helper.check(`linked worktree fixture completes (${order.join(' then ')})`, false, err.message);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
}

// The shared store of one worktree stays out of Git after another worktree uninstalls.
{
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-exclude-store-'));
  const [main, linked] = ['main', 'linked'].map(name => path.join(root, name));
  const identity = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' };
  const run = (cwd, file, ...args) => execFileSync(file, args, { cwd, encoding: 'utf8', env: identity, stdio: ['ignore', 'pipe', 'pipe'] });
  const installer = path.resolve(__dirname, '../scripts/harness-install.js');
  fs.mkdirSync(main);
  run(main, 'git', 'init', '-q');
  run(main, 'git', 'commit', '-q', '--allow-empty', '-m', 'init');
  run(main, 'git', 'worktree', 'add', '-q', '-b', 'linked', linked);
  run(main, process.execPath, installer, 'install', '--cursor', '--local', '--skill', 'tdd', '-y');
  run(linked, process.execPath, installer, 'install', '--claude', '--local', '--no-skills', '-y');
  run(linked, process.execPath, installer, 'uninstall', '--local', '-y');
  helper.check('the skills of the main checkout stay out of Git after an uninstall in a worktree', run(main, 'git', 'status', '--short') === '');
  fs.rmSync(root, { recursive: true, force: true });
}

// A submodule has its own gitdir; resolving info/exclude through Git keeps
// it isolated from the superproject's exclude file.
{
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-exclude-submodule-'));
  const parent = path.join(root, 'parent');
  const source = path.join(root, 'source');
  const submodule = path.join(parent, 'modules', 'sub');
  const git = (cwd, ...args) => execFileSync('git', args, {
    cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    env: { ...process.env, GIT_AUTHOR_NAME: 'Harness test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Harness test', GIT_COMMITTER_EMAIL: 'test@example.invalid' }
  }).trim();
  try {
    fs.mkdirSync(parent);
    fs.mkdirSync(source);
    git(source, 'init');
    fs.writeFileSync(path.join(source, 'tracked'), 'submodule');
    git(source, 'add', 'tracked');
    git(source, 'commit', '-m', 'submodule');
    git(parent, 'init');
    fs.writeFileSync(path.join(parent, 'tracked'), 'parent');
    git(parent, 'add', 'tracked');
    git(parent, 'commit', '-m', 'init');
    git(parent, '-c', 'protocol.file.allow=always', 'submodule', 'add', source, 'modules/sub');
    const before = git(parent, 'rev-parse', '--git-path', 'info/exclude');
    gitignore.ensureWorkspaceGitignorePatterns(submodule, ['.claude/harness-everything/']);
    const subExclude = git(submodule, 'rev-parse', '--git-path', 'info/exclude');
    const subExcludePath = path.isAbsolute(subExclude) ? subExclude : path.resolve(submodule, subExclude);
    helper.check('submodule install writes its Git exclude file', fs.readFileSync(subExcludePath, 'utf8').includes('.claude/harness-everything/'));
    helper.check('submodule exclude does not change the superproject exclude path', git(parent, 'rev-parse', '--git-path', 'info/exclude') === before);
  } catch (err) {
    helper.check('submodule exclude fixture completes', false, err.message);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

fs.rmSync(mockWs, { recursive: true, force: true });

helper.finish();

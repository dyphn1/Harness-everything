const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('node:child_process');
const helper = require('./test-helper');
const manifest = require('../scripts/lib/manifest');
const { verifyManifest } = require('../scripts/install-verify');
const packageRoot = path.resolve(__dirname, '..');

function cliFixture() {
  const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-verify-install-')));
  const project = path.join(home, 'project');
  const bin = path.join(home, 'bin');
  fs.mkdirSync(project);
  fs.mkdirSync(path.join(project, '.git'));
  fs.mkdirSync(bin);
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    CODEX_HOME: path.join(home, '.codex'),
    CLAUDE_CONFIG_DIR: path.join(home, '.claude'),
    XDG_CONFIG_HOME: path.join(home, '.config'),
    HARNESS_HOME: path.join(home, '.harness'),
    HARNESS_STATE_HOME: path.join(home, '.harness', 'state'),
    PATH: bin,
  };
  delete env.HARNESS_WORKSPACE_ROOT;
  delete env.HARNESS_SYSTEM_ONE_MODE;
  delete env.HARNESS_PREDICTOR_MODE;
  const run = args => spawnSync(process.execPath, [path.join(packageRoot, 'bin/cli.js'), ...args], {
    cwd: project, env, encoding: 'utf8'
  });
  return { home, project, env, run };
}

console.log('\n[2i] Installed version and skill-tree verification...');
const root = helper.tempDir('.mechanism-test-install-verification');
const installedRoot = path.join(root, 'skills');
const installedSkill = path.join(installedRoot, 'tdd');
const manifestPath = path.join(root, 'harness-everything', 'manifest.json');
fs.mkdirSync(installedRoot, { recursive: true });
fs.cpSync(path.join(__dirname, '..', 'skills', 'development', 'tdd'), installedSkill, { recursive: true });
manifest.recordSkillInstall(manifestPath, require('../package.json').version, 'tdd', installedSkill);

let result = verifyManifest(manifestPath, installedRoot);
helper.check('2i. matching version and tree pass', result.failures.length === 0, result.failures.join('; '));

fs.appendFileSync(path.join(installedSkill, 'SKILL.md'), '\nlocal drift\n');
result = verifyManifest(manifestPath, installedRoot);
helper.check('2i. modified installed skill is reported stale', result.failures.some(f => f.includes('STALE tree: tdd')), JSON.stringify(result.failures));

const data = manifest.readManifest(manifestPath);
data.version = '0.3.3';
manifest.writeManifest(manifestPath, data);
result = verifyManifest(manifestPath, installedRoot);
helper.check('2i. old package version is reported stale', result.failures.some(f => f.includes('STALE version')), JSON.stringify(result.failures));

fs.rmSync(manifestPath, { force: true });
result = verifyManifest(manifestPath, installedRoot);
helper.check('2i. legacy install without a manifest is reported stale', result.failures.some(f => f.includes('STALE untracked installation')), JSON.stringify(result.failures));

fs.rmSync(root, { recursive: true, force: true });

{
  const { run, home } = cliFixture();
  try {
  const installed = run(['install', '--opencode', '--yes', '--json']);
  helper.check('2i. plugin install fixture succeeds', installed.status === 0, installed.stdout + installed.stderr);
  for (const args of [['verify-install'], ['verify-install', '--global']]) {
    const result = run(args);
    helper.check(`2i. verify-install finds OpenCode plugin ${args.join(' ')}`, result.status === 0 &&
      /opencode user plugin/i.test(result.stdout) && result.stdout.includes(require('../package.json').version), result.stdout + result.stderr);
  }
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
}

{
  const { run, home } = cliFixture();
  try {
    const result = run(['verify-install', '--global']);
    helper.check('2i. no installed Harness still fails without reporting missing CLIs as defects', result.status === 1 &&
      /No Harness installation manifest found/.test(result.stderr) && !/user plugin:/.test(result.stderr), result.stdout + result.stderr);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
}

{
  const { run, home } = cliFixture();
  try {
  const installed = run(['install', '--opencode', '--yes', '--json']);
  helper.check('2i. broken-plugin fixture install succeeds', installed.status === 0, installed.stdout + installed.stderr);
  const entry = path.join(home, '.config', 'opencode', 'plugins', 'harness-enforcement.js');
  fs.appendFileSync(entry, '\n// user drift\n');
  fs.writeFileSync(path.join(home, '.hermes.md'), require('../scripts/lib/advisory-text').advisoryInstructions);
  const result = run(['verify-install', '--global']);
  helper.check('2i. broken OpenCode plugin names repair command', result.status !== 0 &&
    /OpenCode/.test(result.stderr) && /harness(?:\.cmd|-everything@latest)? update --host opencode/.test(result.stderr), result.stdout + result.stderr);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
}

helper.finish();

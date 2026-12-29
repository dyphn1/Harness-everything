'use strict';

// #706 Phase 3: the generated host package is published to the host-plugin
// distribution branch that the Codex marketplace (git-subdir) installs from.
// Exercises scripts/host-plugin-publish.js against an isolated fixture
// repository and a bare remote: bootstrap, idempotent rerun, fast-forward on
// a new release, and refusal to move the branch to an older release.

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PUBLISH = path.join(ROOT, 'scripts', 'host-plugin-publish.js');
const IDENTITY = {
  GIT_AUTHOR_NAME: 'fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_NAME: 'fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
};
const INPUTS = [
  'skills', 'evals', 'hooks/scripts', 'v2/bin', 'v2/lib', 'v2/hooks', 'scripts/lib', 'scripts/handoff-write.js', 'scripts/harness-install.js',
  'scripts/host-plugin-stage.js', 'scripts/host-plugin-generate.js', 'scripts/host-plugin-publish.js',
  'scripts/codex-hooks-manage.js', 'contract-integrity', '.claude-plugin/plugin.json', 'package.json', 'AGENTS.md',
  '.agents/plugins/marketplace.json', '.gitignore',
  // The tracked part of the package (see ci/host-distribution-tracked-boundary.test.js).
  ...['plugin.json', '.codex-plugin/plugin.json', '.antigravity-plugin/plugin.json', 'hooks.json', 'hooks/hooks.json',
    'skills/spec-write/scripts/doc-check.js', 'skills/spec-write/scripts/doc-lifecycle.js',
    'skills/spec-write/scripts/project-docs-resolver.js']
    .map(file => `plugins/harness-everything/${file}`),
];
const VERSIONED = ['package.json', '.claude-plugin/plugin.json',
  ...['plugin.json', '.codex-plugin/plugin.json', '.antigravity-plugin/plugin.json'].map(file => `plugins/harness-everything/${file}`)];

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', env: { ...process.env, ...IDENTITY, GIT_TERMINAL_PROMPT: '0' }, ...options });
  assert.strictEqual(result.status, 0, `${command} ${args.join(' ')} failed: ${result.stderr || result.stdout}`);
  return result.stdout.trim();
}
const git = (cwd, ...args) => run('git', ['-C', cwd, '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args]);

function publish(repo, ...args) {
  return JSON.parse(run(process.execPath, [PUBLISH, '--repo', repo, ...args]));
}

function sha256(file) {
  const bytes = fs.readFileSync(file);
  const normalized = bytes.includes(0) ? bytes : Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

function digest(root, base = root, out = []) {
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) digest(full, base, out);
    else if (entry.isFile()) out.push(`${path.relative(base, full).replace(/\\/g, '/')}:${sha256(full)}`);
  }
  return out.sort();
}

function setVersion(repo, version) {
  for (const relative of VERSIONED) {
    const file = path.join(repo, relative);
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    data.version = version;
    fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  }
}

function checkoutBranch(remote, branch, destination) {
  run('git', ['clone', '--quiet', '--branch', branch, remote, destination]);
  return destination;
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-host-plugin-dist-test-'));
try {
  const repo = path.join(work, 'repo');
  for (const input of INPUTS) {
    fs.mkdirSync(path.dirname(path.join(repo, input)), { recursive: true });
    fs.cpSync(path.join(ROOT, input), path.join(repo, input), {
      recursive: true, filter: file => !/^__pycache__$|\.py[co]$/.test(path.basename(file)),
    });
  }
  const remote = path.join(work, 'remote.git');
  run('git', ['init', '--quiet', '--bare', remote]);
  // After a push git tidies the repository in the background, and a clone at that moment misses files.
  for (const key of ['gc.auto=0', 'receive.autogc=false', 'maintenance.auto=false']) run('git', ['--git-dir', remote, 'config', ...key.split('=')]);
  git(repo, 'init', '--quiet', '--initial-branch=main');
  git(repo, 'add', '--all');
  git(repo, 'commit', '--quiet', '-m', 'fixture release');
  const version = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')).version;
  const firstTag = `v${version}`;
  git(repo, 'tag', firstTag);
  git(repo, 'remote', 'add', 'origin', remote);
  git(repo, 'push', '--quiet', 'origin', 'main', '--tags');

  // Expected package: the canonical staging of this checkout.
  const expected = path.join(work, 'expected');
  run(process.execPath, [path.join(ROOT, 'scripts', 'host-plugin-stage.js'), expected]);

  // Without --push the commit is built but the remote is untouched.
  const dry = publish(repo);
  assert.strictEqual(dry.status, 'created');
  assert.strictEqual(dry.pushed, false);
  assert.ok(!spawnSync('git', ['--git-dir', remote, 'rev-parse', '--verify', '--quiet', 'refs/heads/host-plugin'], { encoding: 'utf8' }).stdout.trim(),
    'a run without --push must not create the remote branch');

  const created = publish(repo, '--push');
  assert.strictEqual(created.status, 'created');
  assert.strictEqual(created.tag, firstTag);
  assert.strictEqual(created.pushed, true);
  const first = checkoutBranch(remote, 'host-plugin', path.join(work, 'first'));
  assert.deepStrictEqual(digest(path.join(first, 'plugins', 'harness-everything')), digest(expected),
    'distribution branch must hold exactly the staged package');
  const distMarketplace = JSON.parse(fs.readFileSync(path.join(first, '.agents', 'plugins', 'marketplace.json'), 'utf8'));
  assert.deepStrictEqual(distMarketplace.plugins.find(plugin => plugin.name === 'harness-everything').source,
    { source: 'local', path: './plugins/harness-everything' }, 'distribution branch carries a local marketplace');
  assert.match(git(first, 'log', '-1', '--format=%B'), new RegExp(`Release-Tag: ${firstTag.replace(/\./g, '\\.')}`));

  // Codex compatibility hooks from a clean checkout: the untracked generated
  // package counts as released only while it equals a fresh staging.
  run(process.execPath, [path.join(repo, 'scripts', 'host-plugin-generate.js')]);
  assert.strictEqual(git(repo, 'status', '--porcelain', '--untracked-files=all'), '', 'plugin:sync must leave a clean checkout');
  const compatScript = path.join(repo, 'scripts', 'codex-hooks-manage.js');
  const installed = JSON.parse(run(process.execPath, [compatScript, 'install', '--codex-home', path.join(work, 'codex-home')]));
  assert.strictEqual(installed.status, 'installed');
  fs.appendFileSync(path.join(repo, 'plugins', 'harness-everything', 'hooks', 'scripts', 'verification-remind.js'), '\n// stale\n');
  const stale = spawnSync(process.execPath, [compatScript, 'install', '--codex-home', path.join(work, 'codex-home-stale')], { encoding: 'utf8' });
  assert.notStrictEqual(stale.status, 0, 'a stale generated package must be refused');
  assert.match(stale.stderr, /stale generated host package/);
  run(process.execPath, [path.join(repo, 'scripts', 'host-plugin-generate.js')]);

  const rerun = publish(repo, '--push');
  assert.strictEqual(rerun.status, 'up-to-date', 'an unchanged release must not create a new commit');
  assert.strictEqual(rerun.commit, created.commit);

  // A new release fast-forwards the branch.
  const [major, minor, patch] = version.split('.').map(Number);
  const nextVersion = `${major}.${minor}.${patch + 1}`;
  setVersion(repo, nextVersion);
  git(repo, 'commit', '--quiet', '--all', '-m', 'next release');
  git(repo, 'tag', `v${nextVersion}`);
  const updated = publish(repo, '--push');
  assert.strictEqual(updated.status, 'updated');
  assert.strictEqual(updated.tag, `v${nextVersion}`);
  const second = checkoutBranch(remote, 'host-plugin', path.join(work, 'second'));
  assert.strictEqual(git(second, 'rev-parse', 'HEAD^'), created.commit, 'new release commit must fast-forward from the previous tip');
  const codexManifest = JSON.parse(fs.readFileSync(path.join(second, 'plugins', 'harness-everything', '.codex-plugin', 'plugin.json'), 'utf8'));
  assert.strictEqual(codexManifest.version, nextVersion);

  // Codex reports the git-subdir source it installed from; plugin sync fetches
  // that same url/ref/path to refresh the compatibility hooks.
  const pluginSync = require(path.join(ROOT, 'scripts', 'plugin-sync.js'));
  const compat = require(path.join(ROOT, 'scripts', 'codex-hooks-manage.js'));
  const remoteUrl = `file://${remote.replace(/\\/g, '/').replace(/^([A-Za-z]):/, '/$1:')}`;
  const codexSync = (version, codexHome, addedVersion = version) => {
    const source = { source: 'git-subdir', url: remoteUrl, path: './plugins/harness-everything', ref: 'host-plugin' };
    const seen = [];
    let adds = 0;
    const runner = (command, args) => {
      const joined = args.join(' ');
      if (joined.includes('marketplace list')) return { status: 0, stdout: JSON.stringify({ marketplaces: [{ name: 'harness-everything' }] }), stderr: '' };
      if (joined.includes('plugin list')) {
        return { status: 0, stdout: JSON.stringify({ plugins: [{ name: 'harness-everything', marketplace: 'harness-everything', version, source }] }), stderr: '' };
      }
      if (joined.startsWith('plugin add')) {
        adds += 1;
        version = addedVersion;
      }
      return { status: 0, stdout: '{}', stderr: '' };
    };
    const [result] = pluginSync.sync({ host: 'codex', repository: 'dyphn1/Harness-everything', ref: 'main' }, {
      runner, commandAvailable: () => true, log() {}, warn() {},
      codexHooksInstall: options => {
        seen.push(compat.treeHash(options.sourcePluginRoot));
        return compat.install({ ...options, codexHome });
      },
    }).results;
    return { result, seen, adds };
  };
  const synced = codexSync(nextVersion, path.join(work, 'codex-git-subdir'));
  assert.strictEqual(synced.result.status, 'synchronized', synced.result.error);
  assert.deepStrictEqual(synced.seen, [compat.treeHash(path.join(second, 'plugins', 'harness-everything'))],
    'compatibility hooks must come from the fetched git-subdir package');
  assert.strictEqual(synced.adds, 0, 'a current Codex plugin must not be re-added');
  // `marketplace upgrade` succeeds without touching the plugin when the
  // marketplace is already current, so the old version stays installed.
  const behind = codexSync(version, path.join(work, 'codex-git-subdir-behind'), nextVersion);
  assert.strictEqual(behind.result.status, 'synchronized', behind.result.error);
  assert.strictEqual(behind.adds, 1, 'a plugin left behind by marketplace upgrade must be re-added once');
  assert.deepStrictEqual(behind.seen, synced.seen);
  const mismatch = codexSync('0.0.1', path.join(work, 'codex-git-subdir-mismatch'));
  assert.strictEqual(mismatch.result.status, 'failed');
  assert.match(mismatch.result.error, /does not match the installed version/);
  assert.strictEqual(mismatch.adds, 1, 'a version that stays behind must fail after one re-add');

  // An older release never moves the branch back.
  const older = publish(repo, '--tag', firstTag, '--push');
  assert.strictEqual(older.status, 'skipped-older');
  assert.strictEqual(run('git', ['--git-dir', remote, 'rev-parse', 'refs/heads/host-plugin']), updated.commit);

  assert.throws(() => require(PUBLISH).parseArgs(['--branch', '-x']), /requires a value|invalid branch/);
  console.log('Host plugin distribution branch verified: bootstrap, dry run, idempotent rerun, fast-forward release, no downgrade.');
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}

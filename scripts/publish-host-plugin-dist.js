#!/usr/bin/env node
'use strict';

/**
 * Publish the generated Codex/Antigravity host package to the distribution
 * branch (#706 Phase 3).
 *
 * The development branch keeps canonical sources only; the self-contained
 * package is generated. Codex installs Git-backed plugins without a build
 * step, so the main marketplace entry points (`git-subdir`) at a branch whose
 * `plugins/harness-everything/` holds the package generated from the latest
 * release tag. This command brings that branch up to date:
 *
 *   node scripts/publish-host-plugin-dist.js [--repo <dir>] [--ref <rev>]
 *     [--tag <vX.Y.Z>] [--remote origin] [--branch host-plugin] [--push]
 *
 * It is idempotent: it resolves the latest `v*` tag reachable from --ref
 * (default HEAD), stages that tag's sources in a temporary worktree with the
 * tag's own scripts/stage-host-plugin.js, and commits only when the tree
 * differs from the branch tip. It never moves the branch to an older version
 * and only fast-forwards (the new commit's parent is the current tip).
 * Without --push it builds the commit locally and prints it.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const DEFAULTS = Object.freeze({ remote: 'origin', branch: 'host-plugin', ref: 'HEAD' });
const PACKAGE_PATH = 'plugins/harness-everything';
const BOT = Object.freeze({
  name: 'github-actions[bot]',
  email: '41898282+github-actions[bot]@users.noreply.github.com',
});

function parseArgs(argv) {
  const options = { repo: path.resolve(__dirname, '..'), push: false, ...DEFAULTS };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(`${arg} requires a value`);
      return argv[++i];
    };
    if (arg === '--repo') options.repo = path.resolve(value());
    else if (arg === '--ref') options.ref = value();
    else if (arg === '--tag') options.tag = value();
    else if (arg === '--remote') options.remote = value();
    else if (arg === '--branch') options.branch = value();
    else if (arg === '--push') options.push = true;
    else throw new Error(`unknown argument: ${arg}`);
  }
  if (!/^[A-Za-z0-9._/-]+$/.test(options.branch) || options.branch.startsWith('-')) {
    throw new Error(`invalid branch name: ${options.branch}`);
  }
  return options;
}

function git(repo, args, { env, allowFailure = false } = {}) {
  const result = spawnSync('git', ['-C', repo, ...args], {
    encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env },
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0 && !allowFailure) {
    throw new Error(`git ${args.join(' ')} failed: ${(result.stderr || result.stdout).trim()}`);
  }
  return { ok: result.status === 0, out: (result.stdout || '').trim(), err: (result.stderr || '').trim() };
}

function parseVersion(text) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(String(text || ''));
  return match ? match.slice(1, 4).map(Number) : null;
}

function compareVersions(left, right) {
  for (let i = 0; i < 3; i++) if (left[i] !== right[i]) return left[i] - right[i];
  return 0;
}

function latestTag(repo, ref) {
  const described = git(repo, ['describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*', ref], { allowFailure: true });
  if (!described.ok || !described.out) throw new Error(`no release tag (v*) is reachable from ${ref}`);
  return described.out;
}

function remoteTip(repo, remote, branch) {
  // A missing branch is the bootstrap case, not an error.
  git(repo, ['fetch', '--quiet', remote, `+refs/heads/${branch}:refs/remotes/${remote}/${branch}`], { allowFailure: true });
  const tip = git(repo, ['rev-parse', '--verify', '--quiet', `refs/remotes/${remote}/${branch}^{commit}`], { allowFailure: true });
  return tip.ok ? tip.out : null;
}

function tipVersion(repo, tip) {
  const shown = git(repo, ['show', `${tip}:${PACKAGE_PATH}/.codex-plugin/plugin.json`], { allowFailure: true });
  if (!shown.ok) return null;
  try { return parseVersion(JSON.parse(shown.out).version); } catch (_) { return null; }
}

function writeDistributionExtras(tree, sourceRoot, tag, sha) {
  const marketplaceFile = path.join(sourceRoot, '.agents', 'plugins', 'marketplace.json');
  const marketplace = JSON.parse(fs.readFileSync(marketplaceFile, 'utf8'));
  // On this branch the package is present, so the entry is a local path.
  marketplace.plugins = marketplace.plugins.map(plugin => (plugin.name === 'harness-everything'
    ? { ...plugin, source: { source: 'local', path: `./${PACKAGE_PATH}` } }
    : plugin));
  const target = path.join(tree, '.agents', 'plugins', 'marketplace.json');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, `${JSON.stringify(marketplace, null, 2)}\n`);
  fs.writeFileSync(path.join(tree, 'README.md'), [
    '# Harness Everything host plugin (generated)',
    '',
    `This branch is generated from release \`${tag}\` (\`${sha}\`) by \`scripts/publish-host-plugin-dist.js\`.`,
    'Do not edit it: change the canonical sources on `main` and release.',
    '',
    `The self-contained Codex/Antigravity package is in \`${PACKAGE_PATH}/\`. The marketplace on \`main\``,
    'points at it with a `git-subdir` source; this branch also carries a local marketplace for',
    '`codex plugin marketplace add <repo> --ref host-plugin`.',
    '',
  ].join('\n'));
}

function publish(options) {
  const repo = git(options.repo, ['rev-parse', '--show-toplevel']).out;
  const tag = options.tag || latestTag(repo, options.ref);
  const version = parseVersion(tag);
  if (!version) throw new Error(`release tag is not a version: ${tag}`);
  const sha = git(repo, ['rev-parse', '--verify', `${tag}^{commit}`]).out;
  const tip = remoteTip(repo, options.remote, options.branch);
  const current = tip ? tipVersion(repo, tip) : null;
  const summary = { tag, sha, branch: options.branch, remote: options.remote, previousTip: tip, pushed: false };

  if (current && compareVersions(current, version) > 0) {
    return { ...summary, status: 'skipped-older', reason: `${options.branch} already carries ${current.join('.')}` };
  }

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-host-plugin-dist-'));
  const worktree = path.join(work, 'source');
  const tree = path.join(work, 'tree');
  try {
    git(repo, ['worktree', 'add', '--quiet', '--detach', worktree, sha]);
    const stageScript = path.join(worktree, 'scripts', 'stage-host-plugin.js');
    if (!fs.existsSync(stageScript)) throw new Error(`${tag} predates scripts/stage-host-plugin.js; publish a newer release`);
    fs.mkdirSync(path.join(tree, path.dirname(PACKAGE_PATH)), { recursive: true });
    const staged = spawnSync(process.execPath, [stageScript, path.join(tree, PACKAGE_PATH)], { encoding: 'utf8' });
    if (staged.status !== 0) throw new Error(`staging ${tag} failed: ${(staged.stderr || staged.stdout).trim()}`);
    writeDistributionExtras(tree, worktree, tag, sha);

    const env = { GIT_INDEX_FILE: path.join(work, 'index'), GIT_WORK_TREE: tree };
    git(repo, ['--work-tree', tree, 'add', '--all', '--force', '.'], { env });
    const treeId = git(repo, ['--work-tree', tree, 'write-tree'], { env }).out;
    if (tip && git(repo, ['rev-parse', `${tip}^{tree}`]).out === treeId) {
      return { ...summary, status: 'up-to-date', commit: tip, tree: treeId };
    }

    const identity = {
      GIT_AUTHOR_NAME: process.env.GIT_AUTHOR_NAME || BOT.name,
      GIT_AUTHOR_EMAIL: process.env.GIT_AUTHOR_EMAIL || BOT.email,
      GIT_COMMITTER_NAME: process.env.GIT_COMMITTER_NAME || BOT.name,
      GIT_COMMITTER_EMAIL: process.env.GIT_COMMITTER_EMAIL || BOT.email,
    };
    const message = `chore(host-plugin): ${tag} [skip ci]\n\nGenerated from ${tag} (${sha}) by scripts/publish-host-plugin-dist.js.\n\nRelease-Tag: ${tag}\nSource-Commit: ${sha}\n`;
    const commit = git(repo, ['commit-tree', treeId, ...(tip ? ['-p', tip] : []), '-m', message], { env: identity }).out;
    const result = { ...summary, status: tip ? 'updated' : 'created', commit, tree: treeId };
    if (options.push) {
      git(repo, ['push', '--quiet', options.remote, `${commit}:refs/heads/${options.branch}`]);
      result.pushed = true;
    }
    return result;
  } finally {
    git(repo, ['worktree', 'remove', '--force', worktree], { allowFailure: true });
    fs.rmSync(work, { recursive: true, force: true });
    git(repo, ['worktree', 'prune'], { allowFailure: true });
  }
}

if (require.main === module) {
  try {
    const result = publish(parseArgs(process.argv.slice(2)));
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { DEFAULTS, PACKAGE_PATH, compareVersions, parseArgs, parseVersion, publish };

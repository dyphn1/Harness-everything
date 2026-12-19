'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { validate, load, match } = require('../lib/experience');

function fixture() { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-exp-')); return { dir, env: { HARNESS_HOME: path.join(dir, 'home') } }; }
function entry(id, scope = 'machine', extra = {}) { return { id, scope, status: 'active', address: { phase: ['pre-action'], command: 'git push', path: '\\.js$' }, text: 'Check this first.', witness: 'expected output', source: 'E-0001', ...extra }; }
function write(dir, value, filename = value.id + '.json') { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, filename), JSON.stringify(value)); }
function git(cwd, args) { const r = spawnSync('git', args, { cwd, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); }

test('validation reports required address, pre-action selector, and malformed regex errors', () => {
  assert.match(validate({ ...entry('bad'), address: undefined }).join(' '), /address is required/);
  assert.match(validate({ ...entry('bad'), address: { phase: ['pre-action'] } }).join(' '), /needs command/);
  assert.match(validate({ ...entry('bad'), address: { phase: ['pre-action'], command: '[' } }).join(' '), /invalid regex/);
});
test('load selects active entries and repo overrides machine by id', () => {
  const { dir, env } = fixture(); const repo = path.join(dir, 'repo'); fs.mkdirSync(repo); git(repo, ['init']);
  const machine = path.join(env.HARNESS_HOME, 'experiences'); const repoStore = path.join(repo, '.harness', 'experiences');
  write(machine, entry('shared')); write(machine, { ...entry('draft'), status: 'draft' });
  write(repoStore, entry('shared', 'repo', { text: 'Repository version' }));
  assert.deepEqual(load({ cwd: repo, env }).map(x => x.text), ['Repository version']);
});
test('match applies AND semantics, exclusions, MultiEdit mapping, ranking, non-string rejection and limit', () => {
  const fp = { os: 'darwin', host: 'codex', worktree: 'linked', repo_name: 'project' };
  const entries = [entry('base', 'machine', { address: { phase: ['pre-action'], command: 'git', path: '\\.js$', os: ['darwin'], host: ['codex'], worktree: ['linked'], repo: 'project' } }),
    entry('exclude', 'machine', { address: { phase: ['pre-action'], command: 'git', command_not: 'push', path: '\\.js$' } }),
    entry('multi', 'machine', { address: { phase: ['pre-action'], action: ['Edit'], content_not: 'skip' } }),
    ...['a','b','c'].map(id => entry(id))];
  const ev = { phase: 'pre-action', action: 'MultiEdit', command: 'git push\n--force', path: 'src/a.js', content: 'safe', fp };
  assert.deepEqual(match(entries, ev, { limit: 3 }).map(x => x.id), ['base', 'a', 'b']);
  assert.equal(match(entries, { ...ev, command: 42 }).some(x => x.id === 'base'), false);
  assert.equal(match(entries, { ...ev, command: 'git push', content: 'skip' }).some(x => x.id === 'multi'), false);
});
test('origin URL determines repo matching even when linked worktree folder differs', () => {
  const { dir, env } = fixture(); const bare = path.join(dir, 'project.git'); fs.mkdirSync(bare); git(bare, ['init', '--bare']);
  const repo = path.join(dir, 'checkout'); git(dir, ['clone', bare, repo]); git(repo, ['config', 'remote.origin.url', 'https://example.test/acme/project.git']);
  const worktree = path.join(dir, 'different-folder'); git(repo, ['worktree', 'add', '-b', 'linked', worktree]);
  const fp = require('../lib/sense').sense({ cwd: worktree, env });
  assert.equal(fp.repo_name, 'project'); assert.equal(fp.worktree, 'linked');
});

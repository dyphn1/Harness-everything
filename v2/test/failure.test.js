'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const failure = require('../lib/failure');
const experience = require('../lib/experience');
const witness = require('../lib/witness');
const { stateDir } = require('../lib/paths');

function fixture(repo = true) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-failure-'));
  const env = { ...process.env, HARNESS_HOME: path.join(home, 'home') };
  fs.mkdirSync(env.HARNESS_HOME, { recursive: true });
  const cwd = path.join(home, 'work'); fs.mkdirSync(cwd);
  if (repo) {
    spawnSync('git', ['init', cwd], { encoding: 'utf8' });
    fs.writeFileSync(path.join(cwd, '.gitignore'), '.harness/drafts/\n');
    spawnSync('git', ['-C', cwd, 'add', '.gitignore']);
    spawnSync('git', ['-C', cwd, '-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-m', 'init'], { encoding: 'utf8' });
  }
  return { home, env, cwd };
}

const cases = [
  { cmd: 'git commit -m "feat(v2): Add Slice 3 spec"', error: 'Exit code 1\n✖   subject must not be sentence-case, start-case, pascal-case, upper-case [subject-case]', exitCode: 1, fp: { os:'darwin', worktree:'main', host:'claude-code' }, klass:'git-hook-or-lint', action:'Bash:git-commit' },
  { cmd: 'git -C /Users/dev/repo push origin feat/s3', error: '! [rejected] feat/s3 -> feat/s3 (non-fast-forward)\nerror: failed to push some refs', exitCode: 1, fp: { os:'darwin', worktree:'linked', host:'claude-code' }, klass:'git-rejected-or-worktree', action:'Bash:git-push' },
  { cmd: 'node --test v2/test/cli.test.js', error: 'Error: spawnSync npm ENOENT', exitCode: 1, fp: { os:'win32', worktree:'main', host:'claude-code' }, klass:'command-not-found', action:'PowerShell:node-test', tool:'PowerShell' },
  { cmd: 'codex exec "review file"', error: 'Command timed out after 120000ms (ETIMEDOUT)', exitCode: 124, fp: { os:'darwin', worktree:'main', host:'claude-code' }, klass:'timeout-or-hang', action:'Bash:codex-exec' },
];

test('four worked incidents fingerprint, propose a valid matching address, and reject near misses', () => {
  for (const [i, row] of cases.entries()) {
    const event = { ...row, action: row.tool || 'Bash' };
    const fp3 = failure.fingerprint(event);
    assert.equal(fp3.error_class, row.klass);
    assert.equal(fp3.action_class, row.action);
    assert.ok(fp3.skeleton.length <= 160);
    const proposed = failure.proposeAddress(event, row.fp, fp3);
    const draft = { id:'example-draft', scope:proposed.scope, status:'draft', address:proposed.address, text:'TODO', witness:'', source:'test' };
    assert.deepEqual(experience.validate(draft), []);
    const good = experience.match([draft], { phase:'pre-action', action:event.action, command:event.cmd, path:event.path, fp:row.fp });
    assert.equal(good.length, 1);
    const badCommand = i === 1 ? 'git status' : i === 3 ? 'codex exec "review file" < /dev/null' : null;
    if (badCommand) assert.equal(experience.match([draft], { phase:'pre-action', action:event.action, command:badCommand, fp:row.fp }).length, 0);
  }
  const push = failure.proposeAddress(cases[1], cases[1].fp);
  const entry = {id:'x',scope:'repo',status:'draft',address:push.address,text:'x',witness:'',source:'x'};
  assert.equal(experience.match([entry], {phase:'pre-action',action:'Bash',command:'git status',fp:cases[1].fp}).length, 0);
  assert.equal(experience.match([entry], {phase:'pre-action',action:'Bash',command:'git push origin branch',fp:{ ...cases[1].fp, worktree:'main' }}).length, 0);
});

test('denoise normalizes ANSI, quoting, paths, hashes, UUIDs, and numbers', () => {
  assert.equal(failure.denoise('\x1b[31mERROR\x1b[0m "/Users/a/b.js" C:\\work\\x.js ./src/x 123 0xdeadbeef 12345678-1234-1234-1234-123456789abc'), 'error "<str>" <path><path> <n> <hex> <hex>');
  assert.match(failure.denoise('Error at src/file.js:12:4'), /:<n>/);
});

test('S3-FIX A/B: tagged diagnostics beat npm banners; node scripts and final compound segments classify precisely', () => {
  const fp = failure.fingerprint({ action: 'Bash', cmd: 'npm test', exitCode: 1, error: '> pkg@1 test\n> node bin/test.js\n[ci-env] missing tool' });
  assert.equal(fp.skeleton, '[ci-env] missing tool');
  const migrate = failure.fingerprint({ action: 'Bash', cmd: 'node bin/migrate.js t04', error: 'Error: failed' });
  const report = failure.fingerprint({ action: 'Bash', cmd: 'node bin/report.js t03', error: 'Error: failed' });
  assert.notEqual(migrate.fingerprint_id, report.fingerprint_id);
  const addr = failure.proposeAddress({ action: 'Bash', cmd: 'node bin/migrate.js t04', error: 'Error: failed' }, {}, migrate).address;
  assert.match('Run the migration named t08 with node bin/migrate.js.', new RegExp(addr.command));
  assert.doesNotMatch('node bin/report.js t03', new RegExp(addr.command));
  assert.equal(failure.fingerprint({ action: 'Bash', cmd: 'ls reports && node bin/report.js t03', error: 'Error: failed' }).action_class, 'Bash:node-report');
});

test('capture dedupes records, preserves edited draft text, stays silent, and does not alter treeHash', () => {
  const { cwd, env } = fixture();
  const before = witness.treeHash(cwd);
  const a = failure.captureFailure(cwd, { ...cases[0], action:'Bash', session:'s', ts:'2026-12-19T00:00:00Z' }, { env, fp:cases[0].fp });
  const file = path.join(cwd, '.harness', 'drafts', `${a.draftId}.json`);
  const draft = JSON.parse(fs.readFileSync(file, 'utf8')); draft.text = 'human edit'; fs.writeFileSync(file, JSON.stringify(draft));
  const b = failure.captureFailure(cwd, { ...cases[0], action:'Bash', session:'s', ts:'2026-12-19T00:00:01Z' }, { env, fp:cases[0].fp });
  const updated = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(a.draftId, b.draftId); assert.equal(updated.occurrences, 2); assert.equal(updated.samples.length, 2); assert.equal(updated.text, 'human edit');
  assert.equal(fs.readFileSync(path.join(stateDir(cwd, env), 'failures.jsonl'), 'utf8').trim().split(/\r?\n/).length, 2);
  assert.equal(witness.treeHash(cwd), before);
});

test('interrupted failures are ignored and out-of-repo drafts use HARNESS_HOME', () => {
  const { cwd, env } = fixture(false);
  assert.equal(failure.captureFailure(cwd, { cmd:'npm test', action:'Bash', exitCode:130, interrupted:true, error:'cancelled' }, { env }), null);
  assert.equal(fs.existsSync(path.join(env.HARNESS_HOME, 'state', 'no-repo', 'failures.jsonl')), false);
  const captured = failure.captureFailure(cwd, { cmd:'npm test', action:'Bash', exitCode:1, error:'AssertionError: failed' }, { env });
  assert.ok(fs.existsSync(path.join(env.HARNESS_HOME, 'drafts', `${captured.draftId}.json`)));
});

test('F1: redact secrets and home paths from drafts, samples, and failure records', () => {
  const { cwd, env } = fixture();
  const captured = failure.captureFailure(cwd, { action:'Bash', exitCode:1,
    cmd:'curl -H "Authorization: Bearer sk-live-SUPERSECRET999" --password=MySecretPass!42 GITHUB_TOKEN=ghp_SecretTokenValue1234567890abcd',
    path:'/Users/alice/secret-repo/credentials.env',
    error:'Authorization: Bearer sk-live-SUPERSECRET999 --password=MySecretPass!42 GITHUB_TOKEN=ghp_SecretTokenValue1234567890abcd /Users/alice/private/file' }, { env });
  const draftText = fs.readFileSync(path.join(cwd, '.harness/drafts', `${captured.draftId}.json`), 'utf8');
  const recordText = fs.readFileSync(path.join(stateDir(cwd, env), 'failures.jsonl'), 'utf8');
  for (const value of ['SUPERSECRET999', 'MySecretPass!42', 'SecretTokenValue', '/Users/alice']) {
    assert.equal(draftText.includes(value), false, value);
    assert.equal(recordText.includes(value), false, value);
  }
  assert.match(draftText, /~/);
});

test('D2: keep diagnostic case and numbers in draft text while fingerprint skeleton normalizes them', () => {
  const event = { action:'Bash', cmd:'npm test', exitCode:1,
    error:'test runner refused: set CI=1 for deterministic runs (CI=1 npm test) [ci-env]' };
  const fp = failure.fingerprint(event);
  assert.match(fp.diagnostic, /CI=1/);
  assert.match(fp.diagnostic, /\[ci-env\]/);
  assert.doesNotMatch(fp.skeleton, /CI=1/);
  assert.match(fp.skeleton, /ci=<n>/i);
  const { cwd, env } = fixture();
  const result = failure.captureFailure(cwd, event, { env });
  const draft = JSON.parse(fs.readFileSync(path.join(cwd, '.harness/drafts', `${result.draftId}.json`), 'utf8'));
  assert.match(draft.text, /CI=1/);
});

test('F4: address recognizes leading env assignments and extensionless paths', () => {
  const envCommand = { action:'Bash', cmd:'NODE_ENV=test npm test', error:'[ci-env]', exitCode:3 };
  const commandAddress = failure.proposeAddress(envCommand, {}, failure.fingerprint(envCommand)).address.command;
  assert.match('NODE_ENV=test npm test', new RegExp(commandAddress, 'i'));
  const fileEvent = { action:'Edit', path:'/repo/Makefile', error:'old_string not found in file', exitCode:1 };
  const fileAddress = failure.proposeAddress(fileEvent, {}, failure.fingerprint(fileEvent)).address.path;
  assert.match('/repo/Makefile', new RegExp(fileAddress, 'i'));
});

test('F5: runtime-stale matching experience does not suppress a replacement draft', () => {
  const { cwd, env } = fixture();
  const event = { action:'Bash', cmd:'mycli run', error:'failed', exitCode:1 };
  const fp = failure.fingerprint(event);
  const dir = path.join(cwd, '.harness', 'experiences'); fs.mkdirSync(dir, { recursive:true });
  const file = path.join(dir, 'stale-match.json');
  fs.writeFileSync(file, JSON.stringify({ id:'stale-match', scope:'repo', status:'active', address:{phase:['pre-action'],command:'mycli'}, text:'Run mycli safely.', witness:'mycli run exits 0', source:'test', fingerprint_id:fp.fingerprint_id }));
  experience.markRuntimeStale(cwd, 'stale-match', 'counter-example', 'changed', env);
  const result = failure.captureFailure(cwd, event, { env });
  assert.ok(result.draftId);
});

test('F7: draft directory is git-excluded when repository has no gitignore', () => {
  const { cwd, env } = fixture();
  fs.writeFileSync(path.join(cwd, '.gitignore'), '');
  spawnSync('git', ['-C', cwd, 'add', '.gitignore'], { encoding:'utf8' });
  spawnSync('git', ['-C', cwd, '-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-m', 'empty ignore'], { encoding:'utf8' });
  const captured = failure.captureFailure(cwd, { action:'Bash', cmd:'npm test', error:'AssertionError: failed', exitCode:1 }, { env });
  assert.ok(captured.draftId);
  assert.equal(spawnSync('git', ['-C', cwd, 'status', '--porcelain'], { encoding:'utf8' }).stdout.trim(), '');
});

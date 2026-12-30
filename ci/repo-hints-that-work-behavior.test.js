'use strict';
// Every command that Harness prints for the user can be typed as it stands (#840), and thin input is named (#841, #842).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');
const { packageCommand } = require('../v2/lib/paths');
const { runnable } = require('../v2/lib/board');

const root = path.resolve(__dirname, '..');
const windows = process.platform === 'win32';
function home(t) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-hints-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function program(dir, name) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, windows ? `${name}.cmd` : name), '');
  return dir;
}
const cli = (args, cwd, env = {}) => spawnSync(process.execPath, [path.join(root, 'bin', 'cli.js'), ...args], { cwd, encoding: 'utf8', windowsHide: true,
  env: { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(HARNESS_|CODEX_|CLAUDE)/.test(name))), HOME: cwd, USERPROFILE: cwd, XDG_CONFIG_HOME: path.join(cwd, '.config'), HARNESS_HOME: path.join(cwd, 'harness'), HARNESS_STATE_HOME: path.join(cwd, 'state'), ...env } });

test('a hint says harness only when the user has it, not when npx lent it to this process', t => {
  const dir = home(t);
  const npx = `npx${windows ? '.cmd' : ''} -y harness-everything@latest update`;
  assert.equal(packageCommand('update', { PATH: dir }), npx);
  assert.equal(packageCommand('update', { PATH: program(path.join(dir, '_npx', 'node_modules', '.bin'), 'harness') }), npx);
  assert.equal(packageCommand('update', { PATH: program(path.join(dir, 'bin'), 'harness') }), `harness${windows ? '.cmd' : ''} update`);
  const doctor = cli(['doctor'], dir, { HARNESS_SYSTEM_ONE_MODE: 'live', PATH: path.dirname(process.execPath) + path.delimiter + dir }).stdout;
  assert.match(doctor, /run `(?:harness(?:\.cmd)?|npx(?:\.cmd)? -y harness-everything@latest) verify-install`/);
});

test('dispatch lint names what a thin card leaves out and refuses nothing', t => {
  const dir = home(t);
  const lint = text => { fs.writeFileSync(path.join(dir, 'card.md'), text); return cli(['dispatch', 'lint', '--runner', 'codex', '--card', 'card.md'], dir); };
  const thin = lint('Fix the docs.\n');
  assert.equal(thin.status, 0);
  assert.match(thin.stdout, /does not say which files may change, or which check proves/);
  for (const full of ['Correct docs/a.md. Done when `npm test` passes.\n', 'Say hello. Change no file.\nCheck: the greeting is there.\n', 'Edit Makefile. Run `pytest`.\n', 'Edit src/a.js. Run tsc.\n']) assert.doesNotMatch(lint(full).stdout, /does not say/, full);
});

test('board add says when accept is a sentence, and still writes the card', t => {
  const dir = home(t);
  spawnSync('git', ['init', '-q'], { cwd: dir });
  assert.equal(cli(['board', 'init'], dir).status, 0);
  const add = (id, accept) => { fs.writeFileSync(path.join(dir, 'c.json'), JSON.stringify({ title: 't', owner: 'o', write_set: [`${id}.js`], accept })); return cli(['board', 'add', id, '--json', 'c.json'], dir); };
  const sentence = add('one', 'Everybody understands the page');
  assert.equal(sentence.status, 0);
  assert.match(sentence.stderr, /"Everybody" in accept is no command here.*use check/);
  assert.doesNotMatch(add('two', 'node --test').stderr, /no command/);
  for (const accept of ['CI=1 node x.js', 'cd a && npm test', './run.sh', '! grep x y', '(node a.js)', 'FOO="a b" node x.js', 'Test-Path foo', 'unset FOO && node x.js']) assert.equal(runnable(accept, dir), true, accept);
});

test('no printed hint takes harness for granted', () => {
  // Help texts and "Usage:" lines show the form of a command; every other text goes through packageCommand.
  // Comments are not printed. A text can start lines above the command, so every line is read.
  const COMMAND = /['"`\s(;]harness (?:--help|\$\{|(?:install|uninstall|update|verify|verify-install|doctor|board|exp|sense|dispatch|plugin-sync|codex-hooks|next|worktree|push|pr-wait|report|add)\b)/;
  const files = spawnSync('git', ['ls-files', 'bin', 'scripts', 'v2/bin', 'v2/lib'], { cwd: root, encoding: 'utf8' }).stdout.split('\n')
    .filter(file => file.endsWith('.js') && !['scripts/lib/cli-help.js', 'scripts/lib/advisory-text.js'].includes(file)); // the second is guidance for agents
  assert.ok(files.includes('scripts/harness-install.js'));
  const found = files.flatMap(file => fs.readFileSync(path.join(root, file), 'utf8').split('\n')
    .map((line, i, lines) => ({ line: /npm install -g harness-everything/.test(lines[i - 1]) ? '' : line.replace(/(^|\s)\/\/.*$|^\s*\*.*$/, ''), at: `${file}:${i + 1}: ${line.trim().slice(0, 120)}` }))
    .filter(({ line }) => COMMAND.test(line) && !/usage:/i.test(line)).map(({ at }) => at));
  assert.deepEqual(found, []);
});

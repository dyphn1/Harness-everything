'use strict';

// The install and uninstall menus, seen the way a person sees them: the output goes to a small virtual screen.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'cli.js');

// Runs one menu in a child with a terminal of the given size. After each key it returns the screen with its scrollback.
function menu({ columns, rows, call, keys }) {
  const script = `
    const { EventEmitter } = require('node:events');
    const [columns, rows, keys] = ${JSON.stringify([columns, rows, keys])};
    const history = []; const blank = () => Array(columns).fill(' ');
    let screen = Array.from({ length: rows }, blank), r = 0, c = 0;
    const down = () => { if (r === rows - 1) { history.push(screen.shift()); screen.push(blank()); } else r++; };
    const write = text => {
      for (let i = 0; i < text.length;) {
        const esc = /^\\x1b\\[(\\??\\d*)(?:;\\d+)?([A-Za-z])/.exec(text.slice(i, i + 16));
        if (esc) {
          const n = Number(esc[1]) || 1;
          if (esc[2] === 'A') r = Math.max(0, r - n);
          else if (esc[2] === 'B') r = Math.min(rows - 1, r + n);
          else if (esc[2] === 'G') c = n - 1;
          else if (esc[2] === 'K') screen[r] = esc[1] === '2' ? blank() : [...screen[r].slice(0, c), ...blank().slice(c)];
          else if (esc[2] === 'J') { screen[r] = [...screen[r].slice(0, c), ...blank().slice(c)]; for (let y = r + 1; y < rows; y++) screen[y] = blank(); }
          i += esc[0].length; continue;
        }
        const ch = String.fromCodePoint(text.codePointAt(i)); i += ch.length;
        if (ch === '\\n') { down(); c = 0; } else if (ch === '\\r') c = 0;
        else { if (c === columns) { c = 0; down(); } screen[r][c++] = ch; if (/[\\u1100-\\u115f\\u2e80-\\ua4cf\\uac00-\\ud7a3\\uf900-\\ufaff\\uff00-\\uff60]/.test(ch)) { if (c < columns) screen[r][c] = ''; c++; } }
      }
    };
    const shot = () => [...history, ...screen].map(row => row.join('').trimEnd()).join('\\n').trimEnd();
    const real = process.stdout.write.bind(process.stdout);
    Object.defineProperty(process.stdout, 'columns', { value: columns, configurable: true });
    Object.defineProperty(process.stdout, 'rows', { value: rows, configurable: true });
    const stdin = Object.assign(new EventEmitter(), { isTTY: true, setRawMode() {}, resume() {}, pause() {} });
    Object.defineProperty(process, 'stdin', { value: stdin });
    process.stdout.write = text => { write(String(text)); return true; };
    const prompts = require(${JSON.stringify(path.join(ROOT, 'scripts', 'lib', 'prompts.js'))});
    const shots = []; let result;
    write('Title\\n');
    (${call})(prompts).then(value => { result = value; });
    (async () => {
      shots.push(shot());
      for (const name of keys) { stdin.emit('keypress', name.length === 1 ? name : undefined, { name }); await null; shots.push(shot()); }
      await new Promise(done => setImmediate(done));
      real(JSON.stringify({ shots, result }));
    })();`;
  const run = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout);
}

const count = (text, part) => text.split(part).length - 1;
const MANY = `p => p.interactiveSelect(Array.from({ length: 34 }, (_, i) => ({ id: 'skill-' + i, name: 'skill-' + i, description: 'A long description of what this one does. '.repeat(4), checked: true })))`;

for (const [columns, rows] of [[80, 24], [60, 20], [40, 12], [120, 50]]) {
  test(`a list of 34 stays in one place at ${columns}x${rows}`, () => {
    const { shots } = menu({ columns, rows, call: MANY, keys: [...Array(36).fill('down'), 'up', 'up'] });
    for (const screen of shots) {
      assert.equal(count(screen, 'Title'), 1, screen);
      assert.equal((screen.match(/^> /gm) || []).length, 1, `one current line:\n${screen}`);
      const names = [...screen.matchAll(/\] (skill-\d+)/g)].map(m => m[1]);
      assert.equal(new Set(names).size, names.length, `each entry once:\n${screen}`);
      assert.match(screen, /Ctrl\+C/);
    }
  });
}

test('the menu says how many were chosen, also those that are not on the screen', () => {
  const all = menu({ columns: 80, rows: 24, call: MANY, keys: ['return'] });
  assert.match(all.shots.at(-1), /34 of 34 selected/);
  const some = menu({ columns: 80, rows: 24, call: MANY, keys: ['space', 'return'] });
  assert.match(some.shots.at(-1), /33 of 34 selected/);
  assert.match(some.shots.at(-1), /skill-0/);
  assert.equal(some.result.filter(item => item.checked).length, 33);
});

test('one key selects everything or nothing, and a required entry stays', () => {
  const call = `p => p.interactiveSelect([{ id: 'core', checked: true, required: true }, { id: 'b', checked: true }, { id: 'c', checked: false }])`;
  const ids = keys => menu({ columns: 80, rows: 24, call, keys: [...keys, 'return'] }).result.filter(item => item.checked).map(item => item.id);
  assert.deepEqual(ids(['a']), ['core', 'b', 'c']);
  assert.deepEqual(ids(['a', 'a']), ['core']);
  assert.deepEqual(ids(['space']), ['core', 'b']);
});

test('wide characters do not break the lines', () => {
  const call = `p => p.interactiveSingleSelect(Array.from({ length: 4 }, (_, i) => ({ id: String(i), name: '安裝到目前的專案資料夾'.repeat(5) + i })))`;
  const { shots, result } = menu({ columns: 50, rows: 14, call, keys: ['down', 'down', 'down', 'return'] });
  for (const screen of shots.slice(0, -1)) assert.equal((screen.match(/^[> ] \[/gm) || []).length, 4, screen);
  assert.equal(result, '3');
});

function project(t) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-installer-screen-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const repo = path.join(base, 'repo'), home = path.join(base, 'home');
  fs.mkdirSync(repo); fs.mkdirSync(home);
  const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), APPDATA: path.join(home, 'AppData'), HARNESS_HOME: path.join(home, '.harness'), HARNESS_STATE_HOME: path.join(home, 'state') };
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: repo }).status, 0);
  return { repo, home, base, run: (args, cwd = repo) => spawnSync(process.execPath, [CLI, ...args], { cwd, env, encoding: 'utf8', input: '' }) };
}

test('uninstall keeps the lessons and settings of the project in .harness', t => {
  const { repo, run } = project(t);
  const lesson = path.join(repo, '.harness', 'experiences', 'mine.json');
  fs.mkdirSync(path.dirname(lesson), { recursive: true });
  fs.writeFileSync(lesson, '{"id":"mine"}');
  fs.writeFileSync(path.join(repo, '.harness', 'verify.json'), '{}');
  // A skill copy of an early version: our author and the name of a shipped skill.
  fs.mkdirSync(path.join(repo, '.harness', 'skills', 'tdd'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.harness', 'skills', 'tdd', 'SKILL.md'), '---\nname: tdd\ndescription: x\nmetadata:\n  author: Miya Daniel\n---\n');
  assert.equal(run(['install', '--claude', '--local']).status, 0);
  assert.equal(run(['uninstall', '--local', '--skills']).status, 0);
  assert.equal(fs.readFileSync(lesson, 'utf8'), '{"id":"mine"}');
  assert.ok(fs.existsSync(path.join(repo, '.harness', 'verify.json')));
  assert.ok(!fs.existsSync(path.join(repo, '.harness', 'skills')), 'the skill copies of old versions go');
});

test('a global install writes only for the chosen host', t => {
  const { home, run } = project(t);
  assert.equal(run(['install', '--global', '--claude']).status, 0);
  assert.ok(fs.existsSync(path.join(home, '.claude', 'skills', 'tdd')));
  for (const other of ['.continue', '.hermes', '.cursorrules']) assert.ok(!fs.existsSync(path.join(home, other)), other);
});

test('install and uninstall say it in a few lines, with paths of the project', t => {
  const { repo, base, run } = project(t);
  const installed = run(['install', '--claude', '--local']);
  assert.match(installed.stdout, /34 skills/);
  assert.match(installed.stdout, / \.claude\/settings\.json/);
  assert.ok(installed.stdout.split('\n').length < 25, installed.stdout);
  const removed = run(['uninstall', '--local', '--skills']);
  assert.match(removed.stdout, /34 skills/);
  assert.ok(!removed.stdout.includes(base), removed.stdout);
  assert.ok(removed.stdout.split('\n').length < 25, removed.stdout);
  assert.equal(installed.stderr + removed.stderr, '', 'no warning on the ordinary way');
  assert.deepEqual(fs.readdirSync(repo), ['.git']);
});

test('every command explains itself with --help and -h and changes nothing', t => {
  const { repo, home, run } = project(t);
  const commands = [...fs.readFileSync(CLI, 'utf8').matchAll(/^ {2}case '([^']+)'/gm)].map(m => m[1]);
  assert.ok(commands.length >= 20);
  for (const command of commands) for (const flag of ['--help', '-h']) {
    const result = run([command, flag]);
    assert.equal(result.status, 0, `${command} ${flag}: ${result.stderr}`);
    assert.match(result.stdout, /^Usage: harness /m, `${command} ${flag}`);
    assert.ok(result.stdout.split('\n').length < 40, `${command} ${flag} is short`);
  }
  assert.deepEqual(fs.readdirSync(repo), ['.git']);
  assert.deepEqual(fs.readdirSync(home), []);
});

test('mistakes end with their own message, not with a success or a stack trace', t => {
  const { base, repo, run } = project(t);
  const outside = path.join(base, 'outside');
  fs.mkdirSync(outside);
  const unknown = run(['foo']);
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /Unknown command: "foo"/);
  assert.ok((unknown.stdout + unknown.stderr).split('\n').length < 6);
  const missing = run(['add', 'no-such-skill']);
  assert.equal(missing.status, 1);
  assert.doesNotMatch(missing.stdout, /SUCCESS|installed/i);
  assert.deepEqual(fs.readdirSync(repo), ['.git']);
  for (const args of [['install', '--bogus'], ['add', '--bogus'], ['uninstall', '--local', '--bogus'], ['verify-install', '--bogus']]) {
    const wrong = run(args);
    assert.equal(wrong.status, 1, args.join(' '));
    assert.match(wrong.stderr, /unknown option --bogus/);
  }
  assert.deepEqual(fs.readdirSync(repo), ['.git']);
  assert.match(run(['board', 'next']).stderr, /harness\.js" board init/);
  const verify = run(['verify-install'], outside);
  assert.equal(verify.status, 1);
  assert.doesNotMatch(verify.stderr, /at .*\.js:\d+/);
  assert.match(verify.stderr, /--global/);
  const uninstall = run(['uninstall', '--local'], outside);
  assert.equal(uninstall.status, 1);
  assert.match(uninstall.stderr, /Uninstall failed/);
  assert.doesNotMatch(uninstall.stderr, /cannot install/i);
});

for (const args of [['--hermes'], ['--codex', '--local'], ['--claude', '--no-skills']]) {
  test(`verify-install accepts what install ${args.join(' ')} made`, t => {
    const { run } = project(t);
    assert.equal(run(['install', ...args]).status, 0);
    const result = run(['verify-install']);
    assert.equal(result.status, 0, result.stderr + result.stdout);
  });
}

// Runs the installer as if a person sat at a terminal and pressed Enter in every menu.
function atTerminal(t, args, { key = "undefined, { name: 'return' }", status = 0 } = {}) {
  const { repo, home, base } = project(t);
  const preload = path.join(base, 'terminal.js');
  fs.writeFileSync(preload, `
    const { EventEmitter } = require('node:events');
    const stdin = Object.assign(new EventEmitter(), { isTTY: true, setRawMode() {}, resume() {}, pause() {} });
    Object.defineProperty(process, 'stdin', { value: stdin });
    Object.defineProperty(process.stdout, 'isTTY', { value: true });
    let idle = 0; // a second without a menu ends it
    const keys = setInterval(() => { idle = stdin.listenerCount('keypress') ? 0 : idle + 1; if (idle > 50) clearInterval(keys); stdin.emit('keypress', ${key}); }, 20);`);
  const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), APPDATA: path.join(home, 'AppData'), HARNESS_HOME: path.join(home, '.harness'), HARNESS_STATE_HOME: path.join(home, 'state') };
  const run = spawnSync(process.execPath, ['-r', preload, path.join(ROOT, 'scripts', 'harness-install.js'), ...args], { cwd: repo, env, encoding: 'utf8' });
  assert.equal(run.status, status, run.stderr);
  return { repo, out: run.stdout };
}

test('--no-skills also holds in the menus', t => {
  const { repo, out } = atTerminal(t, ['install', '--no-skills']);
  assert.match(out, /which hosts/);
  assert.doesNotMatch(out, /which skills/);
  assert.ok(fs.existsSync(path.join(repo, '.claude', 'settings.json')));
  assert.ok(!fs.existsSync(path.join(repo, '.claude', 'skills')) && !fs.existsSync(path.join(repo, '.agents')));
  assert.ok(fs.existsSync(path.join(atTerminal(t, ['install']).repo, '.claude', 'skills', 'tdd')), 'control: without the option the menu installs them');
});

test('add without a name lists the skills, also at a terminal', t => {
  const { repo, out } = atTerminal(t, ['add']);
  assert.match(out, /^tdd: /m);
  assert.match(out, /Nothing was installed/);
  assert.deepEqual(fs.readdirSync(repo), ['.git']);
});

test('verify names an option it does not know and runs no test', t => {
  const { repo, run } = project(t);
  fs.writeFileSync(path.join(repo, 'package.json'), '{"scripts":{"test":"echo TESTS-RAN"}}');
  const wrong = run(['verify', '--bogus']);
  assert.equal(wrong.status, 1);
  assert.match(wrong.stderr, /unknown option --bogus/);
  assert.doesNotMatch(wrong.stdout, /TESTS-RAN/);
  fs.writeFileSync(path.join(repo, 'ran.js'), 'console.log("RAN")');
  const wrapped = run(['verify', '--bogus', '--', 'node', 'ran.js']);
  assert.equal(wrapped.status, 1);
  assert.doesNotMatch(wrapped.stdout, /RAN/);
  assert.match(run(['verify', '--', 'node', 'ran.js', '--bogus']).stdout, /RAN/, 'control: behind -- it belongs to the command');
  assert.match(run(['verify']).stdout, /TESTS-RAN/, 'control: without it the test runs');
});

test('Ctrl+C in a menu ends it and installs nothing', t => {
  const { repo } = atTerminal(t, ['install'], { key: "undefined, { name: 'c', ctrl: true }", status: 130 });
  assert.deepEqual(fs.readdirSync(repo), ['.git']);
});

'use strict';
// The packed package as a user gets it, in a real terminal: menus, check, update preview and removal, from start to end.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');
const DOWN = '\x1b[B', ENTER = '\r';

// A pseudo terminal, which Node does not have. A key is sent when the program has been silent for a moment.
const TERMINAL = String.raw`
import fcntl, json, os, pty, re, select, struct, sys, termios, time
job = json.load(sys.stdin)
pid, fd = pty.fork()
if pid == 0:
    time.sleep(.1)
    os.chdir(job['cwd'])
    os.execvpe(job['command'][0], job['command'], job['env'])
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', job['rows'], job['columns'], 0, 0))
out, keys, last = b'', list(job['keys']), time.time()
while time.time() - last < 60:
    if select.select([fd], [], [], .4)[0]:
        try: data = os.read(fd, 65536)
        except OSError: break
        if not data: break
        out += data; last = time.time()
    elif keys and out:
        os.write(fd, keys.pop(0).encode()); last = time.time()
else:
    os.kill(pid, 9)
status = os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1])
print(json.dumps({'status': status, 'left': len(keys), 'text': re.sub(r'\x1b\[[0-9;?]*[A-Za-z]', '', out.decode('utf8', 'replace')).replace('\r', '')}))
`;

function packed(t) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'harness-walk-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const modules = path.join(base, 'app', 'node_modules'), home = path.join(base, 'home'), bin = path.join(base, 'bin');
  for (const dir of [modules, home, bin]) fs.mkdirSync(dir, { recursive: true });
  const run = (command, args, options) => {
    const r = spawnSync(command, args, { encoding: 'utf8', ...options });
    assert.equal(r.status, 0, `${command} ${args[0]}: ${r.stderr}`);
    return r.stdout;
  };
  // The npm of Node 22 prints more than the JSON of --json, so the file itself is the answer.
  run('npm', ['pack', '--ignore-scripts', '--pack-destination', base], { cwd: root, env: { ...process.env, HOME: home, npm_config_cache: path.join(base, 'npm') } });
  const filename = fs.readdirSync(base).find(name => name.endsWith('.tgz'));
  run('tar', ['-xzf', path.join(base, filename), '-C', modules]);
  fs.renameSync(path.join(modules, 'package'), path.join(modules, 'harness-everything'));
  // Only what the package says it needs; anything else that is missing has to fail here.
  const copy = name => {
    if (fs.existsSync(path.join(modules, name))) return;
    fs.cpSync(path.join(root, 'node_modules', name), path.join(modules, name), { recursive: true });
    Object.keys(JSON.parse(fs.readFileSync(path.join(modules, name, 'package.json'), 'utf8')).dependencies || {}).forEach(copy);
  };
  Object.keys(require('../package.json').dependencies || {}).forEach(copy);
  fs.symlinkSync(process.execPath, path.join(bin, 'node'));
  // No host is on this path, so nothing can reach the real ones.
  const env = { PATH: `${bin}:/usr/bin:/bin`, HOME: home, HARNESS_HOME: path.join(home, '.harness'), TERM: 'xterm-256color', LANG: 'en_US.UTF-8' };
  const cli = path.join(modules, 'harness-everything', 'bin', 'cli.js');
  return { base, home, cli, git: (cwd, ...args) => run('git', args, { cwd, env }),
    walk(cwd, columns, rows, args, keys = []) {
      const r = JSON.parse(run('python3', ['-c', TERMINAL], { input: JSON.stringify({ cwd, columns, rows, keys, env, command: ['node', cli, ...args] }) }));
      assert.doesNotMatch(r.text, /\n\s+at .*:\d+:\d+|\bundefined\b|\[object |Error:/, r.text);
      return r;
    } };
}

const noTerminal = process.platform === 'win32' ? 'Windows has no pseudo terminal in Python' : spawnSync('python3', ['-c', 'import pty, os; os.waitstatus_to_exitcode']).status !== 0 && 'python3 is missing';
test('install, check, update preview and uninstall in a terminal, from the packed package', { skip: noTerminal, timeout: 240000 }, t => {
  const { base, home, git, walk } = packed(t);
  for (const [columns, rows] of [[80, 24], [60, 20]]) {
    const repo = path.join(base, `repo-${columns}`);
    fs.mkdirSync(repo);
    git(repo, 'init', '-q');
    fs.writeFileSync(path.join(repo, 'mine.txt'), 'mine\n');

    const install = walk(repo, columns, rows, ['install'], [DOWN, ' ', ENTER, ENTER, ENTER]);
    assert.equal(install.status, 0, install.text);
    assert.equal(install.left, 0, `every menu came:\n${install.text}`);
    assert.match(install.text, /34 of 34 selected/);
    assert.match(install.text, /Check it: +npx -y harness-everything@latest verify-install\nRemove it: npx -y harness-everything@latest uninstall/);
    assert.ok(fs.existsSync(path.join(repo, '.claude', 'settings.json')));

    const verify = walk(repo, columns, rows, ['verify-install']);
    assert.equal(verify.status, 0, verify.text);
    assert.match(verify.text, /INSTALL VERIFICATION PASSED/);
    const status = git(repo, 'status', '--short');
    const preview = walk(repo, columns, rows, ['update', '--dry-run']);
    assert.equal(preview.status, 1, preview.text);
    assert.match(preview.text, /The claude CLI was not found\. Install it/, 'no host is on this path, and it says so');
    assert.equal(git(repo, 'status', '--short'), status, 'a preview changes nothing');

    const uninstall = walk(repo, columns, rows, ['uninstall'], [ENTER, ENTER]);
    assert.equal(uninstall.status, 0, uninstall.text);
    assert.match(uninstall.text, /Skills: 34 in this project/);
    assert.match(uninstall.text, /34 skills removed/);
    assert.deepEqual(fs.readdirSync(repo).sort(), ['.git', 'mine.txt'], 'only the content of the user is left');
  }
  assert.ok(!fs.existsSync(path.join(home, '.claude', 'skills')), 'the home folder was not chosen');
});

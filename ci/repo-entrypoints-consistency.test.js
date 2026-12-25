// Refs #590
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const core = 'skills/workflow/harness-everything';
const tdd = 'skills/development/tdd';
const learning = 'skills/learning/experience-review';

function exists(relative) {
  return fs.existsSync(path.join(root, relative));
}

test('package entry points target canonical source skill paths', () => {
  assert.equal(packageJson.main, `${core}/scripts/session-bootstrap.js`);
  for (const scriptName of ['test', 'self-regression', 'tdd:quality', 'predictor:install']) {
    const match = packageJson.scripts[scriptName].match(/\bnode\s+([^\s]+)/);
    assert.ok(match, `${scriptName} declares a node entry point`);
    assert.ok(exists(match[1]), `${scriptName} target exists: ${match[1]}`);
  }
  assert.equal(packageJson.scripts['tdd:quality'], `node ${tdd}/scripts/quality-gate.js`);
  assert.ok(!exists('tdd/scripts/quality-gate.js'), 'a stale root-level tdd copy cannot mask a missing target');
  assert.ok(!exists('experience-review/scripts/self-regression.js'), 'a stale root-level experience-review copy cannot mask a missing target');
});

test('registered Claude source hook commands resolve from the source root', () => {
  const hooks = JSON.parse(fs.readFileSync(path.join(root, 'hooks/hooks.json'), 'utf8'));
  const commands = [];
  function collect(value) {
    if (Array.isArray(value)) return value.forEach(collect);
    if (!value || typeof value !== 'object') return;
    if (typeof value.command === 'string' && value.command.startsWith('node "${CLAUDE_PLUGIN_ROOT}/')) {
      // Arguments may follow the quoted path.
      commands.push(value.command.slice('node "${CLAUDE_PLUGIN_ROOT}/'.length).split('"')[0]);
    }
    Object.values(value).forEach(collect);
  }
  collect(hooks);
  assert.ok(commands.length > 0);
  for (const command of commands) {
    assert.ok(exists(command), `hook target exists: ${command}`);
  }
  assert.ok(commands.includes(`${core}/scripts/prompt-route.js`));
});

test('source CLI routes through the moved Core router', () => {
  const result = spawnSync(process.execPath, [path.join(root, 'bin/cli.js'), 'next', 'fix a small bug'], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, HARNESS_OBSERVATIONS: 'off' },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /RECOMMENDED TIER:/);
  assert.doesNotMatch(result.stderr, /MODULE_NOT_FOUND|kernel router not found/);
});

test('CLI reports a missing moved router without consulting stale package copies', () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-590-c1-missing-router-'));
  try {
    const bin = path.join(fixture, 'bin');
    fs.mkdirSync(bin, { recursive: true });
    fs.copyFileSync(path.join(root, 'bin/cli.js'), path.join(bin, 'cli.js'));
    const result = spawnSync(process.execPath, [path.join(bin, 'cli.js'), 'next', 'fix a bug'], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Harness kernel router not found at skills\/workflow\/harness-everything\/scripts\/prompt-route\.js/);
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});

test('source audit resolves the moved TDD quality gate directly', () => {
  assert.equal(require.resolve('../skills/development/tdd/scripts/quality-gate'), path.join(root, tdd, 'scripts/quality-gate.js'));
  assert.equal(require.resolve('../contract-integrity/scripts/audit'), path.join(root, 'contract-integrity/scripts/audit.js'));
  assert.ok(exists(`${learning}/scripts/register-dynamic-skill.js`));
});

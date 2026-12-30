#!/usr/bin/env node
/**
 * Harness Everything CLI
 * Behavior and orchestration runtime for AI coding agents
 */

const { spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const packageCommand = args => require('../v2/lib/paths').packageCommand(args); // loaded only when a hint is printed

const args = process.argv.slice(2);
const command = args[0];

if (!command || command === '--help' || command === '-h') {
  showHelp();
  process.exit(0);
}

if (command === '--version' || command === '-v' || command === 'version') {
  if (args.slice(1).some(arg => arg === '--help' || arg === '-h')) console.log('Usage: harness version   (also --version, -v)\nPrints the version of the installed package.');
  else showVersion();
  process.exit(0);
}

// Asking for help must never start the command. What follows `--` belongs to the wrapped command.
const ownArgs = args.slice(1, args.includes('--') ? args.indexOf('--') : undefined);
// dispatch lint and dispatch explain have a help of their own.
if (ownArgs.some(arg => arg === '--help' || arg === '-h') && !(command === 'dispatch' && ['lint', 'explain'].includes(args[1]))) {
  const { knows, commandHelp } = require('../scripts/lib/cli-help');
  if (!knows(command)) unknownCommand();
  const text = commandHelp(command);
  if (text) {
    console.log(text);
    process.exit(0);
  }
}

switch (command) {
  case 'install': {
    const options = args.slice(1);
    const plugins = ['claude', 'codex', 'agy', 'opencode'].filter(host => options.includes('--' + host));
    const direct = options.some(arg => ['--local', '--global', '-g', '--all', '--copy', '--symlink', '--skill', '--skills', '--no-skills'].includes(arg));
    if (!plugins.length || direct) {
      runInstaller(options);
      break;
    }
    const flags = options.filter(arg => !plugins.includes(arg.slice(2)) || !arg.startsWith('--'));
    if (flags.some(arg => !['--dry-run', '--json', '--yes', '-y'].includes(arg))) {
      console.error(`For mixed selections, install plugins separately from project rules. See ${packageCommand('install --help')}.`);
      process.exit(2);
    }
    const script = path.join(__dirname, '..', 'scripts', 'update.js');
    for (const host of plugins) {
      const probe = spawnSync(process.execPath, [script, '--host', host, '--dry-run', '--json'], { encoding: 'utf8' });
      if (probe.status !== 0) {
        let message = probe.stdout || probe.stderr;
        if (!flags.includes('--json')) try { message = `blocked: ${JSON.parse(message).message}`; } catch { /* print it as it came */ }
        console.error(message);
        process.exit(1);
      }
    }
    for (const host of plugins) {
      const result = spawnSync(process.execPath, [script, '--host', host, ...flags], { stdio: 'inherit' });
      if (result.status !== 0) process.exit(result.status || 1);
    }
    break;
  }
  case 'add':
  case 'skill':
  case 'skills':
  case 'uninstall':
    runInstaller(args.slice(1));
    break;
  case 'test':
  case 'self-regression':
    runSelfRegression();
    break;
  case 'next':
    runNext(args.slice(1));
    break;
  case 'verify':
    // Bare `verify` is the project gate; these two forms record a witness (DIST-008).
    {
      // An option that is not known must not quietly start anything. What follows -- belongs to the command.
      const own = args.slice(1, args.includes('--') ? args.indexOf('--') : undefined);
      const unknown = own.find((arg, i) => arg !== '--item' && own[i - 1] !== '--item');
      if (unknown) {
        console.error(`Verification failed: unknown ${unknown.startsWith('-') ? 'option' : 'argument'} ${unknown}; see ${packageCommand('verify --help')}`);
        process.exit(1);
      }
    }
    if (recordsWitness(args)) runCore(args);
    else runVerify();
    break;
  case 'doctor':
  case 'sense':
  case 'exp':
  case 'board':
    runCore(args);
    break;
  case 'verify-install':
    runInstallVerification(args.slice(1));
    break;
  case 'codex-hooks':
    runCodexHooksCompat(args.slice(1));
    break;
  case 'update':
    runScript('update.js', args.slice(1));
    break;
  case 'plugin-sync':
    runPluginSync(args.slice(1));
    break;
  case 'pr-wait':
    runScript('pr-wait.js', args.slice(1));
    break;
  case 'worktree':
    runScript('worktree-create.js', args.slice(1));
    break;
  case 'push':
    runScript('branch-push.js', args.slice(1));
    break;
  case 'dispatch':
    runScript('worker-dispatch.js', args.slice(1).map(arg => arg === '-h' ? '--help' : arg));
    break;
  case 'report':
    runScript('report-write.js', args.slice(1));
    break;
  case 'wait':
    runScript('wait-for.js', args.slice(1));
    break;
  case 'ps':
    runScript('process-list.js', args.slice(1));
    break;
  default:
    unknownCommand();
}

function unknownCommand() {
  console.error(`[Error] Unknown command: "${command}". "${packageCommand('--help')}" lists the commands.`);
  process.exit(1);
}

function showVersion() {
  const pkgPath = path.resolve(__dirname, '..', 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  console.log(pkg.version);
}

function showHelp() {
  console.log(require('../scripts/lib/cli-help').overview());
}

function runInstaller(installArgs) {
  const installerPath = path.resolve(__dirname, '..', 'scripts', 'harness-install.js');
  if (fs.existsSync(installerPath)) {
    require(installerPath);
  } else {
    console.error("[Error] Installer script not found at scripts/harness-install.js");
    process.exit(1);
  }
}

function runSelfRegression() {
  // The tests need the repository and its development packages; from npm they would fail after minutes.
  if (!fs.existsSync(path.resolve(__dirname, '..', '.git'))) {
    console.error(`This runs the tests of Harness itself and needs a clone of its repository, with "npm ci".\nTo check this installation: ${packageCommand('verify-install')}. To check hooks and lessons: ${packageCommand('doctor')}.`);
    process.exit(2);
  }
  const regressionPath = path.resolve(__dirname, '..', 'skills', 'learning', 'experience-review', 'scripts', 'self-regression.js');
  if (fs.existsSync(regressionPath)) {
    const result = spawnSync(process.execPath, [regressionPath], { stdio: 'inherit' });
    process.exit(result.status);
  } else {
    console.error("[Error] Self-regression script not found.");
    process.exit(1);
  }
}

// Both wrappers resolve scripts relative to this CLI's own package install
// (not the caller's cwd), so they work identically regardless of which
// platform-specific directory (.codex/skills/, .cursor/skills/, ...) a copy
// of the harness-everything skill also happens to be sitting in.
function runNext(nextArgs) {
  const routerPath = path.resolve(__dirname, '..', 'skills', 'workflow', 'harness-everything', 'scripts', 'prompt-route.js');
  if (!fs.existsSync(routerPath)) {
    console.error("[Error] Harness kernel router not found at skills/workflow/harness-everything/scripts/prompt-route.js");
    process.exit(1);
  }
  const prompt = nextArgs.join(' ');
  const result = spawnSync(process.execPath, [routerPath, prompt], { stdio: ['inherit', 'pipe', 'inherit'], encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const text = result.stdout || '';
  // The text is written for an agent, so a person gets the answer first.
  const said = label => (text.match(new RegExp(`^=> ${label}: (.+)$`, 'm')) || [])[1];
  if (said('RECOMMENDED TIER')) {
    console.log(`Tier: ${said('RECOMMENDED TIER')}\nWorkflow: ${said('WORKFLOW STRATEGY') || 'none'}\nReason: ${said('RATIONALE') || 'not given'}\n\nThe full text for an agent:`);
  }
  process.stdout.write(text);
  if (result.error) console.error(`[Error] The router could not be started: ${result.error.message}. Without a second process: node "${routerPath}" "<request>"`);
  process.exitCode = result.status === null ? 1 : result.status; // process.exit could cut the text off in a pipe
}

function runVerify() {
  const gatePath = path.resolve(__dirname, '..', 'skills', 'workflow', 'harness-everything', 'scripts', 'project-verify.js');
  if (!fs.existsSync(gatePath)) {
    console.error("[Error] Verify gate script not found at skills/workflow/harness-everything/scripts/project-verify.js");
    process.exit(1);
  }
  const result = spawnSync(process.execPath, [gatePath], { stdio: 'inherit' });
  process.exit(result.status === null ? 1 : result.status);
}

// A form without its operand stays the project gate, as before. Options after `--` belong to the command.
function recordsWitness(verifyArgs) {
  const sep = verifyArgs.indexOf('--');
  const own = sep < 0 ? verifyArgs : verifyArgs.slice(0, sep);
  // --item without an id goes there too, and is refused there; it must not run the gate of the project.
  return (sep >= 0 && sep + 1 < verifyArgs.length) || own.includes('--item');
}

// The code behind these commands lives in v2/; the commands themselves are the public surface (DIST-008).
function runCore(coreArgs) {
  const script = path.resolve(__dirname, '..', 'v2', 'bin', 'harness.js');
  const result = spawnSync(process.execPath, [script, ...coreArgs], { stdio: 'inherit' });
  process.exit(result.status === null ? 1 : result.status);
}

function runInstallVerification(verifyArgs) {
  const script = path.resolve(__dirname, '..', 'scripts', 'install-verify.js');
  if (!fs.existsSync(script)) {
    console.error('[Error] Install verification script not found.');
    process.exit(1);
  }
  const result = spawnSync(process.execPath, [script, ...verifyArgs], { stdio: 'inherit' });
  process.exit(result.status === null ? 1 : result.status);
}

function runCodexHooksCompat(compatArgs) {
  const script = path.resolve(__dirname, '..', 'scripts', 'codex-hooks-manage.js');
  if (!fs.existsSync(script)) {
    console.error('[Error] Codex hooks compatibility script not found.');
    process.exit(1);
  }
  const result = spawnSync(process.execPath, [script, ...compatArgs], { stdio: 'inherit' });
  process.exit(result.status === null ? 1 : result.status);
}

function runScript(name, scriptArgs) {
  const result = spawnSync(process.execPath, [path.resolve(__dirname, '..', 'scripts', name), ...scriptArgs], { stdio: 'inherit' });
  process.exit(result.status === null ? 1 : result.status);
}

function runPluginSync(pluginArgs) {
  const script = path.resolve(__dirname, '..', 'scripts', 'plugin-sync.js');
  if (!fs.existsSync(script)) {
    console.error('[Error] Native plugin synchronization script not found.');
    process.exit(1);
  }
  const result = spawnSync(process.execPath, [script, ...pluginArgs], { stdio: 'inherit' });
  process.exit(result.status === null ? 1 : result.status);
}

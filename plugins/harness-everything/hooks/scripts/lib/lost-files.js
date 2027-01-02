'use strict';

const spawnSync = (...args) => require('child_process').spawnSync(...args); // loading it takes 8 ms, and most events start no program

function cleanTargets(folder, args) {
  const run = spawnSync('git', ['-c', 'core.fsmonitor=false', '-c', 'core.quotePath=false', '-C', folder, 'clean', '-n', ...args.map(arg => (/^-[A-Za-z]*q/.test(arg) ? arg.replace(/q/g, '') : arg)).filter(arg => arg !== '-' && arg !== '--quiet')], {
    encoding: 'utf8', timeout: 5000, windowsHide: true, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
    env: { ...process.env, LC_ALL: 'C', LANGUAGE: 'C', GIT_OPTIONAL_LOCKS: '0' },
  });
  if (run.error || run.status !== 0) return null;
  return String(run.stdout || '').split(/\r?\n/).filter(line => line.startsWith('Would remove ')).map(line => line.slice('Would remove '.length));
}

module.exports = { cleanTargets };

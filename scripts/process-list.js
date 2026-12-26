#!/usr/bin/env node
'use strict';
// Lists processes by a text in their command line, but prints only number, age and program name:
// command lines carry API keys, and `pgrep -fl` showed one twice. Exit: 0 found, 1 none, 2 error.

const { spawnSync } = require('node:child_process');

function read() {
  const windows = process.platform === 'win32';
  const r = windows
    ? spawnSync('powershell.exe', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process | ForEach-Object { '{0} {1} {2} {3}' -f $_.ProcessId, $_.ParentProcessId, [int]((Get-Date) - $_.CreationDate).TotalSeconds, ($_.Name + ' ' + $_.CommandLine) }"], { encoding: 'utf8', timeout: 30000, killSignal: 'SIGKILL', maxBuffer: 32 * 1024 * 1024 })
    : spawnSync('ps', ['-axww', '-o', 'pid=,ppid=,etime=,command='], { encoding: 'utf8', timeout: 30000, killSignal: 'SIGKILL', maxBuffer: 32 * 1024 * 1024 });
  if (r.status !== 0) throw new Error('the process list is not available');
  return r.stdout.split(/\r?\n/).map(line => /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line)).filter(Boolean)
    .map(([, pid, ppid, age, command]) => ({ pid: Number(pid), ppid: Number(ppid), age: windows ? `${age}s` : age, command }));
}

// The search itself, and the shell that started it, hold the text too: leave out this process and its parents.
function find(rows, text, self = process.pid) {
  const byPid = new Map(rows.map(row => [row.pid, row]));
  const own = new Set();
  for (let pid = self; pid && !own.has(pid); pid = byPid.get(pid)?.ppid) own.add(pid);
  return rows.filter(row => !own.has(row.pid) && row.command.toLowerCase().includes(text.toLowerCase()))
    .map(({ pid, age, command }) => ({ pid, age, name: programName(command) }));
}

function programName(command) {
  const first = /^"([^"]+)"|^(\S+)/.exec(command);
  const base = (first[1] || first[2]).split(/[\\/]/).pop();
  return /^[\w.+() -]{1,40}$/.test(base) ? base : '(other)';
}

if (require.main === module) {
  const text = process.argv.slice(2).join(' ').trim();
  if (!text || text === '--help') {
    console.log('Usage: harness ps <text in the command line>   prints number, age and program name, never the command line');
    process.exit(text ? 0 : 2);
  }
  try {
    const found = find(read(), text);
    for (const { pid, age, name } of found) console.log(`${pid}\t${age}\t${name}`);
    if (!found.length) console.log('none');
    process.exitCode = found.length ? 0 : 1;
  } catch (error) { console.error(error.message); process.exitCode = 2; }
}

module.exports = { find, programName, read };

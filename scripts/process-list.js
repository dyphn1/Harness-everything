#!/usr/bin/env node
'use strict';
// Lists processes by a text in their command line, but prints only number, age and program name:
// command lines carry API keys, and `pgrep -fl` showed one twice. Exit: 0 found, 1 none, 2 error.

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

// On Linux the name column holds the name of the main thread, which Node sets to MainThread.
function linuxProgram(pid) {
  if (process.platform !== 'linux') return null;
  try { return path.basename(fs.readlinkSync(`/proc/${pid}/exe`)).replace(/ \(deleted\)$/, ''); } catch { return null; }
}

const LIMITS = { encoding: 'utf8', timeout: 30000, killSignal: 'SIGKILL', maxBuffer: 32 * 1024 * 1024 };

// The program name comes from its own column: cut out of a command line it could be wrong, or hold an argument.
function read() {
  const windows = process.platform === 'win32';
  const list = (file, args) => {
    const r = spawnSync(file, args, LIMITS);
    if (r.status !== 0) throw new Error('the process list is not available');
    return r.stdout.split(/\r?\n/);
  };
  if (windows) {
    return list('powershell.exe', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process | ForEach-Object { ($_.ProcessId, $_.ParentProcessId, [int]((Get-Date) - $_.CreationDate).TotalSeconds, $_.Name, ($_.CommandLine -replace '\\s', ' ')) -join \"`t\" }"])
      .map(line => line.split('\t')).filter(row => row.length === 5)
      .map(([pid, ppid, age, name, command]) => ({ pid: Number(pid), ppid: Number(ppid), age: `${age}s`, name, command }));
  }
  const names = new Map(list('ps', ['-axo', 'pid=,ucomm=']).map(line => /^\s*(\d+)\s+(.*?)\s*$/.exec(line)).filter(Boolean).map(m => [m[1], m[2]]));
  return list('ps', ['-axwwo', 'pid=,ppid=,etime=,command=']).map(line => /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line)).filter(Boolean)
    .map(([, pid, ppid, age, command]) => ({ pid: Number(pid), ppid: Number(ppid), age, name: linuxProgram(pid) || names.get(pid) || '(ended)', command }));
}

// The search itself, and the shell that started it, hold the text too: leave out this process and its parents.
function find(rows, text, self = process.pid) {
  const byPid = new Map(rows.map(row => [row.pid, row]));
  const own = new Set();
  for (let pid = self; pid && !own.has(pid); pid = byPid.get(pid)?.ppid) own.add(pid);
  return rows.filter(row => !own.has(row.pid) && row.command.toLowerCase().includes(text.toLowerCase()))
    .map(({ pid, age, name }) => ({ pid, age, name }));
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

module.exports = { find };

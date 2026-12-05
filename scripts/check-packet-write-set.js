#!/usr/bin/env node
'use strict';

const { comparePacketWriteSet } = require('../skills/workflow/harness-everything/scripts/providers/check-packet-write-set');

const USAGE = 'Usage: node scripts/check-packet-write-set.js --base <sha> [--head <rev>] --allow <path-or-glob>... [--allow-file <file>]';

class UsageError extends Error {}

function parseArgs(argv) {
  const options = { allow: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const name = argv[index];
    if (!['--base', '--head', '--allow', '--allow-file'].includes(name)) throw new UsageError(`unknown option ${JSON.stringify(name)}`);
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) throw new UsageError(`${name} requires a value`);
    index += 1;
    if (name === '--base' || name === '--head' || name === '--allow-file') {
      const key = name.slice(2).replace(/-([a-z])/g, (_match, letter) => letter.toUpperCase());
      if (options[key] !== undefined) throw new UsageError(`${name} may be used only once`);
      options[key] = value;
    } else options.allow.push(value);
  }
  if (!options.base) throw new UsageError('--base is required');
  if (!options.allow.length && !options.allowFile) throw new UsageError('at least one --allow or --allow-file is required');
  return options;
}

function main() {
  let options;
  try { options = parseArgs(process.argv.slice(2)); }
  catch (error) {
    console.error(`error: ${error.message}`);
    if (error instanceof UsageError) console.error(USAGE);
    process.exitCode = 2;
    return;
  }
  const result = comparePacketWriteSet({ ...options, cwd: process.cwd() });
  if (result.comparisonMessage) console.log(result.comparisonMessage);
  for (const line of result.lines || []) console.log(line);
  if (result.error) console.error(`error: ${result.error}`);
  if (result.usage) console.error(USAGE);
  process.exitCode = result.status;
}

if (require.main === module) main();

module.exports = { comparePacketWriteSet };

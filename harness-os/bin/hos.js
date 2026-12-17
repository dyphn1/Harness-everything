#!/usr/bin/env node
'use strict';

// Harness OS CLI (phase 0).
//   hos phases                              print the roadmap phases and their status
//   hos replay <events.jsonl> [--sop id]    replay a recorded run; prints record, next action, divergences
//   hos migrate <step-facts.jsonl> --run id [--state workflow.json] [--write]
//                                           convert reference-branch facts into replayable events
//   hos check [--run id] -- <cmd> [args]    run a verification command and record a tree-bound check
//   hos gate pre-push                       the git floor (reads git's pre-push stdin)
//   hos museum                              run every pitfall replay case

const fs = require('fs');
const path = require('path');

const hos = require('../index');

function arg(argv, name, fallback = null) {
  const index = argv.indexOf(name);
  return index > -1 ? argv[index + 1] : fallback;
}

function print(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function main(argv) {
  const [command, ...rest] = argv;
  switch (command) {
    case 'phases':
      for (const phase of hos.PHASES) process.stdout.write(`phase ${phase.id} [${phase.status}] ${phase.name} — ${phase.modules.join(', ')}\n`);
      return 0;
    case 'replay': {
      const events = hos.recorder.ledger.readEvents(path.resolve(rest[0]));
      const result = hos.replay.replay(events, hos.sop.loadSpec(arg(rest, '--sop', 'iterative-single')));
      print({ record: result.record, next: result.next, divergences: result.divergences });
      return 0;
    }
    case 'migrate': {
      const runId = arg(rest, '--run');
      if (!runId) throw new Error('migrate needs --run <id>');
      const statePath = arg(rest, '--state');
      const state = statePath ? JSON.parse(fs.readFileSync(statePath, 'utf8')) : null;
      const requirements = state ? (state.requirements || (state.obligations && state.obligations.requirements) || []) : [];
      const events = hos.recorder.migrateStepFacts({ runId, factsText: fs.readFileSync(rest[0], 'utf8'), requirements });
      if (rest.includes('--write')) {
        const dir = hos.recorder.ledger.ledgerDir(hos.recorder.tree.gitDir(process.cwd()));
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(hos.recorder.ledger.runFile(dir, runId), `${events.map(event => JSON.stringify(event)).join('\n')}\n`);
        process.stdout.write(`wrote ${events.length} events to the local ledger (inside .git, never pushed)\n`);
      } else {
        process.stdout.write(`${events.map(event => JSON.stringify(event)).join('\n')}\n`);
      }
      return 0;
    }
    case 'check': {
      const sep = rest.indexOf('--');
      if (sep < 0 || !rest[sep + 1]) throw new Error('usage: hos check [--run id] -- <command> [args]');
      const result = hos.recorder.recordCheck({ cwd: process.cwd(), runId: arg(rest.slice(0, sep), '--run', 'manual'), command: rest[sep + 1], args: rest.slice(sep + 2) });
      process.stderr.write(`harness-os: check ${result.ok ? 'passed' : 'failed'}${result.tree ? ` on tree ${result.tree.slice(0, 12)}` : ' (tree changed during the check; not bound)'}\n`);
      return result.status === null ? 1 : result.status;
    }
    case 'gate': {
      if (rest[0] !== 'pre-push') throw new Error('usage: hos gate pre-push');
      const gate = hos.gates.gitFloor;
      return gate.runPrePush({ cwd: process.cwd(), stdinText: gate.readStdin() }).exitCode;
    }
    case 'museum': {
      const results = hos.museum.runMuseum();
      for (const result of results) process.stdout.write(`${result.ok ? 'ok  ' : 'FAIL'} ${result.id}${result.ok ? '' : `\n     ${result.failures.join('\n     ')}`}\n`);
      return results.every(result => result.ok) ? 0 : 1;
    }
    default:
      process.stdout.write('usage: hos <phases|replay|migrate|check|gate|museum> (see harness-os/README.md)\n');
      return command ? 2 : 0;
  }
}

if (require.main === module) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`hos: ${error.message}\n`);
    process.exitCode = error.code === 'HOS_NOT_IMPLEMENTED' ? 3 : 1;
  }
}

module.exports = { main };

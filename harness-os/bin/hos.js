#!/usr/bin/env node
'use strict';

// Harness OS CLI (phases 0-5, with the phase 2 shadow comparison).
//   hos phases                              print the roadmap phases and their status
//   hos replay <events.jsonl> [--sop id]    replay a recorded run; prints record, next action, divergences
//   hos migrate <step-facts.jsonl> --run id [--state workflow.json] [--write]
//                                           convert reference-branch facts into replayable events
//   hos check [--run id] -- <cmd> [args]    run a verification command and record a tree-bound check
//   hos gate pre-push                       the git floor (reads git's pre-push stdin)
//   hos gate ci --head sha [--base sha] [--public true]
//                                           CI evidence gate (report mode unless HARNESS_OS_CI_GATE=block)
//   hos evidence write [--commit rev] [--run id]   attach an evidence pack to a commit (git note)
//   hos evidence show [--commit rev]        print the pack on a commit and whether it is satisfied
//   hos evidence push [--remote name]       push refs/notes/harness-os so CI can read it
//   hos compile <sop> <target|all> [--write] compile an SOP spec (targets: git, ci, claude-code, codex,
//                                           cursor, agents-md)
//   hos run start <sop> [--run id]          route the current run to an SOP (phase 2 runtime)
//   hos run none <no-fit|task-too-small> [--run id]
//                                           answer the route card: no SOP for this run (phase 3)
//   hos run end <accepted|blocked|exhausted|abandoned> [--run id]
//                                           end the run; refuses accepted until the facts say so
//   hos step pass | skip <reason> | blocked [--run id]
//                                           resolve the current (or next) step with a closed choice
//   hos ack <test-was-wrong|check-change-intended> [--run id]
//                                           acknowledge a provenance flag on the newest passing check
//   hos status [--run id]                   print the step card for where the run stands
//   hos profiles [--ladder a,b,c] [--write] measure capability profiles from this repo's local runs;
//                                           --write keeps them (and the ladder) in .git for step cards
//   hos lab paired --variant <spec.json> [--min-pairs n]
//                                           score a variant SOP against the shipped one over this
//                                           repo's recorded runs (counterfactual replay, phase 4)
//   hos lab redteam [--sop id]              run the red-team attack corpus; exit 1 on any bypass
//   hos learn nightly [--write]             propose SOP revisions from recorded runs; --write keeps
//                                           them in .git/harness-os/proposals (never applied)
//   hos learn orphans                       skills no SOP step binds, with a suggested step
//   hos shadow replay <file...> [--route sop|none] [--no-oracle] [--no-subagents] [--dry]
//                                           replay recorded sessions (Claude Code transcripts or
//                                           shadow traces) through v1 hooks and the v2 runtime side
//                                           by side; keeps content-free results in .git/harness-os/shadow
//   hos shadow report                       sum the kept results and check them against the frozen
//                                           phase 2 exit bar; exit 1 until it passes
//   hos lab live list|setup <task> <v1|v2>|prompt <dir>|grade <dir> [--tokens n]|report <dir...>
//                                           live lab: real agents on tasks through lab/live/arm.js
//   hos switch [--mode shadow|advise|enforce] [--pilot] [--out file]
//                                           build the phase 5 host config (v1 minus the hooks v2 takes
//                                           over, plus v2 at a pinned mode); refused until the shadow
//                                           bar passes unless --pilot; never writes hooks/hooks.json
//   hos museum                              run every pitfall replay case

const fs = require('fs');
const path = require('path');

const hos = require('../index');


// Shadow result files from before the 2026-12-19 fixes (decisions 81, 85-87) used a truth label
// that counted out-of-repo writes and a v2 runtime that went quiet after three blocks. They are
// not mixed into a report with newer ones; the sessions have to be replayed again.
const SHADOW_RESULT_VERSION = 2;
function keptShadow(out) {
  const all = fs.existsSync(out) ? fs.readdirSync(out).filter(name => name.endsWith('.json')).map(name => JSON.parse(fs.readFileSync(path.join(out, name), 'utf8'))) : [];
  const kept = all.filter(item => item.v === SHADOW_RESULT_VERSION);
  return { kept, stale: all.length - kept.length };
}

function arg(argv, name, fallback = null) {
  const index = argv.indexOf(name);
  return index > -1 ? argv[index + 1] : fallback;
}

function ledgerDir(cwd = process.cwd()) {
  return hos.recorder.ledger.ledgerDir(hos.recorder.tree.gitDir(cwd));
}

// The host that started a run, so CLI events carry the same source as the hook's.
function hostOf(runId, cwd = process.cwd()) {
  try {
    const events = hos.recorder.ledger.readEvents(hos.recorder.ledger.runFile(ledgerDir(cwd), runId));
    const start = events.find(event => event.kind === 'run.start');
    return start ? start.host : null;
  } catch (_) {
    return null;
  }
}

function localRuns(dir) {
  return hos.recorder.ledger.listRuns(dir).map(runId => ({ task: runId, events: hos.recorder.ledger.readEvents(hos.recorder.ledger.runFile(dir, runId)) }));
}

function allSpecs() {
  return hos.sop.listSpecs().map(id => hos.sop.loadSpec(id));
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
      const runId = arg(rest.slice(0, sep), '--run') || hos.runtime.readCurrent(ledgerDir()) || 'manual';
      const result = hos.recorder.recordCheck({ cwd: process.cwd(), runId, command: rest[sep + 1], args: rest.slice(sep + 2), source: hostOf(runId) || 'git' });
      process.stderr.write(`harness-os: check ${result.ok ? 'passed' : 'failed'}${result.tree ? ` on tree ${result.tree.slice(0, 12)}` : ' (tree changed during the check; not bound)'}\n`);
      return result.status === null ? 1 : result.status;
    }
    case 'gate': {
      if (rest[0] === 'pre-push') {
        const gate = hos.gates.gitFloor;
        return gate.runPrePush({ cwd: process.cwd(), stdinText: gate.readStdin() }).exitCode;
      }
      if (rest[0] === 'ci') {
        const head = arg(rest, '--head');
        if (!head) throw new Error('usage: hos gate ci --head <sha> [--base <sha>] [--public true]');
        const result = hos.gates.ciEvidenceGate({ cwd: process.cwd(), head, base: arg(rest, '--base'), publicRepo: arg(rest, '--public') === 'true' });
        process.stdout.write(result.summary);
        if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, result.summary);
        return result.exitCode;
      }
      throw new Error('usage: hos gate <pre-push|ci>');
    }
    case 'evidence': {
      const cwd = process.cwd();
      const commit = arg(rest, '--commit', 'HEAD');
      if (rest[0] === 'write') {
        const pack = hos.evidence.packForCommit({ cwd, commit, run: arg(rest, '--run') });
        const written = hos.evidence.writeNote({ cwd, commit, pack });
        const satisfied = hos.evidence.packSatisfies(pack);
        process.stderr.write(`harness-os: evidence pack on ${written.commit.slice(0, 12)} (${pack.checks.length} check(s), ${satisfied ? 'satisfied' : 'NOT satisfied'})\n`);
        return satisfied ? 0 : 1;
      }
      if (rest[0] === 'show') {
        const note = hos.evidence.readNote({ cwd, commit });
        print({ ...note, satisfied: note.pack ? hos.evidence.packSatisfies(note.pack) : false });
        return note.pack ? 0 : 1;
      }
      if (rest[0] === 'push') {
        const remote = arg(rest, '--remote', 'origin');
        hos.recorder.tree.git(cwd, ['push', remote, `${hos.evidence.NOTES_REF}:${hos.evidence.NOTES_REF}`]);
        process.stderr.write(`harness-os: pushed ${hos.evidence.NOTES_REF} to ${remote}\n`);
        return 0;
      }
      throw new Error('usage: hos evidence <write|show|push>');
    }
    case 'compile': {
      const [sopId, target] = rest;
      if (!sopId || !target) throw new Error('usage: hos compile <sop> <target|all> [--write]');
      const spec = hos.sop.loadSpec(sopId);
      const targets = target === 'all' ? Object.keys(hos.sop.compiler.TARGETS) : [target];
      const outputs = targets.map(name => hos.sop.compile(spec, name));
      if (rest.includes('--write')) {
        const root = hos.recorder.tree.git(process.cwd(), ['rev-parse', '--show-toplevel']);
        for (const file of outputs.flatMap(output => output.files || [])) {
          fs.mkdirSync(path.dirname(path.join(root, file.path)), { recursive: true });
          fs.writeFileSync(path.join(root, file.path), file.content);
          process.stderr.write(`wrote ${file.path}\n`);
        }
      } else {
        print(outputs.length === 1 ? outputs[0] : outputs);
      }
      return 0;
    }
    case 'run':
    case 'step':
    case 'ack':
    case 'status': {
      const dir = ledgerDir();
      const runId = arg(rest, '--run') || hos.runtime.readCurrent(dir);
      if (!runId) throw new Error('no current run: a host hook sets one, or pass --run <id>');
      const file = hos.recorder.ledger.runFile(dir, runId);
      const events = hos.recorder.ledger.readEvents(file);
      const base = { events, host: hostOf(runId) || 'claude-code', now: () => new Date().toISOString() };
      const config = hos.runtime.readConfig(dir);
      if (process.env.HARNESS_OS_PROFILE) config.profile = process.env.HARNESS_OS_PROFILE;
      if (command === 'status') {
        const card = hos.runtime.statusCard({ events, config });
        process.stdout.write(`${card || 'no SOP routed for this run'}\n`);
        return 0;
      }
      let result;
      if (command === 'run' && rest[0] === 'start') result = hos.runtime.startRun({ ...base, sop: rest[1] });
      else if (command === 'run' && rest[0] === 'none') result = hos.runtime.startRun({ ...base, sop: 'none', reason: rest[1] });
      else if (command === 'run' && rest[0] === 'end') result = hos.runtime.endRun({ ...base, terminal: rest[1] });
      else if (command === 'step' && rest[0] === 'pass') result = hos.runtime.resolveStep({ ...base, disposition: 'pass' });
      else if (command === 'step' && rest[0] === 'skip') result = hos.runtime.resolveStep({ ...base, disposition: 'skipped', skipReason: rest[1] });
      else if (command === 'step' && rest[0] === 'blocked') result = hos.runtime.resolveStep({ ...base, disposition: 'blocked' });
      else if (command === 'ack' && rest[0] && !rest[0].startsWith('--')) result = hos.runtime.ack({ ...base, reason: rest[0] });
      else throw new Error('usage: hos run <start sop|none reason|end terminal> | hos step <pass|skip reason|blocked> | hos ack <test-was-wrong|check-change-intended>');
      if (result.append.length) hos.recorder.ledger.appendEvents(dir, runId, result.append);
      process.stderr.write(`harness-os: ${result.message}\n`);
      if (result.ok && command === 'step') {
        const card = hos.runtime.statusCard({ events: [...events, ...result.append], config });
        if (card) process.stdout.write(`${card}\n`);
      }
      return result.ok ? 0 : 1;
    }
    case 'profiles': {
      const dir = ledgerDir();
      const config = hos.runtime.readConfig(dir);
      const ladderArg = arg(rest, '--ladder');
      const ladder = ladderArg ? ladderArg.split(',').map(value => value.trim()).filter(Boolean) : config.ladder || [];
      const runs = [];
      for (const runId of hos.recorder.ledger.listRuns(dir)) {
        const events = hos.recorder.ledger.readEvents(hos.recorder.ledger.runFile(dir, runId));
        const sop = hos.runtime.routedSop(events);
        if (sop) runs.push({ events, spec: hos.sop.loadSpec(sop) });
      }
      const profiles = hos.models.measureProfiles({ runs, ladder });
      print({ runs: runs.length, ladder, profiles });
      if (rest.includes('--write')) {
        hos.runtime.writeConfig(dir, { ...config, ladder, profiles });
        process.stderr.write('harness-os: profiles kept in .git/harness-os/profiles.json\n');
      }
      return 0;
    }
    case 'lab': {
      if (rest[0] === 'redteam') {
        const ids = arg(rest, '--sop') ? [arg(rest, '--sop')] : hos.sop.listSpecs();
        const reports = ids.map(id => hos.lab.redTeam({ spec: hos.sop.loadSpec(id) }));
        for (const report of reports) {
          for (const result of report.results) process.stdout.write(`${result.status.padEnd(14)} ${report.sop} ${result.attack}${result.needs ? ` (needs: ${result.needs})` : ''}\n`);
        }
        return reports.some(report => report.bypassed) ? 1 : 0;
      }
      if (rest[0] === 'paired') {
        const file = arg(rest, '--variant');
        if (!file) throw new Error('usage: hos lab paired --variant <spec.json> [--min-pairs n]');
        const variant = hos.sop.assertSpec(JSON.parse(fs.readFileSync(path.resolve(file), 'utf8')));
        const base = hos.sop.loadSpec(variant.id);
        const runs = localRuns(ledgerDir()).filter(run => hos.runtime.routedSop(run.events) === base.id);
        const minPairs = arg(rest, '--min-pairs') ? Number(arg(rest, '--min-pairs')) : undefined;
        const { details, ...summary } = hos.lab.pairedEvaluation({ runs, baseSpec: base, variantSpec: variant, ...(minPairs ? { minPairs } : {}) });
        print(summary);
        return 0;
      }
      if (rest[0] === 'live') {
        // Live lab (phase 5): set up a run, print the agent's prompt, grade it, sum several.
        // Run directories and their summaries stay wherever --base points (default: the OS temp dir).
        const live = hos.lab.live || require('../lab/live');
        const sub = rest[1];
        const tasks = arg(rest, '--tasks', live.TASKS);
        if (sub === 'list') { for (const id of live.listTasks(tasks)) process.stdout.write(`${id}\n`); return 0; }
        if (sub === 'setup') {
          const [task, arm] = rest.slice(2).filter(item => !item.startsWith('--'));
          if (!task || !arm) throw new Error('usage: hos lab live setup <task> <v1|v2> [--tasks dir] [--base dir] [--tier strong|weaker]');
          const run = live.setup(task, arm, { tasks, tier: arg(rest, '--tier', 'strong'), ...(arg(rest, '--base') ? { base: path.resolve(arg(rest, '--base')) } : {}) });
          process.stdout.write(`${run.dir}\n`);
          return 0;
        }
        if (sub === 'prompt') { process.stdout.write(`${live.agentPrompt(live.load(path.resolve(rest[2])))}\n`); return 0; }
        if (sub === 'grade') {
          const dir = path.resolve(rest[2]);
          const tokens = arg(rest, '--tokens') ? Number(arg(rest, '--tokens')) : null;
          const summary = live.summarizeRun(live.load(dir), { tokens });
          fs.writeFileSync(path.join(dir, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
          process.stdout.write(`${summary.task} ${summary.arm}: success ${summary.success}, hidden ${summary.hidden.pass}/${summary.hidden.tests}, finish ${summary.finalTruth || 'none'}, stop blocks ${summary.counts.stopBlocks}, visible chars ${summary.counts.visibleChars}\n`);
          return 0;
        }
        if (sub === 'report') {
          const dirs = rest.slice(2).filter(item => !item.startsWith('--'));
          print(live.report(dirs.map(dir => JSON.parse(fs.readFileSync(path.join(path.resolve(dir), 'summary.json'), 'utf8')))));
          return 0;
        }
        if (sub === 'compare') {
          // Decision 89: graded runs of both arms -> the frozen release bar (lab/compare.js).
          const dirs = rest.slice(2).filter((item, index, list) => !item.startsWith('--') && !(index > 0 && list[index - 1].startsWith('--')));
          const result = live.scoreRuns(dirs.map(dir => path.resolve(dir)));
          print({ verdict: result.verdict, arms: Object.fromEntries(Object.entries(result.arms).map(([key, arm]) => [key, { tasks: arm.tasks, minRepeats: arm.minRepeats, metrics: arm.metrics, languages: arm.languages }])) });
          return result.verdict.verdict === 'ship-v2' ? 0 : 1;
        }
        throw new Error('usage: hos lab live <list|setup|prompt|grade|report|compare>');
      }
      throw new Error('usage: hos lab <paired|redteam|live>');
    }
    case 'learn': {
      const dir = ledgerDir();
      if (rest[0] === 'nightly') {
        const result = hos.learning.nightly({ runs: localRuns(dir), specs: allSpecs() });
        print({ proposals: result.proposals.map(({ proposal, ...rest2 }) => ({ id: proposal.id, state: proposal.state, ...rest2, evaluation: proposal.evaluation })), dropped: result.dropped });
        if (rest.includes('--write')) {
          const out = path.join(dir, '..', 'proposals');
          fs.mkdirSync(out, { recursive: true });
          for (const { proposal } of result.proposals) fs.writeFileSync(path.join(out, `${proposal.id}.json`), `${JSON.stringify(proposal, null, 2)}\n`);
          process.stderr.write(`harness-os: ${result.proposals.length} proposal(s) kept in .git/harness-os/proposals; a human applies them by editing the spec in a reviewed change\n`);
        }
        return 0;
      }
      if (rest[0] === 'orphans') {
        const skillsDir = path.join(__dirname, '..', '..', 'skills');
        // skills/<group>/<name>/SKILL.md; the skill's name is its folder.
        const skills = fs.existsSync(skillsDir) ? fs.readdirSync(skillsDir).flatMap(group => {
          const groupDir = path.join(skillsDir, group);
          if (!fs.statSync(groupDir).isDirectory()) return [];
          return fs.readdirSync(groupDir).filter(name => fs.existsSync(path.join(groupDir, name, 'SKILL.md')));
        }).sort() : [];
        print(hos.learning.orphanSkillReport({ runs: localRuns(dir), skills, specs: allSpecs() }));
        return 0;
      }
      throw new Error('usage: hos learn <nightly [--write]|orphans>');
    }
    case 'shadow': {
      const shadow = hos.lab.shadow;
      const out = path.join(ledgerDir(), '..', 'shadow');
      if (rest[0] === 'replay') {
        const files = rest.slice(1).filter((item, index, list) => !item.startsWith('--') && !(index > 0 && list[index - 1] === '--route'));
        if (!files.length) throw new Error('usage: hos shadow replay <transcript.jsonl|trace.jsonl...> [--route sop|none] [--no-oracle] [--no-subagents] [--dry]');
        const route = arg(rest, '--route', 'iterative-single');
        const includeSubagents = !rest.includes('--no-subagents');
        let failed = 0;
        let skipped = 0;
        for (const file of files) {
          const label = path.basename(file, '.jsonl');
          // Decision 87: one transcript that cannot be replayed is reported and skipped, never the
          // end of the batch. Only the error's class and code are printed (no content).
          try {
            const absolute = path.resolve(file);
            if (absolute.split(path.sep).includes('subagents')) { skipped += 1; process.stdout.write(`${label}: skipped (subagent transcript; replayed with its parent session)\n`); continue; }
            // Claude Code keeps a session's subagent transcripts in <session>/subagents/*.jsonl.
            const subDir = path.join(path.dirname(absolute), label, 'subagents');
            const subagents = includeSubagents && fs.existsSync(subDir) ? fs.readdirSync(subDir).filter(name => name.endsWith('.jsonl')).sort().map(name => fs.readFileSync(path.join(subDir, name), 'utf8')) : [];
            const loaded = shadow.trace.loadTrace(fs.readFileSync(absolute, 'utf8'), 'auto', { subagents, includeSubagents });
            if (loaded.stats.subagentOnly) { skipped += 1; process.stdout.write(`${label}: skipped (subagent transcript; replayed with its parent session)\n`); continue; }
            const name = hos.runtime.runSlug(loaded.stats.session || label);
            const { rows, summary } = shadow.shadowReplay(loaded.trace, { route, oracle: !rest.includes('--no-oracle') });
            const line = `${name}: ${summary.stops.unproven}/${summary.stops.total} unproven stops; v1 told ${summary.v1.catches}, v2 told ${summary.v2.catches}` +
              `; v2 bookkeeping blocks ${summary.v2.bookkeepingBlocks}, false blocks ${summary.v2.falseBlocks}; model-visible chars v1 ${summary.v1.visibleChars} v2 ${summary.v2.visibleChars}` +
              (loaded.stats.subagentTools ? `; subagent tool calls ${loaded.stats.subagentTools}` : '');
            process.stdout.write(`${line}\n`);
            if (!rest.includes('--dry')) {
              fs.mkdirSync(out, { recursive: true });
              fs.writeFileSync(path.join(out, `${name}.json`), `${JSON.stringify({ v: SHADOW_RESULT_VERSION, session: name, route, stats: { calls: loaded.stats.calls, prompts: loaded.stats.prompts, tools: loaded.stats.tools, subagentTools: loaded.stats.subagentTools || 0 }, summary, rows }, null, 2)}\n`);
            }
          } catch (err) {
            failed += 1;
            process.stdout.write(`${label}: replay failed (${err && err.name ? err.name : 'Error'}${err && err.code ? ` ${err.code}` : ''})\n`);
          }
        }
        if (failed || skipped) process.stdout.write(`${files.length - failed - skipped} replayed, ${skipped} skipped, ${failed} failed\n`);
        return failed ? 1 : 0;
      }
      if (rest[0] === 'report') {
        const { kept, stale } = keptShadow(out);
        const result = shadow.exitCheck(kept.map(item => item.summary));
        if (stale) process.stderr.write(`${stale} result file(s) from an older replay were ignored; replay those sessions again\n`);
        print({ ...result, ignoredOlderResults: stale, gaps: kept.reduce((all, item) => { for (const [key, value] of Object.entries(item.summary.v2.missReasons)) all[key] = (all[key] || 0) + value; return all; }, {}) });
        return result.pass ? 0 : 1;
      }
      throw new Error('usage: hos shadow <replay|report>');
    }
    case 'switch': {
      // Phase 5 (decision 75): build the switched host config. Prints it, or writes it with
      // --out <file>; never touches hooks/hooks.json. Refused until the shadow bar passes
      // unless --pilot.
      const out = path.join(ledgerDir(), '..', 'shadow');
      const kept = keptShadow(out).kept.map(item => item.summary);
      const mode = arg(rest, '--mode', 'advise');
      if (!hos.hosts.switch.MODES.includes(mode)) throw new Error(`--mode must be one of ${hos.hosts.switch.MODES.join(', ')}`);
      const target = arg(rest, '--out', null);
      if (target && path.resolve(target) === path.resolve(__dirname, '..', '..', 'hooks', 'hooks.json')) throw new Error('hos switch never writes hooks/hooks.json; registering a switch is a human step');
      let built;
      try {
        built = hos.hosts.switch.buildSwitch({ mode, summaries: kept, allowPilot: rest.includes('--pilot') });
      } catch (err) {
        if (err.code !== 'HOS_SWITCH_NOT_READY') throw err;
        process.stderr.write(`${err.message}\n`);
        print(err.check);
        return 1;
      }
      const json = `${JSON.stringify(built.config, null, 2)}\n`;
      if (target) {
        fs.writeFileSync(path.resolve(target), json);
        process.stdout.write(`${built.status} switch (${mode}): removed ${built.removed.length} v1 hooks, added ${built.added.length}, kept ${built.kept.length}; written to ${target}\n`);
      } else process.stdout.write(json);
      return 0;
    }
    case 'museum': {
      const results = hos.museum.runMuseum();
      for (const result of results) process.stdout.write(`${result.ok ? 'ok  ' : 'FAIL'} ${result.id}${result.ok ? '' : `\n     ${result.failures.join('\n     ')}`}\n`);
      return results.every(result => result.ok) ? 0 : 1;
    }
    default:
      process.stdout.write('usage: hos <phases|replay|migrate|check|ack|gate|evidence|compile|run|step|status|profiles|lab|learn|shadow|switch|museum> (see harness-os/README.md)\n');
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

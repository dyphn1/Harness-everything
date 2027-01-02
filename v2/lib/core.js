'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { sense, summary } = require('./sense');
const { load, match, render, markRuntimeStale, commandForMatch } = require('./experience');
const { stateDir, repoRoot, superproject, harnessHome, cliCommand } = require('./paths');
const witness = require('./witness');
// Only where they are used: an event reads a fraction of this code, and loading it all takes longer than the work.
const board = () => require('./board');
const { detectCounterExample } = require('./experience');
const affected = (...args) => require('./affected').affected(...args);

// Experience `path` regexes are repo-relative with '/'; hosts give absolute (possibly aliased) paths.
function repoRel(cwd, file) {
  const root = repoRoot(cwd);
  if (!root || !file) return file;
  const abs = path.resolve(cwd, file);
  const canonRoot = witness.canonicalExisting(root);
  const canonFile = witness.canonicalExisting(abs);
  const rel = path.relative(canonRoot, canonFile);
  return rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)
    ? abs
    : rel.split(path.sep).join('/');
}

function handle(event) {
  const { host = 'unknown', hook, session, cwd, env = process.env } = event;
  if (!cwd || !session || !hook) return { context: null, stopReason: null };
  const exps = load({ cwd, env, quiet: event.quiet });
  const boardDir = env.HARNESS_BOARD || fs.existsSync(path.join(harnessHome(env), 'boards')) ? board().findBoard(cwd, env) : null;
  const item = boardDir && board().resolveItem(boardDir, cwd, env);
  let card = null, brokenCard = null;
  try { card = item && board().loadCard(boardDir, item); } catch (error) { if (!['session-start', 'subagent-start'].includes(hook)) throw error; brokenCard = `Harness: ${error.message}`; }
  const accept = card && (card.accept || `none, this card closes with ${cliCommand(['board', 'confirm', item])}`);
  // The shipped v1 hooks stay silent without a usable lesson or card, and leave the tree witness to v2.
  // Open cards are worth a word at a start: they say what there is to do, and which files belong to others.
  const cardsAtStart = ['session-start', 'subagent-start'].includes(hook) && boardDir && board().openCards(boardDir).length > 0;
  if (event.quiet && !exps.length && !card && !brokenCard && !cardsAtStart) return { context: null, stopReason: null };
  const fp = sense({ cwd, env, host });
  const dir = stateDir(cwd, env);
  // Each subagent has its own context, so its place is kept apart from that of the session.
  const who = event.agent ? `${session}.${String(event.agent).replace(/[^\w-]/g, '_')}` : session;
  const sensedFile = path.join(harnessHome(env), 'sessions', `${who}.json`);
  const readSensed = () => { try { return JSON.parse(fs.readFileSync(sensedFile, 'utf8')); } catch { return null; } };
  const environmentKey = `${fp.repo_root || ''}\0${fp.worktree || ''}`;
  // The header follows the session to another repository or worktree. Work in a superproject goes back
  // and forth between its parts, so there each header is shown once.
  const family = `${fp.submodule_of?.root || fp.repo_root || ''}`;
  const movesDir = path.join(harnessHome(env), 'sessions', `${who}.moves`);
  // Renamed into place, so a call at the same time never reads half a file and takes it for a new session.
  const saveSensed = state => {
    fs.mkdirSync(path.dirname(sensedFile), { recursive: true });
    const next = `${sensedFile}.${process.pid}.tmp`;
    fs.writeFileSync(next, JSON.stringify(state));
    try { fs.renameSync(next, sensedFile); } catch { // Windows can refuse while another call reads it
      fs.writeFileSync(sensedFile, JSON.stringify(state)); fs.rmSync(next, { force: true });
    }
  };
  // Each place gets an id of its own, so that a late writer can never make a coming move look like an old one.
  const place = seen => ({ environmentKey, family, seen: [...new Set([...seen, environmentKey])], stay: require('node:crypto').randomUUID() });
  const deliver = (phase, ids, channel) => witness.deliver(cwd, { session, phase, exp_ids: ids, channel });
  // A lesson is shown once per phase until the session starts again (which includes compaction).
  // A subagent has its own context, so it is counted apart.
  const firstTime = (phase, entries) => {
    const first = [];
    for (const entry of entries) {
      if (first.length >= (event.limit ?? 3)) break;
      if (witness.claimLesson(cwd, { session, host, agent: event.agent, phase, id: entry.id })) first.push(entry);
    }
    return first;
  };
  const streakFile = path.join(dir, 'sessions', `${session}.failures.json`);
  const readStreak = () => { try { return JSON.parse(fs.readFileSync(streakFile, 'utf8')); } catch { return { lastFailureClass: null, consecutiveClassCount: 0, hintedClasses: [] }; } };
  const saveStreak = state => { fs.mkdirSync(path.dirname(streakFile), { recursive: true }); fs.writeFileSync(streakFile, JSON.stringify(state)); };

  if (hook === 'session-start') {
    witness.resetLessonClaims(cwd, { session, host });
    if (!event.quiet) witness.record(cwd, { session, kind: 'session-start' });
    const entries = match(exps, { phase: hook, fp });
    deliver(hook, entries.map(e => e.id), 'additionalContext');
    fs.rmSync(movesDir, { recursive: true, force: true });
    saveSensed({ ...place([]), hint: null });
    const itemView = card ? board().view(boardDir, item, { cwd, env, host }) : null;
    if (card) try { board().recordShown(boardDir, item, { host, session, source: event.source, model: event.model, cwd, env }); } catch { /* the record never costs the card */ }
    const found = card ? null : affected(cwd, fp);
    const checks = fp.host === 'claude-code'
      ? require('./probes').problemLines({ home: env.HOME || env.USERPROFILE || undefined })
      : [];
    // Which card this session works on is not guessed; it is said how to choose one.
    const open = card || !boardDir ? [] : board().openCards(boardDir);
    const choose = open.length ? `${open.length} open card${open.length === 1 ? '' : 's'} on the work board, none chosen for this session: ${open.slice(0, 3).map(one => `${one.id} (${one.title.slice(0, 60)})`).join(', ')}${open.length > 3 ? ', …' : ''}. If your task is one of them, read it with \`${cliCommand(['board', 'view', '<id>'])}\`.` : null;
    return { context: [summary(fp, exps, { accept, found }), ...checks, render(entries), itemView, brokenCard, choose].filter(Boolean).join('\n'), stopReason: null };
  }
  // A subagent starts without the conversation: it gets the place, its boundary and the areas of others.
  if (hook === 'subagent-start') {
    const open = boardDir ? board().openCards(boardDir) : [];
    const card = open.find(one => one.id === item); // a closed card is no work to do
    const accept = card && (card.accept || `none, this card closes with ${cliCommand(['board', 'confirm', item])}`);
    const others = open.filter(other => other.id !== item);
    if (event.agent) saveSensed({ ...place([]), hint: null });
    return { stopReason: null, context: [
      summary(fp, exps, { accept, found: card ? null : affected(cwd, fp) }),
      card && `The work here is card ${item}: ${card.title}\nChange only: ${card.write_set.join(', ')}\nDone when: ${card.accept || card.check}`,
      brokenCard,
      others.length && `Other open cards own these files; leave them alone unless your task names them: ${others.slice(0, 8).map(other => `${other.id} (${other.write_set.join(', ')})`).join('; ')}${others.length > 8 ? `; and ${others.length - 8} more: ${cliCommand(['board', 'show'])}` : ''}`,
      'You do not see the conversation. If your task leaves open what to change or how to check it, say so in your report, and list every file you changed.',
    ].filter(Boolean).join('\n') };
  }
  if (hook === 'pre-action') {
    const sensed = readSensed();
    const seen = sensed?.family === family ? sensed.seen : [];
    // A folder outside every repository has nothing to say, so a visit there is no move.
    const visit = sensed && !fp.repo_root;
    // Calls that run at the same time all see the same move; the first one tells it and writes it down.
    const moved = !visit && sensed?.environmentKey !== environmentKey && witness.claim(movesDir, sensed?.stay || '', environmentKey);
    const changed = moved && !seen.includes(environmentKey);
    const matches = match(exps, { phase: hook, action: event.action, command: commandForMatch(event.command), path: repoRel(cwd, event.path), content: event.content, fp }, { limit: Infinity });
    // Without a command in its address a lesson needs a path.
    if (event.action === 'Bash' && exps.some(entry => typeof entry.address.path === 'string')) for (const file of require('./shell-writes').writtenFiles(event.command || '', cwd)) {
      matches.push(...match(exps, { phase: hook, action: 'Edit', path: repoRel(cwd, file), fp }, { limit: Infinity }));
    }
    const entries = firstTime(hook, [...new Map(matches.map(entry => [entry.id, entry])).values()]);
    const attemptedPath = event.path && repoRel(cwd, event.path);
    const attemptedOut = card && attemptedPath && !card.write_set.some((p) => attemptedPath === p || (p.endsWith('/') && attemptedPath.startsWith(p)));
    const outOfSet = card ? [...new Set([...(attemptedOut ? [attemptedPath] : []), ...board().writeSetDiff(cwd, card)])] : [];
    // Each subagent has its own context, so what the main session was told does not count for it.
    const told = text => text && `${event.agent || ''}:${text}`;
    const hint = outOfSet.length
      ? `Harness board: edit is outside item ${item}'s write_set (${outOfSet.join(', ')}).`
      : null;
    const hintKey = outOfSet.length ? `outside-write-set:${item}` : null;
    const found = changed && !card ? affected(cwd, fp) : null;
    const context = [changed ? summary(fp, exps, { accept, found }) : null, entries.length ? render(entries) : null, sensed?.hint === told(hintKey) ? null : hint].filter(Boolean).join('\n') || null;
    if (context) deliver(hook, entries.map(e => e.id), 'additionalContext');
    // A start in between has set a new place, which stays.
    if (moved && readSensed()?.stay === sensed?.stay) saveSensed({ ...place(seen), hint: told(hintKey) });
    else if (!moved && sensed && (sensed.hint ?? null) !== (told(hintKey) ?? null)) saveSensed({ ...readSensed(), hint: told(hintKey) });
    return { context, stopReason: null, lessons: entries.length };
  }
  if (hook === 'prompt') {
    const candidates = exps.map(entry => {
      const a = entry.address;
      if (!a.phase?.includes('pre-action') || typeof a.command !== 'string') return null;
      const constraints = { ...a, phase: ['prompt'] };
      delete constraints.action; delete constraints.path; delete constraints.content;
      delete constraints.content_not;
      const promptEntry = { ...entry, address: constraints };
      const clauses = String(event.command || '').split(/\.(?=\s|$)|[;,\n]+/);
      const hit = clauses.some(clause => {
        const re = new RegExp(a.command, 'i');
        const found = re.exec(clause);
        return found && found[0].length <= 60 && match([promptEntry], { phase: 'prompt', command: found[0], fp }).length > 0;
      });
      return hit ? promptEntry : null;
    }).filter(Boolean);
    // rank the prompt-addressed copies (phase 'prompt'); command_not is checked against the whole prompt
    const entries = firstTime('prompt', match(candidates, { phase: 'prompt', command: event.command || '', fp }, { limit: Infinity }));
    const context = render(entries) || null;
    if (context) deliver('prompt', entries.map(e => e.id), 'additionalContext');
    return { context, stopReason: null };
  }
  if (hook === 'post-action') {
    if (event.interrupted) return { context: null, stopReason: null };
    const compoundDiagnostic = !event.failed && ['Bash', 'PowerShell'].includes(event.action)
      && /;|\|\||\|\s/.test(event.command || '')
      && /\[[a-z0-9-]+\]/i.test(`${event.error || ''}\n${event.stdout || ''}\n${event.stderr || ''}`);
    if (event.failed || compoundDiagnostic) {
      const failedEvent = { action: event.action, cmd: event.command || '', path: event.path, error: event.error || `${event.stderr || ''}\n${event.stdout || ''}`, exitCode: compoundDiagnostic ? 0 : event.exitCode };
      if (event.action === 'Bash' || event.action === 'PowerShell') {
        witness.record(cwd, { session, kind: 'run', cmd: event.command || '', exitCode: event.exitCode ?? 1 });
        const ranIn = acceptRunFolder(card, event.command || '', cwd);
        if (ranIn) {
          witness.recordItemAccept(boardDir, item, { session, cmd: event.command, exitCode: event.exitCode ?? 1, treeHash: witness.treeHash(ranIn) });
        }
      }
      const deliveryFile = path.join(dir, 'deliveries.jsonl');
      let deliveries = [];
      try { deliveries = fs.readFileSync(deliveryFile, 'utf8').trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line)); } catch {}
      const deliveredIds = [...new Set(deliveries.filter(row => row.session === session).flatMap(row => row.exp_ids || []))];
      const captured = require('./failure').captureFailure(cwd, { ...failedEvent, session, delivered_exp_ids: deliveredIds }, { env, fp });
      const deliveredEntries = exps.filter(entry => deliveredIds.includes(entry.id));
      for (const hit of detectCounterExample(deliveredEntries, failedEvent.error, failedEvent.cmd)) markRuntimeStale(cwd, hit.id, hit.reason, hit.evidence, env);
      const state = readStreak();
      const errorClass = captured?.error_class;
      if (errorClass && state.lastFailureClass === errorClass) state.consecutiveClassCount++;
      else if (errorClass) { state.lastFailureClass = errorClass; state.consecutiveClassCount = 1; }
      let context = null;
      if (errorClass && state.consecutiveClassCount >= 2 && !state.hintedClasses.includes(errorClass)) {
        state.hintedClasses.push(errorClass);
        context = `Harness: 2 consecutive ${errorClass} failures — step back (check premise, approach, or environment) instead of retrying the same path.`;
        witness.deliver(cwd, { session, phase: 'post-action', exp_ids: [], channel: 'additionalContext', hint_class: errorClass });
      }
      saveStreak(state);
      return { context, stopReason: null };
    }
    const state = readStreak(); state.lastFailureClass = null; state.consecutiveClassCount = 0; saveStreak(state);
    if (event.action === 'Bash' || event.action === 'PowerShell') {
      // A host that gives no exit code (Codex string responses) passes null: recorded as unknown,
      // never credited as a passing test. Only an absent field means the host's own success.
      const exitCode = event.exitCode === undefined ? 0 : event.exitCode;
      witness.record(cwd, { session, kind: 'run', cmd: event.command || '', exitCode });
      if ((exitCode === 0 || exitCode === null) && witness.isSyncCommand(event.command || '')) {
        witness.rebaselineIfHeadMoved(cwd, session);
      }
      const ranIn = acceptRunFolder(card, event.command || '', cwd);
      if (ranIn) {
        witness.recordItemAccept(boardDir, item, { session, cmd: event.command, exitCode, treeHash: witness.treeHash(ranIn) });
      }
    }
    else witness.record(cwd, { session, kind: 'edit', path: event.path });
    return { context: null, stopReason: null };
  }
  if (hook === 'stop') {
    const reason = card ? (() => {
      const status = board().deriveStatus(boardDir, item, cwd);
      if (status.status === 'done' || status.status === 'confirmed') return null;
      return `Harness: item ${item} is not done (${status.status}). ${card.check === undefined ? 'Run its accept command on the current tree.' : `Confirm its check with ${cliCommand(['board', 'confirm', item, '--what', '"<what>"', '--evidence', '"<where>"', '--by', '"<who>"'])}.`}`;
    })() : witness.gap(cwd, session, fp);
    witness.observe(cwd, { session, host, fp, item: item || undefined, witness_pass: reason === null });
    if (reason && !event.stopActive) {
      // a gap is reminded once per tree state; the card reminder repeats until the item is done
      const gapFile = path.join(dir, 'sessions', `${session}.stop-gap.json`);
      const hash = card ? null : witness.treeHash(cwd);
      let previous;
      try { previous = JSON.parse(fs.readFileSync(gapFile, 'utf8')); } catch {}
      if (!card && previous && previous.treeHash === hash) return { context: null, stopReason: null };
      if (!card) { fs.mkdirSync(path.dirname(gapFile), { recursive: true }); fs.writeFileSync(gapFile, JSON.stringify({ treeHash: hash })); }
      deliver(hook, [], 'stop-reason');
      return { context: null, stopReason: reason };
    }
    return { context: null, stopReason: null };
  }
  return { context: null, stopReason: null };
}

// The folder in which the card's own accept command started, or null when this was another run. Claude Code stays
// in the folder of a `cd sub && …` and reports that one after the command (#867), so the way back is worked out.
function acceptRunFolder(card, command, cwd) {
  if (!card || !witness.matchesAccept(command, card.accept)) return null;
  const [, quoted, bare] = /^cd (?:["']([^"'$`]+)["']|([^\s"'$`;&|]+)) && /.exec(card.accept.trim()) || [];
  const to = path.normalize(quoted || bare || '.');
  if (to !== '.' && !path.isAbsolute(to) && !to.startsWith('..')) {
    const start = path.resolve(cwd, path.relative(to, '.'));
    // First, because a submodule is the root of a repository as well. With a `sub/sub` the start is not certain.
    if (!fs.existsSync(path.join(cwd, to)) && witness.canonicalExisting(path.join(start, to)) === witness.canonicalExisting(cwd) && board().atCardRoot(card, start)) return start;
  }
  return board().atCardRoot(card, cwd) ? cwd : null;
}

// The v1 plugin hooks do one thing after a command: record the card's own accept run and say what is next.
function ownAcceptRun({ cwd, env, session, command, exitCode }) {
  const root = repoRoot(cwd);
  const find = (from) => { const dir = from && board().findBoard(from, env); return { dir, item: dir && board().resolveItem(dir, from, env) }; };
  let { dir: boardDir, item } = find(cwd);
  if (!item && root) ({ dir: boardDir, item } = find(superproject(root))); // the command left the shell in a submodule
  const card = item && board().loadCard(boardDir, item);
  const start = acceptRunFolder(card, command, cwd);
  if (!start) return null;
  witness.recordItemAccept(boardDir, item, { session, cmd: command, exitCode, treeHash: witness.treeHash(start, { keepObjects: false }) });
  return board().nextStep(boardDir, item, { cwd: start, env }).line;
}

// One host action can hold several events (a patch over many files): they share one lesson limit.
function handleAll(events) {
  let limit = 3;
  return events.map(event => {
    const result = handle({ ...event, limit });
    limit -= result.lessons || 0;
    return result;
  });
}

module.exports = { handle, handleAll, ownAcceptRun, repoRel };

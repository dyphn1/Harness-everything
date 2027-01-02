'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const { repoRoot, superproject, harnessHome, cliCommand } = require('./paths');
const { treeHash, canonicalExisting } = require('./witness');
const witness = require('./witness');
const { loadRenameMap } = require('../../scripts/lib/rename-map');

function commonRoot(cwd) {
  const root = repoRoot(cwd);
  if (!root) return null;
  const r = spawnSync('git', ['rev-parse', '--git-common-dir'], { cwd: root, encoding: 'utf8', windowsHide: true });
  if (r.error || r.status !== 0) return null;
  return path.resolve(root, (r.stdout || '').trim(), '..');
}

// Work division is session data, not repo content: one board per repository
// (keyed by the shared git common root, so linked worktrees see the same board)
// lives under the Harness home and never in the checkout.
function boardHome(cwd = process.cwd(), env = process.env) {
  const common = commonRoot(cwd);
  if (!common) return null;
  const key = crypto.createHash('sha256').update(canonicalExisting(common)).digest('hex').slice(0, 16);
  return path.join(harnessHome(env), 'boards', key);
}

function findBoard(cwd = process.cwd(), env = process.env) {
  if (env.HARNESS_BOARD) return path.resolve(env.HARNESS_BOARD);
  const dir = boardHome(cwd, env);
  return dir && fs.existsSync(dir) ? dir : null;
}

function cardPath(boardDir, id) { return path.join(boardDir, 'items', `${id}.json`); }
function loadCard(boardDir, id) {
  const file = cardPath(boardDir, id);
  if (!fs.existsSync(file)) return null;
  try {
    const card = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (problem(card)) throw new Error(problem(card));
    if (card.id !== id) throw new Error(`the file holds the id ${card.id}`);
    return card;
  } catch (error) { throw new Error(`card ${id} cannot be read, repair or delete it: ${file} (${error.message})`); }
}

function resolveItem(boardDir, cwd = process.cwd(), env = process.env) {
  if (!boardDir) return null;
  if (env.HARNESS_ITEM) return fs.existsSync(cardPath(boardDir, env.HARNESS_ITEM)) ? env.HARNESS_ITEM : null; // never another card
  const root = repoRoot(cwd);
  if (!root) return null;
  const common = commonRoot(cwd);
  const current = canonicalExisting(root);
  const matches = listCards(boardDir).filter((card) => typeof card.worktree === 'string'
    && canonicalExisting(path.resolve(common || root, card.worktree)) === current);
  const open = matches.filter((card) => !lastPassed(boardDir, card.id));
  if (open.length === 1) return open[0].id;
  return matches.length === 1 ? matches[0].id : null;
}

// Is `cwd` the top of the working tree this card belongs to? Elsewhere the same command checks something else.
function atCardRoot(card, cwd) {
  const root = repoRoot(cwd);
  if (!root || canonicalExisting(cwd) !== canonicalExisting(root)) return false;
  return typeof card.worktree !== 'string' || canonicalExisting(path.resolve(commonRoot(cwd) || root, card.worktree)) === canonicalExisting(root);
}

// A saved card was accepted once: its types count, its lengths and the reach of its check do not.
// A hint, not a check: is the first word of `accept` a program, a file, or a word of the shell?
const SHELL_WORDS = new Set(['cd', 'test', '[', '[[', 'true', 'false', 'exit', 'echo', 'if', 'for', 'while', 'case', '!', '(', '{', 'set', 'export', 'unset', 'source', '.', 'eval', 'until', 'time', 'umask', 'ulimit', 'type', 'command', 'dir', 'findstr', 'where', 'call', 'fc']);
function runnable(accept, cwd) {
  const first = accept.trim().replace(/^(?:[A-Za-z_]\w*=(?:"[^"]*"|'[^']*'|\S*)\s+)+/, '').match(/^(?:"([^"]+)"|'([^']+)'|(\S+))/);
  const word = (first?.[1] || first?.[2] || first?.[3] || '').replace(/[;&|]+$/, '');
  if (SHELL_WORDS.has(word) || /^[({!]/.test(word) || /^[A-Z][a-z]+-[A-Z]\w+$/.test(word)) return true; // the last one is a cmdlet
  if (/[\\/]/.test(word)) return true; // a path may be made later
  const ends = process.platform === 'win32' ? ['', '.exe', '.cmd', '.bat', '.ps1'] : [''];
  return (process.env.PATH || process.env.Path || '').split(path.delimiter).concat(path.join(cwd, 'node_modules', '.bin')).some((dir) => dir && ends.some((end) => fs.existsSync(path.join(dir, word + end))));
}

function validateCard(card, { saved = false } = {}) {
  const over = (text, limit) => !saved && text.length > limit;
  const errors = [];
  if (!card || typeof card !== 'object' || Array.isArray(card)) return ['card must be an object'];
  if (typeof card.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(card.id)) errors.push('id must be kebab-case');
  if (typeof card.title !== 'string' || !card.title.trim() || over(card.title, 100)) errors.push('title must be 1–100 characters');
  if (typeof card.owner !== 'string' || !card.owner.trim()) errors.push('owner must be a non-empty string');
  if (!Array.isArray(card.write_set) || card.write_set.length === 0 || card.write_set.some((p) => typeof p !== 'string' || !p || path.posix.isAbsolute(p) || p.includes('\\') || p.split('/').includes('..'))) errors.push('write_set must contain repo-relative POSIX paths');
  const text = (value) => typeof value === 'string' && value.trim() !== '';
  if (card.accept !== undefined && card.check !== undefined) errors.push('a card has accept or check, not both');
  else if (card.check !== undefined) { if (!text(card.check) || over(card.check, 300)) errors.push('check must be 1–300 characters'); }
  else if (!text(card.accept)) errors.push('accept must be a non-empty command, or use check for something no command can test');
  if (Object.hasOwn(card, 'status')) errors.push('status is derived and must not be stored');
  if (card.capability !== undefined && !['deep', 'standard', 'light'].includes(card.capability)) errors.push('capability must be deep, standard, or light');
  if (card.worktree !== undefined && card.worktree !== null && typeof card.worktree !== 'string') errors.push('worktree must be a string or null');
  if (card.depends_on !== undefined && (!Array.isArray(card.depends_on) || card.depends_on.some((id) => typeof id !== 'string'))) errors.push('depends_on must be an array of ids');
  if (card.skill !== undefined && (!card.skill || typeof card.skill !== 'object' || typeof card.skill.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9:_.-]{0,79}$/.test(card.skill.id) || !text(card.skill.first) || over(card.skill.first, 160))) errors.push('skill needs an id and a first action of 1–160 characters');
  if (card.slots !== undefined && (!Array.isArray(card.slots) || card.slots.some((s) => !s || typeof s.name !== 'string' || !['L1', 'L2', 'L3'].includes(s.level) || typeof s.value !== 'string' || over(s.value, 300)))) errors.push('slots require name, valid level, and value up to 300 characters');
  if (card.notes !== undefined && (!Array.isArray(card.notes) || card.notes.some((n) => typeof n !== 'string' || over(n, 200)))) errors.push('notes must be strings up to 200 characters');
  if (card.words !== undefined && (!Array.isArray(card.words) || card.words.some((w) => typeof w !== 'string' || !w.trim() || over(w, 500)))) errors.push('words must be strings of 1–500 characters: what the owner said, unchanged');
  if (!saved && Array.isArray(card.write_set) && typeof card.accept === 'string') {
    const tokens = card.accept.match(/(?:[A-Za-z]:)?[A-Za-z0-9_./\\*+-]+/g) || [];
    const normalize = (p) => path.posix.normalize(p.replace(/\\/g, '/').replace(/^\.\//, '')).replace(/\/$/, '');
    const paths = tokens.filter((t) => t.includes('/') || /\.(?:js|cjs|mjs|ts|py|sh)$/i.test(t) || t === '.');
    for (const raw of paths) {
      const token = normalize(raw);
      const candidates = [token];
      if (token === 'node' && paths.length > 1) continue;
      if (!/\.[A-Za-z0-9]+$/.test(token) && /\bnode(?:\.exe)?\s+/.test(card.accept)) candidates.push(`${token}.js`, `${token}.cjs`, `${token}.mjs`);
      if (card.write_set.some((p) => {
        const entry = normalize(p);
        return entry === '.' || candidates.some((candidate) => {
          const glob = candidate.includes('*') || candidate.includes('?')
            ? new RegExp(`^${candidate.split('').map((ch) => ch === '*' ? '.*' : ch === '?' ? '.' : ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('')}$`)
            : null;
          return candidate === entry || candidate.startsWith(`${entry}/`) || (glob && glob.test(entry));
        });
      })) errors.push(`accept references write_set path: ${raw}`);
    }
  }
  return errors;
}

function init(cwd = process.cwd(), { overview = '', force = false, env = process.env } = {}) {
  const dir = env.HARNESS_BOARD ? path.resolve(env.HARNESS_BOARD) : boardHome(cwd, env);
  if (!dir) throw new Error('not inside a git repository');
  if (fs.existsSync(dir) && !force) return dir;
  fs.mkdirSync(path.join(dir, 'items'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'witness'), { recursive: true });
  const lines = String(overview).split(/\r?\n/).filter((line) => line.trim());
  if (lines.length > 5) throw new Error('overview must have at most 5 non-empty lines');
  fs.writeFileSync(path.join(dir, 'overview.md'), lines.join('\n') + (lines.length ? '\n' : ''), 'utf8');
  return dir;
}

function addCard(boardDir, card) {
  const errors = validateCard(card);
  if (errors.length) throw new Error(errors.join('; '));
  fs.mkdirSync(path.join(boardDir, 'items'), { recursive: true });
  try {
    fs.writeFileSync(cardPath(boardDir, card.id), `${JSON.stringify(card, null, 2)}\n`, { flag: 'wx' });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw new Error(`card ${card.id} exists already. Use another id, or change ${cardPath(boardDir, card.id)}`);
  }
  return card;
}

function listCards(boardDir) {
  return readCards(boardDir).cards;
}

// Everything that show, next and the hooks rely on. A text that is too long is no reason to hide a card.
const problem = (card) => validateCard(card, { saved: true }).join('; ');

// One broken file must not hide the other cards: it is named, and the rest goes on.
function readCards(boardDir) {
  const dir = path.join(boardDir, 'items');
  const cards = [], broken = [];
  for (const name of fs.existsSync(dir) ? fs.readdirSync(dir).filter((file) => file.endsWith('.json')).sort() : []) {
    try {
      const card = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
      if (problem(card)) throw new Error(problem(card));
      if (`${card.id}.json` !== name) throw new Error(`the file holds the id ${card.id}`);
      cards.push(card);
    } catch (error) { broken.push({ file: path.join(dir, name), message: error.message }); }
  }
  return { cards, broken };
}

const openCards = (boardDir) => listCards(boardDir).filter((card) => !lastPassed(boardDir, card.id));

// Open cards that may change the same files at the same time: neither waits for the other.
function overlaps(boardDir, card) {
  const area = (p) => path.posix.normalize(p).replace(/\/$/, '');
  const inside = (a, b) => a === b || b === '.' || a.startsWith(`${b}/`);
  return openCards(boardDir).filter((other) => other.id !== card.id && !(other.depends_on || []).includes(card.id) && !(card.depends_on || []).includes(other.id))
    .map((other) => ({ id: other.id, paths: card.write_set.filter((p) => other.write_set.some((q) => inside(area(p), area(q)) || inside(area(q), area(p)))) }))
    .filter(({ paths }) => paths.length);
}

// Cards to work on here: open or failing, not waiting, not taken by another worktree.
// A card whose last check passed stays out, also when later changes make that result stale.
function readyCards(boardDir, cwd = process.cwd(), hash = undefined) {
  const cards = listCards(boardDir);
  const root = repoRoot(cwd);
  const here = root && canonicalExisting(root);
  const base = commonRoot(cwd) || root || cwd;
  const taken = (card) => {
    if (typeof card.worktree !== 'string') return false;
    const target = path.resolve(base, card.worktree);
    return fs.existsSync(target) && canonicalExisting(target) !== here;
  };
  const waiting = (id) => cards.filter((card) => (card.depends_on || []).includes(id) && !lastPassed(boardDir, card.id)).length;
  return cards
    .filter((card) => !taken(card) && ['open', 'failing'].includes(deriveStatus(boardDir, card.id, cwd, hash).status))
    .sort((a, b) => waiting(b.id) - waiting(a.id) || (a.id < b.id ? -1 : 1));
}

// A card may outlive a rename. Without our prefix the name may belong to someone else's skill.
function currentSkill(id) {
  const [, prefix, name] = /^(harness-everything:)(.+)$/.exec(id) || [];
  if (!name) return id;
  const { skills } = loadRenameMap();
  return Object.hasOwn(skills, name) ? prefix + skills[name] : id;
}

// What to do for one card in a given state: the text, and the skill if the text names one.
function stepFor(boardDir, card, status) {
  if (status === 'failing') return { text: 'Fix what its check reports, then run it again.', skill: null };
  if (status === 'stale') return { text: 'Files changed since it passed. Run its check again first.', skill: null };
  if (status === 'blocked') return { text: `Do not start yet. It waits for ${card.depends_on.filter((dep) => !lastPassed(boardDir, dep)).join(', ')}.`, skill: null };
  if (card.skill) {
    const skill = currentSkill(card.skill.id);
    return { text: `Load the \`${skill}\` skill, then ${card.skill.first}.`, skill };
  }
  return { text: `Work on "${card.title}".`, skill: null };
}

// One decision for the line and for its record (docs/state-loop/README.md, "A fitting skill and the
// next step"): { line, skill, status }.
function nextStep(boardDir, id, { cwd = process.cwd(), env = process.env, hash = treeHash(cwd, { keepObjects: false }) } = {}) {
  const card = id && loadCard(boardDir, id);
  const status = card ? deriveStatus(boardDir, id, cwd, hash).status : null;
  const say = (text, skill = null) => ({ line: `Next: ${text}`, skill, status });
  if (card && !['done', 'confirmed'].includes(status)) {
    const step = stepFor(boardDir, card, status);
    return say(`Card ${id}. ${step.text}`, step.skill);
  }
  // A worker is never sent to a card that is not its own.
  if (env.HARNESS_ITEM) return say(card ? `Nothing. Card ${id} is closed.` : `HARNESS_ITEM names ${env.HARNESS_ITEM}, which is not on this board.`);
  const [next] = readyCards(boardDir, cwd, hash);
  if (next) {
    const step = stepFor(boardDir, next, deriveStatus(boardDir, next.id, cwd, hash).status);
    return say(`Card ${next.id}. ${step.text}`, step.skill);
  }
  const cards = listCards(boardDir);
  if (!cards.length) return say(`The board has no cards yet. Add one with \`${cliCommand(['board', 'add', '<id>', '--json', '<file>'])}\`.`);
  const left = cards.filter((c) => !lastPassed(boardDir, c.id)).length;
  return say(left ? `No card is ready here. ${left} still open: see ${cliCommand(['board', 'show'])}.` : 'Every card on the board is closed.');
}

// The Codex package has plugin.json at its root instead of package.json.
function packageVersion() {
  for (const name of ['package.json', 'plugin.json']) {
    try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', name), 'utf8')).version || null; } catch { /* try the next one */ }
  }
  return null;
}

// Written when a session start shows a card: the only moment with a real session id. `source` tells a
// start after compaction, which falls inside a turn. `skill` is null unless the line named one.
// The version and the model cannot be found out later, and a comparison needs them. Claude Code sends no model.
// The commit a working tree stands on, and whether its files are exactly that commit.
function startPoint(cwd, hash) {
  const r = spawnSync('git', ['rev-parse', '-q', 'HEAD', 'HEAD^{tree}'], { cwd, encoding: 'utf8', windowsHide: true });
  const [commit, tree] = r.status === 0 ? r.stdout.trim().split(/\r?\n/) : [];
  return { commit: commit || null, clean: Boolean(tree) && tree === hash };
}

function recordShown(boardDir, id, { host, session, source = null, model = null, cwd, env }) {
  const hash = treeHash(cwd, { keepObjects: false });
  const { status, skill } = nextStep(boardDir, id, { cwd, env, hash });
  const row = { ts: new Date().toISOString(), host, session, source, model, harness: packageVersion(), card: id, status, skill, ready: readyCards(boardDir, cwd, hash).length, ...startPoint(cwd, hash) };
  fs.appendFileSync(path.join(boardDir, 'next.jsonl'), `${JSON.stringify(row)}\n`);
  return row;
}

function lastPassed(boardDir, id) {
  const last = witness.readItemWitness(boardDir, id).filter((r) => r.kind === 'accept' || r.kind === 'confirm').at(-1);
  return Boolean(last) && passed(last);
}

function passed(row) { return row.kind === 'confirm' || (row.kind === 'accept' && row.exitCode === 0); }

// A person or an agent states that a check no command can test was confirmed.
function confirm(boardDir, id, { what, evidence, by, session = 'cli' }) {
  const card = loadCard(boardDir, id);
  if (!card) throw new Error(`unknown item ${id}`);
  if (card.check === undefined) throw new Error(`item ${id} closes with its accept command; run ${cliCommand(['verify', '--item', id])}`);
  for (const [name, value] of Object.entries({ what, evidence, by })) if (typeof value !== 'string' || !value.trim()) throw new Error(`confirm needs --${name}`);
  return witness.recordItemConfirm(boardDir, id, { session, what, evidence, by });
}

// Completed phases by local month of the first pass: a card that breaks and is redone stays one phase.
function countCompleted(boardDir) {
  const months = {};
  for (const card of listCards(boardDir)) {
    const first = witness.readItemWitness(boardDir, card.id).find((row) => passed(row) && !Number.isNaN(Date.parse(row.ts)));
    if (!first) continue;
    const at = new Date(first.ts);
    const month = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}`;
    months[month] ??= { command: 0, confirmed: 0 };
    months[month][first.kind === 'confirm' ? 'confirmed' : 'command'] += 1;
  }
  return Object.keys(months).sort().map((month) => ({ month, ...months[month] }));
}

function deriveStatus(boardDir, id, cwd = process.cwd(), hash = treeHash(cwd, { keepObjects: false })) {
  const card = loadCard(boardDir, id);
  if (!card) return { status: 'open', lastAccept: null, treeHash: hash };
  const rows = witness.readItemWitness(boardDir, id);
  const lastAccept = rows.filter((r) => r.kind === 'accept').at(-1) || null;
  let status;
  if (card.check !== undefined && rows.some(passed)) status = 'confirmed';
  else if (lastAccept && lastAccept.exitCode === 0) status = hash !== null && lastAccept.treeHash === hash ? 'done' : 'stale';
  else if (lastAccept) status = 'failing';
  else {
    status = (card.depends_on || []).every((dep) => lastPassed(boardDir, dep)) ? 'open' : 'blocked';
  }
  return { status, lastAccept, treeHash: hash };
}

function writeSetDiff(cwd, card, startTreeHash) {
  let root = repoRoot(cwd);
  if (!root) return [];
  for (let parent = superproject(root), child = root; parent; child = parent, parent = superproject(parent)) {
    const childPath = path.relative(parent, child).split(path.sep).join('/');
    if ((card.write_set || []).some((p) => p === childPath || p.startsWith(`${childPath}/`))) root = parent;
  }
  const res = spawnSync('git', ['-c', 'core.quotePath=false', 'status', '--porcelain', '--untracked-files=all'], { cwd: root, encoding: 'utf8', windowsHide: true });
  if (res.error || res.status !== 0) return [];
  const changed = [];
  for (const line of (res.stdout || '').split(/\r?\n/).filter(Boolean)) {
    const file = line.slice(3).split(' -> ').at(-1).replace(/\\/g, '/');
    if (!file.endsWith('/') && fs.existsSync(path.join(root, file, '.git'))) { // a submodule; a new repository ends with a slash
      const nested = spawnSync('git', ['-c', 'core.quotePath=false', 'status', '--porcelain', '--untracked-files=all'], { cwd: path.join(root, file), encoding: 'utf8', windowsHide: true });
      if (nested.error || nested.status !== 0) changed.push(file);
      else {
        const entries = (nested.stdout || '').split(/\r?\n/).filter(Boolean);
        for (const entry of entries) changed.push(`${file}/${entry.slice(3).split(' -> ').at(-1).replace(/\\/g, '/')}`);
        if (/M/.test(line.slice(0, 2))) {
          const indexed = spawnSync('git', ['ls-files', '-s', '--', file], { cwd: root, encoding: 'utf8', windowsHide: true });
          const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: path.join(root, file), encoding: 'utf8', windowsHide: true });
          if (indexed.error || indexed.status !== 0 || head.error || head.status !== 0 || indexed.stdout.trim().split(/\s+/)[1] !== head.stdout.trim()) changed.push(file);
        }
      }
    } else changed.push(file);
  }
  return changed.filter((file) => !file.startsWith('.harness/')).filter((file) => !(card.write_set || []).some((p) => file === p || (p.endsWith('/') && file.startsWith(p))));
}

function approxTokens(text) { return [...text].reduce((sum, ch) => sum + (ch.codePointAt(0) <= 0x7f ? 0.25 : 0.7), 0); }
function view(boardDir, id, { cwd = process.cwd(), env = process.env, host } = {}) {
  const card = loadCard(boardDir, id);
  if (!card) return null;
  const hash = treeHash(cwd, { keepObjects: false }); // one hash for the card and its neighbours
  const status = deriveStatus(boardDir, id, cwd, hash).status;
  const overview = (fs.existsSync(path.join(boardDir, 'overview.md')) ? fs.readFileSync(path.join(boardDir, 'overview.md'), 'utf8') : '').split(/\r?\n/).filter((line) => line.trim()).slice(0, 5);
  const slots = (card.slots || []).map((s) => ({ ...s }));
  const notes = [...(card.words || []).map((words) => `Owner: "${words}"`), ...(card.notes || [])];
  const neighbors = listCards(boardDir).filter((c) => c.id !== id).sort((a, b) => ((card.depends_on || []).includes(b.id) - (card.depends_on || []).includes(a.id))).map((c) => `- ${c.id} [${deriveStatus(boardDir, c.id, cwd, hash).status}] ${c.owner}: ${c.title}`);
  const confirmCommand = cliCommand(['board', 'confirm', id, '--what', '"<what>"', '--evidence', '"<where>"', '--by', '"<who>"']);
  const closing = card.check !== undefined
    ? `Done when the check above is confirmed. Then run: ${confirmCommand}`
    : `Done when: \`${card.accept}\` exits 0 on the final tree. ${host === 'codex'
      // Codex hides the exit code from hooks, so the session's own run cannot close the card (#674).
      ? `Run it as \`${cliCommand(['verify', '--item', id])}\`; only that closes the card on Codex.`
      : 'Run it yourself; stop once it is green.'}`;
  const footer = `${closing}\n${nextStep(boardDir, id, { cwd, env, hash }).line}`;
  const shorten = (value, max) => max <= 0 ? '' : [...value].slice(0, max).join('') + '…';
  const render = () => `## Overview\n${overview.join('\n')}\n## Card: ${id} [${status}]\nTitle: ${card.title}\nOwner: ${card.owner}\nWrite set: ${(card.write_set || []).join(', ')}\n${card.check !== undefined ? `Check: ${card.check}` : `Accept: ${card.accept}`}\nDepends on: ${(card.depends_on || []).join(', ') || 'none'}\n${slots.map((s) => `- [${s.level === 'L3' ? 'L3-HYPOTHESIS' : s.level}] ${s.name}: ${s.value}`).join('\n')}\n${notes.map((n) => `- ${n}`).join('\n')}\n## Neighbours\n${neighbors.join('\n')}${neighbors.length < listCards(boardDir).length - 1 ? '\n(+more)' : ''}\n${footer}`.trim();
  let output = render();
  while ((output.length > 1600 || approxTokens(output) > 500) && neighbors.length) { neighbors.pop(); output = render(); }
  for (const note of notes) {
    if (output.length <= 1600 && approxTokens(output) <= 500) break;
    const i = notes.indexOf(note);
    while ((output.length > 1600 || approxTokens(output) > 500) && notes[i].length) { notes[i] = shorten(notes[i], Math.max(0, [...notes[i]].length - 40)); output = render(); }
  }
  for (const slot of slots) {
    while ((output.length > 1600 || approxTokens(output) > 500) && [...slot.value].length) { slot.value = shorten(slot.value, Math.max(0, [...slot.value].length - 40)); output = render(); }
  }
  while ((output.length > 1600 || approxTokens(output) > 500) && overview.length) { overview.pop(); output = render(); }
  return output;
}

function show(boardDir, { cwd = process.cwd() } = {}) {
  const overview = fs.existsSync(path.join(boardDir, 'overview.md')) ? fs.readFileSync(path.join(boardDir, 'overview.md'), 'utf8').trim() : '';
  const rows = listCards(boardDir).map((c) => { const d = deriveStatus(boardDir, c.id, cwd); return `| ${c.id} | ${d.status} | ${c.owner} | ${c.capability || 'standard'} | ${c.skill ? c.skill.id : '—'} | ${(c.depends_on || []).join(', ') || '—'} | ${d.lastAccept ? d.lastAccept.exitCode : '—'} |`; });
  return `${overview}${overview ? '\n\n' : ''}| id | status | owner | capability | skill | depends_on | exitCode |\n|---|---|---|---|---|---|---|\n${rows.join('\n')}`;
}

module.exports = { runnable, readCards, boardHome, findBoard, resolveItem, atCardRoot, init, validateCard, addCard, loadCard, listCards, openCards, overlaps, deriveStatus, confirm, countCompleted, readyCards, nextStep, recordShown, writeSetDiff, view, show };

'use strict';

// Turns a shell command into the text the action gate rules read (#745). Quoted text becomes one word,
// so it can neither look like a command nor hide one. The common cases, not a shell parser.

const { plainName } = require('./command-name');

// Spaces and separators inside quotes move to a private Unicode range, so \s and [;&|] skip them.
const HIDDEN = 0xe000;
const hide = text => text.replace(/[\s;&|()<>#`]/g, ch => String.fromCharCode(HIDDEN + ch.charCodeAt(0)));
// Text that the shell does not expand ('…', a here-document with a quoted word): a mark in front of ` and $
// says so. The text itself stays, because `bash -c '…'` runs it.
const INERT = '\ue07f';
const inert = text => text.replace(/[`$]/g, `${INERT}$&`);
const reveal = text => text.replaceAll(INERT, '').replace(/[\ue000-\ue07f]/g, ch => String.fromCharCode(ch.charCodeAt(0) - HIDDEN));

const START = '(^|[;&|(\\n])[^\\S\\n]*';
// These run the text they are given, so a heredoc for them is a command.
const RUNS_HEREDOC = /(?:^|[;&|(\s])(?:\/(?:usr\/)?(?:local\/)?bin\/)?(?:(?:ba|z|da|k)?sh|psql|mysql|sqlite3|sqlcmd|ssh)(?:\.exe)?(?![\w.-])/i;
const PREFIXES = [
  [new RegExp(`${START}(?:then|do|else|if|while|until|command|nohup|nice|time|timeout[^\\S\\n]+[\\d.]+[smhd]?|exec|!|\\{)[^\\S\\n]+`, 'g'), '$1'],
  [new RegExp(`${START}[A-Za-z_]\\w*=[^\\s;&|()]*[^\\S\\n]+`, 'g'), '$1'],
  [new RegExp(`${START}(?:sudo|env)(?:[^\\S\\n]+-[ughC][^\\S\\n]+[^\\s;&|()]+|[^\\S\\n]+-[^\\s;&|()]+)*[^\\S\\n]+(?!(?:-[^\\s;&|()]+[^\\S\\n]*)*(?:[|;&)>\\n]|$))`, 'g'), '$1'], // `env | …` prints the environment and stays
  // More targets arrive on stdin, so a delete behind xargs always has one that is not known.
  [new RegExp(`${START}xargs(?:[^\\S\\n]+-[nPILdsE][^\\S\\n]+[^\\s;&|()]+|[^\\S\\n]+-[^\\s;&|()]+)*[^\\S\\n]+(rm(?=\\s))?`, 'g'), (_, start, rm) => start + (rm ? 'rm $stdin' : '')],
  [new RegExp(`${START}/(?:usr/)?(?:local/)?s?bin/`, 'g'), '$1'],
];
// The programs that the rules and the readers look for. Only these lose their folder and their Windows ending:
// the name of any other program can also be a file that was just downloaded.
const KNOWN = /^(?:git|gh|npm|pnpm|yarn|npx|cargo|poetry|twine|docker|kubectl|helm|terraform|vercel|fly|gcloud|gsutil|aws|rclone|curl|wget|scp|rsync|ssh|nc|ncat|psql|mysql|sqlcmd|sqlite3|rm|find|xargs|sudo|env|printenv|(?:ba|z|da|k)?sh|pwsh|powershell|cmd|node|python3?|ruby|perl|php)$/;
const PROGRAM = new RegExp(`${START}([^\\s;&|()<>=]+)`, 'g');
function plainProgram(match, start, word, at, text) {
  const name = plainName(word.replace(/^.*[\\/]/, ''));
  if (name === word || !KNOWN.test(name) || /^\.{1,2}[\\/]/.test(word)) return match;
  // `curl -o /x/node.exe … ; /x/node.exe` runs what it loaded, whatever the name says.
  if (word.includes('/') && text.split(word).length > 2 && /\b(?:curl|wget)\b/.test(text)) return match;
  return start + name;
}
// These hand their text to a shell in which a backslash is an ordinary character. PowerShell takes the rest of the line.
const WINDOWS_INNER = new RegExp(`${START}(?:cmd(?:[^\\S\\n]+/{1,2}[a-z]\\S*)*?[^\\S\\n]+/{1,2}[ck]|(?:pwsh|powershell)(?:[^\\S\\n]+-\\S+|[^\\S\\n]+[^-\\s]\\S*)*?[^\\S\\n]+-c(?:ommand)?)[^\\S\\n]+([^\\n]+)`, 'gi');
const INNER = new RegExp(`${START}(?:(?:(?:ba|z|da|k)?sh)(?:[^\\S\\n]+-\\S+)*?[^\\S\\n]+-[a-z]*c|eval)[^\\S\\n]+(\\S+)`, 'gi');

// Reads from a double quote to its partner: { end, text }, or null without a partner. One form is read
// closely, the usual way to pass a long text: "$(cat <<'E' … E)". The shell expands nothing in it, and a quote
// in it closes nothing. Only this exact form, and only while nothing else in the quotes runs a command: two
// wider attempts hid real commands (#764).
const LONG_TEXT = /\$\([^\S\n]*cat[^\S\n]+<<(-?)[^\S\n]*(["'])([\w.-]+)\2[^\S\n]*\n/y;
function longTextAt(command, at) {
  LONG_TEXT.lastIndex = at;
  const open = LONG_TEXT.exec(command);
  if (!open) return null;
  const start = LONG_TEXT.lastIndex;
  const close = new RegExp(`^${open[1] ? '\\t*' : ''}${open[3].replace(/\./g, '\\.')}(?:\\n\\s*\\)|$)`, 'gm');
  close.lastIndex = start;
  const end = close.exec(command);
  if (!end || !end[0].endsWith(')') || !isPaired(command.slice(start, end.index))) return null;
  return { start, end: end.index, after: close.lastIndex };
}

// Bash 3.2, the one of macOS, does not know a here-document inside $( … ): it counts brackets and quotes in the
// text and can end early or late. So brackets need a partner, and with a double quote in the text
// every quote needs one. Without a double quote the end is the same as in the plain reading.
function isPaired(text) {
  // It takes a # for a comment, so a bracket behind one counts only when its partner is on the same line.
  const pair = /#[^\n]*\(/.test(text)
    ? /(?<!\\)(?:\((?:[^()'"`\\\n]|\\\w)*\)|(["'`])(?:[^()'"`\\\n]|\\\w)*\1)/g
    : /(?<!\\)(?:\((?:[^()'"`\\]|\\\w)*\)|(["'`])(?:[^()'"`\\\n]|\\\w)*\1)/g;
  let rest = text;
  for (let before = null, round = 0; before !== rest && round < 20; round++) { // deeper is read the plain way
    before = rest;
    rest = rest.replace(pair, ' ');
  }
  return !rest.includes(')') && !(text.includes('"') && /["'`]/.test(rest));
}

function readDouble(command, open) {
  let out = '';
  let plain = true;
  for (let i = open + 1; i < command.length; i++) {
    const ch = command[i];
    if (ch === '"') return { end: i, text: hide(out) };
    if (ch === '\\') { out += ch + (command[++i] ?? ''); continue; }
    if (plain && ch === '$' && command[i + 1] === '(') {
      const body = longTextAt(command, i);
      if (body) {
        out += command.slice(i, body.start) + inert(command.slice(body.start, body.end)) + command.slice(body.end, body.after);
        i = body.after - 1;
        continue;
      }
      plain = false;
    }
    if (ch === '`') plain = false;
    out += ch;
  }
  return null;
}

// Reads from a quote to its partner, in the same form.
function readQuoted(command, open, escape) {
  if (command[open] === '"' && escape === '\\') return readDouble(command, open);
  for (let i = open + 1; i < command.length; i++) {
    if (escape && command[open] === '"' && command[i] === escape) i++;
    else if (command[i] === command[open]) {
      const text = command.slice(open + 1, i);
      return { end: i, text: hide(command[open] === "'" ? inert(text) : text) };
    }
  }
  return null;
}

function scan(command, escape) {
  let out = '';
  let heredocs = [];
  const unclosed = new Set(); // a quote without a partner is an ordinary character
  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (ch === escape) {
      const next = command[++i] ?? '';
      if (next === '\r' && command[i + 1] === '\n') i++;
      if (next === '\n' || next === '\r') out += ' ';
      else out += /[\s"'\\$`;&|()<>#]/.test(next) ? hide(next) : ch + next;
    } else if ((ch === '"' || ch === "'") && !unclosed.has(ch)) {
      const quoted = readQuoted(command, i, escape);
      if (!quoted) { unclosed.add(ch); continue; }
      out += quoted.text;
      i = quoted.end;
    } else if (ch === '#' && /(?:^|[\s;&|(])$/.test(out.slice(-1))) {
      while (i + 1 < command.length && command[i + 1] !== '\n') i++;
    } else if (ch === '<' && escape === '\\' && command[i + 1] === '<' && command[i + 2] !== '<' && command[i - 1] !== '<') {
      const word = /^<<(-?)[^\S\n]*(["']?)([\w.-]+)\2/.exec(command.slice(i, i + 200));
      if (!word) { out += ch; continue; }
      heredocs.push({ end: word[3], tabs: Boolean(word[1]), expands: !word[2] });
      i += word[0].length - 1;
    } else if (ch === '\n' && heredocs.length) {
      const runs = RUNS_HEREDOC.test(out.slice(out.lastIndexOf('\n') + 1).replace(/>\s*[^\s;&|]+/g, ' '));
      for (const { end, tabs, expands } of heredocs) {
        for (let done = false; !done && i < command.length;) {
          const next = command.indexOf('\n', i + 1);
          const line = command.slice(i + 1, next < 0 ? command.length : next);
          done = (tabs ? line.replace(/^\t+/, '') : line).trimEnd() === end;
          if (runs && !done) out += `\n${line}`;
          // The shell runs these before the text is handed over, so they belong to the command.
          else if (expands && !done) for (const [run] of line.matchAll(/(?<!\\)(?:\$\([^()]*\)|`[^`]*`)/g)) out += ` ${hide(run)}`;
          i = next < 0 ? command.length : next;
        }
      }
      heredocs = [];
      out += '\n';
    } else out += ch;
  }
  return out.replace(/[^\S\n]{2,}/g, ' ').replace(/\n\s+/g, '\n'); // long gaps make the rules slow
}

function readCommand(command, tool = 'Bash', depth = 0) {
  let text = scan(String(command || ''), tool === 'PowerShell' ? '`' : '\\');
  for (let previous = null, round = 0; previous !== text && round < 5; round++) {
    previous = text;
    text = text.replace(PROGRAM, plainProgram);
    for (const [pattern, replacement] of PREFIXES) text = text.replace(pattern, replacement);
  }
  if (depth < 3) {
    const inner = [...text.matchAll(INNER)].map(match => [match[2], tool]);
    for (const match of text.matchAll(WINDOWS_INNER)) inner.push([match[2], 'PowerShell']);
    for (const [script, shell] of inner) text += `\n${readCommand(reveal(script), shell, depth + 1)}`;
  }
  return text;
}

module.exports = { readCommand, reveal };

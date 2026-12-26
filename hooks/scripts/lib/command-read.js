'use strict';

// Turns a shell command into the text the action gate rules read (#745). Quoted text becomes one word,
// so it can neither look like a command nor hide one. The common cases, not a shell parser.

// Spaces and separators inside quotes move to a private Unicode range, so \s and [;&|] skip them.
const HIDDEN = 0xe000;
const hide = text => text.replace(/[\s;&|()<>#`]/g, ch => String.fromCharCode(HIDDEN + ch.charCodeAt(0)));
// Text that the shell does not expand ('…', a here-document with a quoted word): a mark in front of ` and $
// says so. The text itself stays, because `bash -c '…'` runs it.
const INERT = '\ue07f';
const inert = text => text.replace(/[`$]/g, `${INERT}$&`);
const HEREDOC = /<<(-?)[^\S\n]*(["']?)([\w.-]+)\2[^\n"'`)]*\n/y;
const reveal = text => text.replaceAll(INERT, '').replace(/[\ue000-\ue07f]/g, ch => String.fromCharCode(ch.charCodeAt(0) - HIDDEN));

const START = '(^|[;&|(\\n])[^\\S\\n]*';
// These run the text they are given, so a heredoc for them is a command.
const RUNS_HEREDOC = /(?:^|[;&|(\s])(?:\/(?:usr\/)?(?:local\/)?bin\/)?(?:(?:ba|z|da|k)?sh|psql|mysql|sqlite3|sqlcmd|ssh)(?![\w.-])/;
const PREFIXES = [
  [new RegExp(`${START}(?:then|do|else|if|while|until|command|nohup|nice|time|timeout[^\\S\\n]+[\\d.]+[smhd]?|exec|!|\\{)[^\\S\\n]+`, 'g'), '$1'],
  [new RegExp(`${START}[A-Za-z_]\\w*=[^\\s;&|()]*[^\\S\\n]+`, 'g'), '$1'],
  [new RegExp(`${START}(?:sudo|env)(?:[^\\S\\n]+-[ughC][^\\S\\n]+[^\\s;&|()]+|[^\\S\\n]+-[^\\s;&|()]+)*[^\\S\\n]+(?!(?:-[^\\s;&|()]+[^\\S\\n]*)*(?:[|;&)>\\n]|$))`, 'g'), '$1'], // `env | …` prints the environment and stays
  // More targets arrive on stdin, so a delete behind xargs always has one that is not known.
  [new RegExp(`${START}xargs(?:[^\\S\\n]+-[nPILdsE][^\\S\\n]+[^\\s;&|()]+|[^\\S\\n]+-[^\\s;&|()]+)*[^\\S\\n]+(rm(?=\\s))?`, 'g'), (_, start, rm) => start + (rm ? 'rm $stdin' : '')],
  [new RegExp(`${START}/(?:usr/)?(?:local/)?s?bin/`, 'g'), '$1'],
];
const INNER = new RegExp(`${START}(?:(?:(?:ba|z|da|k)?sh|pwsh|powershell)(?:\\.exe)?(?:[^\\S\\n]+-\\S+)*?[^\\S\\n]+-(?:[a-z]*c|Command)|eval)[^\\S\\n]+(\\S+)`, 'gi');

// The here-document that starts at `at`: where its body starts and ends, and whether the shell expands it.
// Null for anything unusual; the text is then read as before.
function heredocAt(text, at) {
  HEREDOC.lastIndex = at;
  const open = HEREDOC.exec(text);
  if (!open) return null;
  const start = HEREDOC.lastIndex;
  const close = new RegExp(`^${open[1] ? '\\t*' : ''}${open[3].replace(/\./g, '\\.')}(?=\\n|\\)|$)`, 'gm');
  close.lastIndex = start;
  const end = close.exec(text);
  return end ? { start, end: end.index, expands: !open[2] } : null;
}

// Reads from a double quote to its partner: { end, text }, or null without a partner. Only inside $( … ) is
// `<<` a here-document, as in --body "$(cat <<'E' … E)"; a quote in its body closes nothing.
function readDouble(command, open) {
  let out = '';
  let depth = 0;
  let single = false;
  for (let i = open + 1; i < command.length; i++) {
    const ch = command[i];
    if (ch === '"') return { end: i, text: hide(out) };
    if (ch === '\\') { out += ch + (command[++i] ?? ''); continue; }
    if (depth && ch === "'") single = !single;
    if (!single) {
      if (ch === '$' && command[i + 1] === '(') { depth++; out += '$('; i++; continue; }
      if (ch === ')' && depth) depth--;
      const body = depth && ch === '<' && command[i + 1] === '<' ? heredocAt(command, i) : null;
      if (body) {
        const text = command.slice(body.start, body.end);
        out += command.slice(i, body.start) + (body.expands ? text : inert(text));
        i = body.end - 1;
        continue;
      }
    }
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
    for (const [pattern, replacement] of PREFIXES) text = text.replace(pattern, replacement);
  }
  if (depth < 3) {
    for (const match of [...text.matchAll(INNER)]) text += `\n${readCommand(reveal(match[2]), tool, depth + 1)}`;
  }
  return text;
}

module.exports = { readCommand, reveal };

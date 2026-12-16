'use strict';

/**
 * Per-host session scanners for the usage console (#676).
 *
 * Each scanner reads one host's local session store and reports only
 * (date, provider, name) counts for skills and MCP tools. Nothing else from a
 * session (prompts, paths, arguments, IDs) leaves the scanner.
 *
 * | Host        | Store                                                     | Skills                         | MCP tools                     |
 * |-------------|-----------------------------------------------------------|--------------------------------|-------------------------------|
 * | Claude Code | ~/.claude/projects/**.jsonl                               | Skill tool, Read, Bash reader   | mcp__server__tool             |
 * | Codex       | ~/.codex/{sessions,archived_sessions}/**rollout-*.jsonl   | SKILL.md reader command         | mcp_tool_call_end invocation  |
 * | OpenCode    | <data>/storage/part/** JSON, <data>/opencode*.db SQLite   | skill tool, read of SKILL.md    | <server>_<tool> for a server named in the OpenCode config |
 * | Antigravity | ~/.gemini/<app>/brain/<id>/.system_generated/logs/transcript.jsonl | SKILL.md in a path field of a non-input row (experimental) | unsupported: reported as not counted (needs a real sample) |
 *
 * "SKILL.md" means a skills/<name>/SKILL.md or skills/<family>/<name>/SKILL.md
 * path; a SKILL.md outside a skills/ folder is not a skill.
 *
 * A tool name that cannot be shown to be a skill or an MCP tool is reported
 * through ctx.other(), never guessed into the MCP counts.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

// skills/<id>/SKILL.md (installed) or skills/<family>/<id>/SKILL.md (canonical source layout).
// A name with glob characters (skills/*/SKILL.md in a shell command) is no skill.
const SKILL_PATH = /(?:^|[\\/])skills[\\/](?:[^\\/\s"'`]+[\\/]){0,2}?([^\\/\s"'`*?[\]{}]+)[\\/]SKILL\.md/g;
const SKILL_FILE = /(?:^|[\\/])skills[\\/](?:[^\\/]+[\\/]){0,2}?([^\\/*?[\]{}]+)[\\/]SKILL\.md$/;
const OPENCODE_BUILTINS = new Set([
  'bash', 'read', 'edit', 'write', 'glob', 'grep', 'task', 'fetch', 'search', 'todo', 'skill', 'patch',
  'list', 'webfetch', 'websearch', 'todowrite', 'todoread', 'multiedit', 'lsp_diagnostics', 'lsp_hover',
  'codesearch', 'invalid', 'apply_patch', 'question',
]);
const AGY_APPS = ['antigravity', 'antigravity-cli', 'antigravity-ide'];

// What a scanner could not read. Only a kind and an error code are kept, never
// a path or content; repeats are counted. A store that does not exist
// (ENOENT, ENOTDIR) is absence, not an error.
function issues() {
  const counts = new Map();
  return {
    add(kind) { counts.set(kind, (counts.get(kind) || 0) + 1); },
    list() { return [...counts].map(([k, n]) => (n > 1 ? `${k} x${n}` : k)); },
    // Rows at the end of a file still being written: expected, not an error.
    truncatedTails: 0,
    // Records parsed: with errors, none read means the host failed, some means partial.
    read: 0,
  };
}

const ABSENT = new Set(['ENOENT', 'ENOTDIR']);
const code = err => (err && /^[A-Z0-9_]+$/.test(String(err.code || '')) ? err.code : 'error');

function walk(dir, match, out = [], depth = 0, maxDepth = 6, iss = null) {
  if (depth > maxDepth) return out;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (err) {
    if (iss && !ABSENT.has(err && err.code)) iss.add(`unreadable directory (${code(err)})`);
    return out;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, match, out, depth + 1, maxDepth, iss);
    else if (e.isFile() && match(e.name, full)) out.push(full);
  }
  return out;
}

// A file written on Windows may start with a byte order mark.
const stripBom = text => (text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text);

function readJson(file, iss = null) {
  let text;
  try { text = stripBom(fs.readFileSync(file, 'utf8')); } catch (err) {
    if (iss && !ABSENT.has(err && err.code)) iss.add(`unreadable file (${code(err)})`);
    return null;
  }
  try { const v = JSON.parse(text); if (iss) iss.read++; return v; } catch (_) {
    if (iss) iss.add('malformed JSON file');
    return null;
  }
}

// A line that does not parse is an error, except the last line of a file that
// does not end in a newline: that is a row still being written.
function readLines(file, onRow, iss = null) {
  let text;
  try { text = stripBom(fs.readFileSync(file, 'utf8')); } catch (err) {
    if (iss && !ABSENT.has(err && err.code)) iss.add(`unreadable file (${code(err)})`);
    return;
  }
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    let row;
    try { row = JSON.parse(line); } catch (_) {
      if (!iss) continue;
      if (i === lines.length - 1) iss.truncatedTails++;
      else iss.add('malformed JSONL row');
      continue;
    }
    if (iss) iss.read++;
    onRow(row, line);
  }
}

// A scanner's result with what it could not read.
function withIssues(result, iss) {
  return { ...result, errors: iss.list(), truncatedTails: iss.truncatedTails, rowsRead: iss.read };
}

function skillsInText(text) {
  const names = new Set();
  for (const m of String(text || '').matchAll(SKILL_PATH)) names.add(m[1]);
  return [...names];
}

// Only a SKILL.md under a skills/ folder is a skill; any other SKILL.md (a
// template, a project root) is neither counted nor named.
const skillFromReadPath = file => { const m = String(file || '').match(SKILL_FILE); return m ? m[1] : null; };

// Split a shell command into words and operator tokens, keeping quoted
// arguments whole. Unquoted newlines separate commands like ";". An unquoted
// "#" at the start of a word starts a comment that runs to the end of the
// line. A backslash-newline joins lines. Heredoc bodies are data, not
// commands, and are skipped. Recognize common readers without treating
// search/edit/patch commands, redirects, or arbitrary mentions as skill loads.
// Operators are returned as { op } objects, never as strings, so a quoted
// ";" or "|" stays an ordinary word. Separators end a command; redirects
// take the next word as their target.
const SEPARATORS = new Set([';', '|', '||', '&', '&&']);
const isOp = t => t !== null && typeof t === 'object';
function shellTokens(text) {
  const source = String(text || '');
  const tokens = [];
  let token = '';
  let quoted = false;
  let quote = null;
  const heredocs = [];
  const flush = () => { if (token || quoted) tokens.push(token); token = ''; quoted = false; };
  const op = value => { flush(); tokens.push({ op: value }); };
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (c === '\\' && quote === '"' && i + 1 < source.length && ['"', '\\', '$', '`'].includes(source[i + 1])) token += source[++i];
      else token += c;
    } else if (c === "'" || c === '"') { quote = c; quoted = true; }
    else if (c === '\\' && source[i + 1] === '\n') i++;
    else if (c === '\n') {
      op(';');
      // Skip the bodies of heredocs opened on the line just ended.
      while (heredocs.length) {
        const { word, strip } = heredocs.shift();
        let lineStart = i + 1;
        for (;;) {
          if (lineStart >= source.length) { i = source.length; break; }
          let lineEnd = source.indexOf('\n', lineStart);
          if (lineEnd < 0) lineEnd = source.length;
          const line = source.slice(lineStart, lineEnd).replace(/\r$/, '');
          i = lineEnd;
          if ((strip ? line.replace(/^\t+/, '') : line) === word) break;
          lineStart = lineEnd + 1;
        }
      }
    } else if (/\s/.test(c)) flush();
    else if (c === '#' && token === '' && !quoted) {
      while (i + 1 < source.length && source[i + 1] !== '\n') i++;
    } else if (c === '<' && source[i + 1] === '<' && source[i + 2] === '<') {
      op('<<<'); i += 2;
    } else if (c === '<' && source[i + 1] === '<') {
      op('<<');
      let j = i + 2;
      const strip = source[j] === '-';
      if (strip) j++;
      while (j < source.length && (source[j] === ' ' || source[j] === '\t')) j++;
      const m = source.slice(j).match(/^(?:'([^'\n]*)'|"([^"\n]*)"|\\?([^\s;|&<>()]+))/);
      if (m) { heredocs.push({ word: m[1] ?? m[2] ?? m[3], strip }); i = j + m[0].length - 1; }
      else i++;
    } else if (c === '>' || c === '<') {
      let value = c;
      if (source[i + 1] === '>' && c === '>') { value = '>>'; i++; }
      if (source[i + 1] === '&') { value += '&'; i++; }
      op(value);
    } else if (c === '|' || c === '&') {
      if (c === '&' && source[i + 1] === '>') { op('&>'); i++; if (source[i + 1] === '>') i++; }
      else if (source[i + 1] === c) { op(c + c); i++; }
      else op(c);
    } else if (c === ';') op(';');
    else token += c;
  }
  flush();
  return tokens;
}

const isAbsolutePath = p => /^(?:[\\/]|~(?:[\\/]|$)|[A-Za-z]:[\\/]|\$(?:HOME|\{HOME\})(?:[\\/]|$))/.test(p);

// Resolve a relative path against a statically known working directory. "."
// and ".." segments are folded so that "skills/a/../b/SKILL.md" names b.
function joinCwd(cwd, file) {
  if (!cwd || isAbsolutePath(file)) return file;
  const parts = `${cwd}/${file}`.split(/[\\/]+/);
  const out = [];
  for (const part of parts) {
    if (part === '.' || part === '') { if (!out.length && part === '') out.push(''); continue; }
    if (part === '..' && out.length && out[out.length - 1] !== '..' && out[out.length - 1] !== '') { out.pop(); continue; }
    out.push(part);
  }
  return out.join('/');
}

// cwd: the directory the command starts in when the host recorded one, else
// ''. A cd whose target is not a plain literal (a variable, "-", a command
// substitution) makes the directory unknown; relative reads after it are then
// matched as written, as before.
function skillLoadsInCommand(text, cwd = '') {
  const tokens = shellTokens(text);
  const names = new Set();
  let dir = cwd || '';
  let i = 0;
  while (i < tokens.length) {
    while (i < tokens.length && isOp(tokens[i]) && SEPARATORS.has(tokens[i].op)) i++;
    if (i >= tokens.length) break;
    // Words of one command, and the targets of its input redirects. Output
    // redirect targets are written, not read, and are dropped.
    const words = [];
    const inputs = [];
    while (i < tokens.length && !(isOp(tokens[i]) && SEPARATORS.has(tokens[i].op))) {
      const t = tokens[i++];
      if (!isOp(t)) { words.push(t); continue; }
      const target = i < tokens.length && !isOp(tokens[i]) ? tokens[i] : null;
      if (target === null || t.op === '<<') continue;
      i++;
      if (t.op === '<') inputs.push(target);
    }
    if (!words.length) continue;
    const command = String(words[0]).replace(/^\(+/, '').split(/[\\/]/).pop().toLowerCase();
    const args = words.slice(1);
    if (['cd', 'pushd', 'set-location', 'sl', 'chdir'].includes(command)) {
      const target = args.find(a => !a.startsWith('-'));
      if (target === undefined) dir = null;
      else if (/[$`*?]/.test(target) && !/^\$(?:HOME|\{HOME\})(?:[\\/]|$)/.test(target)) dir = null;
      else dir = dir === null ? (isAbsolutePath(target) ? target : null) : joinCwd(dir, target);
      continue;
    }
    const reads = ['cat', 'head', 'tail', 'less', 'bat', 'nl', 'get-content', 'type', 'gc'].includes(command)
      || (command === 'sed' && args.includes('-n') && args.some(a => /(?:^|\d|[,;])p(?:$|\D)/.test(a)))
      || (command === 'awk' && args.some(a => /\b(?:print|printf)\b/.test(a)));
    if (reads) for (const arg of [...args, ...inputs]) {
      const name = skillFromReadPath(dir ? joinCwd(dir, arg) : arg);
      if (name) names.add(name);
    }
  }
  return [...names];
}

// ---------- Claude Code ----------

function scanClaude(home, ctx) {
  const iss = issues();
  const files = walk(path.join(home, '.claude', 'projects'), n => n.endsWith('.jsonl'), [], 0, 6, iss);
  const seen = new Set();
  for (const file of files) {
    readLines(file, row => {
      if (row.type !== 'assistant' || !row.message || !Array.isArray(row.message.content)) return;
      const date = ctx.day(row.timestamp);
      if (!ctx.inWindow(date)) return;
      for (const c of row.message.content) {
        if (!c || c.type !== 'tool_use' || !c.name) continue;
        const id = c.id || `${row.uuid}:${c.name}`;
        if (seen.has(id)) continue; // a streamed message can repeat a block
        seen.add(id);
        const input = c.input || {};
        if (c.name === 'Skill') ctx.skill(date, 'claude', String(input.skill || input.name || input.command || '').replace(/^\//, '').split(/\s/)[0], 'tool');
        else if (c.name === 'Read' && skillFromReadPath(input.file_path)) ctx.skill(date, 'claude', skillFromReadPath(input.file_path), 'read');
        else if (c.name === 'Bash') for (const name of skillLoadsInCommand(input.command)) ctx.skill(date, 'claude', name, 'read');
        else if (c.name.startsWith('mcp__')) {
          const [, server, ...tool] = c.name.split('__');
          ctx.mcp(date, 'claude', server, tool.join('__'));
        }
      }
    }, iss);
  }
  return withIssues({ files: files.length }, iss);
}

// ---------- Codex ----------

// Function-call arguments arrive JSON-encoded, where a Windows path's "\" is
// written "\\". Match against the decoded string values, not the encoding.
function decodedStrings(value, out = [], depth = 0) {
  if (depth > 8 || value === null || value === undefined) return out;
  if (typeof value === 'string') {
    const t = value.trim();
    if (depth === 0 && (t.startsWith('{') || t.startsWith('['))) {
      try { return decodedStrings(JSON.parse(t), out, depth + 1); } catch (_) { /* plain text */ }
    }
    out.push(value);
  } else if (Array.isArray(value)) for (const v of value) decodedStrings(v, out, depth + 1);
  else if (typeof value === 'object') for (const v of Object.values(value)) decodedStrings(v, out, depth + 1);
  return out;
}

// Codex exec calls store a JavaScript snippet in `input`, and the shell
// command it runs sits in the `cmd` (or `command`) property of an
// exec_command({...}) call. This is a small lexer, not an evaluator: it skips
// comments and string or template literals, and takes a command only when it
// is a static string in the object literal passed straight to a call named
// exec_command. Any other string in the snippet, an object that is built
// elsewhere and passed by name, or text in a comment is never a command.
const JS_ESCAPES = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', 0: '\0' };
function jsTokens(source) {
  const text = String(source || '');
  const tokens = [];
  let i = 0;
  // Reads a quoted or template literal starting at text[i]. Returns the
  // decoded value, or null when a template has ${...} parts.
  const literal = () => {
    const quote = text[i++];
    let value = '';
    let dynamic = false;
    while (i < text.length && text[i] !== quote) {
      const c = text[i];
      if (c === '\\') {
        const n = text[i + 1];
        i += 2;
        if (n === undefined) break;
        if (n === '\n') continue;
        if (n === 'x' && /^[0-9a-f]{2}$/i.test(text.slice(i, i + 2))) { value += String.fromCharCode(parseInt(text.slice(i, i + 2), 16)); i += 2; }
        else if (n === 'u' && text[i] === '{') {
          const close = text.indexOf('}', i);
          const code = close > 0 ? parseInt(text.slice(i + 1, close), 16) : NaN;
          if (Number.isFinite(code) && code <= 0x10ffff) { value += String.fromCodePoint(code); i = close + 1; } else dynamic = true;
        } else if (n === 'u' && /^[0-9a-f]{4}$/i.test(text.slice(i, i + 4))) { value += String.fromCharCode(parseInt(text.slice(i, i + 4), 16)); i += 4; }
        else value += JS_ESCAPES[n] !== undefined ? JS_ESCAPES[n] : n;
      } else if (quote === '`' && c === '$' && text[i + 1] === '{') {
        dynamic = true;
        i += 2;
        // Skip the expression, with any nested braces, strings and templates.
        let depth = 1;
        while (i < text.length && depth > 0) {
          const d = text[i];
          if (d === '"' || d === "'" || d === '`') { literal(); continue; }
          if (d === '{') depth++;
          else if (d === '}') depth--;
          i++;
        }
      } else if (quote !== '`' && c === '\n') { dynamic = true; break; }
      else { value += c; i++; }
    }
    i++;
    return dynamic ? null : value;
  };
  while (i < text.length) {
    const c = text[i];
    if (/\s/.test(c)) i++;
    else if (c === '/' && text[i + 1] === '/') { while (i < text.length && text[i] !== '\n') i++; }
    else if (c === '/' && text[i + 1] === '*') { const close = text.indexOf('*/', i + 2); i = close < 0 ? text.length : close + 2; }
    else if (c === '"' || c === "'" || c === '`') tokens.push({ type: 'string', value: literal() });
    else if (c === '/' && regexAllowed(tokens[tokens.length - 1])) {
      // A regex literal: skip to its closing slash (not one inside [...]),
      // then its flags. It never ends a line, so a newline stops it too.
      let inClass = false;
      for (i++; i < text.length && text[i] !== '\n'; i++) {
        const d = text[i];
        if (d === '\\') i++;
        else if (d === '[') inClass = true;
        else if (d === ']') inClass = false;
        else if (d === '/' && !inClass) { i++; break; }
      }
      while (i < text.length && /[A-Za-z]/.test(text[i])) i++;
      tokens.push({ type: 'regex' });
    }
    else if (/[A-Za-z_$]/.test(c)) {
      const m = text.slice(i).match(/^[A-Za-z0-9_$]+/)[0];
      tokens.push({ type: 'name', value: m });
      i += m.length;
    } else if (c === '.' && text[i + 1] === '.' && text[i + 2] === '.') { tokens.push({ type: 'punct', value: '...' }); i += 3; }
    else { tokens.push({ type: 'punct', value: c }); i++; }
  }
  return tokens;
}

// A slash starts a regex literal, not a division, at the start of the
// source, after punctuation other than a closing bracket, and after a keyword
// that is followed by an expression.
const REGEX_AFTER_WORDS = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
function regexAllowed(prev) {
  if (!prev) return true;
  if (prev.type === 'punct') return !')]}'.includes(prev.value);
  if (prev.type === 'name') return REGEX_AFTER_WORDS.has(prev.value);
  return false;
}

function embeddedShellCommands(source) {
  const tokens = jsTokens(source);
  const out = [];
  const isPunct = (t, v) => t && t.type === 'punct' && t.value === v;
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k];
    if (t.type !== 'name' || t.value !== 'exec_command') continue;
    const before = tokens[k - 1];
    if (before && before.type === 'name' && before.value === 'function') continue;
    if (!isPunct(tokens[k + 1], '(') || !isPunct(tokens[k + 2], '{')) continue;
    // Walk the object literal's top-level properties.
    const props = {};
    let j = k + 3;
    let closed = false;
    while (j < tokens.length) {
      if (isPunct(tokens[j], '}')) { closed = true; break; }
      const start = j;
      const key = tokens[j];
      const keyName = key.type === 'name' || (key.type === 'string' && key.value !== null) ? key.value : null;
      let value;
      if (keyName !== null && isPunct(tokens[j + 1], ':')) {
        const v = tokens[j + 2];
        const after = tokens[j + 3];
        if (v && v.type === 'string' && v.value !== null && (isPunct(after, ',') || isPunct(after, '}'))) value = v.value;
        j += 2;
      }
      // Skip to the comma or closing brace that ends this property.
      let depth = 0;
      for (; j < tokens.length; j++) {
        const x = tokens[j];
        if (x.type !== 'punct') continue;
        if ('([{'.includes(x.value)) depth++;
        else if (')]}'.includes(x.value)) { if (depth === 0) break; depth--; }
        else if (x.value === ',' && depth === 0) break;
      }
      // An unmatched ) or ] (from a regex literal, which the lexer does not
      // read as one, or from broken source) ends this candidate: the object
      // can't be read safely. Every pass must also move forward.
      if (j < tokens.length && !isPunct(tokens[j], ',') && !isPunct(tokens[j], '}')) break;
      if (keyName !== null && value !== undefined && !(keyName in props)) props[keyName] = value;
      if (isPunct(tokens[j], ',')) j++;
      if (j <= start) break;
    }
    if (!closed) continue;
    const command = props.cmd !== undefined ? props.cmd : props.command;
    if (command === undefined) continue;
    out.push({ command, cwd: props.workdir || props.cwd || props.working_directory || '' });
  }
  return out;
}

// Only tools that run a shell command, or read a file by path, can load a
// skill. Any other tool (an MCP call, apply_patch, a write or plan tool) may
// carry text that mentions "cat skills/x/SKILL.md" in a body or a patch, and
// that text is never a load. For shell tools only the command field is
// classified; for the JavaScript exec tool only the nested exec_command cmd
// strings are, never other string literals in the snippet.
const CODEX_SHELL_TOOLS = new Set(['shell', 'shell_command', 'exec_command', 'local_shell', 'container.exec', 'bash']);
const CODEX_JS_EXEC_TOOLS = new Set(['exec']);
const CODEX_READ_TOOLS = new Set(['read_file', 'read', 'view']);
const SHELL_PROGRAMS = new Set(['bash', 'sh', 'zsh', 'dash', 'pwsh', 'powershell', 'powershell.exe', 'pwsh.exe', 'cmd', 'cmd.exe']);

function parseArgs(value) {
  if (value && typeof value === 'object') return value;
  if (typeof value !== 'string') return null;
  const t = value.trim();
  if (!t.startsWith('{') && !t.startsWith('[')) return null;
  try { return JSON.parse(t); } catch (_) { return null; }
}

// A command given as argv: ["bash", "-lc", "script"] runs the script; any
// other argv is one command whose words are already split.
function commandFromArgv(argv) {
  if (!Array.isArray(argv) || !argv.every(a => typeof a === 'string') || !argv.length) return null;
  const program = argv[0].split(/[\\/]/).pop().toLowerCase();
  const flag = argv.findIndex((a, i) => i > 0 && /^(?:-[a-z]*c[a-z]*|-command|\/c)$/i.test(a));
  if (SHELL_PROGRAMS.has(program) && flag > 0 && flag + 1 < argv.length) return argv.slice(flag + 1).join(' ');
  return argv.map(a => (/[\s;|&<>#'"]/.test(a) ? `'${a.replace(/'/g, "'\\''")}'` : a)).join(' ');
}

function codexSkillLoads(p) {
  const tool = String(p.name || (p.type === 'local_shell_call' ? 'local_shell' : '')).toLowerCase();
  const names = new Set();
  const add = (command, cwd) => {
    if (typeof command !== 'string') return;
    for (const name of skillLoadsInCommand(command, typeof cwd === 'string' ? cwd : '')) names.add(name);
  };
  if (p.type === 'local_shell_call') {
    const action = p.action || {};
    add(commandFromArgv(action.command) || action.command, action.working_directory || action.workdir);
  } else if (CODEX_SHELL_TOOLS.has(tool)) {
    const raw = p.type === 'custom_tool_call' ? p.input : p.arguments;
    const args = parseArgs(raw);
    if (args && !Array.isArray(args)) {
      const command = args.cmd !== undefined ? args.cmd : args.command;
      add(Array.isArray(command) ? commandFromArgv(command) : command, args.workdir || args.cwd || args.working_directory);
    } else if (Array.isArray(args)) add(commandFromArgv(args));
    else add(raw);
  } else if (CODEX_JS_EXEC_TOOLS.has(tool)) {
    for (const { command, cwd } of embeddedShellCommands(p.input !== undefined ? p.input : p.arguments)) add(command, cwd);
  } else if (CODEX_READ_TOOLS.has(tool)) {
    const args = parseArgs(p.type === 'custom_tool_call' ? p.input : p.arguments);
    if (args && !Array.isArray(args)) {
      const name = skillFromReadPath(args.file_path || args.filePath || args.path);
      if (name) names.add(name);
    }
  }
  return names;
}

function scanCodex(codexHome, ctx) {
  const iss = issues();
  const files = [path.join(codexHome, 'sessions'), path.join(codexHome, 'archived_sessions')]
    .flatMap(dir => walk(dir, n => n.startsWith('rollout-') && n.endsWith('.jsonl'), [], 0, 6, iss));
  for (const file of files) {
    readLines(file, row => {
      const p = row.payload || {};
      const date = ctx.day(row.timestamp);
      if (!ctx.inWindow(date)) return;
      if (row.type === 'event_msg' && p.type === 'mcp_tool_call_end' && p.invocation) {
        ctx.mcp(date, 'codex', p.invocation.server, p.invocation.tool);
      } else if (row.type === 'response_item' && (p.type === 'function_call' || p.type === 'custom_tool_call' || p.type === 'local_shell_call')) {
        for (const name of codexSkillLoads(p)) ctx.skill(date, 'codex', name, 'read');
      }
    }, iss);
  }
  return withIssues({ files: files.length }, iss);
}

// ---------- OpenCode ----------

function opencodeDataDir(home, env = process.env) {
  if (env.OPENCODE_DATA_DIR) return env.OPENCODE_DATA_DIR;
  const xdg = env.XDG_DATA_HOME && home === os.homedir() ? env.XDG_DATA_HOME : path.join(home, '.local', 'share');
  return path.join(xdg, 'opencode');
}

function opencodeConfigDir(home, env = process.env) {
  if (env.OPENCODE_CONFIG_DIR) return env.OPENCODE_CONFIG_DIR;
  const xdg = env.XDG_CONFIG_HOME && home === os.homedir() ? env.XDG_CONFIG_HOME : path.join(home, '.config');
  return path.join(xdg, 'opencode');
}

// JSONC: drop // and /* */ comments outside strings, then trailing commas.
function parseJsonc(text) {
  let out = '';
  for (let i = 0, inStr = false; i < text.length; i++) {
    const c = text[i];
    if (inStr) { out += c; if (c === '\\') out += text[++i] || ''; else if (c === '"') inStr = false; continue; }
    if (c === '"') { inStr = true; out += c; continue; }
    if (c === '/' && text[i + 1] === '/') { while (i < text.length && text[i] !== '\n') i++; out += '\n'; continue; }
    if (c === '/' && text[i + 1] === '*') { i = text.indexOf('*/', i + 2); if (i < 0) break; i++; continue; }
    out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
}

// OpenCode names an MCP tool <server>_<tool>, with the server name's other
// characters replaced by "_". Only servers declared in the config count.
function opencodeMcpServers(configDir, iss = null) {
  const servers = new Set();
  for (const name of ['opencode.json', 'opencode.jsonc', 'config.json']) {
    let text;
    try { text = fs.readFileSync(path.join(configDir, name), 'utf8'); } catch (err) {
      if (iss && !ABSENT.has(err && err.code)) iss.add(`unreadable config (${code(err)})`);
      continue;
    }
    let cfg;
    try { cfg = parseJsonc(text); } catch (_) { if (iss) iss.add('malformed config'); continue; }
    for (const key of Object.keys((cfg && cfg.mcp) || {})) servers.add(key.replace(/[^a-zA-Z0-9_-]/g, '_'));
  }
  return [...servers].sort((a, b) => b.length - a.length); // longest prefix wins
}

function opencodeTool(ctx, date, tool, input, servers = []) {
  const name = String(tool || '');
  if (!name) return;
  const lower = name.toLowerCase();
  if (lower === 'skill') { ctx.skill(date, 'opencode', input && (input.name || input.skill), 'tool'); return; }
  if (lower === 'read') {
    const skill = skillFromReadPath(input && (input.filePath || input.file_path || input.path));
    if (skill) ctx.skill(date, 'opencode', skill, 'read');
    return;
  }
  if (name.startsWith('mcp__')) {
    const [, server, ...rest] = name.split('__');
    ctx.mcp(date, 'opencode', server, rest.join('__'));
    return;
  }
  if (OPENCODE_BUILTINS.has(lower)) return;
  const server = servers.find(sv => name.startsWith(`${sv}_`) && name.length > sv.length + 1);
  if (server) ctx.mcp(date, 'opencode', server, name.slice(server.length + 1));
  else if (ctx.other) ctx.other(date, 'opencode', name);
}

function partTime(part, fallback) {
  const t = part && part.state && part.state.time;
  return (t && (t.start || t.end)) || (part && part.time && (part.time.start || part.time.created)) || fallback;
}

function opencodePartKeys(part, rowId, callId) {
  const ids = [rowId, part && part.id].filter(Boolean).map(id => `part:${id}`);
  const calls = [callId, part && (part.call_id || part.callID)].filter(Boolean).map(id => `call:${id}`);
  return [...new Set([...ids, ...calls])];
}

function markOpencodePart(seenParts, keys) {
  const seen = keys.some(key => seenParts.has(key));
  for (const key of keys) seenParts.add(key);
  return seen;
}

function scanOpencodeFiles(dataDir, ctx, seenParts, servers, iss) {
  const msgTime = new Map();
  for (const file of walk(path.join(dataDir, 'storage', 'message'), n => n.endsWith('.json'), [], 0, 6, iss)) {
    const m = readJson(file, iss);
    if (m && m.id && m.time) msgTime.set(m.id, m.time.created || m.time.completed);
  }
  const parts = walk(path.join(dataDir, 'storage', 'part'), n => n.endsWith('.json'), [], 0, 6, iss);
  for (const file of parts) {
    const part = readJson(file, iss);
    if (!part || part.type !== 'tool') continue;
    const keys = opencodePartKeys(part, path.basename(file, '.json'));
    const date = ctx.day(partTime(part, msgTime.get(part.messageID || path.basename(path.dirname(file)))));
    if (!ctx.inWindow(date)) continue;
    if (markOpencodePart(seenParts, keys)) continue;
    opencodeTool(ctx, date, part.tool, part.state && part.state.input, servers);
  }
  return parts.length;
}

function loadSqlite() {
  const original = process.emitWarning;
  process.emitWarning = (warning, ...rest) => {
    const type = typeof rest[0] === 'string' ? rest[0] : rest[0] && rest[0].type;
    if (type === 'ExperimentalWarning' || /SQLite/i.test(String(warning))) return;
    original.call(process, warning, ...rest);
  };
  try { return require('node:sqlite').DatabaseSync; } catch (_) { return null; } finally { process.emitWarning = original; }
}

function tableNames(db) {
  return new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(r => r.name));
}

const blobText = v => (typeof v === 'string' ? v : Buffer.from(v || []).toString('utf8'));

function scanOpencodeDb(file, ctx, seenParts, servers, iss = null) {
  const DatabaseSync = loadSqlite();
  if (!DatabaseSync) return { error: 'node:sqlite unavailable (Node >= 22.13 needed)' };
  let db;
  try { db = new DatabaseSync(file, { readOnly: true }); } catch (err) {
    return { error: /not a database|malformed|corrupt/i.test(String(err && err.message)) ? 'corrupt database' : 'cannot open database' };
  }
  let rows = 0;
  try {
    const tables = tableNames(db);
    if (!(tables.has('part') && tables.has('message')) && !tables.has('session_message') && !tables.has('session_part')) return { rows, error: 'unsupported database layout' };
    // Rows are streamed, and bounded below by message time: a part never starts before its message.
    // time_created is epoch milliseconds; the seconds form is accepted too.
    const since = Number.isFinite(ctx.sinceMs) ? ctx.sinceMs : 0;
    const bound = '(t >= ? OR (t < 1000000000000 AND t >= ?))';
    if (tables.has('part') && tables.has('message')) {
      const sql = `SELECT id, data, t FROM (SELECT p.id AS id, p.data AS data, m.time_created AS t FROM part p JOIN message m ON m.id = p.message_id) WHERE ${bound}`;
      for (const r of db.prepare(sql).iterate(since, Math.floor(since / 1000))) {
        rows++;
        let part;
        try { part = JSON.parse(blobText(r.data)); } catch (_) { if (iss) iss.add('malformed database row'); continue; }
        if (iss) iss.read++;
        if (!part || part.type !== 'tool') continue;
        // A store migrated from JSON to SQLite can keep both copies: count each part once.
        const date = ctx.day(partTime(part, Number(r.t)));
        if (!ctx.inWindow(date) || markOpencodePart(seenParts, opencodePartKeys(part, r.id))) continue;
        opencodeTool(ctx, date, part.tool, part.state && part.state.input, servers);
      }
    }
    if (tables.has('session_part')) {
      const sql = `SELECT message_id, session_id, ordinal, type, call_id, time_created, time_updated, data FROM session_part WHERE type = 'tool' AND (time_created >= ? OR (time_created < 1000000000000 AND time_created >= ?))`;
      for (const r of db.prepare(sql).iterate(since, Math.floor(since / 1000))) {
        rows++;
        let part;
        try { part = JSON.parse(blobText(r.data)); } catch (_) { if (iss) iss.add('malformed database row'); continue; }
        if (iss) iss.read++;
        if (!part || part.type !== 'tool') continue;
        const date = ctx.day(Number(r.time_created));
        if (!ctx.inWindow(date) || markOpencodePart(seenParts, opencodePartKeys(part, null, r.call_id))) continue;
        opencodeTool(ctx, date, part.name || part.tool, part.state && part.state.input, servers);
      }
    }
    if (tables.has('session_message')) {
      const sql = `SELECT data, t FROM (SELECT data, time_created AS t FROM session_message WHERE type = 'assistant') WHERE ${bound}`;
      for (const r of db.prepare(sql).iterate(since, Math.floor(since / 1000))) {
        rows++;
        let payload;
        try { payload = JSON.parse(blobText(r.data)); } catch (_) { if (iss) iss.add('malformed database row'); continue; }
        if (iss) iss.read++;
        const date = ctx.day(Number(r.t));
        if (!ctx.inWindow(date) || !Array.isArray(payload && payload.content)) continue;
        for (const c of payload.content) {
          if (c && c.type === 'tool') {
            if (markOpencodePart(seenParts, opencodePartKeys(c))) continue;
            opencodeTool(ctx, date, c.name || c.tool, c.state && c.state.input, servers);
          }
        }
      }
    }
    return { rows };
  } catch (err) {
    return { rows, error: /not a database|malformed|corrupt/i.test(String(err && err.message)) ? 'corrupt database' : 'unexpected schema' };
  } finally {
    db.close();
  }
}

function scanOpencode(dataDir, ctx, configDir) {
  const iss = issues();
  const servers = configDir ? opencodeMcpServers(configDir, iss) : [];
  const result = { files: 0, databases: 0, mcpServersConfigured: servers.length };
  const seenParts = new Set();
  result.files = scanOpencodeFiles(dataDir, ctx, seenParts, servers, iss);
  let dbs = [];
  try { dbs = fs.readdirSync(dataDir).filter(n => /^opencode.*\.db$/.test(n)); } catch (err) {
    if (!ABSENT.has(err && err.code)) iss.add(`unreadable directory (${code(err)})`);
  }
  for (const name of dbs) {
    const r = scanOpencodeDb(path.join(dataDir, name), ctx, seenParts, servers, iss);
    result.databases++;
    if (r.error) iss.add(r.error);
  }
  return withIssues(result, iss);
}

// ---------- Antigravity (experimental) ----------

function rowTime(row) {
  for (const key of ['timestamp', 'createdAt', 'created_at', 'time', 'ts']) {
    const v = row && row[key];
    if (typeof v === 'string' || typeof v === 'number') return v;
  }
  return null;
}

// Rows that carry what a person or the model wrote, not a tool call.
const AGY_TEXT_ROW = /USER|INPUT|PROMPT|RESPONSE|MESSAGE|THOUGHT|PLANNER|NOTIFY|TEXT/i;
// Keys whose string values are file paths a tool acted on.
const AGY_PATH_KEY = /^(path|paths|file|files|filePath|file_path|filepath|absolutePath|AbsolutePath|absolute_path|targetFile|TargetFile|target_file|uri|Uri)$/;

function pathValues(value, key, out, depth = 0) {
  if (depth > 8 || value === null || value === undefined) return out;
  if (typeof value === 'string') { if (key && AGY_PATH_KEY.test(key)) out.push(value); return out; }
  if (Array.isArray(value)) { for (const v of value) pathValues(v, key, out, depth + 1); return out; }
  if (typeof value === 'object') for (const [k, v] of Object.entries(value)) pathValues(v, k, out, depth + 1);
  return out;
}

// Experimental until checked on real transcripts: counts a SKILL.md only in a
// path field of a row that is not user or model text, and only when the row is
// dated. Undated rows are counted in the result, never placed on a file date.
function scanAntigravity(home, ctx) {
  const iss = issues();
  const files = AGY_APPS.flatMap(app => walk(path.join(home, '.gemini', app, 'brain'),
    (n, full) => n === 'transcript.jsonl' && /[\\/]\.system_generated[\\/]logs[\\/]/.test(full), [], 0, 5, iss));
  let undated = 0;
  for (const file of files) {
    readLines(file, row => {
      if (!row || typeof row !== 'object' || AGY_TEXT_ROW.test(String(row.type || row.kind || row.step_type || ''))) return;
      const names = new Set(pathValues(row, null, []).map(skillFromReadPath).filter(Boolean));
      if (!names.size) return;
      const date = ctx.day(rowTime(row));
      if (!date) { undated++; return; }
      if (!ctx.inWindow(date)) return;
      for (const name of names) ctx.skill(date, 'antigravity', name, 'experimental');
    }, iss);
  }
  // MCP calls are not read from Antigravity yet: unsupported, which is not zero.
  return withIssues({ files: files.length, experimental: true, undated, unsupported: ['mcp'] }, iss);
}

module.exports = {
  scanClaude, scanCodex, scanOpencode, scanAntigravity, opencodeDataDir, opencodeConfigDir, opencodeMcpServers, parseJsonc,
  skillsInText, skillFromReadPath, skillLoadsInCommand, embeddedShellCommands, decodedStrings, loadSqlite, tableNames, blobText, walk, readLines, readJson, issues, AGY_APPS,
};

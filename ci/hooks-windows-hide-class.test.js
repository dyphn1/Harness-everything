'use strict';
// On Windows a program that starts from a process without a console opens a window of its own, so every
// child of a hook, of the lessons runtime and of the predictor asks for none (#838).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');
const core = 'skills/workflow/harness-everything/scripts';
const files = ['hooks/scripts', 'v2/lib', 'v2/hooks', `${core}/predictor`, `${core}/lib`]
  .flatMap(dir => fs.readdirSync(path.join(root, dir), { recursive: true }).map(name => path.join(dir, String(name))))
  .concat(['scripts/lib/workspace.js', 'opencode-plugin/index.mjs', `${core}/prompt-route.js`, `${core}/project-verify.js`, `${core}/session-bootstrap.js`, `${core}/install-repair.js`])
  .filter(file => /\.m?js$/.test(file));

// The text of each call, up to its closing bracket.
function calls(source) {
  const found = [];
  for (const match of source.matchAll(/(?<![.\w])(?:child_process\.)?(?:spawn|spawnSync|execFile|execFileSync|exec|execSync|fork)\((?!\?)/g)) {
    if (/(?:function\s+|-)$/.test(source.slice(0, match.index))) continue; // a definition, or `find -exec` in a rule
    if (match[0] === 'exec(' && /function exec\(/.test(source)) continue; // a helper of that name, whose own child is checked
    let depth = 0, quote = null, at = match.index + match[0].length - 1;
    for (; at < source.length; at++) {
      const ch = source[at];
      if (quote) { if (ch === '\\') at++; else if (ch === quote) quote = null; } else if ('\'"`'.includes(ch)) quote = ch;
      else if (ch === '(') depth++; else if (ch === ')' && --depth === 0) break;
    }
    found.push({ line: source.slice(0, match.index).split('\n').length, text: source.slice(match.index, at + 1) });
  }
  return found;
}

test('no child of a hook opens a console window on Windows', () => {
  let seen = 0;
  const missing = [];
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    if (!/child_process/.test(source)) continue;
    for (const { line, text } of calls(source)) {
      seen++;
      // A caller may hand its options on as a whole; that caller is checked in its own file.
      if (!/windowsHide:\s*true/.test(text) && !/[,{]\s*(?:\.\.\.)?options\b/.test(text)) missing.push(`${file.replace(/\\/g, '/')}:${line}`);
    }
  }
  assert.ok(seen > 40, `only ${seen} calls found`);
  assert.deepEqual(missing, []);
});

module.exports = { calls };

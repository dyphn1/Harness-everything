#!/usr/bin/env node
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { scanClaude, scanCodex } = require('../telemetry/usage/scanners');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-skill-k1-'));
const home = path.join(root, 'home');
const counts = [];
const ctx = {
  day: value => String(value || '').slice(0, 10),
  inWindow: () => true,
  skill: (date, provider, name, via) => counts.push({ date, provider, name, via }),
  mcp: () => {},
};
const check = (condition, label, detail = '') => {
  if (!condition) { console.error(`FAIL ${label}${detail ? `: ${detail}` : ''}`); process.exitCode = 1; }
  else console.log(`PASS ${label}`);
};
const jsonl = (file, rows) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
};
const claudeRow = (id, name, input) => ({ type: 'tool_use', id, name, input });

function claude() {
  const calls = [
    claudeRow('c1', 'Bash', { command: 'cat /repo/skills/a/SKILL.md' }),
    claudeRow('c2', 'Bash', { command: "sed -n '1,80p' skills/a/b/SKILL.md" }),
    claudeRow('c3', 'Bash', { command: 'rg -n foo skills/*/SKILL.md' }),
    claudeRow('c4', 'Bash', { command: 'git diff -- skills/a/SKILL.md' }),
    claudeRow('c5', 'Write', { file_path: 'skills/write/SKILL.md', content: 'new' }),
    claudeRow('c6', 'Edit', { file_path: 'skills/edit/SKILL.md', old_string: 'a', new_string: 'b' }),
    claudeRow('c7', 'Read', { file_path: '/repo/skills/readme-skill/SKILL.md' }),
    claudeRow('c8', 'Skill', { skill: 'tool-skill' }),
    claudeRow('c9', 'Bash', { command: 'cat skills/duplicate/SKILL.md' }),
    claudeRow('c10', 'Bash', { command: 'head skills/head-skill/SKILL.md' }),
    claudeRow('c11', 'Bash', { command: 'tail skills/tail-skill/SKILL.md' }),
    claudeRow('c12', 'Bash', { command: 'less skills/less-skill/SKILL.md' }),
    claudeRow('c13', 'Bash', { command: 'bat skills/bat-skill/SKILL.md' }),
    claudeRow('c14', 'Bash', { command: 'nl skills/nl-skill/SKILL.md' }),
    claudeRow('c15', 'Bash', { command: "awk '{print $0}' skills/awk-skill/SKILL.md" }),
    claudeRow('c16', 'Bash', { command: 'ls skills/listing/SKILL.md' }),
    claudeRow('c17', 'Bash', { command: 'cat > skills/redirect/SKILL.md' }),
    claudeRow('c18', 'Bash', { command: 'rg foo README.md\ncat skills/after-newline/SKILL.md' }),
    claudeRow('c19', 'Bash', { command: 'cat file.txt # skills/comment/SKILL.md' }),
    claudeRow('c20', 'Bash', { command: 'cd skills/cd-relative; cat SKILL.md' }),
    claudeRow('c21', 'Bash', { command: 'cd skills/cd-a && cat ../cd-up/SKILL.md' }),
    claudeRow('c22', 'Bash', { command: 'cd "$DIR"; cat SKILL.md' }),
    claudeRow('c23', 'Bash', { command: 'cat > notes.md <<EOF\ncat skills/heredoc-body/SKILL.md\nEOF\ncat skills/after-heredoc/SKILL.md' }),
    claudeRow('c24', 'Bash', { command: 'echo "cat skills/echoed/SKILL.md"' }),
    claudeRow('c25', 'Bash', { command: 'echo ";" cat skills/quoted-semicolon/SKILL.md' }),
    claudeRow('c26', 'Bash', { command: "printf '%s' '|' cat skills/quoted-pipe/SKILL.md" }),
    claudeRow('c27', 'Bash', { command: 'cat < skills/stdin-claude/SKILL.md' }),
    claudeRow('c28', 'Bash', { command: 'cat notes.md >> skills/appended/SKILL.md 2> skills/stderr/SKILL.md' }),
  ];
  const rows = calls.map((call, i) => ({ type: 'assistant', timestamp: '2026-12-15T00:00:00Z', uuid: `claude-${i}`, message: { content: [call] } }));
  rows.push({ ...rows[8], uuid: 'claude-duplicate-row' });
  jsonl(path.join(home, '.claude/projects/project/session.jsonl'), rows);
  scanClaude(home, ctx);
}

function codex() {
  const rows = [
    { type: 'function_call', arguments: JSON.stringify({ command: 'cat /repo/skills/codex-abs/SKILL.md' }) },
    { type: 'custom_tool_call', input: "sed -n '1,80p' skills/group/codex-rel/SKILL.md" },
    { type: 'function_call', arguments: 'apply_patch <<PATCH\n*** Update File: skills/edit/SKILL.md\n+body\nPATCH' },
    { type: 'function_call', arguments: 'cat skills/codex-a/SKILL.md; cat skills/codex-b/SKILL.md' },
    { type: 'function_call', arguments: 'Get-Content C:\\x\\skills\\win-skill\\SKILL.md' },
    { type: 'function_call', arguments: 'Get-Content "C:\\x\\skills\\quoted-win\\SKILL.md"' },
    { type: 'function_call', arguments: 'type C:\\x\\skills\\type-skill\\SKILL.md' },
    { type: 'function_call', arguments: 'cat docs/SKILL.md' },
    { type: 'function_call', arguments: JSON.stringify({ cmd: 'cat $HOME/.codex/skills/json-cmd/SKILL.md; cat $HOME/.codex/skills/unquoted-home/SKILL.md' }) },
    { type: 'custom_tool_call', name: 'exec', input: 'const r=await tools.exec_command({cmd:"cat ~/Desktop/a.md; cat ~/.codex/plugins/cache/h/h/1.3.2/skills/environment-detection/SKILL.md; uname -sm; command -v git gh node python3"})' },
    { type: 'custom_tool_call', name: 'exec', input: 'text((await tools.exec_command({cmd:"cat \\"$HOME/.codex/harness-everything/compat-hooks/runtime/1.3.2-x/skills/tdd/SKILL.md\\"; tail -30 a.js; rg -n \'f\' b.js",max_output_tokens:2000})).output)' },
    { type: 'custom_tool_call', name: 'exec', input: 'text((await tools.exec_command({cmd:"rt=\\"$HOME/.codex/harness-everything/compat-hooks/runtime/1.3.2-x\\"; cat \\"$rt/skills/verification-loop/SKILL.md\\"; git -C w status --porcelain",max_output_tokens:2000})).output)' },
    { type: 'custom_tool_call', name: 'exec', input: 'const r=await tools.exec_command({cmd:"cat ~/.codex/plugins/cache/ponytail/ponytail/5.3.3/skills/ponytail/SKILL.md; rg -n \'since|until\' x.js; node \\"$HOME/.codex/h…"})' },
    { type: 'custom_tool_call', name: 'exec', input: 'const r=await tools.exec_command({cmd:"cat skills/js-newline/SKILL.md\\ncat C:\\\\repo\\\\skills\\\\js-backslash\\\\SKILL.md"})' },
    { type: 'custom_tool_call', name: 'exec', input: 'const note="cat skills/not-a-command/SKILL.md"; const r=await tools.exec_command({cmd:"pwd"})' },
    // A cmd property counts only inside an exec_command({...}) call: not in an
    // object built elsewhere, not in a comment, not in a plain string.
    { type: 'custom_tool_call', name: 'exec', input: 'const example = {cmd:"cat skills/not-executed/SKILL.md"}; text(example);' },
    { type: 'custom_tool_call', name: 'exec', input: '// tools.exec_command({cmd:"cat skills/commented/SKILL.md"})\ntext(await tools.exec_command({cmd:"pwd"}))' },
    { type: 'custom_tool_call', name: 'exec', input: '/* exec_command({cmd:"cat skills/block-comment/SKILL.md"}) */ const s = "exec_command({cmd:\\"cat skills/in-string/SKILL.md\\"})"; text(s)' },
    { type: 'custom_tool_call', name: 'exec', input: 'text(await tools.exec_command({cmd:`cat skills/${name}/SKILL.md`}))' },
    { type: 'custom_tool_call', name: 'exec', input: 'text(await tools.exec_command({cmd:"cat skills/real/SKILL.md"}))' },
    { type: 'custom_tool_call', name: 'exec', input: 'text(await tools.exec_command({cmd:"cat SKILL.md",workdir:"/repo/skills/nested-cwd"}))' },
    { type: 'custom_tool_call', name: 'exec', input: 'text(await tools.exec_command({cmd:"echo \\";\\" cat skills/exec-quoted-semicolon/SKILL.md"}))' },
    // Quoted operators are words; input redirection reads, output does not.
    { type: 'function_call', name: 'exec_command', arguments: JSON.stringify({ cmd: 'echo ";" cat skills/fiction-separator/SKILL.md' }) },
    { type: 'function_call', name: 'exec_command', arguments: JSON.stringify({ cmd: 'cat < skills/stdin/SKILL.md' }) },
    { type: 'function_call', name: 'exec_command', arguments: JSON.stringify({ cmd: 'echo hi > skills/written/SKILL.md' }) },
    // Non-execution tools: their text mentions a read, but nothing was read.
    { type: 'function_call', name: 'mcp__github__create_issue', arguments: JSON.stringify({ body: 'cat skills/fiction/SKILL.md' }) },
    { type: 'custom_tool_call', name: 'apply_patch', input: '*** Begin Patch\n*** Add File: docs/howto.md\n+cat skills/patch-body/SKILL.md\n*** End Patch' },
    { type: 'function_call', name: 'write_file', arguments: JSON.stringify({ path: 'docs/x.md', content: 'cat skills/write-body/SKILL.md' }) },
    { type: 'function_call', name: 'update_plan', arguments: JSON.stringify({ plan: [{ step: 'cat skills/plan-step/SKILL.md' }] }) },
    // Execution tools: only the command field counts, with workdir and argv shapes.
    { type: 'function_call', name: 'shell', arguments: JSON.stringify({ command: ['bash', '-lc', 'cat skills/argv-script/SKILL.md'], workdir: '/repo' }) },
    { type: 'function_call', name: 'shell', arguments: JSON.stringify({ command: ['cat', '/repo/skills/argv-words/SKILL.md'] }) },
    { type: 'function_call', name: 'exec_command', arguments: JSON.stringify({ cmd: 'cat SKILL.md', workdir: '/repo/skills/workdir-skill' }) },
    { type: 'function_call', name: 'exec_command', arguments: JSON.stringify({ cmd: 'pwd', justification: 'cat skills/justification/SKILL.md' }) },
    { type: 'function_call', name: 'exec_command', arguments: JSON.stringify({ cmd: 'cd C:\\repo\\skills\\win-cd; Get-Content SKILL.md' }) },
    { type: 'local_shell_call', action: { type: 'exec', command: ['sh', '-c', 'head skills/local-shell/SKILL.md'] } },
    { type: 'function_call', name: 'read_file', arguments: JSON.stringify({ path: '/repo/skills/read-tool/SKILL.md', note: 'cat skills/read-note/SKILL.md' }) },
  ].map((payload, i) => ({ type: 'response_item', timestamp: '2026-12-15T00:00:00Z', payload: { ...payload, name: payload.name || 'shell' } }));
  rows.push({ type: 'event_msg', timestamp: '2026-12-15T00:00:00Z', payload: { type: 'item_completed', item: rows[0].payload } });
  jsonl(path.join(home, '.codex/sessions/2026/12/15/rollout-fixture.jsonl'), rows);
  scanCodex(path.join(home, '.codex'), ctx);
}

// A transcript row that the JS lexer can't read must not stall the scan:
// collection runs scanners one after another in the same process, so a loop
// would block every later row and host. The scan runs in a child process with
// an outside time limit.
function lexerTerminates() {
  const boundHome = path.join(root, 'bound-home');
  const exec = input => ({ type: 'response_item', timestamp: '2026-12-15T00:00:00Z', payload: { type: 'custom_tool_call', name: 'exec', input } });
  jsonl(path.join(boundHome, '.codex/sessions/2026/12/15/rollout-bound.jsonl'), [
    // Valid JS: the regex holds an unmatched ")" that once looped forever.
    exec('text(await tools.exec_command({cmd:"pwd",justification:/\\)/.source}))'),
    // Broken source: an unmatched closer inside the object, then the end.
    exec('text(await tools.exec_command({cmd:"cat skills/broken/SKILL.md", x: a)}'),
    exec('text(await tools.exec_command({cmd:"pwd", x: ]'),
    exec('text(await tools.exec_command({'),
    // A regex with a quote must not open a string that hides real code.
    exec('const q = /\'/; const s = \'; tools.exec_command({cmd:"cat skills/hidden/SKILL.md"})\'; text(s)'),
    // A later legitimate read still counts.
    exec('text(await tools.exec_command({cmd:"cat skills/after-bad-row/SKILL.md",note:/[)\\]]/g}))'),
  ]);
  jsonl(path.join(boundHome, '.claude/projects/project/session.jsonl'), [
    { type: 'assistant', timestamp: '2026-12-15T00:00:00Z', uuid: 'bound-1', message: { content: [claudeRow('b1', 'Bash', { command: 'cat skills/other-host/SKILL.md' })] } },
  ]);
  const script = `
    const { scanClaude, scanCodex } = require(${JSON.stringify(require.resolve('../telemetry/usage/scanners'))});
    const home = ${JSON.stringify(boundHome)};
    const out = [];
    const ctx = { day: v => String(v || '').slice(0, 10), inWindow: () => true, mcp: () => {},
      skill: (d, provider, name) => out.push(provider + ':' + name) };
    scanCodex(require('path').join(home, '.codex'), ctx);
    scanClaude(home, ctx);
    process.stdout.write(JSON.stringify(out.sort()));
  `;
  const run = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8', timeout: 15000 });
  check(run.status === 0 && !run.error, 'scan of unreadable exec snippets ends within the time limit', JSON.stringify({ status: run.status, signal: run.signal, error: run.error && run.error.code, stderr: run.stderr }));
  const got = run.status === 0 ? run.stdout : '';
  check(got === JSON.stringify(['claude:other-host', 'codex:after-bad-row']), 'unreadable snippets add nothing, and later rows and hosts still count', got);
}

try {
  lexerTerminates();
  claude();
  codex();
  const actual = counts.map(({ provider, name }) => `${provider}:${name}`).sort();
  const expected = [
    'claude:a', 'claude:b', 'claude:readme-skill', 'claude:tool-skill', 'claude:duplicate',
    'claude:head-skill', 'claude:tail-skill', 'claude:less-skill', 'claude:bat-skill', 'claude:nl-skill', 'claude:awk-skill',
    'codex:codex-abs', 'codex:codex-rel', 'codex:codex-a', 'codex:codex-b', 'codex:win-skill', 'codex:quoted-win', 'codex:type-skill',
    'codex:environment-detection', 'codex:tdd', 'codex:verification-loop', 'codex:ponytail',
    'codex:json-cmd', 'codex:unquoted-home',
    'codex:js-newline', 'codex:js-backslash',
    'claude:after-newline', 'claude:cd-relative', 'claude:cd-up', 'claude:after-heredoc',
    'codex:argv-script', 'codex:argv-words', 'codex:workdir-skill', 'codex:win-cd', 'codex:local-shell', 'codex:read-tool',
    'claude:stdin-claude', 'codex:real', 'codex:nested-cwd', 'codex:stdin',
  ].sort();
  check(JSON.stringify(actual) === JSON.stringify(expected), 'only reader calls count skills, with all supported host shapes and duplicate handling', JSON.stringify({ actual, expected }));
  check(counts.filter(row => row.provider === 'codex' && row.name === 'codex-rel').length === 1, 'relative custom tool call counts once despite item_completed copy', JSON.stringify(counts));
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}


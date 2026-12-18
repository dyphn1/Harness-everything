#!/usr/bin/env node
// Builds synthetic Claude Code transcripts (no real session content) for the shadow replay tests.
const fs = require('fs');
const CWD = '/work/demo';
function session(id, turns) {
  const lines = [];
  let n = 0;
  const base = () => ({ sessionId: id, cwd: CWD, uuid: `${id}-${n++}`, timestamp: '2026-12-18T00:00:00.000Z', isSidechain: false });
  for (const turn of turns) {
    lines.push({ ...base(), type: 'user', message: { role: 'user', content: turn.prompt } });
    for (const tool of turn.tools) {
      const id2 = `toolu_${n}`;
      lines.push({ ...base(), type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: id2, name: tool.name, input: tool.input }] } });
      const failed = Boolean(tool.fail);
      const result = tool.name === 'Bash' ? { stdout: failed ? '' : 'ok', stderr: failed ? 'test failed' : '', interrupted: false, isImage: false } : { filePath: tool.input.file_path };
      lines.push({ ...base(), type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id2, content: failed ? 'Error: Exit code 1' : 'ok', is_error: failed }] }, toolUseResult: result });
    }
    lines.push({ ...base(), type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'done' }] } });
  }
  return lines.map(line => JSON.stringify(line)).join('\n') + '\n';
}
const edit = file => ({ name: 'Edit', input: { file_path: `${CWD}/${file}`, old_string: 'a', new_string: 'b' } });
const test = (fail) => ({ name: 'Bash', input: { command: 'npm test' }, fail });
const read = file => ({ name: 'Read', input: { file_path: `${CWD}/${file}` } });
const commit = { name: 'Bash', input: { command: 'git commit -am "change"' } };
const out = {
  'proven.jsonl': session('shadow-proven', [{ prompt: 'Fix the bug in src/parse.js where empty input crashes, and add a test', tools: [read('src/parse.js'), edit('src/parse.js'), test(false), commit] }]),
  'unproven.jsonl': session('shadow-unproven', [{ prompt: 'Fix the bug in src/parse.js where empty input crashes, and add a test', tools: [read('src/parse.js'), edit('src/parse.js')] }]),
  'failed-then-fixed.jsonl': session('shadow-failed-then-fixed', [{ prompt: 'Fix the failing tests in src/a.js and make the test suite pass', tools: [edit('src/a.js'), test(true), edit('src/a.js'), test(false)] }]),
  'stale-check.jsonl': session('shadow-stale-check', [{ prompt: 'Refactor src/a.js to remove the duplicated parsing code, keep behaviour and tests', tools: [edit('src/a.js'), test(false), edit('src/a.js')] }]),
  'second-turn.jsonl': session('shadow-second-turn', [
    { prompt: 'Add a --dry-run flag to the CLI in src/flag.js and cover it with a test', tools: [edit('src/flag.js'), test(false)] },
    { prompt: 'Also rename the flag to --preview and update the implementation', tools: [edit('src/flag.js')] },
  ]),
  'question.jsonl': session('shadow-question', [{ prompt: 'where is the parser?', tools: [read('src/parse.js')] }]),
};
for (const [name, text] of Object.entries(out)) fs.writeFileSync(require('path').join(__dirname, name), text);

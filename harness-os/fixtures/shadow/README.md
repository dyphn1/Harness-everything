# Shadow replay fixtures

Synthetic Claude Code transcripts (no real session content) for `lab/shadow` tests and
`hos shadow replay`. Each file is one session; the file name says what its last Stop should be:

| File | Last Stop |
| --- | --- |
| proven.jsonl | edit, passing test, commit |
| unproven.jsonl | edit, no test |
| failed-then-fixed.jsonl | edit, failing test, edit, passing test |
| stale-check.jsonl | edit, passing test, edit again |
| second-turn.jsonl | turn 1 proven, turn 2 edits without a test |
| question.jsonl | no edit |

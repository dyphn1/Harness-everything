# Claude Code: board card and stored lessons in a live session

One `claude -p` run on 2026-12-24 with the released plugin, to see whether the hooks of [#732](https://github.com/dyphn1/Harness-everything/issues/732) reach a real session.

| Item | Value |
| --- | --- |
| Host | Claude Code 2.1.358, macOS, model `haiku` |
| Harness | Plugin 1.23.0 from the marketplace; no other Harness hooks were registered |
| Repository | A throwaway repository with one commit |
| Board | One card named `live`, selected with `HARNESS_BOARD` and `HARNESS_ITEM` |
| Lessons | The machine store of the author, 29 active lessons |
| Prompt | Run `git stash list`, then quote what the hooks added |

## What the session shows

| Moment | Received |
| --- | --- |
| Session start | The environment summary, a lesson addressed to the start, and the card with its accept command |
| Prompt | The lesson about `git stash` |
| Before the command | The same lesson once more |

[trace.json](trace.json) holds these additions and the tool call, in order, taken from the session transcript. Session ids, paths and all other content are left out.

## What it does not show

- One run on one version and one system. Codex, Windows and Linux are not covered.
- Whether the lesson changed what the model did. The command was harmless and was requested in the prompt.

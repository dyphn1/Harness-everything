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

## A card closed by the session's own run

A second trace on the same day, with the plugin loaded from the working tree of the change (`--plugin-dir`, after 1.25.0) and an empty repository with two cards. Card `two` waits for card `one`; the `accept` command of `one` is `node pass.js`. Model: Haiku. Personal settings and plugins were off.

| Moment | What was seen |
| --- | --- |
| Session start | The model reported the line `Next: Card one. Work on "Card one".` |
| It ran `node pass.js .`, with an extra argument | Nothing recorded, the card stayed open |
| A new session ran `node pass.js` | The model quoted `Next: Card two. Work on "Card two".` The board showed `one` as done and `two` as open |

The record holds the id of the session, the command and exit code 0. The number of Git objects in the repository did not change.

This is one passing run on one host. Codex, Windows and a failing run were not tried live.

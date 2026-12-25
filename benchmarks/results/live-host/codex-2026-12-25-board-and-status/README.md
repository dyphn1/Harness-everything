# Codex: Status block, board card and stored lessons in live sessions

Two `codex exec` runs on 2026-12-25, after the owner trusted the user-level Harness hooks through the normal review.

| Item | Value |
| --- | --- |
| Host | Codex CLI 0.180.0, macOS, model `gpt-6.2-sol`, effort medium |
| Harness | 1.25.2, user-level compatibility hooks |
| Repository | A throwaway repository with one failing test and two cards |
| Store | A separate `HARNESS_HOME` with a copy of the author's lessons |

## Status block (#672)

One session with three turns. The block was counted in the messages of the model.

| Turn | Messages | With the block | Where |
| --- | --- | --- | --- |
| A bounded fix | 3 | 3 | Start, before the edit, completion |
| `thanks` | 1 | 0 | |
| `continue`, which led to the second card | 4 | 3 | Card one recorded, card two started, completion |

A second session with one small fix had two messages and no block. So the block now marks phases, and short replies have none.

## Card and lessons

| Moment | Seen in the session transcript |
| --- | --- |
| Session start, no card selected | The environment summary with the number of lessons. No card, as designed |
| Session start with `HARNESS_ITEM` | The card with its accept command |
| Prompt that names `git stash` | The lesson about `git stash` |
| Before the command | The same lesson once more |
| The session ran the accept command, exit 0 | **Nothing recorded, the card stayed open** |
| `verify --item one` in the next turn | The card closed and the `Next:` line named card two |

Each Harness text arrived once per event, so the hooks did not run twice.

Codex gives the hook the output of a command and no exit code ([capture](../codex-2026-11-26-488-post-tool-use/README.md)), so the hook cannot know that the run passed. The card told the model to run the command itself, which could never close it on Codex. Since this check, the card names the `verify --item` command there.

## What it does not show

- One version on one system. Windows, Linux and the native plugin hooks are not covered.
- The changed card text. It is mechanism-tested and needs a new release and a new review of the hooks to be seen live.
- Whether a lesson changed what the model did.

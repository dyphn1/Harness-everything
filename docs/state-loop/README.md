# State Loop

A long task loses its thread when the context is compressed or a session ends. This topic covers how an agent keeps its place: the visible **Harness Status** block, the saved session state, and the hand-off to the next session.

By reading recent context again, the model sees where it is and what comes next. A hand-kept TODO list has to be updated and goes stale; a Status block is written once and stays true for its moment. This is the author's observation, not a paired experiment.

## How it works today

```mermaid
flowchart LR
  P["Phase ends"] --> S["Status block:<br/>Current, Evidence, Next"]
  S --> W["Next phase:<br/>tool calls and edits"] --> P
  W -. "tool results" .-> F["Saved session state"]
  F -. "session-start hook that recovers hand-offs,<br/>and a readable failed checkpoint" .-> H["Hand-off shown to the agent"]
```

| Part | Where |
| --- | --- |
| Status contract: `Current`, `Read / Evidence`, `Next`, and `Risk / Blocked` when needed | [workflow-runtime.md](../routing-workflow/workflow-runtime.md) |
| Saved session state and recovery | `hooks/scripts/session-state-save.js`, `session-bootstrap.js`; explained in [reflection.md](../error-learning/reflection.md#runtime-transaction-state--session-handoff) |
| Reminder when uncommitted changes grow large | `hooks/scripts/change-size-remind.js` |

A skills-only installation has no session-start hook, so it shows no hand-off. Antigravity has the hook, but it does not read the checkpoint.

**Status is not the turn label.** Status is for the reader. The hidden label at the end of a message is a machine-readable record for training; see [routing.md](../routing-workflow/routing.md#turn-label-line).

## The work board

The board follows an old idea from AI, the [blackboard](../overview/sources.md#shared-work): workers share one place to read from and write to. It keeps the tasks of one repository outside the repository, in `~/.harness/boards/`. Each card names one task, the files it may change and how it is proven done. `harness board` manages the cards.

On Claude Code and Codex, a new session shows the card that belongs to the current worktree, or the one named in `HARNESS_ITEM`. An edit outside the files on that card brings a short hint. The hint never blocks.

A card is closed in one of two ways, and never both:

| The card has | It closes when | Who writes the record |
| --- | --- | --- |
| `accept`: a command | It exits 0, run by `harness verify --item <id>` or by the session itself | The tool |
| `check`: a sentence, for a document or a behavior that no command can test | `harness board confirm <id> --what "<what was confirmed>" --evidence "<where to see it>" --by "<who>"` | A person or an agent |

On Claude Code and Codex the session's own run counts when the command is exactly the card's `accept`, apart from leading `NAME=value` settings. With anything added, such as a pipe or a second command, it does not count. It must run at the top of the working tree the card belongs to. Nothing is recorded for a background or interrupted run, when the host reports no exit code, or when the output is too long for the hook (1 MB on Claude Code, 128 KB on Codex); then use `harness verify --item <id>`. Codex 0.180.0 reports no exit code for shell commands, so there the card itself names that command. The hook records the run and answers with the `Next:` line.

`harness board count` counts completed phases by month. A card counts once, in the month it first passed, even if it breaks and is redone later. The two kinds are shown apart, because the second is a statement and not a tool result.

### A fitting skill and the next step

A card may name one skill together with the first concrete action:

```json
"skill": { "id": "tdd", "first": "write a failing test for the date parser" }
```

The agent that writes the card picks the skill, because it sees the whole task. The one that does the work may use another skill or none. A card without a fitting skill leaves the field out. If a skill written with the prefix `harness-everything:` was renamed since, the line shows its current name.

From the board follows one line that starts with `Next:`. It is computed by fixed rules, not by a model:

| The card | The line says |
| --- | --- |
| Open | Load the skill, take the first action |
| Failing | Fix what the check reports and run it again |
| Stale: files changed after it passed | Run the check again first |
| Blocked | Which cards it waits for |
| Closed | The next card that is ready. With `HARNESS_ITEM` set, only that there is nothing left to do, because a worker does not pick its next task |

Ready means: open or failing, not waiting for another card, and not taken by another worktree. A card whose last check passed is not offered again when later changes make that result stale. The card that most others wait for comes first.

The line appears at the end of the card when a session starts, in the output of `verify --item` and `confirm` when a card closes, after the session's own accept run, and in `harness board next`, which lists every ready card. Without a current card, a session start stays silent. A dispatch card should carry the same line, so that a worker sees it without a hook.

Each start that shows a card is recorded in `next.jsonl` on the board: time, host, session, kind of start, Harness version, model if the host reports it (Codex does, Claude Code does not), card, status, the skill if the line named one, the number of ready cards, and the commit with a note whether the files were exactly that commit. With a clean start and an `accept` command the work can be repeated later. Together with the local [observations](../predictor/observations.md) this tells whether the skill was loaded in a later turn. It cannot tell whether the line was the reason. A start after compaction falls inside a turn, so that turn counts as unknown.

## What counts as one completed phase

A phase is one piece of a split task that has its own target. It is complete when an explicit check at the end of the phase confirms that target. The target can be an **output**, a **document** or a **behavior**, and the check must give the same answer when it is repeated. A small task that was never split is one phase if it has such a target.

What matters is the purpose of an action, not the tool. Running a command or another tool is a step inside a phase. A check or a query that confirms the target closes the phase.

| Target | Closes the phase | Only a step |
| --- | --- | --- |
| Output: a bug fix | The regression test failed before the fix and passes now | Editing the file, installing packages |
| Output: a release | A query shows the new version is published with its files | Starting the release command |
| Document: a decision page | It is read against the agreed decision, every condition is there, and its links resolve | Saving or formatting the file |
| Document: an investigation | The answer is confirmed by a query that someone else can repeat | Searching and opening files along the way |
| Behavior: a hook reminds the agent | A real session shows the reminder at the right moment | Changing the hook settings |
| Behavior: a sign-in page | The sign-in is carried out in a browser and ends on the expected page | Starting the server, opening the page |

| Case | How it counts |
| --- | --- |
| The plan changes midway | Phases already confirmed stay counted, dropped ones do not count, new ones count on their own |
| A partial result | Not a completed phase, but its cost still counts |
| A confirmed phase breaks and is redone | Still one phase; the extra cost is added to it |

Phases differ in size, and splitting work finer raises the count. Read the count together with total cost and finished tasks.

## Known limits

- **Accepted:** Status is also written on a change of direction and during long runs, so counting Status blocks does not count phases.
- **Fixed in V1:** On Codex the block appeared on almost every reply ([#672](https://github.com/dyphn1/Harness-everything/issues/672)). The prompt hook now says when to leave it out and prints the full template only for a new tier 2 or tier 3 request. In a [live check](../../benchmarks/results/live-host/codex-2026-12-25-board-and-status/README.md) on Codex 0.180.0 the block appeared at phase boundaries and not on a short reply.
- **Accepted:** Only work that has a card is counted, and `harness board count` covers the board of one repository.

What was tried before is in [history.md](history.md).

## Open work

| Issue | Subject |
| --- | --- |
| [#672](https://github.com/dyphn1/Harness-everything/issues/672) | fix(codex): Harness Status block is rendered on almost every reply instead of once per phase |

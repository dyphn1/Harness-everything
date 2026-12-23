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

## Known limits

- Status is also written on a change of direction and during long runs, so counting Status blocks does not count phases.
- On Codex the block appears on almost every reply.
- Nothing defines one completed phase yet; see the [open questions](../overview/boundaries.md#open-questions).

What was tried before is in [history.md](history.md).

## Open work

| Issue | Subject |
| --- | --- |
| [#672](https://github.com/dyphn1/Harness-everything/issues/672) | fix(codex): Harness Status block is rendered on almost every reply instead of once per phase |

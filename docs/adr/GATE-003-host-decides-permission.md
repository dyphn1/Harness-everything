---
id: GATE-003
status: accepted
---

# GATE-003 — The action gate finds risky actions, the host decides

> Retrospective record of a decision that already shipped (2026-09-15, extended 2026-09-18 and 2026-11-22). The owner accepted it on 2026-12-24.

## Decision

- The gate recognises risky actions, such as a forced push, a recursive delete, a publish, a deploy or sending a secrets file, in shell commands and in structured tools.
- On Claude Code it records the match and returns no decision. The permission mode chosen by the user then applies. `HARNESS_ACTION_GATE_POLICY=always-ask` restores a forced prompt.
- Since 2026-12-25 a high-risk action is the exception on Claude Code: it asks the first time in every permission mode. After an approved, successful run the same call only shows a message for the rest of the session. The owner asked for it in [#745](https://github.com/dyphn1/Harness-everything/issues/745). [gate-rules.md](../hooks-safety/gate-rules.md#high-risk-actions) lists what counts.
- On a host where Harness has no verified way to ask, a matched action is blocked.
- A structured change that can be undone is left to the host on every platform. A merge, an overwrite or reset, a change to secrets, permissions or collaborators, making a repository public, and every delete, publish, deploy and send is gated. If the workflow explicitly requires a gate, every change is gated. The owner decided this on 2026-12-25 ([#745](https://github.com/dyphn1/Harness-everything/issues/745)); before, only a few exact GitHub operations were left to the host.
- An action that matches no rule gets no extra restriction from Harness. The permission flow of the host still applies.
- The audit record keeps a hash of the action, not its raw arguments.

```mermaid
flowchart LR
  A["Action"] --> M{"Rule matches?"}
  M -->|no| D
  M -->|"yes, but it can be undone<br/>and no gate is required"| D
  M -->|"yes, otherwise"| H{"Can the host ask?"}
  H -->|"Claude Code"| R{"High risk and not<br/>approved before?"}
  R -->|no| D["Host permission flow decides"]
  R -->|yes| Q["Asks the user"]
  H -->|"no verified way"| B["Blocked"]
```

## Amendment: the role decides first

> Owner's answers of 2026-12-28 in [#796](https://github.com/dyphn1/Harness-everything/issues/796). Built on the same day; where it differs from the list above, this section counts.

A **worker** is an agent that another agent or a launcher started. Everyone else, also a person who works directly on a host, counts as the coordinator. [gate-rules.md](../hooks-safety/gate-rules.md#who-runs-the-call) lists the signals.

| Class | Meaning | Coordinator, host can ask | Coordinator, host cannot ask | Worker |
| --- | --- | --- | --- | --- |
| Unclear | The gate cannot tell what a delete removes | stop, and tell the agent how to write it | stop, and tell the agent how to write it | stop, and tell the agent how to write it |
| Banned | A safe form exists | stop, and name the safe form | stop | stop |
| Irreversible | Nothing can be repaired afterwards | ask every time | stop | stop |
| Repairable | Can be dealt with afterwards | record | record | stop |

| Class | Actions |
| --- | --- |
| Banned | `git reset --hard` (use `--keep`), discarding changes in bulk (use `git stash`) |
| Irreversible | Deleting untracked or ignored files outside caches and scratch space, also with `git clean`; a recursive delete outside a repository, or when Git gives no answer; `git stash clear`; `DROP`, `TRUNCATE` and `DELETE FROM` without `WHERE`; deleting a repository or making it public; sending a secret; running a downloaded script; deploying or changing keys, certificates or permissions; `terraform destroy`, `kubectl delete`; MCP tools that delete, send, or change secrets, permissions or collaborators |
| Repairable | Forced push, deleting a remote branch, recursive delete of committed files, publishing a package, a release, any other deploy, MCP tools that publish, deploy or merge |

- **No stored approval counts for an irreversible action.** The rule "after an approved run the same call only shows a message for the rest of the session" ends for this class.
- **A brief cannot grant an action,** and a worker cannot use an approval of the coordinator.
- **The content decides, not the command.** A package or a deploy that carries a secret is irreversible.
- **A cache** is a folder from a fixed list, such as `node_modules/`, `dist/` or `coverage/`, and only when Git ignores it. Untracked files in `.claude/`, `.agents/` and `.harness/` are not caches.
- **Not matched:** `git reset`, `git checkout <branch>`, discarding one named file, and a `git clean` that hits only caches.
- **A call without a signal counts as the coordinator.** A host whose built-in subagents cannot be told apart keeps stopping every match. Codex and Antigravity can tell them apart.
- **Unchanged:** a wait that never ends is stopped for everyone, and `secretsLeaving: "deny"` and `always-ask` still apply.

This replaces "on a host where Harness has no verified way to ask, a matched action is blocked", for repairable actions of the coordinator only.

**Why:** a full block goes too far for work that can be repaired, and most workers do not need these actions at all. **Limit:** the gate protects against mistakes. A worker that removes its signal gets around it.

## Amendment: an unreadable delete returns to the agent

> Owner's decision of 2026-12-30 in [#848](https://github.com/dyphn1/Harness-everything/issues/848).

- **What counts as `unclear`:** a recursive delete (`rm`, `find`, PowerShell/cmd) or `git clean` where any delete call has no target, holds a variable or unquoted/double-quoted wildcard, has an `rm` operand behind `find -exec`/`-execdir` other than `{}` and options, sits behind an unreadable `cd`, follows a move to a path that is not there yet, or follows another git change or has `$`, a backtick, or an unquoted pattern in `git clean`.
- **Order:** `unclear` outranks every other class, and runs before the worker check and `always-ask`, so a compound command cannot hide an unreadable delete behind an approval for something else.
- **No dead end:** when one standalone delete names a literal path that holds `[`, `]`, `{`, `}` or `%` (such as `app/[id]`), or `$`, `*`, `?` or a backtick only inside single quotes (such as `'a$b'`), it stays `irreversible` and asks the user without claiming a loss (`The path <target> holds special characters, so the gate cannot check what it deletes.`). A standalone `git clean` whose `*`, `?`, `[`, `]` stand inside quotes is checked by `git clean -n` and asks only if non-cache files would go.
- **True questions and safe boundaries:** only paths strictly below a system temp root (for both its link and real spellings) count as scratch space, so deleting the temp root itself asks (and stops workers). A `find` that deletes asks about files below `<folder>`, because its filters are not read. The one exception is a plain `-name` with the cache folder of a tool, such as `__pycache__`, when Git ignores every such folder. A path whose parent folder is not found still asks, without claiming a loss (`The folder of <path> was not found, so the gate cannot check what it deletes.`).
- **Why:** a compound command can always be written so that the gate cannot read it, and the user should only be asked about a known loss.
- **Rejected alternative:** reading more shell spellings (such as `mktemp`, variables in `cd` or `$env:TEMP`) — a review found commands that would have passed wrongly.

## Why

The first gate forced a prompt in every mode, so a person who had chosen auto mode was still interrupted, in several cases by false matches ([#107](https://github.com/dyphn1/Harness-everything/issues/107)). Silence is not approval on Claude Code: the rules of the host still run.

## Rejected alternatives

- **Always ask.** It overrides a choice the user already made. High-risk actions are few enough to ask about.
- **List the exact harmless operations.** [#508](https://github.com/dyphn1/Harness-everything/issues/508) did this for GitHub on Codex. Every other tool, such as a draft or a note, stayed blocked.
- **Treat an unknown tool as safe.** When the workflow explicitly requires a gate, an unknown structured action is gated too, and the host rules above decide what follows ([#135](https://github.com/dyphn1/Harness-everything/issues/135)).

## Limits

- The rules catch the common forms of an action, not every spelling. See [gate-rules.md](../hooks-safety/gate-rules.md#known-limits).
- Packaging a hook does not prove that Codex runs it; [#122](https://github.com/dyphn1/Harness-everything/issues/122) is open.

## Evidence

- Implementation: [action-gate.js](../../hooks/scripts/action-gate.js), [action-gate-rules.json](../../hooks/scripts/action-gate-rules.json).
- Tests: [action-gate.test.js](../../ci/action-gate.test.js), [action-gate-commands.test.js](../../ci/action-gate-commands.test.js), [hooks-action-gate-classifier-security.test.js](../../ci/hooks-action-gate-classifier-security.test.js), [hooks-codex-permission-policy-security.test.js](../../ci/hooks-codex-permission-policy-security.test.js).

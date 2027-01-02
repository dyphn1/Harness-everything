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
- A structured change that can be undone is left to the host on every platform. A merge, an overwrite or reset, a change to secrets, permissions or collaborators, making a repository public, and every structured delete, publish, deploy and send is gated. Shell file actions follow the place rule below. If the workflow explicitly requires a gate, every change is gated. The owner decided this on 2026-12-25 ([#745](https://github.com/dyphn1/Harness-everything/issues/745)); before, only a few exact GitHub operations were left to the host.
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
| Unclear | The gate cannot read where a delete or move acts, or a `cd` before it leaves several possible folders and not all are safe | stop, and give the agent the full-path or `cd` form | stop, and give the agent the full-path or `cd` form | stop, and give the agent the full-path or `cd` form |
| Banned | A safe form exists | stop, and name the safe form | stop | stop |
| Irreversible | Nothing can be repaired afterwards | ask every time | stop | stop |
| Repairable | Can be dealt with afterwards | record | record | stop |

| Class | Actions |
| --- | --- |
| Banned | `git reset --hard` (use `--keep`), discarding changes in bulk (use `git stash`) |
| Irreversible | Deleting or moving in a protected or other place; writing a protected secret or `.git`; `git clean` in a safe folder when its dry run names a protected file; `git stash clear` together with `git prune` or `git gc --prune=…`; `DROP`, `TRUNCATE` and `DELETE FROM` without `WHERE`; deleting a repository or making it public; sending a secret; running a downloaded script; deploying or changing keys, certificates or permissions; `terraform destroy`, `kubectl delete`; MCP tools that delete, send, or change secrets, permissions or collaborators |
| Repairable | `git stash clear` (since 2027-01-02: the agent gets the ids that bring the stashes back), forced push, deleting a remote branch, publishing a package, a release, any other deploy, MCP tools that publish, deploy or merge |

- **No stored approval counts for an irreversible action.** The rule "after an approved run the same call only shows a message for the rest of the session" ends for this class.
- **A brief cannot grant an action,** and a worker cannot use an approval of the coordinator.
- **The content decides, not the command.** A package or a deploy that carries a secret is irreversible.
- **A safe place** is the current worktree, another worktree of the same repository, a folder the host names as writable, system or session temporary space, configured Harness scratch space, or the cache folder `~/.cache` (since 2027-01-02). A safe root itself and every folder above it stay protected.
- **Protected places** include secret files, `.git`, the home folder, and hidden first-level folders below home except `~/.cache`. A configured `!` scratch exception is protected.
- **A call without a signal counts as the coordinator.** A host whose built-in subagents cannot be told apart keeps stopping every match. Codex and Antigravity can tell them apart.
- **Unchanged:** a wait that never ends is stopped for everyone, and `secretsLeaving: "deny"` and `always-ask` still apply.

This replaces "on a host where Harness has no verified way to ask, a matched action is blocked", for repairable actions of the coordinator only.

**Why:** a full block goes too far for work that can be repaired, and most workers do not need these actions at all. **Limit:** the gate protects against mistakes. A worker that removes its signal gets around it.

## Amendment: the gate asks where a command acts

> Owner's decision of 2026-12-30 in [#848](https://github.com/dyphn1/Harness-everything/issues/848).

1. **Protected places always ask**, including when they sit inside a safe place. A secrets file, `.git`, the home folder, and a hidden first-level folder below home are protected. A safe root, and every folder above it, are protected too.
2. **Safe places pass for every action and every spelling.** Safe places are the worktree containing the call's `cwd`, other worktrees of that repository, host-declared writable folders, system temp in either spelling, session scratch, and configured Harness scratch. `/dev/null` and `NUL` pass. A `find` search folder is judged; the safe root itself is allowed when a name or path filter is present. `git clean` in a safe root uses its dry run and asks only when it names a protected file.
3. **Any other place asks. When the place cannot be read, the call goes back to the agent.** Every delete and move target is checked, and `unclear` wins over any other outcome. Absolute targets are judged without needing the working folder. The message says that the place cannot be read and asks for a full path or `cd <full path> &&` before the action.

For wildcards (`*`, `?`, `[...]`, `{a,b}`), the place is the folder before the first wildcard part with trailing parts kept, and `..` behind a wildcard is `unclear`. When the last part is only `*`, `*.*` or `.*`, the place is that folder itself, so `rm -rf *` in a safe root asks while `dist/*` and `<temp>/x/*` pass.

A recursive delete of an existing working folder checks up to 2,000 entries for a secrets file or `.git`. Cache folders are skipped, and deletes below temp, session scratch or configured scratch do not run this scan. A match asks. If the scan reaches its limit without a match, it passes.

Known variables read `$TEMP`, `$TMP`, `$TMPDIR`, `$HOME` and `$USERPROFILE` from the hook environment (exact case in Bash; `$env:` only in PowerShell), single assignments including chained values and `"$(mktemp -d)"`, and `${T:?}`. `${T:-x}`, `$` in single quotes and here-document bodies stay unread.

Writes keep one narrow rule: writing a protected secrets file or `.git` asks, including redirects without a space (`>.env`, `2>.env`). Other writes pass, including when their target cannot be read. For `cmd` and PowerShell deletes, only `/s`, `/q` and `/f` are dropped as options.

The risk is the place where an operation acts, not the verb or how the command is written. This intentionally lets a delete remove uncommitted work and notes inside a working folder without a question.

A question is one sentence with the action, path and reason, such as `This deletes D:\work\x, which is outside the working folders.` Displayed text is cleaned, and the audit record keeps no path.

**Rejected alternatives:** reading more shell syntax would add a new exception for every spelling; host trust lists only allow project settings to load, and the owner's lists include a whole drive and home folder; asking about every write would add noise, since 1,870 of 2,175 writes were in safe places, 247 could not be read, and none hit a secret.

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

## Amendment: a question is only for what cannot be undone and is of high danger

> Owner's decision of 2027-01-02, in [#889](https://github.com/dyphn1/Harness-everything/pull/889). In 14 days of real sessions on one machine the gate had asked 73 times, 53 of them about the place of a delete or move.

1. **`git stash clear` passes.** The agent gets the ids of the stashes (up to 50), and an id brings the work back. When the gate is not certain that the list is complete, the agent gets a hint how to find the rest. Beside `git prune` or `git gc --prune=…` it still asks.
2. **`~/.cache` is a safe place.** What lies there can be made again. A secrets file in it, the folder itself and a folder above a working folder still ask. A repository in it counts as a copy, also when it has commits that were never pushed.
3. **Several possible folders go back to the agent** when not all of them are safe. The agent knows which one it means, the user does not. With the full path the rules of 2026-12-30 apply.
4. **That the gate cannot judge an action is no reason to ask** (#888). The permissions of the host decide then.

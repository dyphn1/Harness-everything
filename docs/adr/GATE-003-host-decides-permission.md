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

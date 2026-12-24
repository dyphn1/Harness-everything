---
id: GATE-003
status: proposed
---

# GATE-003 — The action gate finds risky actions, the host decides

> Retrospective record of a decision that already shipped (2026-09-15, extended 2026-09-18 and 2026-11-22).

## Decision

- The gate recognises risky actions, such as a forced push, a recursive delete, a publish or a deploy, in shell commands and in structured tools.
- On Claude Code it records the match and returns no decision. The permission mode chosen by the user then applies. `HARNESS_ACTION_GATE_POLICY=always-ask` restores a forced prompt.
- On a host where Harness has no verified way to ask, a matched action is blocked.
- Exceptions to that block are exact: one operation, one argument shape. Routine GitHub issue and pull request edits on Codex are the current ones.
- The audit record keeps a hash of the action, not its raw arguments.

```mermaid
flowchart LR
  A["Action"] --> M{"Rule matches?"}
  M -->|no| R["Runs"]
  M -->|yes| H{"Can the host ask?"}
  H -->|"Claude Code"| D["Recorded; host permission flow decides"]
  H -->|"no verified way"| E{"Exact routine exception?"}
  E -->|yes| D
  E -->|no| B["Blocked"]
```

## Why

The first gate forced a prompt in every mode, so a person who had chosen auto mode was still interrupted, in several cases by false matches ([#107](https://github.com/dyphn1/Harness-everything/issues/107)). Silence is not approval on Claude Code: the rules of the host still run.

## Rejected alternatives

- **Always ask.** It overrides a choice the user already made.
- **Exempt all edits on Codex.** [#508](https://github.com/dyphn1/Harness-everything/issues/508) allowed only the exact operations that had been seen to fail.
- **Treat an unknown tool as safe.** When the workflow requires a gate, an unknown action is stopped ([#135](https://github.com/dyphn1/Harness-everything/issues/135)).

## Limits

- The rules have not been checked one by one against "irreversible or security-sensitive".
- Packaging a hook does not prove that Codex runs it; [#122](https://github.com/dyphn1/Harness-everything/issues/122) is open.

## Evidence

- Implementation: [action-gate.js](../../hooks/scripts/action-gate.js), [action-gate-rules.json](../../hooks/scripts/action-gate-rules.json).
- Tests: [action-gate.test.js](../../ci/action-gate.test.js), [hooks-action-gate-classifier-security.test.js](../../ci/hooks-action-gate-classifier-security.test.js), [hooks-codex-permission-policy-security.test.js](../../ci/hooks-codex-permission-policy-security.test.js).

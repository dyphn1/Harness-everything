# Hooks and Safety

Entry files speak at the start of a session. A hook speaks later, next to the action it concerns, in a few words. The two complement each other.

People are asked only when an action is **irreversible or security-sensitive**. Everything else is a reminder, with one exception: on Codex and Antigravity, the Stop step can keep a turn open to ask for missing evidence. That continuation is bounded. A stateless model cannot track how often something has happened, and a counter cannot tell whether a problem is solved, so counting is not used to stop work.

## How it works today

```mermaid
flowchart LR
  A["Agent is about to act"] --> G{"Action gate rule matches?"}
  G -->|yes| H["Host or person decides"]
  G -->|no| R["Reminder, only if useful"] --> D["Action runs"]
```

| Part | Behavior |
| --- | --- |
| Action gate (`hooks/scripts/action-gate-rules.json`) | Covers actions such as a forced push, a hard reset, recursive deletion and publishing a package |
| `context-read-remind`, `file-overwrite-remind`, `commit-atomic-remind` | Remind and never block |
| Lesson delivery | Shows the current board card at the start, and a lesson that matches a prompt, an action or a failure, at the moment the host allows. On OpenCode that is after the action; see [error-learning](../error-learning/README.md) |

- [enforcement-locks.md](enforcement-locks.md) lists every rule with its strength and says whether it can block.
- [security-checklist.md](../../references/security-checklist.md) is the shared checklist.

## Known limits

- The gate rules have not been checked one by one against the "irreversible or security-sensitive" line.
- The claim that attention is strongest at the start and the end of a context needs a published source. Until then it is a design assumption.

What was tried before is in [history.md](history.md).

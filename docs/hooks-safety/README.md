# Hooks and Safety

Entry files speak at the start of a session. A hook speaks later, next to the action it concerns, in a few words. The two complement each other.

Published measurements support this split: models use information at the start and the end of a context better than information in the middle. As a context fills up, the advantage of the start weakens and the end holds. A long session therefore needs the reminder at the action, not only the text at the start. See [sources](../overview/sources.md#attention-at-the-start-and-the-end) for what was measured and on which models.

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
| Action gate (`hooks/scripts/action-gate-rules.json`) | Covers actions such as a forced push, a hard reset, recursive deletion, publishing a package, sending a secrets file and running a downloaded script |
| `context-read-remind`, `file-overwrite-remind`, `commit-atomic-remind` | Remind and never block |
| Lesson delivery | Shows the current board card at the start, and a lesson that matches a prompt, an action or a failure, at the moment the host allows. On OpenCode that is after the action; see [error-learning](../error-learning/README.md) |

- [gate-rules.md](gate-rules.md) lists each action gate rule with examples that are tested.
- [enforcement-locks.md](enforcement-locks.md) lists every rule with its strength and says whether it can block.
- [security-checklist.md](../../references/security-checklist.md) is the shared checklist.

## Known limits

- **Accepted:** The gate catches the common forms of an action, not every spelling. [gate-rules.md](gate-rules.md#known-limits) lists what passes.
- **Open:** On Codex and Antigravity some harmless structured changes, such as creating a draft, are still stopped ([#745](https://github.com/dyphn1/Harness-everything/issues/745)).

What was tried before is in [history.md](history.md).

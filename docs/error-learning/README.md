# Error Learning

An error is worth recording when it costs more to repeat than to remember. Two kinds qualify: small errors that return often, and single failures that were expensive.

Three skills belong to one cycle: `experience-bootstrap` collects past lessons, `experience-review` decides what to keep, and `approach-reassess` steps back when attempts stop teaching anything.

## How it works today

```mermaid
flowchart LR
  E["Error that cost<br/>a fix round"] --> G["Error ledger"]
  O["Local occurrences and<br/>lessons from an older project"] --> A{"Owner approves?"}
  A -->|yes| G
  G --> S["Full ledger at the start<br/>of a managed Codex dispatch,<br/>if the repository has one"]
  G --> P["Short lesson at the<br/>matching action or failure"]
  S & P --> N["Next attempt"] --> T["Lesson retires when its cause is gone"]
```

An agent may record a failure at once, without asking. Lessons gathered from local drafts or an older project need approval, one by one. Keeping a lesson as a lasting workspace rule or skill is a third step, owned by `experience-review`.

| Document | Read it for |
| --- | --- |
| [Ledger README](../../.agents/harness-everything/errors/README.md) | Record format and lookup |
| [handling/](handling/README.md) | The map from error to response |
| [reflection.md](reflection.md) | Session state, durable lessons and borrowed skills |
| [ROUTE-001](../adr/ROUTE-001-error-lesson-delivery.md) | The first delivery design and why it was replaced |

**When a lesson retires:** a mechanism now prevents the error, or the environment has changed, and the long-term trend agrees. A quiet period alone is not enough, because the reminder may be the reason for it.

## Known limits

- Only managed Codex dispatches receive the full ledger at the start, and only in a repository that has one. General sessions and other runners do not.
- Only 2 of 51 records can fire at an action (`E-0003`, `E-0034`); the others have no `match` block.
- `experience-review` keeps lessons from recovered failures. It does not yet review decisions that went well.

What was tried before is in [history.md](history.md).

## Open work

| Issue | Subject |
| --- | --- |
| [#698](https://github.com/dyphn1/Harness-everything/issues/698) | follow-up(error-ledger): syntax-only limits left after #545/#541 |
| [#690](https://github.com/dyphn1/Harness-everything/issues/690) | observe(error-ledger): promoted records never fire — no match block, Bash-only matcher, no recurrence signal |
| [#486](https://github.com/dyphn1/Harness-everything/issues/486) | error-ledger-bootstrap: widen lesson extraction from agent memory |
| [#485](https://github.com/dyphn1/Harness-everything/issues/485) | error-ledger-bootstrap: recall for process-level lessons without repo paths |
| [#465](https://github.com/dyphn1/Harness-everything/issues/465) | Error handling: weekly known-class repeats per PR as a read-only metric |
| [#441](https://github.com/dyphn1/Harness-everything/issues/441) | error ledger: turn E-0002 / E-0009 into mechanisms via Error Handling (parked) |
| [#439](https://github.com/dyphn1/Harness-everything/issues/439) | discussion(hooks): cross-host Error Hook Framework and progressive Action disclosure (Claude/Codex/OpenCode) |
| [#402](https://github.com/dyphn1/Harness-everything/issues/402) | feat(workflow): experience-driven reflection and error-learning improvements after documentation governance |
| [#359](https://github.com/dyphn1/Harness-everything/issues/359) | feat(self-evolve): RSI loop for code review and error handling — governed error ledger and per-site test ownership |
| [#141](https://github.com/dyphn1/Harness-everything/issues/141) | feat(self-evolve): close the loop from runtime recovery to evidence-backed self-improvement |

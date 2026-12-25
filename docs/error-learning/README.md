# Error Learning

An error is worth recording when it costs more to repeat than to remember. Two kinds qualify: small errors that return often, and single failures that were expensive. Research on [learning from experience](../overview/sources.md#learning-from-experience) describes the same cycle for agents.

Three skills belong to one cycle: `experience-bootstrap` collects past lessons, `experience-review` decides what to keep, and `approach-reassess` steps back when attempts stop teaching anything.

## How it works today

```mermaid
flowchart LR
  E["Error that cost<br/>a fix round"] --> G["Error ledger"]
  O["Local occurrences and<br/>lessons from an older project"] --> A{"Owner approves?"}
  A -->|yes| G
  G --> S["Full ledger at the start<br/>of a managed Codex dispatch,<br/>if the repository has one"]
  G --> P["Short lesson at the<br/>matching action or failure"]
  M["Lessons stored for this<br/>machine or repository"] --> B["Session start, or the prompt<br/>or action they name"]
  S & P & B --> N["Next attempt"] --> T["Lesson retires when its cause is gone"]
```

An agent may record a failure at once, without asking. Lessons gathered from local drafts or an older project need approval, one by one. Keeping a lesson as a lasting workspace rule or skill is a third step, owned by `experience-review`.

**Two stores, one delivery.** The error ledger belongs to one repository. Short lessons with an address live in `~/.harness/experiences/` for the machine and in `<repo>/.harness/experiences/` for a repository. On Claude Code and Codex the same hook sends both:

| Moment | What arrives |
| --- | --- |
| A session starts | The current [work board](../state-loop/README.md#the-work-board) card, a two-line summary of the environment, and lessons addressed to the start |
| A prompt names a command | Lessons addressed to that command |
| Before a shell command or an edit | Lessons addressed to that command, path or content, and a ledger lesson if one matches |

- A lesson is shown once per moment until the session starts again, which includes compaction. A subagent counts separately.
- With no stored lessons and no board, the hook says nothing and writes nothing. It never writes into the repository, and a lesson that comes with a repository cannot name a program to run.
- Whoever registered the V2 hooks by hand keeps getting everything from those. The V1 hook then leaves this part to them, so nothing arrives twice.
- `harness doctor` warns when lessons are stored and no Claude Code or Codex hook reads them.

**Asking instead of waiting.** `harness exp find <description>` searches the stored lessons and the error ledger of the repository and lists up to three matches with their titles, marks a weak match, and says when there is none. It finds only the ledger of the current repository. `harness exp show <id>` prints what to do. Both are recorded with the current card, so that a later review can compare what was read with how the work ended. The search matches words. It knows no synonyms, and the records are in English, so ask in English.

| Document | Read it for |
| --- | --- |
| [Ledger README](../../.agents/harness-everything/errors/README.md) | Record format and lookup |
| [handling/](handling/README.md) | The map from error to response |
| [reflection.md](reflection.md) | Session state, durable lessons and borrowed skills |
| [ROUTE-001](../adr/ROUTE-001-error-lesson-delivery.md) | The first delivery design and why it was replaced |

**Where lasting memory belongs:** `experience-review` owns it. A review covers a period, which can be one task or one month, and keeps decisions that went well as well as failures. In V1 this is a rule for whoever runs the review; doing it automatically is V2 work.

**When a lesson retires:** a mechanism now prevents the error, or the environment has changed, and the long-term trend agrees. A quiet period alone is not enough, because the reminder may be the reason for it.

## Known limits

- **Accepted:** Only managed Codex dispatches receive the full ledger at the start, and only in a repository that has one. Other sessions get short lessons instead.
- **Accepted:** Lessons stored for the machine do not reach OpenCode or Antigravity. On Claude Code the delivery was seen in one [live session](../../benchmarks/results/live-host/claude-2026-12-24-board-and-lessons/README.md); on Codex it is tested with synthetic events only.
- **Moved to V2:** Only 2 of 51 records can fire at an action (`E-0003`, `E-0034`); the others have no `match` block.
- **Moved to V2:** `experience-review` does not yet include decisions that went well by itself. Until then the rule above is up to the reviewer.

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

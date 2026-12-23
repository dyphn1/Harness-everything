# Overview

Harness exists to close the cognition gap between a human and an agent. The gap runs both ways. An agent does not know the person, the project or the machine it works on. A person's own limits can also hold the agent back.

Two themes follow:

- **Self-adaptation:** read the environment and choose a path that fits it.
- **Self-evolution:** let real outcomes improve the next attempt.

"Constrain the lifecycle, not the reasoning" is a design principle that serves this goal. It is not a second goal.

## The loops

A model server is stateless: it reads the whole conversation again on every turn. Harness keeps an agent oriented with nested loops. A task moves through phases, each phase has inner steps, and a slower loop turns outcomes into better routing, skills and reminders.

```mermaid
flowchart TD
    T["Task starts"] --> R["Route: tier and workflow"]
    L0["Startup knowledge:<br/>lessons and environment"] -.-> R
    R --> S["Phase boundary: Harness Status"]
    S --> X["Work, with skills and<br/>reminders at the action"]
    X --> V["Verify a repeatable target"]
    V -->|"next phase"| S
    V --> OBS["Observations and cost"]
    X -.->|"recurring or costly error"| EL["Error ledger and experience review"]
    EL -.-> L0
    OBS -.-> EV["Monthly comparison"]
    EV -.-> P["Predictor training"]
    P -.-> R
```

Dotted arrows are partial or missing in V1: general sessions do not receive the ledger at the start, nothing counts completed phases, and the predictor does not suggest a next step, a skill or a cost.

## Documents

| Document | Read it for |
| --- | --- |
| [philosophy.md](philosophy.md) | Principles and the meaning of `MUST`, `SHOULD` and `MAY` |
| [architecture.md](architecture.md) | Runtime components and host integration |
| [boundaries.md](boundaries.md) | Which topic owns what, and the questions still open |
| [history.md](history.md) | How the problem kept moving |
| [PRIVACY.md](../../PRIVACY.md), [SECURITY.md](../../SECURITY.md), [ROADMAP.md](../../ROADMAP.md) | Data handling, vulnerability reports, direction |

## Known limits

- The root [README.md](../../README.md) and [philosophy.md](philosophy.md) still start from behavior control. They do not name the cognition gap.
- V1 has no agreed definition of done.

## Open work

| Issue | Subject |
| --- | --- |
| [#591](https://github.com/dyphn1/Harness-everything/issues/591) | discussion(repo): repository professionalization and public readiness (deferred) |
| [#455](https://github.com/dyphn1/Harness-everything/issues/455) | discussion(architecture): prevention by construction and deterministic constraints for agent-generated code |
| [#403](https://github.com/dyphn1/Harness-everything/issues/403) | discussion(architecture): long-term Graph Engineering & feedback-loop evolution map |

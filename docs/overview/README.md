# Overview

Harness exists to close the cognition gap between a human and an agent. Research calls the shared part [common ground and mental models](sources.md#the-gap-between-a-person-and-an-agent). The gap runs both ways. An agent does not know the person, the project or the machine it works on. A person's own limits can also hold the agent back.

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

Dotted arrows are partial or missing in V1: a session receives lessons that match it but not the full ledger, the monthly comparison has not been made, and the predictor does not suggest a next step, a skill or a cost. The next step comes from the [work board](../state-loop/README.md#a-fitting-skill-and-the-next-step).

## When V1 is complete

V1 takes no new features beyond the four paths below. The rest of the work is finishing what exists. V1 is complete when each path has run on real work:

| Path | Complete when |
| --- | --- |
| Work board | It is available in V1 and records [completed phases](../state-loop/README.md#what-counts-as-one-completed-phase) |
| Startup knowledge | A general session receives the lessons that apply to it when it starts, including those stored for the machine ([#732](https://github.com/dyphn1/Harness-everything/issues/732)) |
| Monthly comparison | One comparison has been made from real data, with the cost of a completed phase |
| Next step | The smallest useful version suggests a next step and a fitting skill, and records what followed |

Every other known limit has one label, written in front of it on the page of its topic: **Fix in V1**, **Accepted** or **Moved to V2**. The label is required; closing the limit is not.

V2 improves on V1 by rebuilding it: it keeps what V1 proved and removes the problems V1 collected.

## Documents

| Document | Read it for |
| --- | --- |
| [philosophy.md](philosophy.md) | Principles and the meaning of `MUST`, `SHOULD` and `MAY` |
| [architecture.md](architecture.md) | Runtime components and host integration |
| [boundaries.md](boundaries.md) | Which topic owns what, and how the open questions were answered |
| [sources.md](sources.md) | The professional terms and papers behind the main ideas |
| [history.md](history.md) | How the problem kept moving |
| [PRIVACY.md](../../PRIVACY.md), [SECURITY.md](../../SECURITY.md), [ROADMAP.md](../../ROADMAP.md) | Data handling, vulnerability reports, direction |

## Known limits

- **Fix in V1:** Of the four paths that [complete V1](#when-v1-is-complete), three have run on Claude Code: startup knowledge in live sessions, the work board and the next step on seven real cards on 2026-12-24 and 25. All seven workers took the suggested first action. Four cards named a skill that exists, and all four workers loaded it. This shows use, not benefit, because no worker ran without the suggestion. The monthly comparison has not been made, and Codex has not been checked in a live session.

## Open work

| Issue | Subject |
| --- | --- |
| [#591](https://github.com/dyphn1/Harness-everything/issues/591) | discussion(repo): repository professionalization and public readiness (deferred) |
| [#455](https://github.com/dyphn1/Harness-everything/issues/455) | discussion(architecture): prevention by construction and deterministic constraints for agent-generated code |
| [#403](https://github.com/dyphn1/Harness-everything/issues/403) | discussion(architecture): long-term Graph Engineering & feedback-loop evolution map |

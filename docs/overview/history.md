# Overview: History

What was tried, why it changed and what was removed. For the current behavior, see [README.md](README.md).

## How the problem kept moving

The order below is the order in which the author met these problems. It is not a history of the technology.

| Problem met | What it led to | Topic |
|---|---|---|
| Giving an agent real actions | Wrapping existing programs as tools (MCP, late 2024) | [hosts](../hosts/README.md) |
| Knowing the person, the company and the task | Retrievable knowledge | [skills](../skills/README.md) |
| Too much overlapping knowledge for limited attention | Knowledge that is layered, linked and loaded late | [skills](../skills/README.md), [hooks-safety](../hooks-safety/README.md) |
| Knowing the next step and keeping state in long contexts | Workflows and the Status block | [routing-workflow](../routing-workflow/README.md), [state-loop](../state-loop/README.md) |
| Usage limits and cost | Splitting work, handing it over and matching it to models | [multi-agent](../multi-agent/README.md), [predictor](../predictor/README.md) |
| The human's own understanding limiting the agent | Suggestions and full context instead of forced methods | [hooks-safety](../hooks-safety/README.md) |
| Capable agents causing unintended damage | Wider limits, with a stop only for irreversible or security-sensitive actions | [hooks-safety](../hooks-safety/README.md) |

The first five limits belonged to the agent. The sixth belonged to the human, and one experience made it clear. Given a compiled program and no reference material, an agent pointed out likely errors. Checked against the source code, roughly seven in ten were right, reached by a method the author did not understand. The author then shared their own methods and point of view in full. The agent did more than learn them: by comparing two sources of information, it inferred likely problems in a third. This is a personal observation, not a controlled measurement.

The lesson is not to stand aside. It is to hand over full context without restricting how the agent uses it.

## Project-wide reviews

Two reviews looked at the whole project instead of one feature. The first audited thirty days of real use. The second listed what to connect, what to remove and in which order.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#438](https://github.com/dyphn1/Harness-everything/issues/438) | docs(process): 30-day usage and process audit — findings and proposals (2026-10-13 → 11-12) | 2026-12-01 |
| [#552](https://github.com/dyphn1/Harness-everything/issues/552) | discussion(architecture): 2026-11 whole-project review — problems, wiring order, long-term shape, removal candidates | 2026-12-02 |

## Keeping the entry pages true

Small corrections to the first pages a reader or an agent opens.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#629](https://github.com/dyphn1/Harness-everything/issues/629) | docs(agents): AGENTS.md layout table names a runtime path that no longer exists | 2026-12-06 |
| [#634](https://github.com/dyphn1/Harness-everything/issues/634) | docs(readme): add a post-install next step pointing at harness next | 2026-12-06 |

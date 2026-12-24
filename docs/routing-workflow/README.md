# Routing and Workflow

Before work starts, Harness makes two separate decisions:

- **Tier** says how large and risky the request is.
- **Workflow** gives a proven path for that kind of work. It is a feasible path, not the only valid one.

A workflow is finished when the needed behavior is handled. Steps may be merged; the obligations behind them may not be skipped.

**Evidence is needed at a hand-over.** A result that goes to another agent or to a person carries evidence for what it claims. Steps inside your own work do not need separate proof. When one piece of evidence supports several obligations, share it and say which part supports which. Safety engineering calls this an [assurance case](../overview/sources.md#evidence-and-review).

## How it works today

```mermaid
flowchart LR
  Q["Prompt"] --> T["Tier 1, 2 or 3"] --> W{"Workflow"}
  W --> A["solo-direct"]
  W --> B["solo-iterate"]
  W --> C["team-staged, team-parallel<br/>or team-workspace"]
  A & B & C --> S["Steps, each with the skills<br/>and references it needs"] --> V["Verification"]
```

| Document | Read it for |
| --- | --- |
| [routing.md](routing.md) | Signals, tiers, workflow choice and the turn label line |
| [workflow-runtime.md](workflow-runtime.md) | Steps, bindings, reminders, isolation and hand-off files |
| [team-run.md](../skills/catalog/team-run.md) | The staged path for work that several agents share |

A team workflow suits a whole feature. The simpler parts inside it should still go to a cheaper worker that fits; see [multi-agent](../multi-agent/README.md).

## Known limits

- **Accepted:** Tier describes scope and risk. It does not choose a model or a budget.
- **Accepted:** One action word, such as `refactor` or `new feature`, still selects `team-staged` for a small request. A large request that names only subjects, such as architecture and ADR, stays at Tier 2 unless it also has a repository-wide signal.
- **Moved to V2:** Workflow records and correct results can disagree: real sessions finish the task and leave the plan empty.
- **Moved to V2:** There is no closing step that summarises errors, decisions and outcomes.

What was tried before is in [history.md](history.md).

## Open work

| Issue | Subject |
| --- | --- |
| [#687](https://github.com/dyphn1/Harness-everything/issues/687) | observe(workflow): labelled workflows are rarely followed end to end, and fitting skills are rarely selected |
| [#673](https://github.com/dyphn1/Harness-everything/issues/673) | fix(router): a single Tier 3 keyword routes to fable-staged, so other workflows are rarely selected |
| [#665](https://github.com/dyphn1/Harness-everything/issues/665) | observe(workflow): treatment sessions end with empty plans or unfinished execution despite active runtime |
| [#657](https://github.com/dyphn1/Harness-everything/issues/657) | feat(router): multilingual activity recall for optional bindings (beyond keyword regex) |
| [#320](https://github.com/dyphn1/Harness-everything/issues/320) | refactor(router): compile workflow/skill metadata into a dynamic decision graph |

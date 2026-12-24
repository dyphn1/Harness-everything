# Topic Boundaries and Answered Questions

## Which topic owns what

| Overlap | Owner |
|---|---|
| `state-loop`, `routing-workflow`, `hooks-safety` | `state-loop` owns Status, session state (including that part of [reflection.md](../error-learning/reflection.md)) and compaction. `routing-workflow` owns tier, workflow and step bindings. `hooks-safety` owns how hooks work and the action-gate rules. |
| `hooks-safety`, `hosts` | `hooks-safety` owns shared meaning. `hosts` owns adapters, packaging and live evidence for each host. |
| `observability`, `predictor`, `evaluation` | `observability` collects usage and cost. `predictor` trains and runs the local model. `evaluation` judges whether real work improved. |
| `skills` and other topics | `skills` owns the catalog, the writing rules, names and retention. Other topics explain how their skills serve them. |

## Themes that cross topics

| Theme | Home | Used by |
|---|---|---|
| Cost and choice of model | [overview](README.md) | `routing-workflow`, `multi-agent`, `predictor` |
| Privacy | [PRIVACY.md](../../PRIVACY.md) | `observability`, `predictor`, `error-learning` |
| Memory | [error-learning](../error-learning/README.md) | `state-loop`, `overview` |
| Names | [skills](../skills/naming-table.md) | `doc-governance`, `engineering` |
| Git and worktrees | [multi-agent](../multi-agent/README.md) | `skills`, `routing-workflow` |
| Hand-off files | [multi-agent](../multi-agent/README.md); the format is described in [workflow-runtime.md](../routing-workflow/workflow-runtime.md#agent-hand-off-files) | `routing-workflow`, `predictor` |
| Knowledge delivered compared with knowledge used | [skills](../skills/README.md) | `error-learning`, `observability` |

## Answered questions

The last open questions were answered on 2026-12-24. The numbers stay, because other pages and notes refer to them.

| # | Question | Answer | Details |
|---|---|---|---|
| 1 | What evidence shows that one action met several obligations? | Evidence is needed only where a result goes to another agent or a person. One piece may support several obligations. | [routing-workflow](../routing-workflow/README.md) |
| 2 | What should V1 predict? | Nothing by a model. The next step and a fitting skill come from the work board, with a record of what followed. Model, cost and when to stop belong to V2. | [state-loop](../state-loop/README.md#a-fitting-skill-and-the-next-step) |
| 3 | Where does lasting memory belong? | In `experience-review`, for good decisions as well as failures. V1 has the rule; V2 automates it. | [error-learning](../error-learning/README.md) |
| 4 | Which usage tools stay? | Token-monitor for tokens and cost, the local records of Harness for skills. The AgentsView plan stops. | [observability](../observability/README.md#known-limits) |
| 5 | What counts as one completed phase? | A target confirmed by a check that can be repeated. The work board records it. | [state-loop](../state-loop/README.md#what-counts-as-one-completed-phase) |
| 6 | What stops documents from scattering? | A CI check, not built yet: a new document must be reachable from the page of its topic. | [doc-governance](../doc-governance/README.md#known-limits) |
| 7 | How are tests grouped, and how is a change in behavior detected? | The current test groups stay. A planned check will reject a commit type that triggers no release, such as `docs` or `chore`, when the commit changes behavior. | [engineering](../engineering/README.md#known-limits) |
| 8 | When is V1 complete? | When four paths have run on real work. Every other limit has a label. | [overview](README.md#when-v1-is-complete) |
| 9 | How does the work board move into V1? | V1 uses the board code behind the [shared commands](../adr/DIST-008-one-command-surface.md). The shipped hooks need no separate V2 hooks. | [state-loop](../state-loop/README.md#the-work-board) |
| 10 | Which source supports the claim about attention? | Several papers, with limits on what they measured. | [sources](sources.md#attention-at-the-start-and-the-end) |

No issue is closed because a page here covers it. The owner approves each one from a list.

# Topic Boundaries and Open Questions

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

## Open questions

1. **Merged steps:** what evidence shows that one action met several obligations?
2. **Prediction target:** should one prediction cover the skill, the model, moving the workflow forward and when to stop?
3. **Memory:** where does lasting workspace memory belong in the learning cycle? Should a periodic review also keep decisions that went well?
4. **Usage tools:** does token-monitor replace `codeburn`? What supplies skill statistics? Does the AgentsView plan ([#678](https://github.com/dyphn1/Harness-everything/issues/678) to [#681](https://github.com/dyphn1/Harness-everything/issues/681)) continue?
5. **Counting phases:** what counts as [one completed phase](../state-loop/README.md#what-counts-as-one-completed-phase) is settled. The work board (question 9) can record a check that is a command. A check of a document or a behavior that is not a command will be written on the card: what was confirmed, where the evidence is and who confirmed it. A person or an agent writes it, so it is counted apart from tool records. This is not built yet. Status blocks cannot, because of [#672](https://github.com/dyphn1/Harness-everything/issues/672).
6. **Documents:** what stops them from scattering again?
7. **Tests and releases:** what are the final test groups, and how is a change in behavior detected?
8. **V1 completion:** the [four paths](README.md#when-v1-is-complete) are settled. Which label does each other known limit get: fix in V1, accept, or move to V2?
9. **Work board:** the move is settled. V1 connects the board together with the code it depends on, behind the [shared commands](../adr/DIST-008-one-command-surface.md). The hooks deliver the current card and the machine's lessons ([error-learning](../error-learning/README.md#how-it-works-today)). Still to do: completed phases are counted, and the separate V2 hooks go away.
10. **Attention:** which published source supports the claim about the start and end of a context?

No issue is closed because a page here covers it. The owner approves each one from a list.

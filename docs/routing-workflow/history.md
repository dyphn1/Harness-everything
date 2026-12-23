# Routing and Workflow: History

What was tried, why it changed and what was removed. For the current behavior, see [README.md](README.md).

## First tiers and composed strategies

Routing began with a tier per prompt. Misrouted audits and benchmarks led to better signals, and the staged mode gained variants that could be combined with a workspace.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#24](https://github.com/dyphn1/Harness-everything/issues/24) | [Bug] Tier router misclassifies macro audits and benchmarks | 2026-08-31 |
| [#27](https://github.com/dyphn1/Harness-everything/issues/27) | [Enhancement] Upgrade fable-mode with Sonnet and Opus execution modes | 2026-08-31 |
| [#85](https://github.com/dyphn1/Harness-everything/issues/85) | feat(router): compose task-shaped workflows with Fable and multi-agent workspaces | 2026-12-02 |

## Budgets added, then removed

For two days the runtime enforced limits on iterations, replans and workers. The limits needed locks, probes and reset commands, and they could trap a session. They were removed, and the numbers became planning hints. Documents that still described the old limits were corrected afterwards.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#133](https://github.com/dyphn1/Harness-everything/issues/133) | feat(runtime): enforce workflow-plan iteration, revision, replan, and worker budgets | 2026-09-18 |
| [#190](https://github.com/dyphn1/Harness-everything/issues/190) | refactor(runtime): remove workflow hard locks and numeric budget enforcement | 2026-09-20 |
| [#197](https://github.com/dyphn1/Harness-everything/issues/197) | docs(fable-mode): fable-orchestrator says a 3rd replan is machine-blocked as replan-budget-exhausted — no such enforcement exists after #190 | 2026-09-20 |
| [#202](https://github.com/dyphn1/Harness-everything/issues/202) | docs(fable-mode): fable-orchestrator claims plan-consumer chunking and worker leases enforce maxWorkers; neither exists after #190 | 2026-09-20 |
| [#273](https://github.com/dyphn1/Harness-everything/issues/273) | decide: fable-mode "at most two replans" vs newer "advisory, never hard-stop" policy | 2026-10-07 |
| [#275](https://github.com/dyphn1/Harness-everything/issues/275) | decide: fable-discipline "HALTS execution immediately" vs harness-everything "semantic MUST is not hard blocking" | 2026-10-07 |

## Obligations and steps

Once nothing was enforced by counting, the strength of each rule had to be explicit. Skills and references moved from "matched by keyword" to "declared by the step that needs them".

| Issue | Subject | Closed |
| --- | --- | --- |
| [#217](https://github.com/dyphn1/Harness-everything/issues/217) | refactor(contract): classify Harness obligations as MUST / SHOULD / MAY | 2026-09-21 |
| [#297](https://github.com/dyphn1/Harness-everything/issues/297) | refactor(router): make workflow the default and load skills/references on demand per step | 2026-10-13 |
| [#326](https://github.com/dyphn1/Harness-everything/issues/326) | refactor(workflow): extract step-type registry and add doc-change step (split from #320 for #325) | 2026-10-17 |

## Router corrections

Repeated fixes for prompts that matched a word but not its meaning, including notifications and quoted text.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#168](https://github.com/dyphn1/Harness-everything/issues/168) | fix(router): background task notifications are routed as prompts and replace the workflow contract | 2026-09-18 |
| [#278](https://github.com/dyphn1/Harness-everything/issues/278) | fix(router): prompts containing "audit" route to Tier 3 with mutation-isolation and git/security guides | 2026-10-01 |
| [#332](https://github.com/dyphn1/Harness-everything/issues/332) | fix(router): audit cross-skill semantic intent and scope false positives | 2026-12-01 |
| [#558](https://github.com/dyphn1/Harness-everything/issues/558) | fix(router): #332 follow-up — CJK quote openers and fable prohibition verb parity | 2026-12-01 |
| [#631](https://github.com/dyphn1/Harness-everything/issues/631) | feat(router): route common activities to optional family bindings (diagnose, implement-plan, ideate, receive-review, finish-branch, browser-qa) | 2026-12-08 |
| [#664](https://github.com/dyphn1/Harness-everything/issues/664) | fix(cli): workflow-disposition &lt;command> --help still errors; agents cannot discover the closeout command | 2026-12-12 |

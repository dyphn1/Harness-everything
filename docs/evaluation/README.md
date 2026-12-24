# Evaluation

The main question is simple: does Harness help with real work from one month to the next? Daily observation and a monthly comparison answer it best. Public benchmarks are useful references, but a synthetic task differs from everyday engineering.

A monthly comparison cannot say **why** something changed, because models and tasks change too. A claim about a cause still needs a paired experiment.

## How it works today

| Question | Evidence | Where |
| --- | --- | --- |
| Does a mechanism keep its contract? | Mechanism test | [VERIFICATION.md](../../VERIFICATION.md) |
| Did a real host load and run it? | Preserved host session | [platform-capabilities.md](../hosts/platform-capabilities.md) |
| Does real work get cheaper from month to month? | Monthly comparison | [monthly-comparison.md](monthly-comparison.md) |
| Did it cause better behavior? | Paired runs, with and without it | [BENCHMARK_SOP.md](../../BENCHMARK_SOP.md) |
| What was measured so far? | Recorded results | [benchmarks/README.md](../../benchmarks/README.md) |
| Does a behavior still hold? | Behavior cases run on demand | `behavioral-evals/` |

A failed or unclear experiment is kept. It often shows a trade-off that a success hides.

## Known limits

- **Fix in V1:** The [monthly comparison](monthly-comparison.md) has a runbook but has not been made yet. The first one is planned for early February 2027.
- **Fix in V1:** [AGENTS.md](../../AGENTS.md) and [BENCHMARK_SOP.md](../../BENCHMARK_SOP.md) present paired benchmarks as the main evidence, not as a support.
- **Fix in V1:** The cost of [one completed phase](../state-loop/README.md#what-counts-as-one-completed-phase) is still unknown, because work had no cards before 2026-12-24.

What was tried before is in [history.md](history.md).

## Open work

| Issue | Subject |
| --- | --- |
| [#578](https://github.com/dyphn1/Harness-everything/issues/578) | perf(eval): deferred measurement gates from #271, #290 and #315 |
| [#231](https://github.com/dyphn1/Harness-everything/issues/231) | claude plugin eval sandbox doesn't fire UserPromptSubmit hook (+ pilot grader-design findings) |
| [#71](https://github.com/dyphn1/Harness-everything/issues/71) | test(behavioral): establish reproducible paired benchmark and statistical evidence |

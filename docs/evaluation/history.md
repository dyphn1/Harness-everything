# Evaluation: History

What was tried, why it changed and what was removed. For the current behavior, see [README.md](README.md).

## Learning to compare fairly

Early A/B plans could not separate the effect of a skill from everything else. Contaminated scenarios and missing controls were replaced with paired runs.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#3](https://github.com/dyphn1/Harness-everything/issues/3) | Naming collision: eval-framework (CI code) vs eval-harness (published skill) | 2026-08-28 |
| [#8](https://github.com/dyphn1/Harness-everything/issues/8) | Behavioral evals: on-demand only, no regression tracking, no CI strategy | 2026-08-28 |
| [#12](https://github.com/dyphn1/Harness-everything/issues/12) | Systematic skill testing hardening: YAML parser parity, negative controls, and workflow-level routing measurements across all 27 skills | 2026-08-29 |
| [#13](https://github.com/dyphn1/Harness-everything/issues/13) | 🔬 A/B Test Plan: 27 Skills Validation via Subagents | 2026-08-29 |
| [#21](https://github.com/dyphn1/Harness-everything/issues/21) | [Bug] A/B benchmarks do not provide valid causal skill evidence | 2026-08-31 |
| [#22](https://github.com/dyphn1/Harness-everything/issues/22) | [Bug] Pressure-scenario evaluation is contaminated and under-specified | 2026-08-31 |
| [#34](https://github.com/dyphn1/Harness-everything/issues/34) | test: add comparative behavior coverage for every skill | 2026-09-04 |
| [#52](https://github.com/dyphn1/Harness-everything/issues/52) | fix(behavioral-evals): claude engine trace only captures the final message, not tool calls | 2026-09-10 |
| [#56](https://github.com/dyphn1/Harness-everything/issues/56) | Triage old single-arm eval FAILs (Aug 23/27) and cases that have never been live-run | 2026-09-10 |

## Repairs to the measuring tools

After the hard limits were removed, many failures came from the fixtures and the analysis, not from the behavior under test.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#198](https://github.com/dyphn1/Harness-everything/issues/198) | fix(behavioral-evals): opencode-hardlock-live and the OpenCode paired-benchmark preflight require hardLock:true, which the plugin no longer produces | 2026-09-20 |
| [#253](https://github.com/dyphn1/Harness-everything/issues/253) | test(behavioral-evals): add validated setup fixture for worktree/submodule scenarios | 2026-11-02 |
| [#271](https://github.com/dyphn1/Harness-everything/issues/271) | perf(eval): measure retained-contract overhead after workflow-first #303 | 2026-12-01 |
| [#290](https://github.com/dyphn1/Harness-everything/issues/290) | perf(eval): validate demand-driven reference loading after #294/#303 | 2026-12-01 |
| [#308](https://github.com/dyphn1/Harness-everything/issues/308) | test(behavioral): Haiku profile lookup adds prose despite JSON-only request | 2026-11-03 |
| [#311](https://github.com/dyphn1/Harness-everything/issues/311) | test(behavioral): repair sessions pass loaded TDD steps without the required quality report | 2026-11-03 |
| [#312](https://github.com/dyphn1/Harness-everything/issues/312) | test(behavioral): staged linked-list repair invents a head-contract conflict | 2026-11-03 |
| [#313](https://github.com/dyphn1/Harness-everything/issues/313) | fix(benchmark): scalar controller output crashes the pilot trace analyzer | 2026-10-31 |
| [#314](https://github.com/dyphn1/Harness-everything/issues/314) | fix(benchmark): linked Fable fixture omits Claude hook settings | 2026-10-31 |
| [#315](https://github.com/dyphn1/Harness-everything/issues/315) | test(benchmark): native Codex JSON-only accounting misses cold-verifier usage | 2026-12-01 |
| [#318](https://github.com/dyphn1/Harness-everything/issues/318) | test(benchmark): TDD quality-gate flag matches tdd:quality text in binding evidence | 2026-10-31 |
| [#597](https://github.com/dyphn1/Harness-everything/issues/597) | fix(behavioral-evals): OpenCode V2 rejects --dir in paired/run/plugin runners | 2026-12-04 |
| [#605](https://github.com/dyphn1/Harness-everything/issues/605) | fix(behavioral-evals): case-validator fails on main — two case filenames do not match their ids | 2026-12-04 |

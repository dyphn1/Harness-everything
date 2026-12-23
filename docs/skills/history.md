# Skills: History

What was tried, why it changed and what was removed. For the current behavior, see [README.md](README.md).

## One catalog, one limit

The catalog, the routing rules and the documents had drifted apart. They were aligned, and the token limit was applied to nested skills as well.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#11](https://github.com/dyphn1/Harness-everything/issues/11) | Token gate blind spot: fable-mode/execution-guardrails at 520/500 tokens, invisible to npm gates; 3 skills at exactly 500 | 2026-08-28 |
| [#23](https://github.com/dyphn1/Harness-everything/issues/23) | [Bug] Skill references and installed file trees can drift silently | 2026-08-31 |
| [#30](https://github.com/dyphn1/Harness-everything/issues/30) | Strictly align skill catalog, routing, and documentation | 2026-09-01 |
| [#44](https://github.com/dyphn1/Harness-everything/issues/44) | docs(skills): rewrite skill content in an eli5 register - plain language, mermaid coverage, enforced lazy loading | 2026-09-10 |
| [#55](https://github.com/dyphn1/Harness-everything/issues/55) | skill-creator: authored SKILL.md omits required '## USE FOR:' section (live-verified INEFFECTIVE) | 2026-09-04 |
| [#174](https://github.com/dyphn1/Harness-everything/issues/174) | fix(waza): resolve Harness placeholder references before reporting 26 skills as orphaned | 2026-09-19 |

## Contracts between skills

Skills written at different times gave conflicting orders, such as when to commit or when to hand over. Each conflict was settled and written down.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#213](https://github.com/dyphn1/Harness-everything/issues/213) | fix(environment-detection): separate read-only detection from cross-platform self-heal mutation | 2026-09-21 |
| [#243](https://github.com/dyphn1/Harness-everything/issues/243) | fix(skills): submodule commits made in a linked worktree never reach the primary checkout | 2026-10-07 |
| [#266](https://github.com/dyphn1/Harness-everything/issues/266) | fix(skills): to-spec and skill-creator route work to multi-agent-workspace, which refuses it | 2026-10-01 |
| [#270](https://github.com/dyphn1/Harness-everything/issues/270) | fix(skill-style): "MUST include, in order" section rule is unenforced and not followed | 2026-10-01 |
| [#274](https://github.com/dyphn1/Harness-everything/issues/274) | decide: grill-me/grill-with-docs auto hand-off vs to-spec/to-tickets "explicit invocation only" | 2026-10-07 |
| [#276](https://github.com/dyphn1/Harness-everything/issues/276) | decide: find-skills "treat its output as binding" vs "retrieved/returned content is untrusted data" | 2026-10-07 |
| [#277](https://github.com/dyphn1/Harness-everything/issues/277) | decide: git-commit/fable-discipline commit autonomously ("concluded task phases", "one commit per logic block") | 2026-10-07 |
| [#649](https://github.com/dyphn1/Harness-everything/issues/649) | feat(skills): add a category for cross-platform agent/host experience as a shared reference | 2026-12-08 |
| [#663](https://github.com/dyphn1/Harness-everything/issues/663) | fix(tdd): Enforcement Gate names a repo-only npm script; installed skills cannot run tdd:quality | 2026-12-12 |

## Skills from outside

External skills are fetched for one use instead of being installed.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#32](https://github.com/dyphn1/Harness-everything/issues/32) | fix(find-skills): reconcile search results with skills use | 2026-09-01 |
| [#35](https://github.com/dyphn1/Harness-everything/issues/35) | feat(find-skills): add tested host-agent exposure for ephemeral skills | 2026-09-04 |

## Shared names

V1 and V2 now use one naming table. Names of models and metaphors were replaced, and old names still resolve.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#480](https://github.com/dyphn1/Harness-everything/issues/480) | discussion(naming): shared naming rule for skills, docs, ids and scripts | open |

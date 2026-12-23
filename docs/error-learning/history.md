# Error Learning: History

What was tried, why it changed and what was removed. For the current behavior, see [README.md](README.md).

## Reflection, first by force

A skill for finding root causes came first. A counter then forced a reflection after three failures. It misread failures and trapped work, so it was retired and reassessment became the choice of the agent.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#33](https://github.com/dyphn1/Harness-everything/issues/33) | feat(self-evolve): extract root causes from historical sessions | 2026-09-03 |
| [#54](https://github.com/dyphn1/Harness-everything/issues/54) | self-evolve: treatment persists nothing even with a stated root cause (live-verified INEFFECTIVE) | 2026-09-04 |
| [#124](https://github.com/dyphn1/Harness-everything/issues/124) | fix(rule-of-3): consume Claude PostToolUseFailure events | 2026-09-16 |
| [#167](https://github.com/dyphn1/Harness-everything/issues/167) | fix(rule-of-3): failure category matched against whole output misclassifies (e.g. file names containing 'denied') | 2026-09-18 |
| [#196](https://github.com/dyphn1/Harness-everything/issues/196) | docs(zoom-out): references still describe a permanent hard lock + human reset after re-trip (removed in #190) | 2026-09-20 |
| [#201](https://github.com/dyphn1/Harness-everything/issues/201) | docs(zoom-out): docs/workflows/zoom-out.md still says reset only after the second cycle (retired in #190) | 2026-09-20 |
| [#394](https://github.com/dyphn1/Harness-everything/issues/394) | feat(hooks): inject matching error-ledger lessons into agent context at the point of action | 2026-11-21 |

## A ledger that can be filled and matched

Lessons gained scope and retention rules, a way to collect them from an existing project, a local store for drafts, and a matcher that understands real shell commands.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#134](https://github.com/dyphn1/Harness-everything/issues/134) | feat(memory): enforce scoped retrieval, retention, and writer authorization | 2026-09-18 |
| [#477](https://github.com/dyphn1/Harness-everything/issues/477) | discussion(error-handling): bootstrap historical error knowledge when adopting Harness in established projects | 2026-11-27 |
| [#479](https://github.com/dyphn1/Harness-everything/issues/479) | feat(skills): bootstrap an initial error ledger from scattered project experience | 2026-11-20 |
| [#484](https://github.com/dyphn1/Harness-everything/issues/484) | error-ledger-bootstrap: measure candidate precision with labelled outcomes | 2026-12-01 |
| [#496](https://github.com/dyphn1/Harness-everything/issues/496) | feat(errors): local error occurrence log before ledger promotion (capture action) | 2026-12-01 |
| [#498](https://github.com/dyphn1/Harness-everything/issues/498) | feat(error-ledger-bootstrap): use the local occurrence store as a candidate source with provisional ids | 2026-11-25 |
| [#502](https://github.com/dyphn1/Harness-everything/issues/502) | feat(hooks): match git commit inside simple compound shell commands for ledger lessons | 2026-11-22 |
| [#518](https://github.com/dyphn1/Harness-everything/issues/518) | fix(hooks): ledger lesson matcher misses piped and redirected commands | 2026-11-24 |
| [#527](https://github.com/dyphn1/Harness-everything/issues/527) | follow-up(errors): local store id uniqueness, cross-host signatures, reader option guard (#496) | 2026-11-26 |
| [#532](https://github.com/dyphn1/Harness-everything/issues/532) | docs(error-ledger-bootstrap): make local-store first-promotion and packaged-scan prerequisites executable (#531) | 2026-11-26 |
| [#541](https://github.com/dyphn1/Harness-everything/issues/541) | follow-up(error-ledger-oracle): process-view site classifier treats some prose as paths | 2026-12-19 |
| [#545](https://github.com/dyphn1/Harness-everything/issues/545) | follow-up(error-ledger-bootstrap): memory site extraction still accepts suffixes from nested wrapper + markdown-link tokens | 2026-12-19 |
| [#633](https://github.com/dyphn1/Harness-everything/issues/633) | fix(self-evolve): define index status after a persisted lesson is observed regressed or superseded | 2026-12-06 |
| [#712](https://github.com/dyphn1/Harness-everything/issues/712) | errors-sync --check reports a current index.jsonl as stale on CRLF checkouts | 2026-12-22 |

## The error-handling map

The map records how each class of error is prevented. The missing `STATUS:` line was the first class to receive a mechanism.

| Issue | Subject | Closed |
| --- | --- | --- |
| [#473](https://github.com/dyphn1/Harness-everything/issues/473) | docs(error-handling): reconcile shipped E-0002 report-writer with stale proposed-only guidance | 2026-11-20 |
| [#474](https://github.com/dyphn1/Harness-everything/issues/474) | fix(errors): reconcile E-0019 path-containment lesson and remaining prefix-only test guards | 2026-11-20 |
| [#576](https://github.com/dyphn1/Harness-everything/issues/576) | docs(errors): record or skip the #438 audit ledger candidates | 2026-12-01 |

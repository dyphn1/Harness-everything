# Diagnosis Detail

Lazy-loaded detail for the `failure-diagnose` skill. Read it only when a diagnosis needs a probe log or an evidence record.

## Probe Log

Record every probe, including the ones that disprove a hypothesis.

| # | Change made | Command | Result | Factor isolated? |
| :--- | :--- | :--- | :--- | :--- |
| 1 | none (baseline) | `<repro command>` | fail 3 of 10 | — |
| 2 | fixed the random seed | `<repro command>` | fail 0 of 10 | yes: ordering depends on seed |

## Flaky Failures

- Run the same command at least 10 times and record the pass/fail count before and after each change.
- Compare a failing run with a passing run: environment variables, clock, ordering, shared state, parallelism.
- A cause is confirmed only when the factor that flips the result is removed or pinned and the failure rate drops.

## Hypothesis Statement

Use one sentence per hypothesis:

> If `<cause>` is the root cause, then `<control change>` should make the failure disappear, and `<disproving result>` would rule it out.

## Evidence Record Example

```text
Repro: npm test -- verification-remind (fails 3 of 10 runs)
Root cause: the stop gate reads a shared temp file that a parallel test rewrites.
Evidence: pinning the temp path per test (probe 2) reduced failures to 0 of 20.
Verification: verification-remind suite passes 20 of 20 under parallel and serial runs.
Status: confirmed
```

## Non-Code Failures

For CI jobs, scripts and services, the repro is the job's own command or a local equivalent. Capture the duration of each stage so a timeout can be attributed to one stage, not the whole job.

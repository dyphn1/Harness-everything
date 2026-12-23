# Workflow: Failure Diagnose

> Root-cause diagnosis for a failure, flaky result, or unexplained behavior whose cause is not yet known. It produces evidence first and a fix only after the cause is confirmed.

Source of truth: `failure-diagnose/SKILL.md`. Lazy-loaded detail: [`failure-diagnose/references/diagnosis-detail.md`](../../../skills/development/failure-diagnose/references/diagnosis-detail.md).

Diagnosis is selected by the router from keyword signals (for example "debug", "failure-diagnose", "flaky", "root cause"). It never forces a skill: the router offers `failure-diagnose` as a candidate step binding, and the agent resolves it when that step is active. A known fix still goes to `tdd`; a stalled investigation with no concrete failure goes to `approach-reassess`.

## 1. Skill Behavior Workflow

```mermaid
graph TD
  Failure[Failure or unexplained behavior] --> Repro[Reproduce with the smallest command]
  Repro --> Deterministic{Fails every run?}
  Deterministic -->|no, flaky| Count[Record pass/fail counts over repeated runs]
  Deterministic -->|yes| Isolate[Isolate the factor that changes the result]
  Count --> Isolate
  Isolate --> Hypothesis[State one hypothesis and its disproving result]
  Hypothesis --> Confirm{Control change removes the symptom?}
  Confirm -->|no| Isolate
  Confirm -->|yes| Hand[Hand a code fix to tdd; verify with change-verify]
```

## 2. Routing and Escalation Path

```mermaid
graph TD
  Signal[Keyword signal: debug, diagnose, flaky, root cause] --> Candidate[failure-diagnose candidate binding]
  Candidate --> Diagnose[failure-diagnose SKILL]
  KnownFix[Known fix with a failing test] --> Tdd[tdd SKILL]
  Stalled[Stalled work, no concrete failure] --> ZoomOut[approach-reassess SKILL]
  Diagnose -->|probes stop giving new evidence| ZoomOut
  Diagnose -->|cause confirmed| Tdd
```

## 3. Verification Check

- [ ] The repro command is recorded and was run more than once for flaky failures
- [ ] Every probe, including disproving ones, is recorded
- [ ] The root cause statement cites the evidence that confirms it
- [ ] A verification result is attached before the fix is called done
- [ ] No counter, lock or forced report was added; approach-reassess stays agent-chosen

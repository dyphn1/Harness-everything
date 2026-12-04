---
id: E-0043
signature: workflow-start-one-missing-field
class: tooling-friction
title: "Workflow start exposed one stage validation problem per call and the coordinator abandoned setup"
sites:
  - hooks/scripts/workflow-disposition.js
  - "Fable stage specification validation during workflow start (2026-11-12 audit)"
violates: unknown
scope: in
status: mechanism
mechanism_ref: ci/mechanism-440-stage-spec.test.js
episodes:
  - episode: 438-workflow-start-validation-loop
    feature: "#438 30-day usage audit"
    date: 2026-11-12
    closed: true
    rounds:
      - round: 0
        change: null
        review: "#438 audit finding 10 and #440 observation"
        result: "Three consecutive start calls surfaced an empty stage array, missing goal, and missing task in turn. The coordinator abandoned setup; no corrective change or closing review is evidenced."
      - round: 1
        change: "PR #615: shared harness-everything/scripts/stage-spec.js reports every structural error at once with a minimal example and lists unfilled fields as unavailable (report only); start and the fable-mode consumer share it"
        review: "independent Codex review R440 (P2 executed: overlap loop threw on a null writeSet entry) plus advisor witnesses"
        result: "Same-class gaps found inside the new validator."
      - round: 2
        change: "fe4b9c1b: overlap uses validated normalized paths; verifier guards non-array dependsOn"
        review: "focused re-review R440b: no findings; hosted CI green on 081e41f8"
        result: "Closed: one call now returns every gap."
---

## Cue

A stage specification fails validation and each retry reveals a different missing requirement.

## What happened

During the #438 audit, the workflow start diagnostic exposed one problem per call and gave no schema or valid example. The coordinator gave up after three calls. Two sandboxed workers also skipped plan/start as degraded. Their failures do not establish additional episodes of this validator class.

## Lesson

For structured stage setup, surface the missing requirements together or provide a valid specification before asking the operator to retry. The owner parked the implementation under #440 pending the #437 structured-output decision.

## Evidence

- Executed historical observation as recorded in [#438 finding 10](https://github.com/dyphn1/Harness-everything/issues/438) and [#440](https://github.com/dyphn1/Harness-everything/issues/440). Current runtime behavior was not replayed for this record.
- Mechanism (2026-12-05): PR #615, `ci/mechanism-440-stage-spec.test.js` (aggregated errors, unavailable fields, parallel-overlap and verifier guards through the validator, the CLI with a session fixture, and `prepareRun`).

---
id: E-0044
signature: packet-report-mode-mismatch
class: process
title: "Packet report instructions did not match the runner's report mode, so valid work came back REPORT_INVALID"
sites:
  - "coordinator packet Rules/Report sections (shared _common.md)"
  - scripts/dispatch.js
violates: "Codex runner contract: the worker must not write the report file; dispatch writes it from the final message."
scope: in
status: mechanism
mechanism_ref: ci/mechanism-610-runner-profiles.test.js
episodes:
  - episode: 1204-codex-report-self-write
    feature: "#443 R5 / P2-2 packets (stage-1204)"
    date: 2026-12-04
    closed: true
    rounds:
      - round: 0
        change: null
        review: "C8 dispatch result REPORT_INVALID on P443R5 and P443P22"
        result: "The shared _common.md told Codex workers to run `npm run report -- write --output .w/report.md`; dispatch then refused the self-written report although the work was correct, costing a manual recovery."
      - round: 1
        change: "PR #614: runner-profiles.json records reportMode per runner; `dispatch lint` flags REPORT_SELF_WRITE (codex) before dispatch, witnessed by the real dispatched packet fixture"
        review: "independent reviews R610a and R610b: no findings; hosted CI green"
        result: "Closed: the mismatch is caught before dispatch."
---

## Cue

A packet template is reused across runners (codex, agy, opencode) and states how the worker returns its report.

## What happened

On 2026-12-04 the shared packet rules told Codex workers to write `.w/report.md` themselves, but C8 dispatch owns the Codex report and refused it (`REPORT_INVALID`). The same evening the opposite slip appeared before dispatch: agy packets said "do not write the report" while the agy prompt requires the worker to write it; the coordinator's dry-run caught it before any run.

## Lesson

Report mode is a runner fact, not packet prose. Run `dispatch explain <runner>` when writing a packet and `dispatch lint --runner <r> --packet <p>` before dispatch.

## Evidence

- Executed: `ci/mechanism-610-runner-profiles.test.js` lints the real dispatched packet (`ci/fixtures/610-runner-profiles/P443R5-dispatched.md`) as `REPORT_SELF_WRITE` and the bare packet as clean (PR #614).
- Known gap: lint has no agy rule for the inverse case (agy packet forbidding the report file); recorded here, not mechanized.

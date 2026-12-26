---
id: E-0058
signature: test-time-limit-without-headroom
class: test-timing
title: "A test gave a child process 750 ms, and macOS alone needs up to 1.7 s for the first run of a new program"
sites:
  - "ci/team-worker-dispatch-behavior.test.js"
violates: "AGENTS.md: a RED test must fail for the stated reason"
scope: in
status: lesson
mechanism_ref: null
episodes:
  - episode: 741-first-run-on-macos
    feature: "dispatch suite"
    date: 2026-12-24
    closed: true
    rounds:
      - round: 0
        change: "comment on #392: the failure was put down to the load of the machine"
        review: "repeated runs on an idle Mac"
        result: "The suite still failed there: load was not the cause. 3 of 7 local runs failed."
      - round: 1
        change: "PR #741: rows that expect success get 10 s; rows that test a timeout keep their own 300 ms"
        review: "20 samples: the first run of a new file took 345 to 1,701 ms, the second 23 to 35 ms"
        result: "Closed. The failed release run of #738 has probably the same cause; its log does not show the duration."
---

## Cue

A test fails now and then on one system and passes when it runs again.

## What happened

The limit fitted a second run on a quick machine. The first explanation, a busy machine, was plausible and wrong.

## Lesson

- A row that expects success gets a generous limit. Only a row that tests the limit gets a short one.
- Measure the first run on each system, not the second.
- Before you call a failure load, repeat it on an idle machine.

## Evidence

- PR #741; #392.
- Another product of the owner had four failures of this class on Windows in the same two days.

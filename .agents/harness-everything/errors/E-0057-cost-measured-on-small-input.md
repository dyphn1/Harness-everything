---
id: E-0057
signature: cost-measured-on-small-input
class: performance
title: "A hook was fast on small input and held the session up on a long command or a large repository"
sites:
  - "hooks/scripts/action-gate.js"
  - "hooks/scripts/change-size-remind.js"
violates: "docs/hooks-safety: a hook must not hold up the work"
scope: in
status: lesson
mechanism_ref: null
episodes:
  - episode: 749-many-git-options
    feature: "#745 action gate rules"
    date: 2026-12-25
    closed: true
    rounds:
      - round: 0
        change: null
        review: "coordinator probe with long commands"
        result: "A git command with about 30 `-c` options kept the released hook busy for minutes: a pattern with exponential cost."
      - round: 1
        change: "1757e96e: every rule stays fast on long commands"
        review: "speed check in the test suite"
        result: "Closed."
  - episode: 755-scan-before-every-call
    feature: "large repository support"
    date: 2026-12-25
    closed: true
    rounds:
      - round: 0
        change: null
        review: "measured in the VS Code source"
        result: "`git status` before every tool call cost 0.58 s each time."
      - round: 1
        change: "b1e8f556: after a slow scan, wait 20 times as long"
        review: "two independent reviews"
        result: "Parallel calls and clock changes broke the wait."
      - round: 2
        change: "0efc80bb: keep the wait under parallel calls and clock changes"
        review: "review and a Windows runner"
        result: "Closed."
  - episode: 766-index-memory
    feature: "memory of the predictor resident"
    date: 2026-12-26
    closed: false
    rounds:
      - round: 0
        change: null
        review: "coordinator measurement with `footprint`"
        result: "3.7 MB of index text became about 900 MB of Python objects. `ps` showed 18 MB, because the rest was swapped out."
      - round: 1
        change: "PR #766: packed arrays"
        review: "858 texts score exactly the same"
        result: "1,054 to 333 MB on macOS; the review is open."
---

## Cue

Code runs at every tool call, stays resident, or uses a pattern with nested repetition, and it was tried only in this repository.

## What happened

All three were correct and quick on the input at hand. Their cost grew with the length of a command, the size of a repository or the number of stored texts.

## Lesson

- Measure at the largest realistic input before release: a command of 20 KB, a repository of the size of VS Code, the real model files.
- Measure memory with `footprint -p` or the peak memory footprint of `/usr/bin/time -l` on macOS. The resident size hides swapped memory.
- Put the measurement in a test with a limit where it can be stable.

## Evidence

- PR #749, PR #755, PR #766.
- Related: E-0017 has the same root for training budgets.

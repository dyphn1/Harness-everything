---
id: E-0056
signature: health-check-calls-normal-state-broken
class: diagnosis
title: "A health check knew one way of installing, called every other way broken and named a repair that did harm"
sites:
  - "skills/workflow/harness-everything/scripts/session-bootstrap.js"
  - "skills/workflow/harness-everything/scripts/install-repair.js"
  - "scripts/install-verify.js"
violates: "docs/overview: Harness shows the agent where it is"
scope: in
status: lesson
mechanism_ref: null
episodes:
  - episode: 759-hook-with-argument
    feature: "#758 self-repair of Claude hooks"
    date: 2026-12-25
    closed: true
    rounds:
      - round: 0
        change: "67584612: a registered hook command got an argument"
        review: "hosted CI runs 51803013896 and 51804518532"
        result: "The self-repair read the argument as part of the path, called a working hook stale and could never repair it."
      - round: 1
        change: "2625eb17 and ed85acdd: read the script from its quotes"
        review: "advisor review found a folder name that still cut the path short"
        result: "Closed."
  - episode: 761-plugin-install
    feature: "#761 advice at every session start"
    date: 2026-12-25
    closed: true
    rounds:
      - round: 0
        change: null
        review: "coordinator reading of live sessions"
        result: "The check looked only for project settings. With the plugin installed it reported missing parts at every start; its repair command registers 32 hooks a second time."
      - round: 1
        change: "PR #762: no advice when the hook runs from the installed plugin"
        review: "reproduced in a scratch project before and after"
        result: "Closed."
  - episode: 767-verify-install
    feature: "verify-install after --hermes and --no-skills"
    date: 2026-12-26
    closed: false
    rounds:
      - round: 0
        change: null
        review: "two independent checks of 1.28.0 (Sol, Neon)"
        result: "An install that had just succeeded was reported as not installed, because the list of places lacked one host and knew only installs with skills."
      - round: 1
        change: "PR #767: every host is in the list, and an install without skills is recognised by its hooks and rules"
        review: "tests for each way of installing"
        result: "Fixed on the branch; the review is open."
---

## Cue

A check reports a missing or broken part and suggests a repair.

## What happened

Each check described the one setup its author had. A supported setup that looked different counted as damage. An agent that follows such advice changes a working installation.

## Lesson

- List every supported way of installing before writing the check, and give each one a test that expects silence.
- Not set up, not enabled and broken are three different answers.
- Run the suggested repair on a healthy installation: it must change nothing.

## Evidence

- #758, #761; PR #759, PR #762, PR #767.
- Another product of the owner had four cases of the same class on the same days.

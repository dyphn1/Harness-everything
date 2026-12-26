---
id: E-0054
signature: host-guessed-from-inherited-variables
class: split-decision
title: "The action gate guessed its host from inherited variables, so no rule applied to a Codex that Claude Code had started"
sites:
  - "hooks/scripts/codex-action-gate.js"
  - "hooks/scripts/lib/telemetry.js"
  - "hooks/scripts/lib/observations.js"
  - "hooks/scripts/lib/harness-state.js"
violates: "docs/hooks-safety/gate-rules.md: Codex stops a matching call"
scope: in
status: mechanism
mechanism_ref: ci/action-gate-commands.test.js
episodes:
  - episode: 750-codex-started-by-claude
    feature: "#750 action gate of dispatched Codex workers"
    date: 2026-12-25
    closed: true
    rounds:
      - round: 0
        change: null
        review: "live check with Codex 0.180.0"
        result: "Codex inherited CLAUDECODE. The gate answered `ask`, which Codex does not support, and the call ran. Every rule was affected."
      - round: 1
        change: "46e94e24: the Codex entry point names its host itself"
        review: "independent review"
        result: "The normal path was closed. Broken and late hook input still passed."
      - round: 2
        change: "ffad3b33: stop a call whose hook input is broken or late"
        review: "review and the packaged copy checked"
        result: "Closed for the gate. Three files that only write labels still guess (#751)."
---

## Cue

Code decides by host, and one host can start another.

## What happened

A variable that says "this is Claude Code" is true for every process below it. The gate worked in a terminal and in its tests, and did nothing in the one setup that used it most: workers started by the coordinator.

## Lesson

- An entry point that belongs to one host names that host itself.
- Test it with the variables of the other host set.
- Test broken, late and empty input as well as the normal path: a guard that cannot read its input has to stop.

## Evidence

- #750, #751; PR #752.

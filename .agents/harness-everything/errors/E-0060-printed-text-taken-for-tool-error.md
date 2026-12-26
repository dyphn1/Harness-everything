---
id: E-0060
signature: printed-text-taken-for-tool-error
class: diagnosis
title: "Text that a failed command only printed switched off valid lessons"
sites:
  - "v2/lib/core.js"
  - "v2/lib/experience.js"
violates: "docs/error-learning: a lesson is switched off by a counter-example"
scope: in
status: open
mechanism_ref: null
episodes:
  - episode: 754-five-lessons-silent
    feature: "#754 counter-examples of lessons"
    date: 2026-12-19
    closed: false
    rounds:
      - round: 0
        change: null
        review: "coordinator, found on 2026-12-25"
        result: "The whole output of a failed command is searched for a phrase such as \"command not found\" and for a flag of a delivered lesson. A command that printed the lessons themselves switched off five valid ones in one repository. They stayed silent for six days, because nothing reports a lesson that was switched off."
---

## Cue

Code draws a conclusion about a tool from the output of some command.

## What happened

Reading a log, a source file or the lessons themselves provides both parts of the match. The code does not ask which command failed, or whether the text is its error message or its data.

## Lesson

- Bind the message to the command that the conclusion is about.
- Take the error message, not everything that was printed.
- Report every automatic switch-off with its reason.

## Evidence

- #754, open. V2 hooks write the state; the shipped delivery reads it.

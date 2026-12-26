---
id: E-0055
signature: guard-believes-model-written-input
class: trust-boundary
title: "The action gate believed a field that the model writes, so a delete that called itself a read passed"
sites:
  - "hooks/scripts/action-gate.js"
violates: "AGENTS.md: explicit permission boundaries remain independent contracts"
scope: in
status: mechanism
mechanism_ref: ci/action-gate.test.js
episodes:
  - episode: 746-self-declared-read
    feature: "#745 check of every gate rule"
    date: 2026-12-25
    closed: true
    rounds:
      - round: 0
        change: null
        review: "coordinator ran every rule with examples"
        result: "An `action_descriptor` inside the tool input could turn a delete, publish, deploy, send or update into a read."
      - round: 1
        change: "48a028c6: a declaration in the input can make the gate stricter, never looser"
        review: "independent review"
        result: "A claim could still relabel an action that the host had named, and the pull request exception ignored a stricter claim."
      - round: 2
        change: "f269a76a: the trusted action stays when the model claims another"
        review: "48 cases compare six tools with and without the declaration"
        result: "Closed. No misuse was seen; the hole was found by the check."
---

## Cue

A guard reads a field that the guarded side can write.

## What happened

The field was meant to describe an action more exactly. Nothing separated who had written it: the host or the model.

## Lesson

- For each field that a guard reads, name who writes it.
- What the guarded side writes may only make the decision stricter.
- Run every rule once with real examples. This hole was old, and no test looked for it.

## Evidence

- #745; PR #746; `docs/hooks-safety/gate-rules.md`.

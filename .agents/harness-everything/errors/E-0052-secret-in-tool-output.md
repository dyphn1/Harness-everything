---
id: E-0052
signature: secret-in-tool-output
class: secret-exposure
title: "Commands of the coordinator printed live API keys into the transcript through a process list and a dumped hook event"
sites:
  - "v2/hooks/claude-code.js and v2/hooks/codex.js (events carried the whole process environment)"
  - "coordinator shell commands that list processes with their arguments"
violates: "Standing owner rule: secrets never leave the machine or enter a transcript"
scope: in
status: mechanism
mechanism_ref: ci/hooks-secret-mask-security.test.js
episodes:
  - episode: process-list-with-arguments
    feature: "monitoring of dispatched agents"
    date: 2026-11-24
    closed: false
    rounds:
      - round: 0
        change: null
        review: coordinator
        result: "A process list that printed command lines showed one key. It happened again on 2026-12-24. The answer both times was a written rule, which did not cover the next command."
  - episode: dumped-hook-event
    feature: "#757 debugging of the lesson delivery"
    date: 2026-12-25
    closed: false
    rounds:
      - round: 0
        change: null
        review: owner
        result: "Printing a hook event with JSON.stringify showed three keys, because the event held process.env. The owner deleted the keys and asked for a mechanism."
---

## Cue

A command prints something whose content you do not control: a process list, an object, an environment, a configuration file.

## What happened

Three times in five weeks a harmless looking command showed live keys. None of them read a secret file, so no rule about commands would have stopped them. Two written rules did not help either.

## Lesson

- Check the output, not the command. `hooks/scripts/secret-mask.js` hides secret values before the model reads them.
- Do not put the environment into an object that someone may print. The hook events no longer carry it.
- The output of a failed command cannot be replaced on Claude Code. Treat a key shown there as exposed.

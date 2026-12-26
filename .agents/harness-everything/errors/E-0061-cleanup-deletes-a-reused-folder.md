---
id: E-0061
signature: cleanup-deletes-a-reused-folder
class: data-loss
title: "Uninstall deleted the project's .harness folder as a leftover of old versions, although projects keep their lessons there today"
sites:
  - "scripts/harness-install.js"
violates: "README: uninstall removes what Harness installed"
scope: in
status: lesson
mechanism_ref: null
episodes:
  - episode: 767-uninstall-project-lessons
    feature: "uninstall"
    date: 2026-12-26
    closed: false
    rounds:
      - round: 0
        change: null
        review: "coordinator, reading the code and then in a scratch project"
        result: "`harness uninstall` removed `.harness/` with `experiences/` and `verify.json`. Every version up to 1.28.0 that stores lessons there does this. No loss at a user is known."
      - round: 1
        change: "PR #767: only the old parts, `skills/` and `manifest.json`, are removed"
        review: "a test that failed before the change"
        result: "Fixed on the branch; not released yet."
---

## Cue

A cleanup deletes a folder by its name.

## What happened

The folder belonged to Harness alone when the cleanup was written. Later it became the place for lessons and settings that a project commits. The cleanup stayed as it was.

## Lesson

- Delete what a manifest records, or files that carry a mark, never a whole folder by name.
- When a path gets a new use, search for every place that deletes it.
- Test each uninstall with content of the user in every folder it touches.

## Evidence

- PR #767.
- Related: E-0014.

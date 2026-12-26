---
id: E-0059
signature: edited-the-generated-copy
class: process
title: "A fix went into a generated copy instead of its source, and three suites and the consistency gate failed"
sites:
  - "scripts/lib/verification-contract.js"
  - "skills/workflow/harness-everything/scripts/lib/verification-contract.js"
violates: "AGENTS.md: distribution manifests are generated facts"
scope: in
status: mechanism
mechanism_ref: ci/consistency-check.js
episodes:
  - episode: 755-verification-contract
    feature: "go and cargo checks"
    date: 2026-12-25
    closed: true
    rounds:
      - round: 0
        change: "go and cargo commands were added to one of two equal files"
        review: "`verify:all --fast`"
        result: "Three suites and the consistency gate failed."
      - round: 1
        change: "bdb18b11: the change is in the source file"
        review: "the failed suites and the gate again"
        result: "Closed."
---

## Cue

Two files in the repository have the same content.

## What happened

The file that was open was the copy. Nothing in it says so.

## Lesson

- Search for a second file of the same name before you edit, and find out which one is made from the other.
- A copied file should name its source in its first lines.

## Evidence

- PR #755, commit bdb18b11.

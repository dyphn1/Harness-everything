---
id: E-0049
signature: acceptance-packet-omits-ci-gates
class: process
title: "A paired acceptance packet listed only light gates, so both reviewers passed a head whose hosted CI was red"
sites:
  - "coordinator acceptance/review packet Verification section"
  - ".worktrees/packets/stage-1213-669-acceptance/P-669-accept.md (local)"
violates: "Coordinator dispatch rule: verification commands must include the CI-equivalent gates, not only unit tests."
scope: in
status: lesson
mechanism_ref: null
episodes:
  - episode: 669-paired-acceptance
    feature: "PR #669 paired Luna/OpenCode acceptance"
    date: 2026-12-13
    closed: true
    rounds:
      - round: 0
        change: null
        review: "Luna (gpt-6-luna high) and OpenCode (hy4-flash-free) reports, both STATUS: DONE"
        result: "Gate row A8 asked for consistency, references, portability, collision and skill-isolation only. Both arms reported A8 PASS at `ba4ff95e`. Hosted self-regression was red on ubuntu and macOS (`mechanism-2s-tdd-quality`), and runtime-floor was red too."
      - round: 1
        change: "Coordinator read the exact-head CI logs, reproduced the failure locally, and added it to the verdict as a blocking finding."
        review: "coordinator executed check; PR #669 comment 7673352846"
        result: "The wrong ACCEPT was never posted. The fix packet's gate list named every ci/ test that reads the file."
---

## Cue

You are writing a read-only acceptance or review packet for a PR, especially a paired one where several arms get the same packet.

## What happened

The PR #669 acceptance packet gave both arms a docs-flavoured gate list and left out `npm test`. Both arms passed the item on the gates they were given. The real regression was a SKILL.md sentence pinned by a mechanism test, and only `npm test` (hosted self-regression) exercises that test. The coordinator's own CI read caught it before a wrong ACCEPT was posted.

## Lesson

- An acceptance packet's gates include `npm test` or `verify:all --fast`, even for a "docs-only" diff that edits a SKILL.md or reference that tests read.
- Pairing arms does not cover the packet's blind spots: every arm inherits the same gate list.
- Before posting any verdict, read hosted CI on the exact head yourself.

## Evidence

- PR #669, hosted CI run 49114826392 (red) at `ba4ff95e`; run 49118562607 (green) at `9fde56e0`.
- PR #669 comments 7673352846 (acceptance with the blocking finding) and 7674041913 (follow-up).

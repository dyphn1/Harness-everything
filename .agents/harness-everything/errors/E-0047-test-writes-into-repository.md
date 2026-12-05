---
id: E-0047
signature: test-writes-into-repository
class: test-isolation
title: "A fixture helper wrote its Core stub into whatever root it was given, and one case passed the repository root, so every run overwrote the real Core SKILL.md"
sites:
  - ci/mechanism-590-bindings.test.js
violates: 'AGENTS.md: "Changes here ship to real agent sessions" (a test run must leave tracked files unchanged)'
scope: in
status: lesson
mechanism_ref: null
episodes:
  - episode: 590-bindings-core-overwrite
    feature: "#590 round 4 (PR #617)"
    date: 2026-12-05
    closed: true
    rounds:
      - round: 0
        change: "r4b made `withArtifact()` always add a Core skill so positive fixtures pass the new Core admission"
        review: "r4b worker gates: `npm test` and `test:plugin:openai` failed on packaged drift of `skills/workflow/harness-everything/SKILL.md`, which now read `description: fixture`; the worker left it as an unexplained handoff"
        result: "The coordinator bisected the touched suites in a clean worktree: only `mechanism-590-bindings` dirtied the tree. One case calls `withArtifact(<repository root>, 'source', …)`, so the helper overwrote the repository's own Core."
      - round: 1
        change: "`94a2aa5b`: `withArtifact()` adds Core only when it is absent"
        review: "suite green under macOS alias and canonical TMPDIR with `git status` clean afterwards; rv-r4 review ran the touched suites and confirmed a clean tree; fresh-clone gates on `b9415232`"
        result: "Episode closed."
---

## Cue

A test helper writes fixture files into a root passed by its caller, and any caller can pass the repository (or package) root instead of a temp directory.

## What happened

On 2026-12-05 a round-4 fixture change made a shared helper write a stub Core `SKILL.md`. One existing case reused the helper on the real repository root, so each run replaced the shipped Core skill with fixture text. Downstream gates failed far from the cause (packaged drift, installer eval), and a worker reported them as unrelated.

## Lesson

- Fixture setup writes only inside a test-owned fixture root (a temp directory the test created). Real repository and package roots are read-only for fixture setup: never write there, not even create-if-absent. A missing tracked file there must stay missing (or fail the test), never be synthesized.
- `94a2aa5b` is the incident-specific fix (do not overwrite an existing Core). It is not a complete isolation guarantee: the helper still accepts the repository root and could create a missing Core there.
- After running the touched suites, check `git status --short`; a dirty tracked file means a test writes into the checkout. Reviewer packets ask for this check.
- A worker's "unexpected change to a file outside my write-set" is a finding to bisect before integration, not a handoff to ignore.

## Evidence

- Incident-specific fix `94a2aa5b` (no overwrite of an existing Core), merged in PR #617 (`a718670e`); described in https://github.com/dyphn1/Harness-everything/pull/617#issuecomment-7439058721

---
id: E-0046
signature: test-pins-branch-internal-object
class: test-coupling
title: "A test read a branch-internal commit with git show, so a history rewrite and candidate-only clones made it fail"
sites:
  - ci/mechanism-590-providers.test.js
  - "coordinator probe clones (git clone --no-local without refs/remotes/origin/main)"
violates: 'AGENTS.md: "CI runs Node.js 24 on Ubuntu/Windows/macOS" (tests must pass from a normal checkout of the candidate)'
scope: in
status: lesson
mechanism_ref: null
episodes:
  - episode: 590-providers-pinned-sha
    feature: "#590 topic layout (PR #617)"
    date: 2026-12-05
    closed: true
    rounds:
      - round: 0
        change: null
        review: "hosted run 47500920612 at `c23f9dd7` (A1)"
        result: "`ci/mechanism-590-providers.test.js` compared CLI output with `git show e1f57812:<script>`. A filter-branch subject rewrite had dropped that object from the pushed history, so hosted checkouts failed; local clones still passed because old objects or sibling branches supplied it."
      - round: 1
        change: "fa1: fixed CLI contract assertions (match, out-of-set, malformed, non-repository) instead of `git show`"
        review: "fa1 (`980e7ebc`) RED in a `--no-local --single-branch --no-tags` clone without the object, GREEN after; negative control (`ALLOWED`→`BROKEN`) fails"
        result: "episode closed; later fresh-clone gates on `07859710` and `e092ed03` passed."
---

## Cue

A test, fixture or probe reads a commit, tag or ref that only exists on a working branch, or a probe clone is used to validate a branch.

## What happened

On 2026-12-05 the #590 branch history was rewritten with filter-branch to fix commit subjects after a test already pinned one of its commits. Hosted CI failed on the missing object. Separately, `git clone --no-local` probe clones lack `refs/remotes/origin/main`, so base-relative suites in them fail or compare against nothing until the ref is added.

## Lesson

- **Invariant:** a test depends only on its stable checkout and artifact contract. It never reads Git objects or refs that are not guaranteed there; branch-internal commits, sibling branches and reflog may be missing from candidate-only or shallow clones whether or not history was rewritten.
- Use a deterministic oracle (fixed contract assertions) or an explicitly supplied, provenance-pinned fixture or ref.
- Probe clones that run base-relative suites must supply the base explicitly (`git update-ref refs/remotes/origin/main <sha>`), and portability proof uses a `--no-local --single-branch` clone.

## Evidence

- #617 A1 discussion: https://github.com/dyphn1/Harness-everything/pull/617#issuecomment-7437012563
- Hosted run 47500920612 at `c23f9dd7`; fix `980e7ebc` (fa1); summary with RED/GREEN and negative control: https://github.com/dyphn1/Harness-everything/pull/617#issuecomment-7437749800

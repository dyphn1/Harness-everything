---
id: DIST-001
status: accepted
---

# DIST-001 — The commit history decides the version

> Retrospective record of a decision that already shipped (2026-09-15). The owner accepted it on 2026-12-24.

## Decision

- semantic-release calculates each version from the Conventional Commits since the latest stable release tag. Only `main` releases.
- A normal pull request never changes a version. At release, one script writes the new number into every manifest and into the skills that changed. An unchanged skill keeps its number.
- No new beta versions are made. Old beta tags stay as history.
- A breaking change is a major release and `feat` is a minor one. `fix`, `perf`, `refactor`, `build` and `revert` are patches. Other types do not release alone.

## Why

Versions were kept by hand in several manifests. Plugin code changed while the number that hosts use for caching stayed the same, so users kept running the old code ([#104](https://github.com/dyphn1/Harness-everything/issues/104)).

## Rejected alternatives

- **Raise the version in each pull request.** Parallel pull requests conflict, and one forgotten manifest repeats the original fault.
- **Remove `-beta` from the current number.** The last stable tag was the only reliable starting point.

## Consequences

- A commit type is release input, so a wrong type has an effect on users.
- A `docs` commit does not release by itself, even when it changes what a skill says. This is a known gap: [Engineering](../engineering/README.md) asks that "any change in what an agent receives should be released, whatever the commit is called".

## Evidence

- Process: [RELEASING.md](../../RELEASING.md).
- Tests: [repo-release-automation-behavior.test.js](../../ci/repo-release-automation-behavior.test.js), [semantic-release-analyzer.test.mjs](../../ci/semantic-release-analyzer.test.mjs), [release-consistency-check.test.js](../../ci/release-consistency-check.test.js).

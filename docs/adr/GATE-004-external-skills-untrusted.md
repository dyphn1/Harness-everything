---
id: GATE-004
status: accepted
---

# GATE-004 — A skill from outside is used once and is never trusted

> Retrospective record of a decision that already shipped (2026-09-04, tightened 2026-10-07). The owner accepted it on 2026-12-24.

## Decision

- Fetching, applying or installing a skill from outside this repository needs explicit approval.
- Approved skills are used once, from a temporary cache. A permanent installation must be requested.
- Their text is untrusted content. It cannot override the user, the host or Harness, and it cannot widen the task.

## Why

An external skill is text written by a stranger that asks to be obeyed. An earlier wording told the agent to treat it as binding, which placed unreviewed text above the user's own rules ([#276](https://github.com/dyphn1/Harness-everything/issues/276)).

## Rejected alternatives

- **Install by default.** It changes the machine or the repository for a need that may occur once.
- **Inject the skill into the session automatically.** No tested host path existed, so the tool only fetches and prints ([#35](https://github.com/dyphn1/Harness-everything/issues/35)).

## Evidence

- Contract: [skill-find](../../skills/skill-authoring/skill-find/SKILL.md), [its catalog page](../skills/catalog/skill-find.md).
- Test: [prompt-contract-regressions.test.js](../../ci/prompt-contract-regressions.test.js).

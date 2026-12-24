---
id: SONE-002
status: proposed
---

# SONE-002 — Training data comes from daily use and stays private

> Retrospective record of a decision that already shipped (2026-09-27).

## Decision

- Each turn can become one training record: the prompt, the end of the message before it, the label the agent writes at the end of its message, and counts of what it did.
- Recording is on by default. `HARNESS_OBSERVATIONS=off` turns it off.
- Records are stored under the user's home directory, outside every project, with email addresses and home paths removed.
- Prompts, labels, model weights and the search index stay in private storage. This repository contains only the method.
- The label records a judgement after the work. It never changes routing in that turn and never blocks it.

## Why

There were too few good examples, and labels made afterwards by another model lacked the context of the session. Daily work produces both at little extra cost ([observations.md](../predictor/observations.md)). The search index contains real prompts, so it is as private as they are ([#567](https://github.com/dyphn1/Harness-everything/issues/567)).

## Rejected alternatives

- **Off by default.** Too little data would arrive. The owner chose on by default with a clear way to turn it off, because the plugin also ships to other people.
- **A fixed rule for the tier, such as the number of files changed.** The owner rejected it; the counts are only used to find contradictions.

## Limits

- Private does not mean that nothing leaves the machine. When the owner starts a training cycle, the label step sends prompt text to a hosted model, and the optional Colab step uploads training data to a hosted machine.
- An agent sees the router's suggestion first and may copy it. Both are stored so that this can be measured.

## Evidence

- Rules: [PRIVACY.md](../../PRIVACY.md), [cycle.md](../predictor/cycle.md).
- Tests: [predictor-observations-behavior.test.js](../../ci/predictor-observations-behavior.test.js), [state-home-isolation-security.test.js](../../ci/state-home-isolation-security.test.js).

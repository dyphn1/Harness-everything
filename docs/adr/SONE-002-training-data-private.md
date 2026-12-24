---
id: SONE-002
status: accepted
---

# SONE-002 — Training data comes from daily use and stays private

> Retrospective record of a decision that already shipped (2026-09-27). The owner accepted it on 2026-12-24.

## Decision

- Each turn can become one training record: the prompt, the end of the message before it, the label the agent writes at the end of its message, and counts of what it did.
- Recording is on by default on Claude Code, Codex and OpenCode. `HARNESS_OBSERVATIONS=off` turns it off.
- Records are stored under the user's home directory by default, outside every project. Email addresses and home paths are removed; other secrets are not.
- The text expires after 180 days and is no longer read. It is deleted once no active record uses it. Labels, counts and search terms taken from the prompt are kept.
- Prompts from real use, their labels and the weights trained on them never enter this public repository. It holds the method, and test sets written or reviewed for publication.
- The label records a judgement after the work. It never changes routing in that turn and never blocks it.

## Why

There were too few good examples, and labels made afterwards by another model lacked the context of the session. Daily work produces both at little extra cost ([observations.md](../predictor/observations.md)). The nearest-neighbour part of the model contains real prompts too, so it is as private as they are ([#567](https://github.com/dyphn1/Harness-everything/issues/567)).

## Rejected alternatives

- **Off by default.** The owner decided on 2026-09-27 to collect by default. The way to turn it off exists because the plugin also ships to other people ([observations.md](../predictor/observations.md#owner-decisions-2026-09-27)).
- **A fixed rule for the tier, such as the number of files changed.** The owner rejected it; the counts are only used to find contradictions.

## Limits

- Private does not mean that nothing leaves the machine. When the owner starts a training cycle, the label step sends prompt text to a hosted model, and the optional Colab step uploads training data to a hosted machine.
- An agent sees the router's suggestion first and may copy it. Both are stored so that this can be measured.

## Evidence

- Rules: [PRIVACY.md](../../PRIVACY.md), [cycle.md](../predictor/cycle.md).
- Tests: [predictor-observations-behavior.test.js](../../ci/predictor-observations-behavior.test.js), [state-home-isolation-security.test.js](../../ci/state-home-isolation-security.test.js).

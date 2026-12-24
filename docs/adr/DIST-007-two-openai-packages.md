---
id: DIST-007
status: accepted
---

# DIST-007 — The local Codex plugin and the public skills package are separate

> Retrospective record of a decision that already shipped (2026-09-14). The owner accepted it on 2026-12-24.

## Decision

- Two packages exist for OpenAI products. The local plugin carries skills and lifecycle hooks. The public package carries skills only.
- Both come from the same source ([DIST-002](DIST-002-one-source-generated-packages.md)).
- A claim about one never supports a claim about the other. The public package still gives the agent the instructions of the skills, but it installs no hooks: no automatic reminders, no recording and no permission gate.

## Why

The public submission flow of OpenAI accepts a plugin with skills only. If both packages were described as one, public users would expect protections that they do not have ([openai-plugin.md](../hosts/openai-plugin.md#evidence-boundary)).

## Rejected alternatives

- **Publish only the public package.** Local users would lose the hooks. This is retrospective reasoning; no discussion of it is recorded.

## Limits

- Approval and live behavior of the public package are unverified ([#75](https://github.com/dyphn1/Harness-everything/issues/75)).

## Evidence

- Build: [openai-submission-build.js](../../scripts/openai-submission-build.js), [runbook](../../submission/openai/README.md).
- Tests: [openai-plugin-submission.test.js](../../ci/openai-plugin-submission.test.js), [openai-plugin-package.test.js](../../ci/openai-plugin-package.test.js).

---
id: SONE-001
status: accepted
---

# SONE-001 — The predictor scores options, it never authorizes

> Retrospective record of a decision that already shipped (2026-09-22, extended 2026-11-30). The owner accepted it on 2026-12-24.

## Decision

- The predictor is a small local model that scores a fixed list of options. It writes no text, plans no workflow and approves no action.
- It is off by default. A person must install a model, activate it and choose `live` mode.
- In `live` mode, explicit choices by the user and the minimum tier set by the rules come first. The predictor comes next, and the keyword router is used when it is missing or unsure.
- Test scores inform the owner. They do not switch a model on or off.
- The earlier model is kept so that the owner can return to it.

## Why

Keyword rules kept growing and still misread text, above all text that one agent writes for another. Asking a large model to route every prompt costs too much ([#233](https://github.com/dyphn1/Harness-everything/issues/233)). A small model is cheap but can be wrong with high confidence, so it must not be able to weaken a safety rule.

## Rejected alternatives

- **Use the published `cua-s1-forms` model as it is.** It was made for forms. On sixteen Harness prompts it made errors with more than 0.99 confidence.
- **Use the larger Laya model at run time.** It served as a teacher, and its training later stopped ([#255](https://github.com/dyphn1/Harness-everything/issues/255)).
- **Activate automatically when the scores pass.** The owner judges by results on real cases over time ([#567](https://github.com/dyphn1/Harness-everything/issues/567)).

## Limits

- It suggests validity, intent and tier only: no next step, skill or cost.
- It marks too many valid prompts as invalid ([#570](https://github.com/dyphn1/Harness-everything/issues/570)).

## Evidence

- Contract: [routing.md](../predictor/routing.md). Runbook: [cycle.md](../predictor/cycle.md).
- Tests: [predictor-contract-behavior.test.js](../../ci/predictor-contract-behavior.test.js), [predictor-live-routing-behavior.test.js](../../ci/predictor-live-routing-behavior.test.js), [predictor-router-behavior.test.js](../../ci/predictor-router-behavior.test.js), [predictor-install-behavior.test.js](../../ci/predictor-install-behavior.test.js) (activation and rollback).

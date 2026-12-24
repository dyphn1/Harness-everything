---
id: SONE-003
status: accepted
---

# SONE-003 — The predictor keeps its weights and adds a small layer

> Retrospective record of a decision that already shipped (2026-12-01). The owner accepted it on 2026-12-24.

## Decision

- The trained weights of a version stay frozen. For each stage, a small layer may correct their scores. When fitting finds no better layer, that stage keeps its original scores.
- The layer has three parts: a temperature, a bias for each option, and a comparison with similar known prompts.
- The layer is fitted on the validation data. That data helped to select the base checkpoint, but it was not used to update its weights. When a stage uses a layer, its thresholds are set on scores from recipes that were chosen without the scored examples. The recipe that ships is fitted on all of the validation data.
- The layer is a file of the version and is checked by its hash. A version without a layer works as before.
- The earlier version is kept so that the owner can return to it.

## Why

In the experiments before this decision, the variant with this layer gave the better result, and the owner chose it to replace the running model and to be judged on real cases ([#567](https://github.com/dyphn1/Harness-everything/issues/567)).

## Rejected alternatives

- **Run a further experiment first.** The owner preferred to verify the result on a real host and then observe it in use.
- **Set the thresholds on the data used for fitting.** The scores would look better than they are.

## Consequences

- The layer contains private prompts, so it is never published ([SONE-002](SONE-002-training-data-private.md)).
- A program version that does not know the layer rejects such a model. The program must be released before the model is activated.

## Limits

- Too many valid prompts are still marked as invalid ([#570](https://github.com/dyphn1/Harness-everything/issues/570)).

## Evidence

- Implementation: [layer.py](../../skills/workflow/harness-everything/scripts/predictor/layer.py), [predictor-layer-fit.py](../../scripts/predictor-layer-fit.py).
- Tests: [predictor-layer-test.py](../../ci/predictor-layer-test.py), [predictor-fit-layer-test.py](../../ci/predictor-fit-layer-test.py).

# Predictor

Keyword rules cannot read text that one agent writes for another, and asking a large model to route every prompt costs too much. The predictor is a small local model that supports the keyword router.

The goal is to predict the **best next step**, including the skill and the cost, so that errors, time and spend fall from one training cycle to the next. V1 is not there yet: it suggests only whether a prompt is valid, what it intends and which tier fits.

## How it works today

```mermaid
flowchart LR
  O["Local observations"] --> C["Label and build a corpus"] --> T["Train and calibrate"]
  T --> G["Gate report"] --> D{"Owner decides"}
  D -->|"install and activate"| M["Active local model"]
  M -. "live mode only" .-> R["Router"]
  R --> O
```

The predictor is off by default. In `live` mode it can change the default tier. It cannot override an explicit choice by the user or go below the tier that the rules require. When it is missing or unsure, keyword routing is used.

The gates inform the owner; they do not switch a model on or off. A monthly cycle ends with a candidate package, and activating it is a separate step.

| Document | Read it for |
| --- | --- |
| [cycle.md](cycle.md) | The monthly runbook; start here |
| [routing.md](routing.md), [intent.md](intent.md) | What the model returns and how the router uses it |
| [observations.md](observations.md) | What is stored on this machine, and how to turn it off |
| [corpus.md](corpus.md), [training.md](training.md), [dense-training.md](dense-training.md) | Labels, training and data rules |
| [suggestion-gates.md](suggestion-gates.md), [intent-gates.md](intent-gates.md) | What a model should pass before the owner activates it |

## Known limits

- **Moved to V2:** No prediction of the next step. In local records, the most frequent follow-up was right in 42.8% of turns, and repeating the last step in 42.1%, so the data does not carry a prediction yet. V1 takes the next step and the skill from the [work board](../state-loop/README.md#a-fitting-skill-and-the-next-step) instead.
- **Moved to V2:** Training curves follow classifier scores, not errors, time and cost of real tasks.
- **Moved to V2:** The list of options for each stage is kept in several places.

What was tried before is in [history.md](history.md).

## Open work

| Issue | Subject |
| --- | --- |
| [#612](https://github.com/dyphn1/Harness-everything/issues/612) | discussion(system-one): CNM for local evidence-driven adaptive decisions and Harness² continual learning |
| [#570](https://github.com/dyphn1/Harness-everything/issues/570) | system-one: validity calibration target over-flags actionable prompts (follow-up of #567) |
| [#568](https://github.com/dyphn1/Harness-everything/issues/568) | feat(system-one): local incremental knn index for the H layer (after static #567 baseline) |
| [#566](https://github.com/dyphn1/Harness-everything/issues/566) | discussion(architecture): Atto-based semantic index retrieval for intent and workflow decomposition |
| [#565](https://github.com/dyphn1/Harness-everything/issues/565) | discussion(architecture): Evidence-driven Continual Harness Learning — behavioral distributions, Harness², Inkling 2 & weight evolution |
| [#445](https://github.com/dyphn1/Harness-everything/issues/445) | System One: stage option catalogs live in several places (one class, five rounds) |
| [#397](https://github.com/dyphn1/Harness-everything/issues/397) | feat(observations): collect System One turn labels from OpenCode, Copilot and Antigravity |
| [#233](https://github.com/dyphn1/Harness-everything/issues/233) | feat(router): adopt System One option scoring with a CUA-S1 adapter and evidence-based migration |

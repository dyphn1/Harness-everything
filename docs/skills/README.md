# Skills

A skill packages a principle that must not be skipped, or a fact about the environment that is easy to miss. Its purpose is to save an agent from discovering the same thing again by trial and error.

Agents choose the skills that fit, but a skill that the active workflow step requires must be loaded. A skill is worth keeping when real use and real outcomes support it, across several models.

## How it works today

| Document | Read it for |
| --- | --- |
| [skill-mesh.md](skill-mesh.md) | How skills and runtime checks work together |
| [catalog/](catalog/) | One page per skill |
| [naming-table.md](naming-table.md) | Names shared by skills, hooks, scripts and tests |
| [naming-rollout-plan.md](naming-rollout-plan.md) | How the 2026-12 rename was done |

- The entry file of a skill stays within 500 tokens. Details go in its `references/`.
- Each skill says when to use it and when not to, and has a routing evaluation.
- A renamed skill can still be found by its old name.
- `skill-find` looks for skills outside this repository. Fetching or applying one needs explicit approval. It is used once by default; a permanent installation must be requested.

## Known limits

- **Moved to V2:** Real sessions rarely pick the skill that fits.
- **Moved to V2:** Usage is counted, but no regular review removes or merges skills on that basis.
- **Moved to V2:** `skill-find` has seen little use outside one host and is due for review.

What was tried before is in [history.md](history.md).

## Open work

| Issue | Subject |
| --- | --- |
| [#687](https://github.com/dyphn1/Harness-everything/issues/687) | observe(workflow): labelled workflows are rarely followed end to end, and fitting skills are rarely selected |
| [#650](https://github.com/dyphn1/Harness-everything/issues/650) | discussion(skills): perf, observability and handoff coverage gaps from the skill court |
| [#590](https://github.com/dyphn1/Harness-everything/issues/590) | discussion(architecture): decouple Skills into independently discoverable and composable plugins — data contracts and migration |
| [#482](https://github.com/dyphn1/Harness-everything/issues/482) | feat(skill-creator): house the shared naming rule and metadata fields |
| [#481](https://github.com/dyphn1/Harness-everything/issues/481) | discussion(registry): structured entity metadata toward a generated registry |
| [#480](https://github.com/dyphn1/Harness-everything/issues/480) | discussion(naming): shared naming rule for skills, docs, ids and scripts |
